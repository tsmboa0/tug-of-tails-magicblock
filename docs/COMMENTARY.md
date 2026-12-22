# Live commentary: Rick & Val

Design spec · updated 2026-12-21 · **Status: gate 1 approved; day 1 built (the engine, the line bank and the paper test); the gate 3 voice test is voiced. Waiting on gate 2 (the transcripts) and gate 3 (the listening page).**

1. [Summary](#1-summary)
2. [Goals and the quality bar](#2-goals-and-the-quality-bar)
3. [Rick and Val](#3-rick-and-val)
4. [A match, start to finish](#4-a-match-start-to-finish)
5. [What they talk about](#5-what-they-talk-about)
6. [Sounding like a conversation](#6-sounding-like-a-conversation)
7. [How lines are picked](#7-how-lines-are-picked)
8. [Coin and team names](#8-coin-and-team-names)
9. [Voices and audio](#9-voices-and-audio)
10. [Engineering](#10-engineering)
11. [Review gates](#11-review-gates)
12. [Size, cost and schedule](#12-size-cost-and-schedule)
13. [Risks](#13-risks)
14. [Getting started](#14-getting-started)
15. [Sample lines](#15-sample-lines)

## 1. Summary

Two commentators call every match live, as a conversation:
- **Rick** calls the moments (play-by-play).
- **Val** explains them (analysis).

They talk to each other, react to each other, remember what happened earlier in the match, and get louder as the stakes rise. It's FIFA's commentary booth, rebuilt for a 60-second tug of war.

How it works:
- **A written line bank** of about 750 short clips: single calls, 2–3 turn exchanges and reactions. They are voiced once with ElevenLabs, using the trailer's Rick and Val voices.
- **A booth director** in the browser reads the live match (every coin's pull, the rope and the clock). It decides what to say and when, using priorities, interruptions, memory and pacing.
- **Frontend only.** The game server doesn't change, and replays and spectators get commentary too.

Decided on 2026-12-20:

| Question | Decision |
|---|---|
| Point of view | Neutral broadcast: both teams by name, nobody is "you" |
| Characters | Rick and Val as described in section 3 |
| How much talk | About half of the live minute |
| Voices | Generated through the ElevenLabs API |
| Captions | None. The existing text commentary shows only when commentary is off |
| Release | As soon as it passes the phone test (gate 6), without waiting for the hackathon results |

## 2. Goals and the quality bar

The commentary must:
1. **Sound like a booth:** two people talking to each other about *this* match, not a soundboard.
2. **Be right:** never say anything the screen contradicts.
3. **Be on time:** react within a beat of the moment, or not at all.
4. **Stay fresh:** a regular player shouldn't hear the same exchange again for several matches.

Not in v1:
- lines written by AI during the match
- captions
- commentary while players pick their coins
- other languages

**Acceptance criteria.** The simulator measures these over the 35 real matches saved on the server, then we check them on phones.

| Measure | Target |
|---|---|
| Talk time during the live minute | 45–55% |
| Moment to voice | Under 150 ms (all clips are loaded before kickoff) |
| Late lines | None. A call more than 1.5 s late (2 s for major moments) is dropped |
| Longest silence during play | 5 s |
| Every match includes | An intro, a kickoff call, at least one analysis from Val, at least one exchange, the finish call and a verdict |
| Repeats | No clip twice in a match; no exchange again within a player's last 5 matches |
| Accuracy | No line that contradicts the match (checked in transcripts) |
| Audio | Every clip passes the automatic checks; loudness within ±1 LU |
| Phones | No glitches on iPhone Safari or Android Chrome; memory flat after 10 matches |

## 3. Rick and Val

### Rick: play-by-play
- **Owns the moments:** the kickoff, heaves, slips, lead changes, the edge of the mud, the clock and the finish.
- **Delivery:** quick and warm, with a big range. Conversational at 0:10, flat-out shouting at 0:58.
- **Style:** short sentences, names first ("BONK! What a heave!"). He uses the verbs of the sport: heave, pull, dig in, slip, slide, hold on, drag, mud.
- **Catchphrases,** at most once each per match: "What a heave!", "Dig those toes in!", "Into the mud!"
- **Never** explains the maths or talks about prices outside the match.

### Val: analyst
- **Owns the why:** what the picks mean, whether the opponent's plan is working, the scoring rule in plain words, and which coin to watch.
- **Delivery:** calm but quick and engaged, with a smile in the voice. Val keeps Rick's pace and never sounds slow, flat or bored; calm doesn't mean sluggish. He is rarely excited, so it lands when it happens. (Your note at the first listen.)
- **Style:** one idea per line, often with a twist at the end, written for the ear: joining words ("It's chaos versus a spreadsheet."), a nod to Rick, and now and then a chuckle (about one line in four at most). Short snaps like "Ouch." stay short. Val gives credit and admits being wrong.
- **Signature idea:** "It's not the size of the move, it's the surprise." This is the game's scoring rule (a coin's move measured against its own usual move), explained without ever saying "volatility".
- **Never** talks over Rick, uses jargon, or predicts prices beyond the match.

### Together
- **An old double act:** Rick hypes and Val deflates. They use each other's names, laugh at each other, sometimes disagree, and finish each other's thoughts at big moments.
- **Running jokes,** at most one per match:
  - Rick's soft spot for BONK
  - Val's distrust of memecoins, which keeps being proven wrong
  - cold-blooded gecko puns

### Broadcast rules
- **Neutral.** Teams are called by name: the player's team by its gecko name, the computer by its persona, PvP rivals by their names.
- **Typed names can't be voiced.** Those teams become "the challengers" (the player's side against the computer, side B in PvP) and "the home side" (side A in PvP).
- **Family-friendly.** The talk is about the tug, never investment advice: no "buy", "sell" or "this will go up".
- **Respectful to every listed project.** Jokes are about geckos, mud and Rick, never a project or its community.
- **Political tokens** (TRUMP, MELANIA, WLFI) are named only in neutral calls, with no jokes or opinions.
- **No numbers that could be wrong.** The labels on screen show exact percentages, so Rick and Val talk in sizes: "a nudge", "a big heave", "a monster pull". The only numbers they use are fixed ones: "halfway" and "ten seconds".

## 4. A match, start to finish

| Phase | Time | Commentary |
|---|---|---|
| VS screen and countdown | 5.6 s | An intro exchange of 2–3 turns, about 5.5 s at most. If it runs over, the kickoff call is skipped |
| Kickoff | The whistle | Rick's kickoff call |
| Opening | 0–15 s | First moves and Val's tip. No KO is possible yet (the game allows KOs after 15 s) |
| Middle | 15–45 s | Lead changes, momentum, the edge of the mud, Val's analysis in quiet spells, "halfway" |
| Closing | 45–60 s | "Ten seconds", rising energy, KO threats. Val's analysis stops at 50 s |
| Finish | KO or 60 s | Rick's call, immediately |
| Celebration | 6.5 s (`CELEBRATE_MS`) | Val's verdict (the story of the match and its MVP coin); Rick signs off if there's room |
| Results card | — | Silence |

Special cases:
- **PvP:** "We have a challenger!" when the rival joins, then the normal intro.
- **SOL staked:** the intro mentions the stake ("Devnet SOL. But the bragging rights are very real.").
- **Rematches, streaks and first matches:** the intro acknowledges them. A player's first match gets Val's explanation of the rule early on.
- **Replays and spectators:** the same commentary system. Joining a match already in progress skips the intro.

### Example

Sticky Fingers (BONK, WIF, PENGU, MOODENG, PUMP) against the computer's Steady Stella (SOL, cbBTC, LINK, AAVE, JUP):

| Time | Who | Line | What's happening |
|---|---|---|---|
| VS | RICK | Welcome to the mud pit! Sticky Fingers take on Steady Stella. | Intro with team names |
| VS | VAL | Five memecoins against five blue chips. Chaos versus a spreadsheet. | Matchup analysis from the picks |
| VS | RICK | *(laughs)* My kind of tug. | A reaction, in the same take |
| 0:01 | RICK | And we're under way! | Kickoff |
| 0:06 | VAL | Keep an eye on WIF. It's been jumpy all day. | A tip, from the coin's recorded 1h and 24h change |
| 0:09 | RICK | BONK! First big heave of the match! | First move |
| 0:15 | VAL | Here's what people miss, Rick: one percent on SOL counts for more than one percent on BONK. It's not the size of the move— | Analysis in a quiet spell |
| 0:19 | RICK | Sorry, Val! SOL! Monster pull from Stella! | A major moment cuts in |
| 0:22 | VAL | …which is exactly what I was saying. | Val picks the thread back up |
| 0:30 | RICK | Halfway, and it's Stella in front. | The clock and the state of play |
| 0:37 | RICK | Sticky Fingers are sliding… sliding… one step from the mud! | The edge of the mud |
| 0:40 | VAL | They need a memecoin to wake up. Any memecoin. | A tense follow-up |
| 0:43 | RICK | WIF! There it is! You called it, Val! | The tip pays off and rescues them |
| 0:45 | VAL | *(laughs)* Jumpy. I said jumpy. | Val reacts to Rick |
| 0:50 | RICK | Ten seconds! Dig those toes in! | The clock |
| 0:57 | RICK | Lead change, in the final seconds! | A late lead change at top energy |
| 1:00 | RICK | Full time! Sticky Fingers win it! | The finish |
| +2 s | VAL | From one step off the mud to the win. WIF, take a bow. | Verdict: a callback and the MVP |

## 5. What they talk about

### Moments
The browser detects moments from each price tick. The server already sends every coin's pull, the rope position and the clock. Thresholds start from the ones the current text commentary uses, then get tuned in the simulator.

| Moment | Trigger | Who | Priority |
|---|---|---|---|
| Intro | The match is ready, before kickoff | Rick and Val | P1 |
| Kickoff | The whistle | Rick | P1 |
| First move | The match's first heave or slip | Rick | P2 |
| Heave | A coin's pull jumps by 0.45 or more (big from 0.9, monster from 1.6) | Rick, sometimes Val | P2 |
| Slip | A coin's pull falls by 0.45 or more | Rick | P2 |
| Hot coin | A coin's third big move | Rick and Val | P2 |
| Lead change | The rope crosses the middle | Rick; Val keeps count | P1 late, P2 early |
| Dominance | One side 0.45 or more ahead for 8 s | Val | P3 |
| Edge of the mud | The rope at 0.72 or more towards one side | Rick and Val | P1 |
| Escape | Back under 0.5 after the edge | Rick | P1 |
| Comeback | A side that was at the edge (or well behind) takes the lead | Rick, with Val calling back | P1 |
| KO threat | After 15 s, a score gap of 4.5 or more (KO is at 5.5) | Rick | P1 |
| Quiet spell | No move of 0.25 or more for 7 s | Val, or an exchange | P3 |
| Halfway | 30 s left | Rick | P2 |
| Ten seconds | 10 s left | Rick, and Val if it's close | P1 |
| Final scramble | The last 5 s, and it's close | Rick | P1 |
| KO | The server's KO | Rick, then Val | P0 |
| Full time | The server's end: narrow, clear or dominant, or a last-second lead change | Rick, then Val | P0 |
| Draw | The server's end with no winner | Rick, then Val | P0 |
| Verdict | The celebration | Val, and Rick's sign-off | P0 |

### Val's topics for quiet spells
Each topic has conditions, so Val only says what is true at that moment:
- **The rule:** in a player's first match, or right after a blue chip out-pulls a memecoin.
- **The matchup:** memecoins against blue chips, or big caps against small caps. Market caps are already in the match data.
- **The opponent's plan:** for computer opponents, whether their strategy is working right now:
  - Degen Dex's memecoins
  - Steady Stella's blue chips
  - Momo's trend-chasing
  - Contra Cleo's dip-buying
  - Rando Rex's tail-picking
- **Price facts:** a coin that was up or down a lot over 24 hours, a quiet coin, or the biggest and smallest coins on the field.
- **Tips:** early on, the coin with the biggest recent swings. The tip pays off or flops later in the match.
- **Who's carrying:** the coin pulling hardest for the leading team.
- **Banter,** rarely: geckos, mud, Rick and BONK.

### Memory
- **Within a match:**
  - lead changes
  - each coin's big moves
  - edge-of-the-mud moments and escapes
  - Val's tip
  - who has led for longest
- **Across matches,** stored on the player's device:
  - matches played
  - the last result against this opponent
  - streaks, rematches and first matches
  - recently used clips

## 6. Sounding like a conversation

Five kinds of clip:
1. **Calls:** one line, mostly from Rick, reacting to a moment.
2. **Exchanges:** 2–3 turns written together and voiced in one take, so the timing, laughs and overlaps are real.
3. **Follow-ups:** a reply that fits any call of its kind, such as Val after a big heave. Each is voiced straight after a sample call in the same take, then trimmed, so it sounds like a reply.
4. **Reactions:** tiny clips such as "Oof", a laugh or "Wow". They overlap the end of the other speaker's line by about 0.15 s, the way people in a booth do.
5. **Interrupters and pick-ups:** "Sorry, Val!" or "Hold that thought—", then "As I was saying…" or "Which is exactly my point."

Rules:
- **Hand-offs.** A line that hands over to the other speaker ("Val?") is only used if the reply can follow within 0.6 s.
- **Interruptions.** A P0 or P1 moment during Val's analysis cuts it off with a quick fade, at a breath when possible. Rick's interrupter and the call play. If Val was cut before the last sentence, a pick-up can follow at least 1.2 s later, as long as nothing else is waiting.
- **Callbacks.** A line like "Remember when they were one step from the mud?" only plays if that moment really happened in this match.
- **Energy.** Every clip has an energy level from 1 to 3. The director asks for the level that fits the time and the stakes: early and small is 1, late or near the mud is 3.

## 7. How lines are picked

```
price ticks + match events → moment detector → story state → rule matching → booth director → voice player
```

- **Rule matching.** Every clip lists its moment and its conditions. For example: this team leads, more than 45 s have been played, there have been at least three lead changes, and the opponent is Steady Stella.
  - The most specific clip that fits wins.
  - Ties are broken by a weighted random pick that favours clips the player hasn't heard lately.
  - A clip can invite a follow-up from the other speaker.
  - Valve used the same approach to make the characters in Left 4 Dead react to each other.
- **The booth director:**
  - **One voice at a time.** The queue is ordered P0 (the finish), then P1 (major moments), P2 (calls) and P3 (analysis).
  - **Lines expire:** P2 after 1.5 s, P1 after 2 s, P3 after 4 s.
  - **Cutting in:** P0 can cut off anything and P1 can cut off P3; P2 waits its turn.
  - **Talk meter:** it aims for half the live minute. Above 60%, small coin moves go uncalled and Val replies less often.
  - **Silence watchdog:** after 3.7 s of quiet (2.6 s in the last 15 s), the director starts the best line that fits, so silence never reaches 5 s.
  - **Action over analysis:** a lead change or a big pull cuts into Val's analysis. Rick waits for Val's sentence to end if it is nearly done; otherwise he cuts in with an apology ("Hold that thought!") and Val picks the thread back up later ("As I was saying."). Rick never talks over his own question to Val.
  - **Room for the clock:** a quiet-spell line only starts if it will finish before "halfway", "ten seconds" or the whistle.
  - **Breathing room:** about 1.2 s of crowd noise after a big call before the next line that isn't urgent.
  - **The end:** analysis stops at 50 s, and after the finish only finish clips play.
- **Freshness.** The player's device remembers recently used clips. Exchanges are avoided for 5 matches and calls for 2.
- **Seeded randomness** for each match, so the simulator's results can be reproduced.

Bank entries look like this (TypeScript data, so it's type-checked):

```ts
{
  id: "lead.late",
  moment: "leadChange",
  when: { phase: "closing" },
  energy: 3,
  priority: "P1",
  turns: [{ who: "rick", text: "[shouting] LEAD CHANGE! {team} in front, with seconds to go!" }],
  invites: "lead.count", // Val may follow with a reply that counts the lead changes
}
```

A `{team}` slot is filled in when the voices are generated, making one complete clip for each team name. Coin names work differently (section 8).

## 8. Coin and team names

- **Coins.** Each coin's name is its own short clip, voiced three ways: Rick excited ("BONK!"), Rick dismayed ("Bonk…") and Val calm ("Bonk."). It opens the line, with a natural beat before the rest: "BONK! What a heave!", "Pengu. Take a bow." EA voices its 20,000 player names the same way, in tones for each situation.
  - Why not full sentences per coin: with 71 coins that would cost about 30k characters on its own. Name clips cost under 2k, which fits your credits, and since the name ends on its own beat the join isn't audible.
- **New coins.** When a coin joins the roster (`packages/shared/src/coins.ts`), add its spoken form to the pronunciation sheet and run `pnpm commentary:generate`: only the new name takes are voiced (everything else comes from the cache). Until then, the game simply skips lines that need that coin's name.
- **Coin types.** Each coin's type (memecoin, blue chip, DeFi, AI and so on) comes from the coin table. It's saved beside the pronunciation sheet and is what lets Val say "five memecoins against five blue chips".
- **Teams.** The 8 built-in names and 5 computer personas are voiced inside whole lines, for:
  - lead changes, the edge of the mud and escapes
  - KOs and full-time wins
  - verdicts and intros
- **Every other team name (added 2026-12-21).** Players set their team name once in *Your team* (the gear button); a new player is "Team N", a number nobody else has (`POST /api/profile`). Rick says these names as a call, the way he calls coins: his shout ("Team 12!", "Mud Wizards!") or his build-up ("Team 12…"), then the line's own words, voiced once on their own ("In front!", "Into the mud!", "Against…"). `teamParts()` in `names.ts` splits each team line that way.
  - "Team 1" to "Team 200" are voiced ahead of time with the rest (`TEAM_NUMBERS`).
  - A typed name is voiced by the game server the first time it's set (`apps/server/src/voice.ts`, ElevenLabs key `ELEVENLABS_API_KEY` in the server's `.env`): two short takes, about 15–35 credits a name, kept for good in `data/voices/`. At kickoff the game asks `/api/voice` for the names; one still being voiced gets a few moments.
  - Safeguards: a word filter (`teamNameProblem()`, shared by the settings, the server and match creation), 120 new names a day and 6 per address, and voicing stops below 2,000 characters left on the plan. A name that can't be voiced is "the challengers" / "the home side", as before.
- **Pronunciation sheet** (`apps/web/src/commentary/names.json`), which you check at the voice test. Symbols that read as words are said as written; the rest use the coin's name. Starting points:

| Symbol | Said as | Note |
|---|---|---|
| SOL | "Sol" | |
| BONK | "Bonk" | |
| WIF | "Wiff" | As in the trailer |
| JUP | "Jup" | Rhymes with "cup" |
| PENGU | "Pengu" | |
| ZEREBRO | "Zeh-REH-bro" | As in the trailer |
| MOODENG | "Moo Deng" | |
| JTO | "Jito" | |
| PYTH | "Pith" | |
| LINK | "Chainlink" | |
| RAY | "Raydium" | |
| CBBTC | "Coinbase Bitcoin" | To confirm |
| AAPLX | "Apple stock" | To confirm |

## 9. Voices and audio

### Generation (`pnpm commentary:generate`)
Settled at the voice test on 2026-12-21:
- **Voices:** the trailer's Rick and Val on **Eleven v4**, with fixed settings saved in the repo (`commentary/voice/delivery.ts`).
- **Delivery:**
  - Rick's calls carry `[excited]`, or their own cue such as `[shouting]` or `[tense]`.
  - Rick's chat in quiet spells carries none.
  - **Val carries no cue at all**: his lines set the delivery (the voice test's version F). A blanket `[deadpan]` made v4's Val flat and slow, because v4 follows cues far more literally than v3. A different emotion on every line made him sound like Rick.

Everything goes through ElevenLabs' Text to Dialogue, so every clip comes from the same model in the same way:
- **Exchanges** (a unit with both voices) are one take, cut where the speaker changes or where a coin's name goes in.
- **Replies** (Val after a heave, a verdict, Rick's sign-off, a pick-up) are voiced straight after a sample of what they answer, then cut out, so they sound like replies. The pause before each reply is kept, and the game uses it.
- **Calls** are their own take. A speaker's back-to-back lines ("Lead change!" then "{team} in front!") become one clip in one breath, voiced once per team name.
- **Coin names** are voiced in runs of 24 per tone and split at the pauses between them.
- **Caching:** every take is stored by its exact request in `commentary/cache/`, so changing one line regenerates only that take.

### Automatic checks on every clip
- **Words:** local speech-to-text (faster-whisper, as for the trailer) must match the script letter by letter at 85% or better, so "meme coins" passes for "memecoins" and a scripted laugh doesn't count against the line. A coin name is flagged below 60%, since Whisper spells unusual names its own way.
- **Timing:** the length is between 0.4 and 2.4 times what the line should take, with no silence over 0.9 s inside.
- **Retakes:** a failing clip's take is voiced again with a new seed, up to twice, and the best version is kept. Whatever still fails is listed in `commentary/out/generate-report.md`.

### Mastering
- Each take is mastered as a whole, so every clip in it shares one gain:
  - cut everything below 70 Hz;
  - gentle compression and de-essing;
  - match loudness to −18 LUFS, with peaks no higher than −2 dB.
- Each clip is trimmed to its first and last sound, keeping a breath, with a 5 ms fade in and a 20 ms fade out.
- Saved as AAC (.m4a), mono, 64 kbps: about 10 KB per clip.

### In the game
- **Hosting:**
  - Clips live in `apps/web/public/commentary/` with `manifest.json`, which gives each clip's length and, for a clip voiced after something, the pause before it.
  - `vercel.json` keeps `/commentary/` out of the app's catch-all rewrite. Without that, Vercel would serve the app's page instead of the audio.
  - Clips are cached for a year; their URLs carry the generation's date.
- **Loading:**
  - The lines every match can use download while the player drafts.
  - The match's own team and coin clips follow at kickoff, most urgent first.
  - Clips are decoded just before they play, and only 40 decoded clips are kept, so phones don't run out of memory.
- **Mix:** the voices have their own channel. The music drops 8 dB and the crowd 6 dB while anyone talks: down in 80 ms, back up over half a second.
- **Settings:** a mic button sits beside the sound button, on by default and remembered on the device. With the sound off or the mic off, the written commentary comes back.
- **Robustness:**
  - Nothing plays late after a hidden tab.
  - A line whose clip hasn't arrived is skipped; the match never waits.
  - The results card ends the broadcast.

## 10. Engineering

- **`apps/web/src/commentary/`** (the engine, shared by the game and the tools):
  - `bank.ts`: every line and when it may play
  - `names.json` and `names.ts`: the pronunciation sheet, name filling and clip ids
  - `story.ts`: turns ticks into moments and keeps the story of the match
  - `select.ts`: conditions and the line picker
  - `booth.ts`: timing, priorities and interruptions
  - `commentator.ts`: the director that ties them together
  - `player.ts`: plays the clips on the audio clock, cuts them off and dips the music and crowd
  - `live.ts`: the booth in the game: the director, the player, the memory kept on the device, and the mic setting
- **`commentary/`** (tools):
  - `sim.ts` (`pnpm commentary:sim`): the paper test. Once the voices exist, it uses their real lengths and pauses.
  - `budget.ts` (`pnpm commentary:budget`): clip and character counts
  - coin names: each roster coin's spoken form (`say`, `tts`) lives in `packages/shared/src/coins.ts` and in the commentary sheet `apps/web/src/commentary/names.json`
  - `voice-test.ts` (`pnpm commentary:voicetest`): the gate 3 voice test and its listening page
  - `generate.ts` (`pnpm commentary:generate`): voices, checks and masters the whole bank and writes the game's files
  - `voice/`: shared by the voice test and the generation:
    - `eleven.ts`: the ElevenLabs client; every take is cached in `commentary/cache/` (git-ignored), so nothing is paid for twice
    - `delivery.ts`: what is sent for each line: the default cues and the name spellings
    - `takes.ts`: cutting takes into clips at the real pauses
    - `check.ts` and `stt.py`: the speech-to-text check (faster-whisper)
    - `pcm.ts`: trimming, joining and mastering (ffmpeg)
- **Changes to existing code:**
  - `screens/Match.tsx` feeds the booth on the commentary clock: server time minus kickoff. It hides the written commentary while Rick and Val are talking. `game/director.ts` is unchanged, and its lines are the fallback.
  - `game/audio.ts` and `game/music.ts` have a hook for dipping their volume.
  - `components/MicButton.tsx` sits beside the sound button.
  - `App.tsx` starts downloading the everyday lines when the player opens the draft.
  - `apps/web/vercel.json` serves `/commentary/` as files, cached for a year.
- **Tools:**
  - `pnpm commentary:sim`: runs every saved match and prints the transcripts and the acceptance metrics.
  - A replay (`/m/<id>?replay=1`) plays any saved match with the live commentary.
- **No server changes, by design.** This isn't about avoiding the server:
  - **The data is already there.** The browser already receives every tick, so the server would know nothing more.
  - **It's instant.** Deciding in the browser means a call starts the moment the tick lands, with no extra network hop.
  - **Per-player memory lives on the device anyway:** first match, streaks, recently heard lines.
  - **Easy to adjust.** Every tweak ships through Vercel, with previews and instant rollback, and the game server never restarts mid-match.
  - **The one thing a server would add** is both PvP players hearing identical lines. That doesn't matter: each player hears their own broadcast, like two people watching the same match on different channels.
  - **Later**, the server could voice newly listed coins automatically, keeping the ElevenLabs key there.

## 11. Review gates

| Gate | You get | You decide |
|---|---|---|
| 1. This document | The characters, the rules and the sample lines (section 15) | The tone, and anything to change |
| 2. Paper test | Transcripts of the 35 real saved matches, before any audio exists | What they say and when |
| 3. Voice test | 10 exchanges voiced two ways (one take, and separate lines), plus the pronunciation sheet | Which method to use; how the names sound |
| 4. Full generation | The check report and the flagged takes | Nothing required: I listen to every flagged take, and you can spot-check |
| 5. Listening test | 5 real matches rendered as videos with the trailer's capture tool | Final tuning |
| 6. Phone test | A preview link from a separate branch | Ship |

## 12. Size, cost and schedule

Counted from the bank as it stands (`pnpm commentary:budget`). A speaker's back-to-back lines are one clip ("Lead change! Sticky Fingers in front!"), voiced once per team name, which is why there are more team-name clips than before.

| Group | Clips | Characters |
|---|---|---|
| Lines with a team name (15 names) | 459 | 18,361 |
| Other lines (calls, replies, analysis, exchanges) | 245 | 7,543 |
| Coin names (71 coins × 3 tones) | 213 | 1,752 |
| **Total** | **917** | **27,656** |

- **ElevenLabs:**
  - The full generation sent 35,818 characters: the clips above, plus delivery cues and the samples the replies answer. It was billed 14,327 credits.
  - ElevenLabs has billed about 40% of the characters sent on every run.
  - After the voice test and the full generation, the account stands at 18,710 of 40,000 used.
  - Every run checks the balance first, budgeting 60% of what it will send.
- **Re-runs are cheap:**
  - Voiced takes are cached in `commentary/cache/`; mastered takes and what Whisper heard are cached in `commentary/out/generate/`.
  - Changing a line re-voices, re-masters and re-checks only that take.
- **Audio size:** about 20 MB in total, kept in the repo so Vercel can serve it. Unlike the videos, the game needs these files (to confirm). A player downloads 1–2 MB per match the first time.
- **Schedule:** about 3 days of my work, plus your reviews.
  - **Day 1:** the line bank, the director and the simulator, ending with the gate 2 transcripts. This uses no ElevenLabs credits.
  - **Day 2:** the voice test (gate 3), then full generation, checks and mastering, then playback in the game.
  - **Day 3:** tuning, the gate 5 videos and the gate 6 phone test, then ship.

## 13. Risks

| Risk | What we do about it |
|---|---|
| Repetition after many matches | A large bank, freshness memory, and exchanges held back for 5 matches |
| Saying something wrong | Strict conditions, no numbers, and transcripts of real matches reviewed before any audio |
| Voices drifting between takes | One model with fixed settings, the whole bank generated in one batch, and automatic checks |
| Mispronounced coins | The pronunciation sheet is reviewed at gate 3 |
| Running out of credits | Cached takes, credits checked first, and an optional cap on the key |
| Phones (memory, autoplay rules) | Each clip is decoded just before it plays; audio starts after the player's tap |
| The live site during judging | Frontend only, and it ships only after the phone test |
| Repo size | Only changed clips are regenerated; about 20 MB in total |

## 14. Getting started

Done on 2026-12-21:
- **Gate 1:** approved with two changes: the longest silence is 5 s, and there are no captions.
- **Key:** the ElevenLabs key is in `.env.elevenlabs`, on the Starter plan: 40,000 characters a month, renewing on 2027-01-21. (The free plan couldn't use Voice Library voices through the API.) Every run checks the balance first and stops if it would run out.
- **Voices:** found in the Voice Library:
  - Rick is "Ninja - Engaging Sports Commentator" (`DcLiO3XaUWTu3gyon6hW`)
  - Val is "Christian - Calm Conversational Agent" (`IDnQ7bZayM4vuzVVjGRe`)
- **Day 1:** the engine, the bank and the paper test are built. The transcripts are in `commentary/out/transcripts.md` (regenerate them with `pnpm commentary:sim`).
- **Gate 3 voice test:** voiced. The listening page is `commentary/out/voice-test/index.html` (rebuild it with `pnpm commentary:voicetest`; every take is cached, so a rebuild is free). It has:
  - the 10 exchanges three ways: A is v4 in one take, B is v4 line by line, C is v3 in one take;
  - every coin name in three tones, plus the as-written form wherever a name has a special spelling;
  - the 15 team names;
  - four of the trailer's own lines for reference.
  - **Splitting takes:** ElevenLabs' character timings drift by up to 3 s on long takes, so name takes are split at their pauses and exchanges in the middle of the real pause between speakers. When Rick runs two of his lines together without a pause, a one-take exchange keeps them as one clip.
  - **First listen (2026-12-21):** v4 in one take (A) won. Val sounded too slow, deep and flat next to Rick. A second take of Val is now on the page:
    - D gives each line its own cue and lines written for the ear;
    - E is the same, 8% quicker.
    
    Once you pick, all of Val's lines get the same treatment.
  - **Third take (2026-12-21):** you found D too emotional, close to Rick. F and G used D's words with full stops and two chuckles. F (no cue at all) was chosen, and every Val line in the bank was rewritten that way: 165 lines, no exclamation marks, and a chuckle on 7.
  - **Coin names:** PYTH, JUP, Kamino, io.net, Solayer and Meteora are said as written ("Pith!" was heard as "Piss"). AAVE is respelled "Ah-vay".
- **Day 2 (2026-12-21):**
  - **Full generation:** 917 clips from 692 takes; see section 9 for how they're made and checked.
    - The first run hung inside ffmpeg: a pipe that was never closed when the call ran inside a download's callback.
    - The second run lost a connection during retakes.
    - Both are fixed: ffmpeg only reads and writes files, dropped connections are retried, and every stage's work is cached.
  - **In the game:** the voice player, the ducking, the mic button and the match-screen wiring are built.
    - Tested in Chrome on a replay: the clips download in the background, voices play on cue, the written commentary hides, and there are no errors.
  - **Checks after two rounds of retakes:** 25 of 917 clips stay flagged, and every one is a false alarm or an accepted pronunciation.
    - Most are Whisper writing "Thirty seconds" as "30" or hearing "pulls" as "pools".
    - The rest are "Degen" said "Dee-jen", "Wiff", and "Ah-vay".
  - **Pacing, retuned on the real clip lengths** (the paper test, 36 matches):
    - Talk time is 55%; an 18-second knockout reaches 76%.
    - The longest silence is 4.3 s.
    - Val replies about once a match and gets his pre-match line in 32 of 36.
    - Changes:
      - "Halfway" and "ten seconds" may come up to 1.2 s early when the booth has gone quiet, rather than leave dead air.
      - Val's pre-match line may run up to 2 s past the whistle. When it does, the whistle starts the match and Rick's kickoff call is skipped (it plays in 15 of 36).
      - Small coin moves get a call only when the booth isn't already chatty.
  - **Vercel:** `vercel.json` now serves `/commentary/` as files; before the fix, every clip would have been served the app's page.

## 15. Sample lines

These set the tone for gate 1. "When" is the condition under which a line can play.

### Intros

| # | When | Who | Line |
|---|---|---|---|
| 1 | Memecoins against blue chips; the computer is Steady Stella | RICK | Welcome to the mud pit! Sticky Fingers take on Steady Stella. |
| | | VAL | Five memecoins against five blue chips. Chaos versus a spreadsheet. |
| 2 | The computer is Degen Dex | RICK | Degen Dex is back, and so are the memecoins. |
| | | VAL | "Stop-loss? Never heard of her." That's the whole plan, folks. |
| 3 | A rematch after a loss | RICK | Round two! Captain Grip wants this one back. |
| | | VAL | Same opponent. Brand-new prices. |
| 4 | Three wins in a row | VAL | Three wins in a row for Toe Pad Tony. Somebody stop this gecko. |
| 5 | SOL staked | RICK | And there's SOL on the line in this one! |
| | | VAL | Devnet SOL. But the bragging rights are very real. |
| 6 | PvP: the rival joins | RICK | We have a challenger! Mud Dodger picks up the rope. |

### Kickoff

| # | When | Who | Line |
|---|---|---|---|
| 7 | The whistle | RICK | And we're under way! · Here we go! · And they're pulling! |

### Coin calls

| # | When | Who | Line |
|---|---|---|---|
| 8 | Heave | RICK | BONK! What a heave! |
| 9 | Big heave in the closing stages | RICK | JUP! Massive pull, right when it matters! |
| 10 | Slip | RICK | Oh, WIF loses its footing! |
| 11 | Hot coin | RICK | BONK again! It's dragging that whole team! |
| 12 | A heave that ends an edge-of-the-mud moment | RICK | PENGU to the rescue! |

### Follow-ups

| # | When | Who | Line |
|---|---|---|---|
| 13 | After a big coin's heave | VAL | For a coin that size, that's an earthquake. |
| 14 | After the coin Val tipped moves | VAL | *(laughs)* Told you. |
| 15 | After a slip | VAL | That'll sting. |

### Lead changes

| # | When | Who | Line |
|---|---|---|---|
| 16 | Early | RICK | Lead change. Steady Stella edges in front. |
| 17 | The last 10 seconds | RICK | LEAD CHANGE! Sticky Fingers in front, with seconds to go! |
| 18 | The third lead change or later | VAL | That's the third lead change. Neither side is giving an inch. |

### The edge of the mud

| # | When | Who | Line |
|---|---|---|---|
| 19 | The edge of the mud | RICK | Sticky Fingers are sliding… sliding… one step from the mud! |
| | | VAL | They need a hero. Anyone. |
| 20 | Escape | RICK | And they hold! Toes dug in, right on the edge! |
| 21 | Comeback | VAL | Remember when they were one step from the mud? Look at them now. |
| 22 | KO threat | RICK | One more heave and it's over! |

### Quiet spells

| # | When | Who | Line |
|---|---|---|---|
| 23 | A player's first match, or a blue chip just out-pulled a memecoin | RICK | Val, SOL barely moved and the rope flew. What happened? |
| | | VAL | SOL hardly ever moves, so a small move is a big surprise. And surprise is what pulls. |
| | | RICK | Surprise pulls. I love it. |
| 24 | Early on; WIF has the biggest recent swings on the field | VAL | Keep an eye on WIF. It's been jumpy all day. |
| | | RICK | Noted. Eyes on WIF. |
| 25 | PENGU was up a lot over 24 hours | VAL | PENGU was up big today before this even started. Let's see if there's anything left in the tank. |
| 26 | Contra Cleo's dip-buys are pulling | RICK | Is Cleo's dip-buying paying off? |
| | | VAL | So far, yes. The coins everyone gave up on are bouncing right back. |
| 27 | Steady Stella leads | VAL | Nothing flashy from Stella. Just a grip that never lets go. |
| 28 | Nothing is moving | RICK | Quiet out there. |
| | | VAL | The market's having a nap. Geckos don't mind. They're cold-blooded. |

### The clock

| # | When | Who | Line |
|---|---|---|---|
| 29 | Halfway | RICK | Halfway, and it's Steady Stella in front. |
| 30 | Ten seconds left | RICK | Ten seconds! Dig those toes in! |
| | Only if it's close | VAL | Anybody's game. |

### The finish

| # | When | Who | Line |
|---|---|---|---|
| 31 | KO | RICK | And it's a knockout! Steady Stella, into the mud! |
| 32 | A narrow win at full time | RICK | That's full time! Sticky Fingers win it by a whisker! |
| 33 | Draw | RICK | The rope's snapped! It's a draw! |

### Verdicts

| # | When | Who | Line |
|---|---|---|---|
| 34 | A comeback, with PENGU as MVP | VAL | From one step off the mud to the win. PENGU, take a bow. |
| 35 | Led from start to finish | VAL | In front from the first pull to the last. That's how it's done. |
| 36 | Val's tip never moved | VAL | And WIF never woke up. I take it all back. |
| 37 | Room left in the celebration | RICK | What a tug! |

### Interruption and pick-up

| # | When | Who | Line |
|---|---|---|---|
| 38 | Val is mid-analysis when a big heave lands | VAL | The thing about blue chips is, they don't need to— |
| | | RICK | Sorry, Val! BONK! Huge heave! |
| | | VAL | *(beat)* As I was saying. |

---

Sources:
- [ElevenLabs: Text to Dialogue](https://elevenlabs.io/docs/capabilities/text-to-dialogue)
- [PCGamesN: EA records player names in different tones for different contexts](https://www.pcgamesn.com/ea-sports-fc-26/ai-commentary-lines-guy-mowbray)
