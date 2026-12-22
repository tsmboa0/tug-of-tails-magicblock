# MagicBlock Blitz submission pack

**Name:** Tug of Tails

**Logline:** A tug of war where your team is five live crypto prices, and the referee is the chain itself.

**Description**

Watching charts is crypto's biggest spectator sport: everyone has a coin they're sure will move next, and nothing to do with that hunch for the next sixty seconds. Tug of Tails turns it into a game. Pick five coins from 113 live feeds; each becomes a gecko, dog, cat or frog on your team. For one minute, every price tick makes its animal heave or slip, and the side that drags the other into the mud wins.

A game that moves five times a second can't be refereed on Solana's base layer, and refereeing it on a server means trusting the server. On MagicBlock it needs neither. Each match is an account delegated to an Ephemeral Rollup. A Hydra crank runs the referee on-chain about every 200 ms; every tick reads the ten coins straight from MagicBlock's real-time Pyth oracle and scores each pull. The CPU rival drafts its team with MagicBlock VRF. When the whistle goes, the final state is committed back to Solana, and staked matches pay out from a vault that never leaves Solana. The browser reads the match straight off the rollup, so the rope you watch is the program's own numbers.

Free to play with no wallet (the game pays devnet fees), challenge a friend with sealed commit-reveal picks, or stake devnet SOL against the house. Two voiced commentators call every match live, and every result gets an X share card and a replay.

**Categories:** Gaming · Consumer · Entertainment Finance

**Website:** _(the new Vercel deployment)_

**GitHub:** https://github.com/tsmboa0/tug-of-tails-magicblock

**MagicBlock features used**
- Ephemeral Rollups: delegate on Solana, all gameplay on the rollup, commit + undelegate at full time (`MagicIntentBundleBuilder`)
- Hydra cranks: the referee step, ~5 ticks a second, callable only by the match's own crank (`require_hydra_crank`)
- Real-time Pricing Oracle: ten Pyth Lazer feeds read on-chain every tick (`PriceUpdateV2` accounts on the rollup)
- VRF: the CPU draft, high-priority scoped requests on the rollup queue; the randomness is stored on the match and the draft can be re-derived by anyone

**Program (devnet):** `B1rzno1EYpnfXQr3Hv1s7x5rjodVYmkB4RFZhKm9E8rg`
https://explorer.solana.com/address/B1rzno1EYpnfXQr3Hv1s7x5rjodVYmkB4RFZhKm9E8rg?cluster=devnet

**Operator / house wallet (devnet):** `3g3wntxgVW9mTPGCq9Y9Kf6QB5xfDk4Bc7SG8xmbmSsC`

**Integration proof: one match that ended in a knockout (D 5.547 at 40.8 s)**
- Created + delegated on Solana: https://explorer.solana.com/tx/2XT5x6X4n631hWF2uUTHuK8nrVjsrmkAjKqiMGqvGkzsUnEshq1qKenVfc1KnrTyztXeepZpAqeMgjBgSqyodPDx?cluster=devnet
- VRF draft on the rollup: https://explorer.solana.com/tx/5qCVzPSmPCfAWVb4aAShs2YcoiYxDDNvbqHShcsgdekJ9oEZqabM1fsahzp3B2XRVCxCTXfqCQknVGRobmkfpPs4?cluster=custom&customUrl=https%3A%2F%2Fdevnet-us.magicblock.app
- Kick-off (crank created): https://explorer.solana.com/tx/5t5A5v2xs3KGVxxeYTss5VD4Lkgbj2YBpFtnUNndMLPYmp7nk3Y8PSSKWJQyuD8PTPZGGDrAGvGumSgssE8cf4gE?cluster=custom&customUrl=https%3A%2F%2Fdevnet-us.magicblock.app
- Settle (commit + undelegate): https://explorer.solana.com/tx/4nDUQcLsLNj6zH981q2pfaHyGB12EGf3o3HqeHASozhTa9G6xz5MPkaLauePsD7VedNoeSRziD4PNTYcwE2qsXr8?cluster=custom&customUrl=https%3A%2F%2Fdevnet-us.magicblock.app
- Final result on Solana: https://explorer.solana.com/tx/5bbQzC33zsDn1XjY1GeAMwE3uKfwhE7ywmmwdSGfq97qp27r9sjLnEx7Z93a2oatGMiAn3T32yPZcSaAkTdYsyXb?cluster=devnet

Every finished match's result card links its own transactions the same way.

**Pitch & demo:** _(to record: a 60–90 s screen capture of one match, drafting → VS → live rope with the "Live from the MagicBlock rollup · tick N" badge → result → the explorer links)_
