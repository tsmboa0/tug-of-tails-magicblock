//! Tug of Tails on MagicBlock.
//!
//! Each match is one account. It's created on Solana, delegated to a MagicBlock Ephemeral Rollup,
//! and refereed there entirely on-chain:
//!   * a Hydra crank runs `tick` every few rollup slots;
//!   * every tick reads the ten coins' live prices straight from MagicBlock's pricing oracle
//!     (Pyth Lazer feeds) and recomputes each animal's pull, the rope and the score;
//!   * the CPU rival drafts its team with MagicBlock VRF;
//!   * when the match ends, the final state is committed back to Solana and undelegated, and
//!     `finalize` pays out any stakes from a vault that never leaves Solana.
//!
//! Scoring is the same as the original game: each coin's pull is its move since kick-off divided by
//! its usual one-minute move (sigma), clamped to ±2.5; D = team A's pulls − team B's pulls; a knockout
//! needs |D| ≥ 5.5 after the first 15 seconds; otherwise the match ends at 60 seconds and |D| < 0.05
//! is a draw. Pulls are fixed-point micro-units (1.0 = 1_000_000).

use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::SysvarId;
use anchor_lang::system_program::{transfer, Transfer};
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral, vrf};
use ephemeral_rollups_sdk::consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::crank::hydra::{
    ephemeral as hydra_cpi, find_ephemeral_crank_pda, require_hydra_crank, CreateArgs,
};
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;
use ephemeral_rollups_sdk::ephemeral_accounts::rent as ephemeral_rent;
use ephemeral_rollups_sdk::vrf::consts::{program_identity_pubkey, scoped_vrf_identity_const};
use ephemeral_rollups_sdk::vrf::instructions::{
    create_request_high_priority_scoped_randomness_ix_const, RequestRandomnessParams,
};
use ephemeral_rollups_sdk::vrf::types::SerializableAccountMeta;
use hydra_api::instruction::{SchedMeta, ScheduledIx};
use hydra_api::state::{crank_account_size, region_len_for};

declare_id!("B1rzno1EYpnfXQr3Hv1s7x5rjodVYmkB4RFZhKm9E8rg");

// ───────────── seeds and outside programs
pub const CONFIG_SEED: &[u8] = b"config";
pub const MATCH_SEED: &[u8] = b"match";
pub const VAULT_SEED: &[u8] = b"vault";
/// MagicBlock's real-time pricing oracle. Feed accounts: `["price_feed", "pyth-lazer", <id as decimal>]`.
pub const ORACLE_PROGRAM: Pubkey = Pubkey::from_str_const("PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd");
const PROGRAM_IDENTITY: Pubkey = program_identity_pubkey(&crate::ID);
/// The VRF program signs our callback with this PDA. Computed at compile time: the SDK's
/// `#[vrf_callback]` evaluates it at runtime, which burns the callback's whole compute budget.
const VRF_CALLBACK_IDENTITY: Pubkey = Pubkey::new_from_array(scoped_vrf_identity_const(&crate::ID).0);

// ───────────── rules (same numbers as the original game)
pub const TEAM_SIZE: usize = 5;
pub const SLOTS: usize = 10;
pub const MATCH_SECONDS: i64 = 60;
pub const KO_GRACE_SECONDS: i64 = 15;
/// 1.0 in fixed point.
pub const UNIT: i64 = 1_000_000;
pub const Z_CLAMP: i32 = 2_500_000;
pub const D_KO: i32 = 5_500_000;
pub const DRAW_EPS: i32 = 50_000;
/// Usual one-minute move bounds, in millionths (0.0007 and 0.008).
pub const SIGMA_MIN: u32 = 700;
pub const SIGMA_MAX: u32 = 8_000;
/// A price older than this doesn't move the rope.
pub const MAX_PRICE_AGE: i64 = 10;
/// At kick-off every price must be live; we wait this long past the start before calling it off.
pub const START_GRACE: i64 = 5;
pub const POOL_MAX: usize = 128;
pub const ANIMALS: u8 = 4;
pub const MAX_FEED_ID: u32 = 4095;
pub const MIN_STAKE: u64 = 10_000_000;
pub const MAX_STAKE: u64 = 2_000_000_000;
pub const MAX_FEE_BPS: u16 = 1_000;
/// If a staked match is never finalized, anyone can refund both players after this.
pub const REFUND_AFTER: i64 = 30 * 60;
pub const LAYOUT_VERSION: u8 = 1;

pub const MODE_CPU: u8 = 0;
pub const MODE_PVP: u8 = 1;

pub const PHASE_CREATED: u8 = 0; // on Solana. CPU: waiting for delegation. PvP: open challenge, A's picks sealed
pub const PHASE_JOINED: u8 = 1; // PvP: B has picked, waiting for A's reveal
pub const PHASE_DRAFTING: u8 = 2; // CPU: VRF requested on the rollup
pub const PHASE_READY: u8 = 3; // both teams known
pub const PHASE_COUNTDOWN: u8 = 4; // crank running, kick-off at `start_at`
pub const PHASE_LIVE: u8 = 5;
pub const PHASE_DONE: u8 = 6;
pub const PHASE_VOID: u8 = 7;

pub const REASON_NONE: u8 = 0;
pub const REASON_TIME: u8 = 1;
pub const REASON_KO: u8 = 2;
pub const REASON_NO_PRICES: u8 = 3;
pub const REASON_CALLED_OFF: u8 = 4;

pub const WIN_A: u8 = 0;
pub const WIN_B: u8 = 1;
pub const WIN_DRAW: u8 = 2;
pub const WIN_NONE: u8 = 255;

pub const SIDE_A: u8 = 0;
pub const SIDE_B: u8 = 1;

pub const VAULT_OPEN: u8 = 0;
pub const VAULT_PAID: u8 = 1;
pub const VAULT_REFUNDED: u8 = 2;

#[ephemeral]
#[program]
pub mod tug_arena {
    use super::*;

    // ─────────────────────────────────────────── setup (Solana)

    pub fn init_config(ctx: Context<InitConfig>, operator: Pubkey, treasury: Pubkey, fee_bps: u16) -> Result<()> {
        require!(fee_bps <= MAX_FEE_BPS, TugError::BadArgs);
        let c = &mut ctx.accounts.config;
        c.admin = ctx.accounts.admin.key();
        c.operator = operator;
        c.treasury = treasury;
        c.fee_bps = fee_bps;
        c.paused = false;
        c.bump = ctx.bumps.config;
        c.matches = 0;
        Ok(())
    }

