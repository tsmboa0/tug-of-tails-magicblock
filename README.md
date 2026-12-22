# Tug of Tails 🦎🪢

**Pick five tokens. The market pulls the rope.**

**▶ Play it: [tug-of-tails.vercel.app](https://tug-of-tails.vercel.app)** (no wallet needed)

Tug of Tails is a 60-second tug-of-war game where every player is a gecko and every gecko is a live Solana token. You draft five tokens, a CPU rival or a friend drafts five, and then **live CoinGecko prices** decide who pulls harder.
- A gecko whose token ticks up heaves the rope. One whose token dips slips and panics.
- Whoever has the rope on their side at the whistle wins.
- Drag the other team over the edge first and it's a **KO**: losers go face-first into the mud.
- Play free, challenge a friend with a link, or stake devnet SOL in an **on-chain escrow**.
- Share a result on X and the link shows a card drawn for that match: the winner's name and their five geckos, rendered on the server by the same code as the arena.
- Works on phones too: matches are played sideways, and the game can turn the screen for you if rotation lock is on.

> Built for the CoinGecko × Superteam **Long Tail** hackathon (Consumer Apps track). The whole project was built during the hackathon window: the first commit is from 15 Dec 2026.

![Live match: five geckos per side, live CoinGecko prices pulling the rope](docs/screenshots/match.jpg)

| Draft your five | VS |
| --- | --- |
| ![Draft](docs/screenshots/draft.jpg) | ![VS screen](docs/screenshots/vs.jpg) |
| **Into the mud** | **Result + verifiable price log** |
| ![Finish: losers dragged into the mud](docs/screenshots/finish.jpg) | ![Result card](docs/screenshots/result.jpg) |

---

## How to play
1. **Pick five.** Choose five tokens from the live Solana roster. Each becomes a gecko wearing its token's colours (sampled from the coin logo) and its logo on its jersey.
2. **Prices pull.** For 60 seconds, CoinGecko's live price stream ticks every 5–8 s per token. Each tick makes that gecko heave or slip. The rope follows the difference in team pull.
3. **Into the mud.** The team with the rope on its side at the whistle wins. After the first 15 seconds, a lead of 5.5 pull drags the other team into the mud early.

**Why Bitcoin can beat a memecoin.** Every gecko is measured against its own *usual wiggle*: how much the token normally moves in a minute, taken from its 7-day CoinGecko price history.
- If BTC usually moves 0.09% a minute and moves +0.18%, that gecko pulls **+2**.
- A memecoin that usually moves 0.5% needs +1% to pull as hard.

So drafting is about direction, not just picking the wildest coins.

```
σ1m(token) = stdev(hourly log returns, 7d sparkline) / √60     (clamped 0.07%–0.8%)
pull(token) = (price / start price − 1) / σ1m                   (clamped ±2.5)
D = Σ pull(your five) − Σ pull(their five)        KO when |D| ≥ 5.5 after 15 s · draw when |D| < 0.05
```

These limits were tuned by simulating 2,500 random matches on live ticks: about 18% ended in a KO, and the rest went the full minute. The per-gecko cap is under half the KO threshold, so no single token can force a knockout.

---

## How CoinGecko API is used
CoinGecko data drives the whole game. Nothing is mocked.

| Endpoint | What it does in the game |
| --- | --- |
| **WebSocket `CGSimplePrice`** (`wss://stream.coingecko.com/v1`) | The live ticks that move the rope. The server holds one connection subscribed to the whole roster and fans ticks out to every live match. |
| `GET /coins/markets?category=solana-ecosystem` and `solana-meme-coins` (with `sparkline=true` and `price_change_percentage=1h,24h,7d`) | Builds the roster: stablecoins and wrapped duplicates are removed and tokens are ranked by volume. It also supplies the draft cards (price, 1h change, 7-day sparkline), the **σ handicap** for each gecko, and the tags (meme or blue chip) the CPU personas draft by. |
| `GET /simple/price` | Backup ticks every 15 s for any coin the stream hasn't updated in 20 s, and baselines when a token has no fresh tick. |
| Coin images (proxied and cached) | Each gecko's chest badge, plus the hue that colours its skin. |

The key never reaches the browser; every call goes through the server. The live price history also feeds the "Movers" tab and the *Momo* CPU persona, which chases 15-minute momentum. "Data by CoinGecko API" appears on every screen that shows data.

## How Solana is used
- **The roster is Solana tokens**: SOL, cbBTC, JUP, BONK, WIF, PENGU, TRUMP, PUMP, RAY and the rest of the ecosystem and memecoin categories.
- **Wallets**: Phantom, Solflare and Backpack via Wallet Standard, on devnet.
- **Escrow program**: [`programs/escrow`](programs/escrow/programs/tug_escrow/src/lib.rs), written in Anchor and deployed to devnet at
  **`4MNurqpQDUaqWzbP9tbz3DgbqBZKGD17GEM4hQBEDCcj`** ([explorer](https://explorer.solana.com/address/4MNurqpQDUaqWzbP9tbz3DgbqBZKGD17GEM4hQBEDCcj?cluster=devnet)).
  - `create_match`: the player stakes SOL into a **match PDA** (`["match", match_id]`), together with a salted sha256 commitment to their picks. The salt is published in the match log afterwards.
  - `join_match`: the rival (or the house, in staked-vs-CPU) matches the stake.
  - `settle(outcome, result_hash)`: only the referee can call this. The pot can **only** go to one of the two players, or back to both on a draw. The sha256 of the full match log is stored on-chain.
  - `refund_expired`: if the referee never settles, **anyone** can refund both players 15 minutes after the join.
  - `cancel`: the creator gets their stake back if nobody joined.
- **Built-in faucet**: the "Get devnet SOL" button sends 0.5 devnet SOL, so judges can try staking without hunting for a faucet.

### Trust model (plainly)
- **Hidden picks:** until both teams lock in, the server sends nobody any picks, and the on-chain commitment is salted so it can't be brute-forced.
- **Trusted:** the referee (our server) reports CoinGecko prices honestly.
- **Not trusted:** custody. Funds sit in a program-owned PDA and can only reach a player.
- **Verifiable:** every finished match is saved and publishes its canonical log (teams, σ values, baseline and final prices, every tick, formula version) at `/api/match/<id>/log`. The sha256 of that log is the `result_hash` passed to `settle`. Anyone can recompute both the winner and the hash.
- **Staked vs CPU:** the house wallet both joins and referees, so this mode is devnet-only and labelled as such. Player-vs-player matches have a neutral referee.

---

## Run it yourself

**Requirements:** Node 22+, pnpm 10, and a CoinGecko API key with WebSocket access (Analyst plan or above).

```bash
git clone <this repo> tug-of-tails && cd tug-of-tails
pnpm install
cp .env.example .env        # add COINGECKO_API_KEY (escrow settings are optional)
pnpm dev                    # web on http://127.0.0.1:5177, API + WebSocket on :8797
```

- **Free matches** (vs CPU and challenge links) need only the CoinGecko key.
- **Staked matches:**
  1. Point `ESCROW_PROGRAM_ID` at the deployed program, or deploy your own (below).
  2. Create a referee keypair with `solana-keygen new -o keys/referee.json` and fund it with devnet SOL.
  3. The server initializes the program config on first boot.

**Production:** run `pnpm build` and then `pnpm start`. One Node process serves the web app, the API and the WebSocket.

### Program
```bash
cd programs/escrow
# devnet accepts new deployments as SBPF v3; build with platform-tools ≥ v1.58
cargo-build-sbf --tools-version v1.58 --arch v3 --manifest-path programs/tug_escrow/Cargo.toml --sbf-out-dir target/deploy
# older CLIs can't parse v3 headers, so apps/server/scripts/deploy-program.mjs deploys via the loader protocol directly
node --env-file=../../.env ../../apps/server/scripts/deploy-program.mjs target/deploy/tug_escrow.so target/deploy/tug_escrow-keypair.json ~/.config/solana/id.json
```

`apps/server/scripts/e2e-stake.mjs` plays a full staked match as a throwaway devnet player (faucet → stake → house join → live match → on-chain settle).

---

## Architecture

```
CoinGecko WebSocket ──► PriceFeed (latest + 20-min history) ──► MatchEngine (server-authoritative)
CoinGecko REST ──► roster + σ handicaps + backup ticks                │  countdown → live 60 s → KO / whistle
                                                                     │  result hash = sha256(canonical log)
browser ◄── WebSocket: state · tick · event · result ◄───────────────┤
   │                                                                 └─► Escrow (devnet): house join, settle
   └─ Director → ArenaEngine (procedural SVG geckos, Verlet rope, particles, camera)
```

| Path | Contents |
| --- | --- |
| `apps/web` | Vite + React 19. `src/game` is the arena: a procedural gecko rig with two-bone IK, a face rig with 11 emotions, a Verlet rope, a step-and-skid feet system, particles, and a camera with slow-mo and letterbox. Every sound, including the adaptive soundtrack, is synthesised in WebAudio. |
| `apps/server` | Hono + ws. CoinGecko feed, match engine, CPU personas, escrow client and faucet. |
| `packages/shared` | Scoring math and types, shared by the server and the browser. |
| `programs/escrow` | Anchor program. |

**The geckos are 100% code.** Every character is drawn and animated procedurally, with no image assets:
- leaning against the pull, knees bracing, feet stepping back when gaining ground and skidding forward when losing it
- a tail that counterbalances
- faces that react to *their own token's* price

So a gecko on the winning team can still look terrified because its coin is dumping.

## Team
- Tug of Tails team: X handles in the submission.
