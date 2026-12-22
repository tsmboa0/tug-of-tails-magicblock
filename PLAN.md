# Tug of Tails: master plan

> **Pick five tokens. The market pulls the rope.**
> Two teams of five gecko characters, each one a live Solana token, play tug of war over a mud pit. The live CoinGecko price of each token is that gecko's strength. After 60 seconds, or sooner if one team gets pulled into the mud, the winners take the pot.

- **Hackathon:** CoinGecko × Superteam "Long Tail", **Consumer Apps** track.
- **Deadline:** 2026-12-15 23:59:59 UTC. Winners are announced 22 Dec.
- **Target:** 1st place. About 3,000 submissions are expected, so the visuals and polish have to set us apart.

---

## 0. Contents

1. [Why this wins](#1-why-this-wins)
2. [The game](#2-the-game)
3. [Visual direction: the art bible](#3-visual-direction-the-art-bible)
4. [Brand](#4-brand)
5. [Screens and user experience](#5-screens-and-user-experience)
6. [Architecture](#6-architecture)
7. [How CoinGecko API is used](#7-how-coingecko-api-is-used)
8. [Solana: the escrow program and wallet flows](#8-solana-the-escrow-program-and-wallet-flows)
9. [Integrity and security](#9-integrity-and-security)
10. [Deployment](#10-deployment)
11. [Submission package](#11-submission-package)
12. [Timeline and cut list](#12-timeline-and-cut-list)
13. [Risks and mitigations](#13-risks-and-mitigations)
14. [After the hackathon](#14-after-the-hackathon)

---

## 1. Why this wins

The judges score five things. Each track also has its own lens. For Consumer Apps the lens is: *"could someone new to crypto use it without help?"*

| Criterion | How Tug of Tails answers it |
|---|---|
| **Usefulness** ("would someone use it next week?") | It's a 60-second game you play again and again, and you can challenge friends with a link. You also learn something by playing: which tokens are moving right now, and by how much compared with normal. |
| **CoinGecko data at work** | The data **is** the game engine. A live WebSocket price feed drives every pull. The roster comes from CoinGecko categories, 7-day sparklines set each gecko's handicap, and coin images become each gecko's look and colours. Nothing is mocked. |
| **Execution** | It works end to end: a live link, a real-time match, an on-chain pot, and a README a judge can run from. |
| **Solana integration** | The roster is Solana tokens. Players connect a wallet and stake devnet SOL into an **Anchor escrow program** (one PDA per match). A referee settles the match on-chain with a hash of the price log, and refunds are guaranteed if the referee goes away. |
| **Design and demo** | Original gecko characters with believable physics and readable emotion, a golden-hour arena, a cinematic finish (losers dragged face-first into the mud) and juicy game UI. It makes a 3-minute video that sells itself. |
| **Track lens** | Everyone knows tug of war. There's no jargon on the main path: pick five, press Pull, watch. |

**The emotional hook:** you are rooting for *your* geckos. When your token dips, that gecko panics while its teammates strain to hold on. That moment is the product.

---

## 2. The game

### 2.1 The loop (about 90 seconds)

```
Home ─► Draft: pick 5 tokens ─► VS screen: opponent revealed ─► 3-2-1 PULL!
     ─► 60 s live match (or an early KO) ─► Finish: slow-mo, mud splash, celebration
     ─► Result: breakdown, pot paid out, share ─► Rematch / New opponent
```

### 2.2 Modes

| Mode | Wallet | Pot | Notes |
|---|---|---|---|
| **Quick match vs CPU** (default) | no | none | Instant fun, so judges can play in 10 seconds. |
| **Staked vs CPU** | yes, devnet | the player's stake plus the house's matching stake, held in escrow | Shows the whole Solana flow to someone playing alone. Devnet only. |
| **Challenge a friend** (player vs player) | optional | equal stakes from both players, held in escrow | The creator gets a link, `/c/<id>`. Picks are blind until both teams lock. |

The player is **always shown on the left**, in team **Jade** (teal). The opponent is on the right, in team **Ember** (coral). In player-vs-player, each person's screen is mirrored so they see themselves on the left.

### 2.3 Teams
- Exactly **5 tokens per team**, 5 v 5, matching the original concept.
- Picks come from a **roster of about 48 Solana tokens**: the CoinGecko `solana-ecosystem` and `solana-meme-coins` categories, ranked by volume, with stablecoins and duplicate wrapped tokens removed. SOL and cbBTC are always included.
- Duplicates across teams are allowed. A token on both sides simply cancels itself out, which is a real strategy lesson. The CPU never copies your picks.

### 2.4 The pull math (fair, simple, explainable)

Raw percentages would be unfair: memecoins move far more than SOL or BTC in a minute. So every gecko is measured **against its own usual wiggle**.

```
σ1m(token) = stdev(hourly log returns over 7 days, from the CoinGecko sparkline) / √60
             clamped to [0.07 %, 0.8 %]
z(token,t) = (price(t) / price(start) − 1) / σ1m      clamped to ±2.5    ← that gecko's PULL
Pull(team) = Σ z over its 5 geckos
D(t)       = Pull(you) − Pull(opponent)
rope(t)    = clamp(D / D_KO, −1, +1)                                     ← the rope position
```

- **Plain-language version:** "Bitcoin usually moves about 0.09% a minute. If it moves +0.18%, that gecko pulls with strength **+2**. A memecoin that usually moves 0.5% needs +1% to pull as hard."
- **KO:** if |D| ≥ `D_KO` (5.5) after the first 15 s, the losing side's front gecko crosses the pit edge. They get pulled in and the match ends early. Simulated on live ticks, about 18% of matches end in a KO.
- **End of time:** the winner is the side the rope sits on. If |D| < 0.05, it's a **draw** and stakes are refunded.
- **Measured live cadence:** each token ticks every **5–8 s** on the CoinGecko WebSocket. That's about 10 updates per gecko per match, so with 10 geckos the rope gets a jolt more than once a second.
- **Measured scale:** over 45 s we saw BTC −0.067% (z ≈ −0.8), SOL +0.039% (z ≈ 0.45) and WIF +0.143% (z ≈ 1.3). So z sits in a healthy 0–2 range per minute.

### 2.5 CPU opponents (personas)

Each persona has its own gecko avatar, colours and taunt line.

| Persona | Picks | Taunt |
|---|---|---|
| **Degen Dex** | the 5 most volatile memecoins | "Stop-loss? Never heard of her." |
| **Steady Stella** | 5 blue chips (SOL, cbBTC, JUP, PYTH, RENDER…) | "Slow and steady drags you in the mud." |
| **Momo** | top 5 movers of the last 15 minutes of live ticks | "The trend is my friend." |
| **Contra Cleo** | the 5 biggest recent losers, betting on a bounce | "Buy the dip, pull the rope." |
| **Rando Rex** | random | "I picked these with my tail." |

A persona is chosen at random for each match. **Rematch** keeps the same opponent; **New opponent** rotates.

### 2.6 Match timing (server-authoritative)

- Countdown: 3 s. Live: **60 s**.
- **Baseline:** the latest tick for each token at the moment the match starts. It's frozen and published.
- **End:** the latest tick at 60.0 s, or the KO moment.
- **Feed safety:** a REST `/simple/price` poll every 15 s backs up the WebSocket. If a token goes 20 s without a tick, the poll result is used. If the whole feed is down at kickoff, the match is **void** and stakes are refunded.

### 2.7 Live commentary (generated from events)

The game watches for these events and writes a line for each:

- lead change: "Lead change! Jade takes over."
- big tick (|Δz| > 0.6): "BONK gecko surges +0.21%!"
- slip: "WIF gecko loses its footing −0.15%."
- near-KO (|rope| > 0.75): "Ember is one step from the mud!"
- last 10 s: "Ten seconds! Dig in!"
- KO and final whistle

There are 3–5 phrasings per event so it doesn't repeat.

---

## 3. Visual direction: the art bible

### 3.1 Pillars
1. **Believable weight.** Every gecko shows the force it's pulling with: lean, braced legs, feet that slide, a rope that goes taut. Physics first, polish second.
2. **Readable emotion.** You can tell how a gecko feels from across the room: big eyes, eyelids, pupils that dilate, mouth shapes, sweat and steam.
3. **Golden-hour warmth.** A tropical arena at sunset: warm, joyful and distinctive. Almost every other entry will be a dark dashboard, so ours stands out.
4. **Sticker-bold finish.** Clean vector shapes, coloured (never black) outlines, two-tone shading with a highlight, and soft contact shadows. Premium mobile-game quality.

**"Realistic" means** physically believable motion and acting in stylised 2D. We are not going for lifelike 3D: that takes weeks of art, and cartoon acting reads better at this size anyway.

### 3.2 Rendering approach
- One **SVG scene** with a 1920×1080 world, rendered once by React and then animated by a single `requestAnimationFrame` loop that writes attributes directly through refs. React never re-renders per frame.
- Layers, back to front:
  ```
  sky ▸ sun and rays ▸ clouds ▸ far mountains ▸ jungle hills ▸ arena fence, bunting and crowd
  ▸ ground ▸ mud pit ▸ shadows ▸ gecko back parts ▸ ROPE ▸ gecko near arms and hands
  ▸ particles ▸ foreground grass ▸ vignette and grade ▸ HUD (HTML)
  ```
- Each layer has its own parallax factor, and a camera group (translate, scale and shake) sits on top.
- Budget: 60 fps on a laptop, under 1,500 SVG nodes, at most 200 pooled particles, no animated SVG filters, and per-gecko gradients defined once.

### 3.3 Gecko character design

**Species read:** a chunky cartoon **leopard gecko** standing upright to pull. What makes it read as a gecko:
- **big round toe pads** on every finger and toe (the signature feature)
- huge bulging eyes with a vertical-slit pupil
- the natural "gecko smile" mouth line running back under the eye
- a fat tail used for balance

**Proportions** (local units, standing height about 170 px on a 1080-tall scene):
- **Head:** about 40% of the height. Wide rounded wedge with the snout pointing at the rope.
- **Eyes:** radius about 15, bulging above the head's outline. The far eye peeks over the top of the head.
- **Torso:** bean-shaped, with a lighter belly patch at the front.
- **Arms:** upper arm 30 and forearm 28, drawn as tapered "noodle" strokes with round caps. Hands have 4 splayed fingers, each ending in a round pad.
- **Legs:** thigh 34 and shin 34; feet with 4–5 splayed toes and pads planted flat.
- **Tail:** an 8-point spine, 18 thick at the base tapering to 3, with leopard spots. It rests on the ground and curls at the tip.

**Colour system:** derived from each token's own logo.
- The coin image is sampled on a 16×16 canvas through our image proxy, so the canvas isn't tainted. We take the hue of the most saturated colour.
- The palette is built in HSL from that hue:
  - `skin`: saturation 45–75%, lightness 55%
  - `skinShade`: lightness 42%
  - `belly`: half the saturation, lightness 82%
  - `spots`: lightness 32%
  - `outline`: saturation 50%, lightness 17% (a coloured outline, never black)
- For a greyscale logo (saturation under 15%), fall back to a hash of the symbol, choosing from a curated gecko palette: lime, leopard gold, blue day-gecko, crested orange.
- The iris is always warm amber with a darker ring. It's realistic and makes every gecko's eyes pop.

**Identity:**
- A round **token badge** on the chest: the coin logo inside a white ring with an outline.
- A **team sweatband** on the head (teal Jade or coral Ember) whose two tails flutter behind.
- A small floating label above the head: symbol and live % change.

**Shading:**
- A linear gradient on the head and body, light at the top-front and shaded at the bottom-back.
- A glossy highlight ellipse on the head, a highlight on the belly, and pink cheek blush.
- A soft elliptical contact shadow under each foot, plus a long low-sun shadow stretched away from the sun.

### 3.4 Face rig: the expression system

**Parameters,** blended every frame toward a target preset over about 150 ms:

| Parameter | Range | What it does |
|---|---|---|
| `lidTop` | 0 open → 1 closed | upper eyelid, a skin-coloured shape clipped to the eye |
| `lidAngle` | −1 sad → +1 angry | slant of the upper lid |
| `lidBottom` | 0 → 1 | lower lid pushed up, for a happy squint |
| `pupilW` | 0.2 slit → 1 round | pupil width: narrow is focused or angry, round is scared or excited |
| `pupilScale` | 0.5 → 1.2 | pupil size: tiny when panicking |
| `look` | (dx, dy) | gaze toward the rope, the rival team or the pit |
| `brow` | angle and height | ridge over the eye |
| `smile` | −1 → +1 | curve of the mouth line |
| `open` | 0 → 1 | jaw drop, showing the dark mouth |
| `teeth` | 0 → 1 | gritted-teeth band |
| `tongue` | 0 → 1 | tongue out, for exhausted or celebrating |
| `puff` | 0 → 1 | cheek bulge when straining |
| `blush` | 0 → 1 | blush |
| `sweat`, `steam` | rate | particle emission |

**Presets and the live data that triggers them:**

| Preset | Trigger | Look |
|---|---|---|
| **IDLE** | before the match | relaxed gecko smile, slow blinks, looking around, breathing |
| **READY** | countdown | narrowed eyes, focused slit pupils, a small smirk, crouching |
| **STRAIN** | z between −0.3 and +0.3 | gritted teeth, puffed cheeks, determined lids |
| **CONFIDENT** | z between +0.3 and +1.5 | toothy grin, determined brow |
| **BEAST** | z above +1.5 | fierce lids, slit pupils, huge grin, nostril steam, badge glint |
| **WORRIED** | z between −1.5 and −0.3 | sad slant, rounder pupils, wavy mouth, sweat drops |
| **PANIC** | z below −1.5, or the team about to be KO'd | eyes wide, tiny pupils, screaming O mouth, flying sweat, scrambling feet |
| **JOY** | win | happy ^^ eyes, open smile, tongue, blush, jumping |
| **SAD** | loss (some losers) | droopy lids, frown, a tear |
| **ANGRY** | loss (other losers) | angry lids, gritted frown, steam, mud splats |

Each gecko's face follows **its own token**, so a gecko on the winning team can still look panicked. Team-wide reactions kick in at the final whistle.

### 3.5 Body animation (procedural, layered)

1. **Base stance:** leaning back about 28° and hips low, feet planted ahead of the hips toward the rope with heels dug in, knees slightly bent.
2. **Lean from force:** the lean angle follows the team's pull and the gecko's own z. It's about −40° on a heave and about −10° when being dragged.
3. **Two-bone IK for legs and arms:**
   - Feet are world-space plants on the ground. Hands are pinned to grip points on the rope.
   - Knees bend toward the opponent, elbows bend down.
4. **Step and skid system** (what sells the realism):
   - **Gaining ground:** when the hips drift more than 26 px behind the planted feet, the rear foot lifts and steps back in an arc. That's walking backwards while pulling.
   - **Losing ground:** the feet **skid** forward without lifting, kicking up a dust burst and leaving a ground streak.
5. **Effort jitter:** micro-shake whose amplitude scales with rope tension.
6. **Tick impulses:**
   - Price uptick: a **heave**. The gecko leans back hard, the rope jerks toward its team and you hear a creak.
   - Downtick: a **slip**. One foot slides, the arms flail for a moment, then it recovers.
7. **Secondary motion:** the tail swings as a counterbalance with a damped wave, the sweatband tails flutter, the head bobs, the belly squashes.
8. **Life:** breathing, blinking every 2–5 s at random, eyes glancing at the rope and at rivals.
9. **Finish sequences:**
   - **Winners:** drop the rope, jump with arms up, spin, high-five, tail-wag, and confetti bursts.
   - **Losers:** dragged forward on their bellies into the mud, with a big splash and droplets. They sit up muddy (brown blotches fade in) with sad or angry faces, and one shakes its head and flings mud.
   - **KO:** the same, triggered mid-match, with a "KO!" stamp and a camera punch-in.

### 3.6 Rope
- A **Verlet rope** of about 64 points, with 4 constraint passes per frame.
- It's pinned to every gecko's grip points. The ends wrap around each **anchor gecko's** waist (the last gecko on each team), and the free end coils on the ground with ground collision.
- **Look:**
  - a thick tan stroke with a darker under-stroke for the outline
  - a dashed "twist" stroke whose dash offset scrolls with rope travel, so the strands visibly slide through the geckos' hands
  - a thin highlight stroke on top
- **Tension:** slack sags between hands, while high tension pulls it straight and adds a high-frequency shiver. Impulses send waves down the rope.
- **Centre ribbon:** a red-and-cream ribbon knotted at the rope's centre that flutters. It sits over the pit's chalk centre line, so it shows at a glance who's winning.

### 3.7 Arena and environment
- **Sky:** a three-stop gradient: periwinkle `#7A86F5` at the top, peach `#FFB38A`, and gold `#FFE3A3` at the horizon.
- **Sun:** a large soft radial glow at the upper right, with slowly rotating translucent god rays.
- **Clouds:** puffy, cream-to-peach, drifting slowly with parallax 0.1.
- **Mountains:** two lavender silhouette layers with atmospheric fade, parallax 0.15–0.2.
- **Jungle hills:** tropical silhouettes of palms and monstera leaves, parallax 0.35.
- **Arena:** wooden posts and rope barriers, pennant bunting in team colours that flutters, and two big banners reading **TUG OF TAILS**.
- **Crowd:**
  - about 60 tiny gecko silhouettes behind the fence, bobbing at random phases
  - they cheer and jump on big swings, and the side currently winning gets louder
- **Ground:** sandy dirt with a lighter far edge and a darker near edge, grass tufts along the back edge, and dust streaks left by skids.
- **Mud pit:**
  - a centred ellipse of glossy dark brown with a lighter wet rim, specular highlights, and slowly popping bubbles
  - a chalk centre line, and splatter around the rim that grows as the match gets dirtier
- **Foreground:** blurred grass blades and leaves at the bottom edge (pre-rendered static blur), parallax 1.2.
- **Atmosphere:** floating pollen and dust motes catching the light, a warm colour-grade overlay, and a vignette.

### 3.8 Camera and cinematics
- **Follow:** the camera eases toward the rope offset, about 40% of it.
- **Zoom:** 1.0 normally, rising to 1.12 over the last 10 s, with a punch-in on a KO.
- **Shake:** proportional to the size of the tick impulse, decaying with critical damping. Reduced when `prefers-reduced-motion` is set.
- **Final whistle:** time slows to 0.3× for 1.2 s, with letterbox bars, then the finish sequence plays.
- **VS screen:** a fighting-game style split. Each team's five portraits slide in, the "VS" stamps, and the persona's taunt types out.
- **Countdown:** giant "3, 2, 1, PULL!" numbers bounce with springs, all geckos grab the rope, and the whistle blows.

### 3.9 Effects (pooled particles)
- dust puffs from skids and steps
- mud droplets and splash crowns
- sweat drops (light-blue teardrops with a highlight)
- nostril steam
- tick pop-ups over heads ("+0.04%" in green with ▲, "−0.03%" in red with ▼)
- confetti in team colours
- a "KO!" stamp
- a sparkle on the badge of a gecko in BEAST mode

### 3.10 Accessibility
- Up and down are never shown by colour alone: we also use ▲ and ▼ and +/− signs.
- `prefers-reduced-motion` turns off shake and slow-mo and halves the particles.
- Every control is reachable by keyboard, with visible focus rings.
- HUD text has at least 4.5:1 contrast on its panels.

---

## 4. Brand

- **Name:** **Tug of Tails**. Geckos have tails, the hackathon is "Long Tail", and "heads or tails" fits a game of chance.
- **Tagline:** "Pick five tokens. The market pulls the rope."
- **Short pitch:** "Tug of war where your geckos are live Solana tokens."
- **Voice:**
  - a playful sports commentator: warm, cheeky, never jargony
  - gecko puns used sparingly: "Tail-ent!", "Grip it like you mean it", "Mud bath incoming"
  - main-flow copy avoids "delta", "volatility" and "z-score". Say "usual wiggle", "pull" and "moved".
- **Logo:**
  - a stacked wordmark (**TUG** / small "of" in a rope-knot ring / **TAILS**) set in Lilita One
  - cream fill with a thick ink outline and a hard drop shadow; TUG gets a teal accent and TAILS a coral accent
  - a rope runs under the wordmark and a gecko tail curls off the S
  - app icon and favicon: a gecko head wearing a teal sweatband
- **Colour palette** (design tokens):

  | Token | Hex | Use |
  |---|---|---|
  | `--ink` | `#2A1A10` | outlines and text: a warm dark brown, never pure black |
  | `--cream` | `#FFF4DE` | panels |
  | `--sand` | `#F6D9A6` | arena floor, secondary panels |
  | `--mud` | `#6B4426` / `--mud-deep` `#3E2614` | the pit, losses |
  | `--gecko` | `#7ED957` / `--gecko-deep` `#3FA34D` | brand green, primary buttons |
  | `--jade` | `#19C3B1` | **your team** (left) |
  | `--ember` | `#FF6A4D` | **the opponent** (right) |
  | `--gold` | `#FFC93C` | wins, coins, highlights |
  | `--sunset` | `#FF9F43` | accents |
  | `--sky` | `#7A86F5` / `--dusk` `#4B3F9E` | sky, links |
  | `--up` | `#23B26D` | price up (always with ▲) |
  | `--down` | `#E5484D` | price down (always with ▼) |

  Teal versus coral was chosen over red versus green so colour-blind players can tell the teams apart.
- **Typography:**
  - **Lilita One** for display, the HUD and numbers
  - **Nunito** (700–900) for UI and body text, with `tabular-nums` for prices and timers
- **UI style, "sticker-bold game UI":**
  - cream panels with a 3 px ink outline, 18–22 px radius, an inner top highlight and a hard 6 px offset shadow
  - buttons with gradient fills, a 3D bottom lip and press-down physics
  - a subtle grain texture across the page
  - springy micro-interactions (hover lift, a press squish, a pop when selecting)
- **Icons:** custom inline SVG: rope knot, gecko paw, mud splat, whistle, trophy, stopwatch.
- **Sound design** (all synthesised with WebAudio, so there are no licensing issues):

  | Sound | How it's made |
  |---|---|
  | UI pop, select boing, lock-in thunk | short pitch-swept sine tones; the thunk is a low noise burst |
  | countdown beeps, referee whistle | two detuned sines around 2.6 kHz with fast vibrato |
  | rope creak on heaves | band-passed noise grains |
  | gecko chirps | happy: high, fast frequency wobble; straining: low "grr" |
  | crowd bed | pink noise with amplitude swells, rising on lead changes and big ticks |
  | splash | low-passed noise sweep plus bubble plops |
  | music (P1) | a percussion groove at 100 BPM that climbs to 130 BPM over the last 10 s |

  A mute toggle is remembered between visits.
- **Attribution:** "Data by CoinGecko API", linked to coingecko.com/en/api, appears on every screen that shows data, following CoinGecko's attribution guide. Our geckos are original characters and don't copy CoinGecko's mascot.

---

## 5. Screens and user experience

1. **Home**
   - The full arena is live behind everything, with two teams warming up (idle animations, crowd, ambience).
   - The logo floats in with a spring.
   - Buttons: **Play** (quick match vs CPU), **Challenge a friend**, **Play for SOL (devnet)**.
   - A live strip of recent results ("Jade beat Ember by 2.3 pull, 41 s KO"). Small "How it works" and "Data by CoinGecko API" links.
2. **Draft**
   - **Left:** a grid of token cards. Each shows the logo, symbol, name, price, 1h change and a 7-day sparkline, plus a "Wiggle" meter (calm, lively, wild) taken from σ, and the gecko's colour swatch.
   - Tabs: All, Memes, Blue chips, Movers (live, from the last 15 minutes of ticks). There's a search box.
   - **Right:** your **bench** of five slots. Picking a token makes its tinted gecko pop into a slot with a little intro pose and chirp. Hovering a slot shows the token's details.
   - Buttons: "Lock in" (sticky), "Random 5" and "Clear". Optional stake chips: 0.05, 0.1, 0.25 or 0.5 SOL.
3. **VS screen** (2.5 s): Jade on the left against the persona on the right. Portraits slam in, a "VS" stamp, and the taunt.
4. **Match HUD** (HTML over the scene)
   - Top centre: a timer badge with a ring that pulses red in the last 10 s.
   - Below the timer, the **tug meter**: a bar with a centre notch, a knot marker, the leading side's fill, and mud icons in the KO zones at each end.
   - Sides: team names, team pull totals, and five mini-chips (logo plus live %).
   - Bottom: the commentary line.
   - Corner: mute and "Data by CoinGecko API".
5. **Result**
   - The finish cinematic plays first. Then a cream card slides up with "You won!", "Mud bath…" or "Draw" in big display type, the margin and how long the match lasted.
   - A **breakdown table** with one row per token: start price → end price, move %, usual wiggle, pull. MVP gecko highlighted.
   - The pot result: "+0.2 SOL" with a "Settled on Solana ✓" link to the transaction in Solana Explorer (devnet).
   - Buttons: **Rematch**, **New opponent**, **Share**. Share makes an image card (canvas export) and opens a pre-written X post.
6. **Challenge flow**
   - **Creator:** draft, optional stake, then a waiting room with the arena idling, copy-link and share buttons, and a "waiting for rival" pulse.
   - **Rival:** opens `/c/<id>` and sees a challenge card (creator name, stake, "picks hidden"). They draft, join (signing the stake if there is one), and both screens get the countdown together.
7. **How it works** (modal): three illustrated steps, the "usual wiggle" fairness note, and the escrow explanation with the program ID.
8. **System states:**
   - a loading splash (a gecko tugging in a loop)
   - feed-offline banner: "Live prices paused, retrying"
   - wallet not connected, wrong network, not enough SOL (with a "Get devnet SOL" button)
   - challenge expired; match void with a refund

**Microinteractions:** cards lift on hover, a picked card pops and its gecko drops onto the bench, the lock-in button squishes, and screens cross-fade between each other. Numbers roll instead of jumping, and the timer ticks in the last 10 s.

---

## 6. Architecture

```
tug-of-tails/
├─ PLAN.md · README.md · .env.example · package.json · pnpm-workspace.yaml
├─ apps/web/                  Vite + React 19 + TypeScript (+ motion for UI transitions)
│  └─ src/
│     ├─ game/                arena engine (SVG scene, rAF loop)
│     │  ├─ Arena.tsx         scene root and frame loop
│     │  ├─ gecko/            rig.ts (pose and IK) · Gecko.tsx (markup) · face.ts · palette.ts
│     │  ├─ rope.ts · particles.ts · camera.ts · env/ (sky, hills, crowd, ground, pit, fg)
│     │  ├─ director.ts       match state → targets, events, commentary
│     │  └─ audio.ts          WebAudio synth
│     ├─ screens/             Home · Draft · Versus · Hud · Result · Challenge · HowItWorks
│     ├─ net/                 api.ts · socket.ts
│     └─ solana/              wallet provider · escrow client
├─ apps/server/               Node 24 + TypeScript (Hono + ws)
│  └─ src/  main.ts · coingecko.ts (REST + WebSocket feed) · roster.ts · engine.ts
│           cpu.ts · escrow.ts (settle, house join, faucet) · store.ts (JSONL)
├─ packages/shared/           types · scoring math · constants (used by server and client)
├─ programs/escrow/           Anchor 0.32 workspace → programs/tug_escrow
└─ scripts/                   record-ticks.mjs · calibrate.mjs · deploy.sh
```

**Data flow:**

```
CoinGecko WebSocket (CGSimplePrice, every roster coin) ─┐
CoinGecko REST /simple/price backup poll every 15 s ────┤
                                                        ├─► feed: latest price + 15-min ring buffer per coin
CoinGecko REST /coins/markets (10-min cache) ─► roster ─┘
                       │
       engine: matches (lobby → countdown → live → done), z / D / rope, KO, result hash
                       │  server→browser WebSocket: state · tick · event · result
                       ▼
     browser: director → arena targets (rope spring, faces, impulses), HUD, sounds
                       │
       escrow.ts: house join (staked vs CPU), settle(outcome, resultHash) → Solana devnet
```

**WebSocket protocol** (JSON messages):
- **Server to browser:**
  - `hello{now}`
  - `state{match}`, a full snapshot
  - `tick{t, id, price, z, pulls:[a,b], D, rope}`
  - `event{kind:'countdown'|'start'|'ko'|'end'|'joined'|'settled', …}`
  - `result{winner, D, perToken[], resultHash, tx?}`
- **Browser to server:** `sub{matchId}`, `ping`

**HTTP API:**

| Route | Purpose |
|---|---|
| `GET /api/roster` | the token list |
| `GET /api/img/:id` | cached, same-origin coin image |
| `POST /api/match` | create a match (`mode`, `team`, optional `stake`) |
| `POST /api/match/:id/join` | join a challenge |
| `GET /api/match/:id` | match state |
| `GET /api/recent` | recent results |
| `POST /api/faucet` | send devnet SOL (rate-limited) |
| `GET /api/health` | health check |

**Local development:** `pnpm dev` runs both apps. The arena also has a **sim driver** (a random walk, or a replay of `data/ticks.jsonl`), so visuals can be built and tested without the live feed. That doubles as a fallback demo mode.

---

## 7. How CoinGecko API is used

| Endpoint / channel | Used for | Cadence |
|---|---|---|
| **WebSocket `CGSimplePrice`** (`wss://stream.coingecko.com/v1`) | the live price ticks that move the rope | push, every 5–8 s per coin; one connection subscribed to the whole roster |
| `/coins/markets?category=solana-ecosystem` and `solana-meme-coins`, with `sparkline=true` and `price_change_percentage=1h,24h,7d` | the roster, card stats, 7-day sparklines and each gecko's σ handicap | cached 10 min |
| `/simple/price?ids=…` | backup ticks and baselines when the stream is quiet | every 15 s (4 calls a minute) |
| coin `image` URLs (proxied and cached) | the chest badge and the source of each gecko's skin colour | cached 24 h |
| `/search/trending` (P1) | a "Trending" tag on cards | 10 min |

- **Budget:** at most a few calls a minute plus one WebSocket, well inside the Analyst key's 500 calls a minute.
- The key **never reaches the browser**: every call goes through our server, and `.env` is git-ignored.

---

## 8. Solana: the escrow program and wallet flows

### 8.1 Why an escrow program
"Winner claims the pot" needs somewhere neutral to hold the money. The program means stakes sit in a **program-owned PDA**, not in our server's wallet. The referee can only send the pot to one of the two players, or refund both. If the referee disappears, anyone can trigger a refund after the deadline. It's small, auditable and judge-friendly.

### 8.2 Program: `tug_escrow` (Anchor 0.32, devnet)

**Accounts:**
- `Config` PDA `["config"]`: `admin`, `referee`, `treasury`, `fee_bps` (0 for the hackathon), `bump`
- `Match` PDA `["match", match_id: [u8;16]]`:
  - `creator`, `joiner`, `stake` (lamports)
  - `state` (Open, Joined, Settled, Cancelled or Refunded)
  - `creator_commit`, `joiner_commit` (sha256 of sorted picks plus a salt)
  - `created_at`, `join_deadline`, `settle_deadline`
  - `outcome` (creator, joiner or draw), `result_hash: [u8;32]`, `bump`
  - The stake lamports sit **in the Match account itself**, since the program owns it.

**Instructions:**

| Instruction | Who signs | When | Effect |
|---|---|---|---|
| `initialize(referee, treasury, fee_bps)` | admin | once | creates `Config` |
| `create_match(match_id, stake, commit, join_window)` | creator | — | creates `Match` and deposits the stake. State becomes Open. |
| `join_match(commit)` | rival (or the house) | Open, before `join_deadline` | deposits an equal stake. State becomes Joined; `settle_deadline` = now + 15 min. |
| `settle(outcome, result_hash)` | **referee only** | Joined | pays the winner 2×stake minus the fee (draw refunds both) and stores `result_hash`. State becomes Settled. |
| `cancel()` | creator | Open | refunds the creator. State becomes Cancelled. |
| `refund_expired()` | anyone | Joined and past `settle_deadline` | refunds both players. State becomes Refunded. |

**Checks:**
- stake bounds (0.01–5 SOL)
- the joiner can't be the creator
- `settle` checks that the winner account matches the outcome
- payouts never drop the account below rent-exempt
- events are emitted for indexers

### 8.3 Trust model (stated plainly in the README)
- **Trusted:** the referee reports the CoinGecko prices honestly.
- **Not trusted:** custody. Funds can only go to a player, or back to both.
- **Verifiable:**
  - `result_hash` = sha256 of the canonical JSON match log: teams, baseline and final prices, every tick, and the formula version
  - the log is published at `/api/match/:id/log`, so anyone can recompute the winner and the hash
  - pick commitments are on-chain from before kickoff
- **Staked vs CPU:** the house wallet both joins and referees, a conflict of interest that is acceptable on devnet and disclosed. Player vs player has a neutral referee.

### 8.4 Wallet flows (web)
- Wallets: `@solana/wallet-adapter-react` with Wallet Standard auto-detection (Phantom, Solflare, Backpack), on devnet only.
- **Staked vs CPU:**
  1. The player signs `create_match`.
  2. The server checks the account, then the house signs `join_match`.
  3. The match runs.
  4. The referee calls `settle`, and the player sees the transaction link.
- **Player vs player:** the creator signs `create_match` and shares the link; the rival signs `join_match`; the server sees both join, starts the match, and settles at the end.
- **Faucet:** "Get devnet SOL" sends 0.5 SOL from the house wallet, limited per wallet and per IP each hour, because the public faucet is unreliable.
- **Explorer links:** `https://explorer.solana.com/tx/<sig>?cluster=devnet`.

### 8.5 Fallback (only if the program slips the timeline)
The same flows with a server-held devnet escrow wallet, stated honestly. The program stays on the roadmap.

---

## 9. Integrity and security
- The server is the authority: the browser never sends prices or results.
- Clocks: the server keeps time, and clients adjust for the offset from `hello`.
- Rate limits: match creation is limited per IP, and so is the faucet.
- The CoinGecko key, house key and referee key live in a git-ignored `.env` and `keys/`. A pre-commit grep checks for key patterns, and the README tells the reader to use their own keys.
- Fabricated results are impossible by design: the log is hashed, published and anchored on-chain.
- Inputs are validated: team = 5 valid roster IDs; stakes are bounded.

---

## 10. Deployment
- **Host:** the existing VPS, managed by pm2. One Node process serves the built web app, the API and the WebSocket on its own port.
- **Public URL:** a new route on the Cloudflare tunnel, e.g. `tugoftails.<domain>`. This **needs the user** to buy or choose a domain and add the route in the Cloudflare dashboard.
- **Program:** deployed to devnet from `~/.config/solana/id.json`, which has about 14.8 devnet SOL. The house and referee keypair gets about 5 SOL.
- **Health:** `/api/health` reports the feed's last tick age and the house wallet's balance.

---

## 11. Submission package
- **Repo:** a public GitHub repo containing:
  - the README sections the rules ask for: setup, `.env.example`, "How CoinGecko API is used", "How Solana is used"
  - 2–4 screenshots or GIFs
  - an architecture diagram, the program ID, and the trust model
- **Live link:** the deployed URL.
- **Demo video (3 minutes or less):**

  | Time | Content |
  |---|---|
  | 0:00–0:08 | **Hook:** slow-mo of geckos dragged face-first into the mud, then the title |
  | 0:08–0:25 | **Idea:** "Pick five tokens. Live prices pull the rope." |
  | 0:25–1:25 | **Play:** the draft (geckos popping in), VS screen, a live match with expressions and commentary, the finish |
  | 1:25–2:05 | **Solana:** stake devnet SOL, the escrow PDA, the settle transaction with its result hash in Explorer, a challenge link |
  | 2:05–2:40 | **CoinGecko:** WebSocket ticks every 5–8 s, the σ handicap from sparklines, the roster from categories |
  | 2:40–3:00 | **Close:** the URL and what's next |

- **Form answers:** project name and pitch, CoinGecko's role, how Solana is used, team X handles (**from the user**), and optional feedback.

---

## 12. Timeline and cut list

All times are UTC on 2026-12-15.

| Time | Work |
|---|---|
| 07:00–07:40 | plan, scaffold, dependencies; recorder running for calibration |
| 07:40–11:30 | **the arena:** gecko rig, faces, rope, environment, camera, effects, reviewed against screenshots |
| 11:30–13:00 | server: roster, feed, match engine, socket; CPU personas; arena wired to live data |
| 13:00–14:45 | screens: home, draft, VS, HUD, result, how it works |
| 14:45–16:45 | escrow program, devnet deploy, wallet flows, challenge link, faucet |
| 16:45–18:00 | sound, polish, share card, performance and mobile checks |
| 18:00–19:00 | deploy and domain |
| 19:00–21:00 | README, screenshots and GIFs, demo video |
| 21:00–23:30 | buffer and submission |

**Priorities:**
- **P0, must ship:**
  - the arena, geckos and faces
  - a live match vs CPU on real CoinGecko ticks
  - draft, HUD and result screens
  - the escrow program on devnet with staked vs CPU
  - deployment, README and video
- **P1:** challenge links, sound, share card, persona choice, music.
- **P2:** trending tags, leaderboard, Blinks.

**If we fall behind, cut in this order:**
1. music
2. persona choice
3. share card image (keep the X post text)
4. staked player vs player (keep free player vs player and staked vs CPU)
5. switch to server custody (last resort)

---

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| The live feed is quiet or down during judging | Backup REST poll; a clear "paused" banner; the sim/replay driver for local demos. |
| Matches feel static | Normalising by σ, tick impulses, and commentary. `D_KO` is tuned from recorded ticks. |
| The art looks like programmer art | We follow the art bible above, and review screenshots after every pass. We fix silhouettes before details. |
| Anchor or devnet friction | Anchor 0.32.1 and Solana 3.1.9 are already installed and the wallet holds 14.8 devnet SOL. If needed, fall back as in 8.5. |
| The domain or tunnel needs the user | Ask early; meanwhile the app runs at a temporary URL. |
| Performance on weaker machines | Node and particle budgets; quality tiers by device pixel ratio; reduced-motion mode. |
| Running out of time | Strict P0 order and the cut list above. |

---

## 14. After the hackathon
- mainnet launch, after a legal review of real-money play in each region
- tournaments and leagues, seasonal leaderboards and cosmetic gecko skins
- Solana Blinks: "Challenge me" links that play out on X
- longer formats (5-minute "marathon" pulls), and solo "giant gecko" one-token teams
- a Seeker mobile build with haptics on every tick