    pub fn set_config(ctx: Context<SetConfig>, operator: Pubkey, treasury: Pubkey, fee_bps: u16, paused: bool) -> Result<()> {
        require!(fee_bps <= MAX_FEE_BPS, TugError::BadArgs);
        let c = &mut ctx.accounts.config;
        c.operator = operator;
        c.treasury = treasury;
        c.fee_bps = fee_bps;
        c.paused = paused;
        Ok(())
    }

    // ─────────────────────────────────────────── a new match (Solana)

    /// The operator (the game server, which also pays the fees so players need no wallet) opens a match.
    /// CPU: team A is in the clear and the rival is drafted later by VRF.
    /// PvP: team A is sealed as `commit_a = sha256(id ‖ team_a ‖ salt)` until the rival has picked.
    pub fn create_match(ctx: Context<CreateMatch>, args: NewMatch) -> Result<()> {
        let config = &mut ctx.accounts.config;
        require!(!config.paused, TugError::Paused);
        require!(args.mode == MODE_CPU || args.mode == MODE_PVP, TugError::BadArgs);
        require!(args.animal_a < ANIMALS, TugError::BadArgs);
        require!(args.stake == 0 || (MIN_STAKE..=MAX_STAKE).contains(&args.stake), TugError::BadStake);
        if args.mode == MODE_CPU {
            check_team(&args.team_a, &args.sigma_a)?;
        } else {
            require!(args.commit_a != [0u8; 32], TugError::BadArgs);
        }
        if args.stake > 0 {
            require!(args.player_a != Pubkey::default(), TugError::BadArgs);
        }
        config.matches = config.matches.saturating_add(1);

        let now = Clock::get()?.unix_timestamp;
        let mut m = ctx.accounts.m.load_init()?;
        m.id = args.id;
        m.stake = args.stake;
        m.created_at = now;
        m.operator = ctx.accounts.operator.key();
        m.mode = args.mode;
        m.phase = PHASE_CREATED;
        m.persona = args.persona;
        m.animal_a = args.animal_a;
        m.name_a = args.name_a;
        m.name_b = args.name_b;
        m.player_a = args.player_a;
        // a staked CPU match is against the house, which is the operator
        m.player_b = if args.mode == MODE_CPU && args.stake > 0 { ctx.accounts.operator.key() } else { Pubkey::default() };
        m.winner = WIN_NONE;
        m.mvp = u8::MAX;
        m.bump = ctx.bumps.m;
        m.version = LAYOUT_VERSION;
        if args.mode == MODE_CPU {
            m.feed_ids[..TEAM_SIZE].copy_from_slice(&args.team_a);
            m.sigma[..TEAM_SIZE].copy_from_slice(&args.sigma_a);
        } else {
            m.commit_a = args.commit_a;
        }
        drop(m);

        // Pre-fund the match so, once delegated, it can sponsor its crank's rent on the rollup.
        let info = ctx.accounts.m.to_account_info();
        let needed = Rent::get()?.minimum_balance(info.data_len()) + crank_rent();
        let missing = needed.saturating_sub(info.lamports());
        if missing > 0 {
            transfer(
                CpiContext::new(
                    ctx.accounts.system_program.key(),
                    Transfer { from: ctx.accounts.operator.to_account_info(), to: info },
                ),
                missing,
            )?;
        }
        Ok(())
    }

    /// PvP: the rival's picks (in the clear; A's are still sealed).
    pub fn join_match(ctx: Context<OperatorBase>, team_b: [u32; 5], sigma_b: [u32; 5], name_b: [u8; 32], animal_b: u8, player_b: Pubkey) -> Result<()> {
        let mut m = ctx.accounts.m.load_mut()?;
        require_keys_eq!(ctx.accounts.operator.key(), m.operator, TugError::NotOperator);
        require!(m.mode == MODE_PVP && m.phase == PHASE_CREATED, TugError::BadPhase);
        require!(animal_b < ANIMALS, TugError::BadArgs);
        check_team(&team_b, &sigma_b)?;
        if m.stake > 0 {
            require!(player_b != Pubkey::default() && player_b != m.player_a, TugError::BadArgs);
        }
        m.feed_ids[TEAM_SIZE..].copy_from_slice(&team_b);
        m.sigma[TEAM_SIZE..].copy_from_slice(&sigma_b);
        m.name_b = name_b;
        m.animal_b = animal_b;
        m.player_b = player_b;
        m.phase = PHASE_JOINED;
        Ok(())
    }

    /// PvP: open A's sealed picks. They must hash to the commitment made before the rival picked.
    pub fn reveal_a(ctx: Context<OperatorBase>, team_a: [u32; 5], sigma_a: [u32; 5], salt: [u8; 32]) -> Result<()> {
        let mut m = ctx.accounts.m.load_mut()?;
        require_keys_eq!(ctx.accounts.operator.key(), m.operator, TugError::NotOperator);
        require!(m.mode == MODE_PVP && m.phase == PHASE_JOINED, TugError::BadPhase);
        require!(commitment(m.id, &team_a, &salt) == m.commit_a, TugError::BadReveal);
        check_team(&team_a, &sigma_a)?;
        m.feed_ids[..TEAM_SIZE].copy_from_slice(&team_a);
        m.sigma[..TEAM_SIZE].copy_from_slice(&sigma_a);
        m.phase = PHASE_READY;
        Ok(())
    }

    /// A player (or the house) puts their stake into the match's vault. The vault stays on Solana.
    pub fn deposit(ctx: Context<Deposit>, side: u8) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let mut m = ctx.accounts.m.load_mut()?;
        require_keys_eq!(ctx.accounts.operator.key(), m.operator, TugError::NotOperator);
        require!(m.stake > 0, TugError::BadStake);
        require!(m.phase <= PHASE_READY, TugError::BadPhase);
        let who = ctx.accounts.depositor.key();
        match side {
            SIDE_A => {
                require!(m.a_in == 0, TugError::AlreadyDeposited);
                require_keys_eq!(who, m.player_a, TugError::WrongPlayer);
                m.a_in = 1;
            }
            SIDE_B => {
                require!(m.b_in == 0, TugError::AlreadyDeposited);
                require_keys_eq!(who, m.player_b, TugError::WrongPlayer);
                m.b_in = 1;
            }
            _ => return err!(TugError::BadArgs),
        }
        let (stake, pa, pb, mkey) = (m.stake, m.player_a, m.player_b, ctx.accounts.m.key());
        drop(m);

