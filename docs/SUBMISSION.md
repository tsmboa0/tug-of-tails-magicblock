# Submission kit: Long Tail, Consumer Apps track

## Form answers

**Public GitHub repository:** https://github.com/tsmboa0/tug-of-tails

**Live link:** https://tug-of-tails.vercel.app

**Demo video (up to 3 min):** _add the YouTube/Loom/X link_

**Project name and one-line pitch**
Tug of Tails: tug of war where your five geckos are live Solana tokens, and real-time CoinGecko prices decide who drags whom into the mud.

**What role does CoinGecko API play in your project?**
CoinGecko data is the game engine.
- CoinGecko's live WebSocket price stream (`CGSimplePrice`) moves the rope: every tick makes that token's gecko heave or slip, and the server-authoritative match engine turns ticks into team pull.
- `/coins/markets`, filtered to the `solana-ecosystem` and `solana-meme-coins` categories, builds the draft roster, including Solana memecoins, blue chips and Ondo tokenized stocks. It also supplies the cards' price, 1h change and 7-day sparkline.
- The 7-day sparkline gives each gecko its "usual wiggle" (σ of hourly returns), which normalises pull so Bitcoin can beat a memecoin.
- `/simple/price` backs up the stream, and coin images colour each gecko and its chest badge.

**How does your project use Solana?**
- Every roster token is a Solana token.
- Players connect a Solana wallet (Phantom, Solflare or Backpack) and stake devnet SOL into our Anchor escrow program (`4MNurqpQDUaqWzbP9tbz3DgbqBZKGD17GEM4hQBEDCcj`), one PDA per match, with a hash commitment to their picks.
- The referee can only pay the pot to a player or refund both, and it writes the sha256 of the published price log on-chain at settlement.
- If the referee goes quiet, anyone can trigger refunds after 15 minutes.
- A built-in faucet gives judges devnet SOL.

**Team members' X handles:** _add_

**Feedback on building with CoinGecko API (optional)**
- The WebSocket stream made a real-time game possible: about one tick per coin every 5–8 s is exactly right for a 60-second match.
- Two things tripped us up. The 100-coin subscription cap is shared across connections on the same key, so overlapping reconnects briefly exceeded it. And a REST `/simple/price` value can differ slightly from the stream at the same moment, so we take baselines from the stream only.
- Category filters plus `sparkline=true` in a single `/coins/markets` call was a great way to get both a roster and a volatility estimate.

---

## Demo video

The demo (`video/out/tug-of-tails-demo.mp4`, 2:15, 1080p 60 fps) is built from real gameplay, not a screen recording:

- Every match shot is a **real match** played on the live server, replayed frame by frame from its saved CoinGecko price log (`/m/<id>?replay=1`), so the footage is smooth and exactly what happened. It's labelled on screen as a replay.
- The on-screen price tape shows each real CoinGecko tick at the moment it arrived.
- The staking, Solana Explorer, challenge link and share card shots are real screens from the live site and devnet.
- The source is a Remotion project in `video/`. The commentary script for ElevenLabs is `video/SCRIPT.md`; once the lines are in `video/vo/`, `npm run vo && npm run render` rebuilds the video with the voices.
