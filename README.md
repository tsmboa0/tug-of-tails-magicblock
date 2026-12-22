# Tug of Tails · MagicBlock edition 🦎🪢

**Pick five coins. The oracle pulls the rope. The chain referees.**

Tug of Tails is a 60-second tug of war where every animal on your team is a live crypto price. You draft five coins, a CPU rival (or a friend) drafts five, and the market decides who pulls harder. A coin that ticks up heaves the rope; one that dips slips. Drag the other team into the mud and it's a knockout.

This edition moves the whole game on-chain with **MagicBlock**:

- **Ephemeral Rollups** — every match is an account delegated to a MagicBlock rollup, refereed there in real time, then committed back to Solana.
- **Hydra cranks** — the referee runs on-chain about 5 times a second, with no server sending the ticks.
- **Real-time Pricing Oracle** — each tick reads the ten coins' prices straight from MagicBlock's Pyth Lazer feeds, on the rollup.
- **VRF** — the CPU rival drafts its team with MagicBlock VRF; the randomness is stored on the match as proof.

There's no CoinGecko and no off-chain referee: the browser reads the match account straight off the rollup and animates the program's own numbers.

![Live match: the rope moves on the rollup's own numbers](docs/screenshots/match.jpg)

| Draft from 113 oracle coins | VRF drafts the rival |
| --- | --- |
| ![Draft](docs/screenshots/draft.jpg) | ![Drafting on-chain](docs/screenshots/drafting.jpg) |
| **VS** | **Result, with every step on the explorer** |
| ![VS screen](docs/screenshots/vs.jpg) | ![Result card](docs/screenshots/result.jpg) |

---

## How a match runs

```
 Solana devnet                         MagicBlock Ephemeral Rollup (devnet-us)
 ─────────────                         ───────────────────────────────────────
 create_match + delegate_match ──────► match account appears on the rollup
   (one tx, the server pays)           │
                                       ├─ request_cpu_team ─► MagicBlock VRF ─► cpu_team_callback
                                       │     (CPU draft: five of the persona's shortlist)
                                       ├─ kickoff: checks the 10 oracle accounts, starts a Hydra crank
                                       │
                                       ├─ tick · tick · tick …  every 20 rollup slots (~200 ms)
                                       │     reads 10 Pyth Lazer feeds from the pricing oracle
                                       │     pull = clamp((price / kickoff price − 1) / sigma, ±2.5)
                                       │     D = team A − team B · KO at |D| ≥ 5.5 after 15 s · 60 s full time
                                       │
 match account back on Solana ◄──────── settle: cancel the crank, commit + undelegate
 finalize: pay stakes from the vault,
   emit MatchFinal, close the account
```

The match account is zero-copy with a fixed layout ([`packages/shared/src/arena.ts`](packages/shared/src/arena.ts) decodes it without any Solana library), so the server and the browser read it the same way.

## The program: `tug-arena`

Devnet program id: [`B1rzno1EYpnfXQr3Hv1s7x5rjodVYmkB4RFZhKm9E8rg`](https://explorer.solana.com/address/B1rzno1EYpnfXQr3Hv1s7x5rjodVYmkB4RFZhKm9E8rg?cluster=devnet) · source: [`chain/programs/tug-arena/src/lib.rs`](chain/programs/tug-arena/src/lib.rs) · Anchor 1.0.2, `ephemeral-rollups-sdk` (anchor, crank, vrf)

| Where | Instruction | What it does |
| --- | --- | --- |
| Solana | `create_match` | Opens a match. CPU: team A in the clear. PvP: team A sealed as `sha256(id ‖ picks ‖ salt)`. Pre-funds the crank's rent. |
| Solana | `join_match` / `reveal_a` | PvP: the rival picks, then A's sealed picks are opened and checked against the commitment. |
| Solana | `deposit` | A player (or the house) puts their stake in a vault that never leaves Solana. |
| Solana | `delegate_match` | Hands the match to a rollup validator. Staked matches need both stakes in first. |
| Rollup | `request_cpu_team` → `cpu_team_callback` | MagicBlock VRF (high-priority, scoped identity) drafts the CPU's five with a partial Fisher–Yates over the shortlist. |
| Rollup | `kickoff` | Verifies the ten oracle accounts (PDAs of the feed ids), sets kick-off a few seconds out, creates the Hydra crank. |
| Rollup | `tick` | The referee step. Only the match's own crank may call it (`require_hydra_crank`). |
| Rollup | `operator_tick` | The same step sent by the server, a fallback if the crank ever stalls. It can't change anything the oracle doesn't say. |
| Rollup | `call_off` | Calls off a match that hasn't started (e.g. a VRF answer that never came). Live matches can't be. |
| Rollup | `settle` | Anyone: once over, cancels the crank and commits + undelegates the final state. |
| Solana | `finalize` | Anyone: pays out stakes (or refunds on draws and call-offs), emits `MatchFinal`, closes the account. |
| Solana | `refund_expired` | Safety valve: if a staked match is never finalized, anyone can refund both players after 30 minutes. |

Scoring is the original game's, in integer maths: a coin's pull is its move since kick-off divided by its usual one-minute move (sigma), clamped to ±2.5; a knockout needs |D| ≥ 5.5 after 15 seconds; |D| < 0.05 at full time is a draw.

## Coins and prices

The roster is every coin MagicBlock's pricing oracle serves — 125 Pyth Lazer feeds — minus stablecoins, feeds that have stopped, and four whose prices tick in steps too coarse to pull smoothly: **113 coins**, from BTC and ETH to BONK, WIF and FARTCOIN ([`packages/shared/src/coins.ts`](packages/shared/src/coins.ts)). Logos are bundled with the app.

Each coin's usual one-minute move (sigma) comes from the server's own recording of oracle prices ([`apps/server/src/oracle.ts`](apps/server/src/oracle.ts)): the standard deviation of its recorded one-minute returns, with a per-tier default until enough history exists. The same recording gives the draft screen its 1h/24h change and sparklines. Sigma is fixed on-chain when the match is created.

## Testing

- **Rust unit tests** (`cd chain && cargo test -p tug-arena`): the referee step (kick-off snapshot, missing prices, the grace period, D_KO, draws, frozen pulls, final state), pull maths, MVP rules, the VRF draft, oracle addresses.
- **Parity test**: matches recorded by the original server-refereed game are replayed through the on-chain referee; all reach the same winner and finish.
- **Devnet end to end** (`apps/server/scripts/e2e-arena.ts`): a full match on devnet + the rollup with every step checked — the VRF draft is re-derived in TypeScript, every pull is recomputed, and the Solana copy must equal the rollup's final state. Flags: `--stake` (payouts), `--pvp` (commit-reveal, including a fake reveal that must be refused), `--optick` (fallback ticks, a stranger's tick refused), `--ko`.
- **Through the game server** (`api-e2e.ts`, `api-stake.ts`): CPU, PvP and staked matches over the HTTP API and websocket, the way the web app plays them.

## Running it

```bash
pnpm install
cp .env.example .env   # ROLLUP=us, BASE_RPC, OPERATOR_KEYPAIR (a funded devnet keypair), ELEVENLABS_API_KEY (team-name voices)
pnpm --filter @tug/server exec tsx --env-file=../../.env src/main.ts      # API + websocket on :8798
VITE_API_URL=http://127.0.0.1:8798 pnpm --filter @tug/web exec vite      # the game
```

Building and deploying the program (devnet takes new deployments as SBPF v3):

```bash
cd chain && ./build.sh     # IDL (Anchor 1.0.2) + SBPF v3 binary (platform-tools v1.58)
cd ../apps/server && node scripts/deploy-program.mjs ../../chain/target/deploy/tug_arena.so <program-keypair> <authority>   # deploys, or upgrades in place
```

## Layout

| Path | What |
| --- | --- |
| `chain/programs/tug-arena` | The on-chain program, its unit tests and the parity test |
| `apps/server` | Creates matches on-chain, follows them on the rollup, records oracle prices, share cards, team-name voices |
| `apps/server/src/arena.ts` | Client for every instruction, both layers; `sweep()` drives any match to closed |
| `apps/web` | The game (React + a procedural SVG arena); `src/net/rollup.ts` reads the match off the rollup |
| `packages/shared` | Rules, types, the coin table and the match-account decoder |
| `commentary` | Rick and Val, the commentators (ElevenLabs voices, generated ahead of time) |

Built on the original [Tug of Tails](https://github.com/tsmboa0/tug-of-tails) (CoinGecko edition), which referees on a server; this edition puts the referee on-chain.