        let v = &mut ctx.accounts.vault;
        if v.match_key == Pubkey::default() {
            v.match_key = mkey;
            v.stake = stake;
            v.state = VAULT_OPEN;
            v.bump = ctx.bumps.vault;
        }
        require_keys_eq!(v.match_key, mkey, TugError::BadVault);
        require!(v.state == VAULT_OPEN, TugError::BadVault);
        v.player_a = pa;
        v.player_b = pb;
        if side == SIDE_A { v.a_in = 1 } else { v.b_in = 1 }
        v.deadline = now + REFUND_AFTER;
        transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer { from: ctx.accounts.depositor.to_account_info(), to: v.to_account_info() },
            ),
            stake,
        )?;
        Ok(())
    }

    /// Hand the match to an Ephemeral Rollup. The validator is the first remaining account.
    pub fn delegate_match(ctx: Context<DelegateMatch>, id: u64) -> Result<()> {
        {
            let info = ctx.accounts.pda.to_account_info();
            require_keys_eq!(*info.owner, crate::ID, TugError::BadPhase);
            let data = info.try_borrow_data()?;
            require!(data.len() >= 8 + std::mem::size_of::<Match>() && data[..8] == *Match::DISCRIMINATOR, TugError::BadArgs);
            let m: &Match = bytemuck::from_bytes(&data[8..8 + std::mem::size_of::<Match>()]);
            require!(m.id == id, TugError::BadArgs);
            require_keys_eq!(ctx.accounts.payer.key(), m.operator, TugError::NotOperator);
            let ready = match m.mode {
                MODE_CPU => m.phase == PHASE_CREATED,
                _ => m.phase == PHASE_READY,
            };
            require!(ready, TugError::BadPhase);
            require!(m.stake == 0 || (m.a_in == 1 && m.b_in == 1), TugError::StakesMissing);
        }
        ctx.accounts.delegate_pda(
            &ctx.accounts.payer,
            &[MATCH_SEED, &id.to_le_bytes()],
            DelegateConfig { validator: ctx.remaining_accounts.first().map(|a| a.key()), ..Default::default() },
        )?;
        Ok(())
    }

    // ─────────────────────────────────────────── on the Ephemeral Rollup

    /// CPU matches: the persona proposes a shortlist and MagicBlock VRF drafts five of them.
    /// Each entry packs a feed id and its sigma: `id << 16 | sigma`. Can be re-sent if a draw never lands.
    pub fn request_cpu_team(ctx: Context<RequestCpuTeam>, pool: Vec<u32>, client_seed: [u8; 32]) -> Result<()> {
        {
            let mut m = ctx.accounts.m.load_mut()?;
            require_keys_eq!(ctx.accounts.operator.key(), m.operator, TugError::NotOperator);
            require!(m.mode == MODE_CPU, TugError::BadPhase);
            require!(m.phase == PHASE_CREATED || m.phase == PHASE_DRAFTING, TugError::BadPhase);
            require!((TEAM_SIZE..=POOL_MAX).contains(&pool.len()), TugError::BadPool);
            let mut seen = [0u8; (MAX_FEED_ID as usize + 1) / 8];
            for id in m.feed_ids[..TEAM_SIZE].iter() {
                seen[(*id / 8) as usize] |= 1 << (id % 8);
            }
            for (i, e) in pool.iter().enumerate() {
                let (id, sigma) = (e >> 16, e & 0xFFFF);
                require!(id > 0 && id <= MAX_FEED_ID && (SIGMA_MIN..=SIGMA_MAX).contains(&sigma), TugError::BadPool);
                let (byte, bit) = ((id / 8) as usize, 1u8 << (id % 8));
                require!(seen[byte] & bit == 0, TugError::BadPool); // no repeats, nothing from team A
                seen[byte] |= bit;
                m.pool[i / 32][i % 32] = *e;
            }
            m.pool_len = pool.len() as u8;
            m.phase = PHASE_DRAFTING;
        }
        let ix = create_request_high_priority_scoped_randomness_ix_const(
            RequestRandomnessParams {
                payer: ctx.accounts.operator.key(),
                oracle_queue: ctx.accounts.oracle_queue.key(),
                callback_program_id: crate::ID,
                callback_discriminator: instruction::CpuTeamCallback::DISCRIMINATOR.to_vec(),
                caller_seed: client_seed,
                accounts_metas: Some(vec![SerializableAccountMeta {
                    pubkey: ctx.accounts.m.key(),
                    is_signer: false,
                    is_writable: true,
                }]),
                callback_args: None,
            },
            PROGRAM_IDENTITY,
        );
        ctx.accounts.invoke_signed_vrf(&ctx.accounts.operator.to_account_info(), &ix)?;
        Ok(())
    }

    /// VRF callback: a partial Fisher–Yates shuffle of the shortlist picks the rival's five coins,
    /// and one more byte picks its animal. The randomness is kept on the account as proof.
    pub fn cpu_team_callback(ctx: Context<CpuTeamCallback>, randomness: [u8; 32]) -> Result<()> {
        let mut m = ctx.accounts.m.load_mut()?;
        if m.phase != PHASE_DRAFTING {
            return Ok(()); // a late answer to an earlier request
        }
        let team = draft(&m.pool, m.pool_len as usize, &randomness);
        for (i, e) in team.iter().enumerate() {
            m.feed_ids[TEAM_SIZE + i] = e >> 16;
            m.sigma[TEAM_SIZE + i] = e & 0xFFFF;
        }
        m.animal_b = randomness[20] % ANIMALS;
        m.randomness = randomness;
        m.phase = PHASE_READY;
        Ok(())
    }

    /// Checks the ten price accounts, sets the kick-off `countdown` seconds from now and starts the
    /// crank that referees the match. Remaining accounts: the ten oracle feeds in slot order.
    pub fn kickoff(ctx: Context<Kickoff>, interval_slots: u64, iterations: u64, countdown: u8) -> Result<()> {
        require!((2..=400).contains(&interval_slots), TugError::BadArgs);
        require!((10..=50_000).contains(&iterations), TugError::BadArgs);
        require!(countdown <= 30, TugError::BadArgs);
        require!(ctx.remaining_accounts.len() == SLOTS, TugError::BadFeeds);
        let clock = Clock::get()?;
        let mkey = ctx.accounts.m.key();
        let (id, bump, feeds) = {
            let mut m = ctx.accounts.m.load_mut()?;
            require_keys_eq!(ctx.accounts.operator.key(), m.operator, TugError::NotOperator);
            require!(m.phase == PHASE_READY, TugError::BadPhase);
            for i in 0..SLOTS {
                let want = feed_address(m.feed_ids[i]);
                require_keys_eq!(*ctx.remaining_accounts[i].key, want, TugError::BadFeeds);
                m.feeds[i] = want;
                m.price[i] = read_price(&ctx.remaining_accounts[i], clock.unix_timestamp).unwrap_or(0);
            }
            m.kickoff_at = clock.unix_timestamp;
            m.start_at = clock.unix_timestamp + countdown as i64;
            m.phase = PHASE_COUNTDOWN;
            (m.id, m.bump, m.feeds)
        };

        let seed = [0u8; 32];
        let (crank, _) = find_ephemeral_crank_pda(&mkey.to_bytes(), &seed);
        require_keys_eq!(ctx.accounts.crank.key(), Pubkey::new_from_array(crank.to_bytes()), TugError::BadCrank);
        let (metas, data) = scheduled_tick(&mkey, &feeds);
        hydra_cpi::create(
            &ctx.accounts.m.to_account_info(),
            &ctx.accounts.crank.to_account_info(),
            &ctx.accounts.vault.to_account_info(),
            &ctx.accounts.magic_program.to_account_info(),
            &CreateArgs {
                seed,
                // the match itself can cancel its crank, so anyone can settle a finished match
                authority: mkey.to_bytes(),
                start_slot: clock.slot + interval_slots,
                interval_slots,
                remaining: iterations,
                priority_tip: 0,
                cu_limit: 0,
                scheduled: &[ScheduledIx { program_id: crate::ID.to_bytes(), metas: &metas, data: &data }],
            },
            &[&[MATCH_SEED, &id.to_le_bytes(), &[bump]]],
        )?;
        ctx.accounts.m.load_mut()?.crank = ctx.accounts.crank.key();
        Ok(())
    }

    /// One refereeing step. Only the match's own Hydra crank may call it.
    pub fn tick(ctx: Context<Tick>) -> Result<()> {
        let crank = ctx.accounts.m.load()?.crank;
        require_hydra_crank(&ctx.accounts.instructions_sysvar.to_account_info(), &crank, 0)?;
        referee(&ctx.accounts.m, ctx.remaining_accounts)
    }

    /// The same step, sent by the operator. A fallback if the crank ever stalls; it can't change
    /// anything the oracle doesn't say.
    pub fn operator_tick(ctx: Context<OperatorRollup>) -> Result<()> {
        require_keys_eq!(ctx.accounts.operator.key(), ctx.accounts.m.load()?.operator, TugError::NotOperator);
        referee(&ctx.accounts.m, ctx.remaining_accounts)
    }

    /// Call off a match that hasn't started (e.g. a VRF draw that never landed). Live matches can't be.
    pub fn call_off(ctx: Context<OperatorRollup>) -> Result<()> {
        let clock = Clock::get()?;
        let mut m = ctx.accounts.m.load_mut()?;
        require_keys_eq!(ctx.accounts.operator.key(), m.operator, TugError::NotOperator);
        require!(m.phase < PHASE_LIVE, TugError::BadPhase);
        m.phase = PHASE_VOID;
        m.reason = REASON_CALLED_OFF;
        m.end_at = clock.unix_timestamp;
        m.end_slot = clock.slot;
        Ok(())
    }

    /// Anyone: once a match is over, stop its crank and commit the final state back to Solana.
    pub fn settle(ctx: Context<Settle>) -> Result<()> {
        let (id, bump, phase, crank) = {
            let m = ctx.accounts.m.load()?;
            (m.id, m.bump, m.phase, m.crank)
        };
        require!(phase == PHASE_DONE || phase == PHASE_VOID, TugError::BadPhase);
        if crank != Pubkey::default() {
            require_keys_eq!(ctx.accounts.crank.key(), crank, TugError::BadCrank);
            if !ctx.accounts.crank.data_is_empty() {
                let m_info = ctx.accounts.m.to_account_info();
                hydra_cpi::cancel(
                    &m_info,
                    &ctx.accounts.crank.to_account_info(),
                    &m_info,
                    &ctx.accounts.vault.to_account_info(),
                    &ctx.accounts.magic_program.to_account_info(),
                    &[&[MATCH_SEED, &id.to_le_bytes(), &[bump]]],
                )?;
            }
        }
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ctx.accounts.m.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }

    // ─────────────────────────────────────────── back on Solana

    /// PvP challenges nobody took (still on Solana) can be called off by the operator.
    pub fn call_off_open(ctx: Context<OperatorBase>) -> Result<()> {
        let clock = Clock::get()?;
        let mut m = ctx.accounts.m.load_mut()?;
        require_keys_eq!(ctx.accounts.operator.key(), m.operator, TugError::NotOperator);
        require!(m.phase <= PHASE_READY, TugError::BadPhase);
        m.phase = PHASE_VOID;
        m.reason = REASON_CALLED_OFF;
        m.end_at = clock.unix_timestamp;
        m.end_slot = clock.slot;
        Ok(())
    }

    /// Anyone: after the result is back on Solana, pay out the stakes, log the result and close the
    /// match (its rent goes back to the operator). Draws and called-off matches refund both sides.
    pub fn finalize(ctx: Context<Finalize>) -> Result<()> {
        let m = ctx.accounts.m.load()?;
        require!(m.phase == PHASE_DONE || m.phase == PHASE_VOID, TugError::BadPhase);
        require_keys_eq!(ctx.accounts.operator.key(), m.operator, TugError::NotOperator);
        let mut payout_a = 0u64;
        let mut payout_b = 0u64;
        let mut fee = 0u64;
        if m.stake > 0 {
            let vault = ctx.accounts.vault.as_mut().ok_or(TugError::BadVault)?;
            require_keys_eq!(vault.match_key, ctx.accounts.m.key(), TugError::BadVault);
            if vault.state == VAULT_OPEN {
                let both_in = vault.a_in == 1 && vault.b_in == 1;
                let pot = vault.stake * (vault.a_in as u64 + vault.b_in as u64);
                if m.phase == PHASE_DONE && both_in && m.winner != WIN_DRAW {
                    fee = pot * ctx.accounts.config.fee_bps as u64 / 10_000;
                    if m.winner == WIN_A { payout_a = pot - fee } else { payout_b = pot - fee }
                } else {
                    payout_a = vault.stake * vault.a_in as u64;
                    payout_b = vault.stake * vault.b_in as u64;
                }
                let vinfo = vault.to_account_info();
                // only players who get money back need to be passed (a rival who never joined can't be)
                if payout_a > 0 {
                    let pa = ctx.accounts.player_a.as_ref().ok_or(TugError::WrongPlayer)?;
                    require_keys_eq!(pa.key(), vault.player_a, TugError::WrongPlayer);
                    move_lamports(&vinfo, &pa.to_account_info(), payout_a)?;
                }
                if payout_b > 0 {
                    let pb = ctx.accounts.player_b.as_ref().ok_or(TugError::WrongPlayer)?;
                    require_keys_eq!(pb.key(), vault.player_b, TugError::WrongPlayer);
                    move_lamports(&vinfo, &pb.to_account_info(), payout_b)?;
                }
                if fee > 0 {
                    let t = ctx.accounts.treasury.as_ref().ok_or(TugError::BadArgs)?;
                    require_keys_eq!(t.key(), ctx.accounts.config.treasury, TugError::BadArgs);
                    move_lamports(&vinfo, &t.to_account_info(), fee)?;
                }
                vault.state = VAULT_PAID;
            }
        }
        emit!(MatchFinal {
            id: m.id,
            mode: m.mode,
            phase: m.phase,
            reason: m.reason,
            winner: m.winner,
            mvp: m.mvp,
            d: m.d,
            z: m.z,
            feed_ids: m.feed_ids,
            base: m.base,
            price: m.price,
            start_at: m.start_at,
            end_at: m.end_at,
            ticks: m.ticks,
            randomness: m.randomness,
            stake: m.stake,
            payout_a,
            payout_b,
        });
        drop(m);
        if let Some(vault) = ctx.accounts.vault.as_mut() {
            if vault.state != VAULT_OPEN {
                vault.close(ctx.accounts.operator.to_account_info())?;
            }
        }
        Ok(())
    }

    /// Safety valve: if a staked match is never finalized, anyone can refund both players.
    pub fn refund_expired(ctx: Context<RefundExpired>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let v = &mut ctx.accounts.vault;
        require!(v.state == VAULT_OPEN, TugError::BadVault);
        require!(now > v.deadline, TugError::NotExpired);
        let vinfo = v.to_account_info();
        if v.a_in == 1 {
            let pa = ctx.accounts.player_a.as_ref().ok_or(TugError::WrongPlayer)?;
            require_keys_eq!(pa.key(), v.player_a, TugError::WrongPlayer);
            move_lamports(&vinfo, &pa.to_account_info(), v.stake)?;
        }
        if v.b_in == 1 {
            let pb = ctx.accounts.player_b.as_ref().ok_or(TugError::WrongPlayer)?;
            require_keys_eq!(pb.key(), v.player_b, TugError::WrongPlayer);
            move_lamports(&vinfo, &pb.to_account_info(), v.stake)?;
        }
        v.state = VAULT_REFUNDED;
        Ok(())
    }
}

// ───────────────────────────────────────────── the referee

fn referee(loader: &AccountLoader<Match>, feeds: &[AccountInfo]) -> Result<()> {
    require!(feeds.len() == SLOTS, TugError::BadFeeds);
    let clock = Clock::get()?;
    {
        // Once the match is over the crank may fire a few more times before `settle` cancels it.
        // Those ticks change nothing, so the final state stays exactly what the referee decided.
        let m = loader.load()?;
        if m.phase != PHASE_COUNTDOWN && m.phase != PHASE_LIVE {
            return Ok(());
        }
    }
    let mut m = loader.load_mut()?;
    let mut prices = [None; SLOTS];
    for (i, f) in feeds.iter().enumerate() {
        require_keys_eq!(*f.key, m.feeds[i], TugError::BadFeeds);
        prices[i] = read_price(f, clock.unix_timestamp);
    }
    step(&mut m, &prices, clock.unix_timestamp, clock.slot);
    Ok(())
}

/// One refereeing step on plain data (unit-tested below). `prices[i]` is `None` when feed `i`
/// has no fresh price this tick; that coin's pull then stays where it was.
pub fn step(m: &mut Match, prices: &[Option<i64>; SLOTS], now: i64, slot: u64) {
    match m.phase {
        PHASE_COUNTDOWN => {
            let mut all = true;
            for (i, p) in prices.iter().enumerate() {
                match p {
                    Some(p) => m.price[i] = *p,
                    None => all = false,
                }
            }
            if now >= m.start_at {
                if all {
                    m.base = m.price;
                    m.z = [0; SLOTS];
                    m.pull_a = 0;
                    m.pull_b = 0;
                    m.d = 0;
                    m.start_at = now;
                    m.start_slot = slot;
                    m.phase = PHASE_LIVE;
                } else if now >= m.start_at + START_GRACE {
                    m.phase = PHASE_VOID;
                    m.reason = REASON_NO_PRICES;
                    m.end_at = now;
                    m.end_slot = slot;
                }
            }
        }
        PHASE_LIVE => {
            for (i, p) in prices.iter().enumerate() {
                if let Some(p) = p {
                    m.price[i] = *p;
                    m.z[i] = z_of(*p, m.base[i], m.sigma[i]);
                }
            }
            recompute(m);
            let elapsed = now - m.start_at;
            if elapsed >= MATCH_SECONDS {
                finish(m, REASON_TIME, now, slot);
            } else if m.d.abs() >= D_KO && elapsed >= KO_GRACE_SECONDS {
                finish(m, REASON_KO, now, slot);
            }
        }
        _ => return,
    }
    m.ticks = m.ticks.saturating_add(1);
    m.last_tick_slot = slot;
}

/// A coin's pull: its move since kick-off in units of its usual one-minute move, clamped.
pub fn z_of(price: i64, base: i64, sigma: u32) -> i32 {
    if price <= 0 || base <= 0 || sigma == 0 {
        return 0;
    }
    // (price/base − 1) / (sigma/1e6) × 1e6 = (price − base) × 1e12 / (base × sigma)
    let num = (price as i128 - base as i128) * 1_000_000_000_000i128;
    let den = base as i128 * sigma as i128;
    (num / den).clamp(-(Z_CLAMP as i128), Z_CLAMP as i128) as i32
}

fn recompute(m: &mut Match) {
    let a: i32 = m.z[..TEAM_SIZE].iter().sum();
    let b: i32 = m.z[TEAM_SIZE..].iter().sum();
    m.pull_a = a;
    m.pull_b = b;
    m.d = a - b;
}

fn finish(m: &mut Match, reason: u8, now: i64, slot: u64) {
    m.phase = PHASE_DONE;
    m.reason = reason;
    m.end_at = now;
    m.end_slot = slot;
    m.winner = if m.d.abs() < DRAW_EPS { WIN_DRAW } else if m.d > 0 { WIN_A } else { WIN_B };
    m.mvp = mvp_of(&m.z, m.winner) as u8;
}

/// The winners' biggest pull; in a draw, the biggest move either way. Ties go to the earlier slot.
pub fn mvp_of(z: &[i32; SLOTS], winner: u8) -> usize {
    let (lo, hi) = match winner {
        WIN_A => (0, TEAM_SIZE),
        WIN_B => (TEAM_SIZE, SLOTS),
        _ => (0, SLOTS),
    };
    let mut best = lo;
    for i in lo..hi {
        let better = if winner == WIN_DRAW { z[i].abs() > z[best].abs() } else { z[i] > z[best] };
        if better {
            best = i;
        }
    }
    best
}

/// Partial Fisher–Yates over the shortlist, four bytes of randomness per pick.
pub fn draft(pool: &[[u32; 32]; 4], len: usize, randomness: &[u8; 32]) -> [u32; TEAM_SIZE] {
    let mut p = [0u32; POOL_MAX];
    for i in 0..len {
        p[i] = pool[i / 32][i % 32];
    }
    let mut out = [0u32; TEAM_SIZE];
    for i in 0..TEAM_SIZE {
        let r = u32::from_le_bytes(randomness[i * 4..i * 4 + 4].try_into().unwrap());
        let j = i + (r as usize % (len - i));
        p.swap(i, j);
        out[i] = p[i];
    }
    out
}

/// Latest price from a MagicBlock oracle feed (`PriceUpdateV2` layout), if it's fresh.
pub fn read_price(feed: &AccountInfo, now: i64) -> Option<i64> {
    if feed.owner != &ORACLE_PROGRAM {
        return None;
    }
    let d = feed.try_borrow_data().ok()?;
    // 8 discriminator + 32 write authority + verification level (1 byte if Full, 2 if Partial)
    let at = if *d.get(40)? == 0 { 74 } else { 73 };
    if d.len() < at + 28 {
        return None;
    }
    let price = i64::from_le_bytes(d[at..at + 8].try_into().ok()?);
    let published = i64::from_le_bytes(d[at + 20..at + 28].try_into().ok()?);
    if price <= 0 || now.saturating_sub(published) > MAX_PRICE_AGE {
        return None;
    }
    Some(price)
}

/// The oracle account for a Pyth Lazer feed id.
pub fn feed_address(id: u32) -> Pubkey {
    let mut buf = [0u8; 10];
    let mut n = id;
    let mut i = buf.len();
    loop {
        i -= 1;
        buf[i] = b'0' + (n % 10) as u8;
        n /= 10;
        if n == 0 {
            break;
        }
    }
    Pubkey::find_program_address(&[b"price_feed", b"pyth-lazer", &buf[i..]], &ORACLE_PROGRAM).0
}

pub fn commitment(id: u64, team: &[u32; 5], salt: &[u8; 32]) -> [u8; 32] {
    let mut t = [0u8; 20];
    for (i, f) in team.iter().enumerate() {
        t[i * 4..i * 4 + 4].copy_from_slice(&f.to_le_bytes());
    }
    solana_sha256_hasher::hashv(&[b"tug-commit", &id.to_le_bytes(), &t, salt]).to_bytes()
}

fn check_team(team: &[u32; 5], sigma: &[u32; 5]) -> Result<()> {
    for i in 0..TEAM_SIZE {
        require!(team[i] > 0 && team[i] <= MAX_FEED_ID, TugError::BadTeam);
        require!((SIGMA_MIN..=SIGMA_MAX).contains(&sigma[i]), TugError::BadTeam);
        for j in 0..i {
            require!(team[i] != team[j], TugError::BadTeam);
        }
    }
    Ok(())
}

/// The instruction the crank runs. No signers (Hydra rejects them) and not the crank PDA itself.
fn scheduled_tick(m: &Pubkey, feeds: &[Pubkey; SLOTS]) -> ([SchedMeta; SLOTS + 2], Vec<u8>) {
    let mut metas = [SchedMeta::readonly([0u8; 32]); SLOTS + 2];
    metas[0] = SchedMeta::writable(m.to_bytes());
    metas[1] = SchedMeta::readonly(Instructions::id().to_bytes());
    for (i, f) in feeds.iter().enumerate() {
        metas[2 + i] = SchedMeta::readonly(f.to_bytes());
    }
    (metas, anchor_lang::InstructionData::data(&crate::instruction::Tick {}))
}

/// What the match must hold to sponsor its crank on the rollup.
pub fn crank_rent() -> u64 {
    let data_len = 8; // the tick discriminator
    ephemeral_rent(crank_account_size(region_len_for(SLOTS + 2, data_len)) as u32)
}

fn move_lamports(from: &AccountInfo, to: &AccountInfo, amount: u64) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let floor = Rent::get()?.minimum_balance(from.data_len());
    let have = from.lamports();
    require!(have.checked_sub(amount).ok_or(TugError::MathOverflow)? >= floor, TugError::MathOverflow);
    **from.try_borrow_mut_lamports()? = have - amount;
    **to.try_borrow_mut_lamports()? = to.lamports().checked_add(amount).ok_or(TugError::MathOverflow)?;
    Ok(())
}

// ───────────────────────────────────────────── accounts

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct NewMatch {
    pub id: u64,
    pub mode: u8,
    pub persona: u8,
    pub animal_a: u8,
    pub team_a: [u32; 5],
    pub sigma_a: [u32; 5],
    pub commit_a: [u8; 32],
    pub name_a: [u8; 32],
    pub name_b: [u8; 32],
    pub stake: u64,
    pub player_a: Pubkey,
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub operator: Pubkey,
    pub treasury: Pubkey,
    pub fee_bps: u16,
    pub paused: bool,
    pub bump: u8,
    pub matches: u64,
}

/// Stakes for one match. Never delegated, so refunds work even if a rollup goes away.
#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub match_key: Pubkey,
    pub player_a: Pubkey,
    pub player_b: Pubkey,
    pub stake: u64,
    pub deadline: i64,
    pub a_in: u8,
    pub b_in: u8,
    pub state: u8,
    pub bump: u8,
}

/// One match. Zero-copy with a fixed layout so the web client can read it straight off the rollup.
/// Slots 0–4 are team A, 5–9 team B.
#[account(zero_copy)]
pub struct Match {
    pub id: u64,
    pub stake: u64,
    pub created_at: i64,
    pub kickoff_at: i64,
    pub start_at: i64,
    pub end_at: i64,
    pub start_slot: u64,
    pub end_slot: u64,
    pub last_tick_slot: u64,
    /// Prices at kick-off and latest, raw oracle units (each feed has its own exponent).
    pub base: [i64; SLOTS],
    pub price: [i64; SLOTS],
    /// Pyth Lazer feed ids.
    pub feed_ids: [u32; SLOTS],
    /// Usual one-minute move, millionths.
    pub sigma: [u32; SLOTS],
    /// Pulls, millionths, clamped to ±2.5.
    pub z: [i32; SLOTS],
    pub pull_a: i32,
    pub pull_b: i32,
    pub d: i32,
    pub ticks: u32,
    /// CPU shortlist for the VRF draft: `feed id << 16 | sigma`.
    pub pool: [[u32; 32]; 4],
    pub operator: Pubkey,
    pub crank: Pubkey,
    pub player_a: Pubkey,
    pub player_b: Pubkey,
    /// Oracle accounts for the ten feeds, checked at kick-off.
    pub feeds: [Pubkey; SLOTS],
    pub commit_a: [u8; 32],
    pub randomness: [u8; 32],
    pub name_a: [u8; 32],
    pub name_b: [u8; 32],
    pub mode: u8,
    pub phase: u8,
    pub persona: u8,
    pub reason: u8,
    pub winner: u8,
    pub mvp: u8,
    pub bump: u8,
    pub pool_len: u8,
    pub animal_a: u8,
    pub animal_b: u8,
    pub version: u8,
    pub a_in: u8,
    pub b_in: u8,
    pub _pad: [u8; 3],
}

#[event]
pub struct MatchFinal {
    pub id: u64,
    pub mode: u8,
    pub phase: u8,
    pub reason: u8,
    pub winner: u8,
    pub mvp: u8,
    pub d: i32,
    pub z: [i32; SLOTS],
    pub feed_ids: [u32; SLOTS],
    pub base: [i64; SLOTS],
    pub price: [i64; SLOTS],
    pub start_at: i64,
    pub end_at: i64,
    pub ticks: u32,
    pub randomness: [u8; 32],
    pub stake: u64,
    pub payout_a: u64,
    pub payout_b: u64,
}

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetConfig<'info> {
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
#[instruction(args: NewMatch)]
pub struct CreateMatch<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = operator)]
    pub config: Account<'info, Config>,
    #[account(init, payer = operator, space = 8 + std::mem::size_of::<Match>(), seeds = [MATCH_SEED, &args.id.to_le_bytes()], bump)]
    pub m: AccountLoader<'info, Match>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OperatorBase<'info> {
    pub operator: Signer<'info>,
    #[account(mut)]
    pub m: AccountLoader<'info, Match>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(mut)]
    pub depositor: Signer<'info>,
    #[account(mut)]
    pub m: AccountLoader<'info, Match>,
    #[account(init_if_needed, payer = operator, space = 8 + Vault::INIT_SPACE, seeds = [VAULT_SEED, m.key().as_ref()], bump)]
    pub vault: Account<'info, Vault>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(id: u64)]
pub struct DelegateMatch<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: the match PDA, checked in the handler
    #[account(mut, del, seeds = [MATCH_SEED, &id.to_le_bytes()], bump)]
    pub pda: UncheckedAccount<'info>,
}

#[vrf]
#[derive(Accounts)]
pub struct RequestCpuTeam<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(mut)]
    pub m: AccountLoader<'info, Match>,
    /// CHECK: MagicBlock's VRF queue for the rollup, checked by the VRF program
    #[account(mut)]
    pub oracle_queue: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct CpuTeamCallback<'info> {
    /// Only MagicBlock's VRF program can produce this signer.
    #[account(address = VRF_CALLBACK_IDENTITY)]
    pub vrf_program_identity: Signer<'info>,
    #[account(mut)]
    pub m: AccountLoader<'info, Match>,
}

#[derive(Accounts)]
pub struct Kickoff<'info> {
    pub operator: Signer<'info>,
    #[account(mut)]
    pub m: AccountLoader<'info, Match>,
    /// CHECK: Hydra crank PDA `[b"crank", match, seed]`, checked in the handler
    #[account(mut)]
    pub crank: UncheckedAccount<'info>,
    /// CHECK: ephemeral rent vault
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: magic program
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
    /// CHECK: Hydra ephemeral program, invoked via CPI
    #[account(address = hydra_api::ephemeral::ID)]
    pub hydra_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Tick<'info> {
    #[account(mut)]
    pub m: AccountLoader<'info, Match>,
    /// CHECK: instructions sysvar, read to check the Hydra crank is the caller
    #[account(address = Instructions::id())]
    pub instructions_sysvar: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct OperatorRollup<'info> {
    pub operator: Signer<'info>,
    #[account(mut)]
    pub m: AccountLoader<'info, Match>,
}

#[commit]
#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut)]
    pub m: AccountLoader<'info, Match>,
    /// CHECK: the match's crank (checked against `m.crank`)
    #[account(mut)]
    pub crank: UncheckedAccount<'info>,
    /// CHECK: ephemeral rent vault
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: Hydra ephemeral program, invoked via CPI
    #[account(address = hydra_api::ephemeral::ID)]
    pub hydra_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Finalize<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, close = operator)]
    pub m: AccountLoader<'info, Match>,
    /// CHECK: the match's operator, who gets the rent back (checked in the handler)
    #[account(mut)]
    pub operator: UncheckedAccount<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED, m.key().as_ref()], bump)]
    pub vault: Option<Account<'info, Vault>>,
    /// CHECK: checked against the vault
    #[account(mut)]
    pub player_a: Option<UncheckedAccount<'info>>,
    /// CHECK: checked against the vault
    #[account(mut)]
    pub player_b: Option<UncheckedAccount<'info>>,
    /// CHECK: checked against the config
    #[account(mut)]
    pub treasury: Option<UncheckedAccount<'info>>,
}

#[derive(Accounts)]
pub struct RefundExpired<'info> {
    #[account(mut, seeds = [VAULT_SEED, vault.match_key.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
    /// CHECK: checked against the vault (needed if A staked)
    #[account(mut)]
    pub player_a: Option<UncheckedAccount<'info>>,
    /// CHECK: checked against the vault (needed if B staked)
    #[account(mut)]
    pub player_b: Option<UncheckedAccount<'info>>,
}

#[error_code]
pub enum TugError {
    #[msg("Only the match operator can do that")]
    NotOperator,
    #[msg("Not allowed in this phase of the match")]
    BadPhase,
    #[msg("Bad arguments")]
    BadArgs,
    #[msg("A team needs five different coins with a sensible sigma")]
    BadTeam,
    #[msg("Bad CPU shortlist")]
    BadPool,
    #[msg("Price feed accounts don't match the teams")]
    BadFeeds,
    #[msg("Wrong crank account")]
    BadCrank,
    #[msg("The reveal doesn't match the sealed picks")]
    BadReveal,
    #[msg("Stake out of range")]
    BadStake,
    #[msg("Both stakes must be in before the match starts")]
    StakesMissing,
    #[msg("That stake is already in")]
    AlreadyDeposited,
    #[msg("Wrong player account")]
    WrongPlayer,
    #[msg("Wrong or spent vault")]
    BadVault,
    #[msg("Not expired yet")]
    NotExpired,
    #[msg("New matches are paused")]
    Paused,
    #[msg("Math overflow")]
    MathOverflow,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layout_is_fixed() {
        assert_eq!(std::mem::size_of::<Match>(), 1472);
        assert_eq!(std::mem::size_of::<Match>() % 8, 0);
    }

    #[test]
    fn z_matches_float_formula() {
        // +0.30% on a 0.15% sigma = 2.0
        assert_eq!(z_of(1_003_000_000, 1_000_000_000, 1_500), 2_000_000);
        // clamps
        assert_eq!(z_of(2_000_000_000, 1_000_000_000, 1_000), Z_CLAMP);
        assert_eq!(z_of(1, 1_000_000_000, 1_000), -Z_CLAMP);
        assert_eq!(z_of(0, 1, 1_000), 0);
    }

    #[test]
    fn mvp_rules() {
        let z = [1, 5, 5, -9, 0, 7, 2, 3, 4, 1];
        assert_eq!(mvp_of(&z, WIN_A), 1);
        assert_eq!(mvp_of(&z, WIN_B), 5);
        assert_eq!(mvp_of(&z, WIN_DRAW), 3);
    }

    #[test]
    fn draft_is_five_distinct() {
        let mut pool = [[0u32; 32]; 4];
        for i in 0..20 {
            pool[i / 32][i % 32] = ((i as u32 + 1) << 16) | 1000;
        }
        let r = [7u8; 32];
        let t = draft(&pool, 20, &r);
        for i in 0..5 {
            for j in 0..i {
                assert_ne!(t[i], t[j]);
            }
        }
    }

    fn countdown(start_at: i64, sigma: u32) -> Match {
        let mut m: Match = bytemuck::Zeroable::zeroed();
        m.phase = PHASE_COUNTDOWN;
        m.start_at = start_at;
        m.sigma = [sigma; SLOTS];
        m.winner = WIN_NONE;
        m
    }
    const P: i64 = 1_000_000_000; // a price of 10.00000000

    #[test]
    fn kickoff_snapshots_prices_at_the_start() {
        let mut m = countdown(100, 1_000);
        step(&mut m, &[Some(P); SLOTS], 99, 1);
        assert_eq!(m.phase, PHASE_COUNTDOWN);
        assert_eq!(m.price[0], P);
        step(&mut m, &[Some(P + 5); SLOTS], 100, 2);
        assert_eq!(m.phase, PHASE_LIVE);
        assert_eq!(m.base, [P + 5; SLOTS]);
        assert_eq!((m.start_at, m.start_slot), (100, 2));
    }

    #[test]
    fn missing_prices_delay_kickoff_then_call_it_off() {
        let mut m = countdown(100, 1_000);
        let mut prices = [Some(P); SLOTS];
        prices[7] = None;
        step(&mut m, &prices, 100, 1);
        assert_eq!(m.phase, PHASE_COUNTDOWN); // waits for every coin
        step(&mut m, &prices, 100 + START_GRACE - 1, 2);
        assert_eq!(m.phase, PHASE_COUNTDOWN);
        step(&mut m, &prices, 100 + START_GRACE, 3);
        assert_eq!((m.phase, m.reason), (PHASE_VOID, REASON_NO_PRICES));
    }

    #[test]
    fn no_knockout_inside_the_grace_period() {
        let mut m = countdown(0, 1_000);
        step(&mut m, &[Some(P); SLOTS], 0, 0);
        // team A +1% (z clamps at +2.5 each → +12.5), team B flat: D = 12.5, way past D_KO
        let mut up = [Some(P); SLOTS];
        for p in up.iter_mut().take(TEAM_SIZE) {
            *p = Some(P + P / 100);
        }
        step(&mut m, &up, KO_GRACE_SECONDS - 1, 1);
        assert_eq!(m.phase, PHASE_LIVE);
        assert_eq!(m.d, 5 * Z_CLAMP);
        step(&mut m, &up, KO_GRACE_SECONDS, 2);
        assert_eq!((m.phase, m.reason, m.winner), (PHASE_DONE, REASON_KO, WIN_A));
        assert_eq!(m.end_at - m.start_at, KO_GRACE_SECONDS);
    }

    #[test]
    fn knockout_needs_d_ko() {
        let mut m = countdown(0, 1_000);
        step(&mut m, &[Some(P); SLOTS], 0, 0);
        // two coins at +2.5 and one at +0.4 = 5.4: just short of 5.5
        let mut p = [Some(P); SLOTS];
        p[5] = Some(P + P / 100);
        p[6] = Some(P + P / 100);
        p[7] = Some(P + P * 4 / 10_000);
        step(&mut m, &p, 30, 1);
        assert_eq!(m.d, -5_400_000);
        assert_eq!(m.phase, PHASE_LIVE);
        p[7] = Some(P + P * 5 / 10_000); // +0.5 → 5.5
        step(&mut m, &p, 31, 2);
        assert_eq!((m.phase, m.reason, m.winner), (PHASE_DONE, REASON_KO, WIN_B));
        assert_eq!(m.mvp, 5); // first of the two biggest B pulls
    }

    #[test]
    fn full_time_and_draws() {
        let mut m = countdown(0, 1_000);
        step(&mut m, &[Some(P); SLOTS], 0, 0);
        let mut p = [Some(P); SLOTS];
        p[0] = Some(P + P * 4 / 1_000_000); // +0.0004% on a 0.1% sigma = 0.004: under DRAW_EPS
        step(&mut m, &p, MATCH_SECONDS - 1, 1);
        assert_eq!(m.phase, PHASE_LIVE);
        step(&mut m, &p, MATCH_SECONDS, 2);
        assert_eq!((m.phase, m.reason, m.winner), (PHASE_DONE, REASON_TIME, WIN_DRAW));
    }

    #[test]
    fn stale_prices_freeze_a_pull_and_done_is_final() {
        let mut m = countdown(0, 1_000);
        step(&mut m, &[Some(P); SLOTS], 0, 0);
        let mut p = [Some(P); SLOTS];
        p[2] = Some(P + P / 1_000); // +0.1% = 1.0
        step(&mut m, &p, 5, 1);
        assert_eq!(m.z[2], 1_000_000);
        p[2] = None; // feed goes quiet: pull stays
        step(&mut m, &p, 6, 2);
        assert_eq!(m.z[2], 1_000_000);
        step(&mut m, &p, 60, 3);
        assert_eq!(m.phase, PHASE_DONE);
        let snapshot = m;
        step(&mut m, &[Some(P * 2); SLOTS], 61, 4);
        assert_eq!(bytemuck::bytes_of(&m), bytemuck::bytes_of(&snapshot));
    }

    #[test]
    fn feed_address_matches_sol() {
        assert_eq!(feed_address(6).to_string(), "ENYwebBThHzmzwPLAQvCucUTsjyfBSZdD9ViXksS4jPu");
    }
}
