// The line bank: everything Rick and Val can say, and when. See docs/COMMENTARY.md.
// Rick calls the moments; Val explains them. Neutral broadcast: teams by name, nobody is "you".
// `{team}`-style names are voiced once per name; a turn with `coin` opens with that coin's name clip.
// Val (settled at the voice test): calm but quick and engaged. His lines are written for the ear, with joining
// words, the odd nod to Rick, full stops rather than exclamation marks (those are Rick's), and a rare [chuckles].
import type { Cond, MomentKind, Pri, Tone, Turn, Unit } from "./types";

const R = (text: string, gap?: number): Turn => ({ who: "rick", text, gap });
const V = (text: string, gap?: number): Turn => ({ who: "val", text, gap });
const Rc = (coin: Tone, text: string, gap?: number): Turn => ({ who: "rick", coin, text, gap });
const Vc = (coin: Tone, text: string, gap?: number): Turn => ({ who: "val", coin, text, gap });

type Base = { on: MomentKind; pri: Pri; when?: Cond; energy?: 1 | 2 | 3; invites?: MomentKind; topic?: string; coin?: Unit["coin"]; weight?: number; rank?: number };
const bank: Unit[] = [];
/** Adds one unit per entry; a string is a single turn by `who`. */
function add(id: string, base: Base, who: "rick" | "val", lines: (string | Turn[])[]) {
  lines.forEach((l, i) => bank.push({ ...base, id: `${id}.${i + 1}`, turns: typeof l === "string" ? [{ who, text: l }] : l }));
}

// ───────────────────────────────────────────── before kickoff (VS screen + countdown, ~5.6 s)
add("intro.open", { on: "intro", pri: 1, when: { sessionFirst: true }, energy: 2, invites: "intro.val" }, "rick", [
  [R("[excited] Welcome to the mud pit!"), R("{A}…", 0.2), R("against {B}!", 0.1)],
]);
add("intro", { on: "intro", pri: 1, energy: 2, invites: "intro.val" }, "rick", [
  [R("{A}…"), R("against {B}!", 0.1)],
  [R("It's {A}…"), R("versus {B}!", 0.1)],
]);
add("intro.challenger", { on: "challenger", pri: 1, energy: 2 }, "rick", [[R("[excited] We have a challenger!"), R("It's {B}…", 0.2)]]);

add("iv.stake", { on: "intro.val", pri: 1, when: { staked: true } }, "val", [
  "There's SOL on the line in this one. Devnet SOL, but still. [chuckles]",
  "Real stakes. Well, devnet stakes.",
]);
add("iv.first", { on: "intro.val", pri: 1, when: { firstMatch: true, herd: "geckos" } }, "val", [
  "For anyone new, every gecko is a coin. When its price moves, it pulls.",
]);
add("iv.first.dogs", { on: "intro.val", pri: 1, when: { firstMatch: true, herd: "dogs" } }, "val", [
  "For anyone new, every dog is a coin. When its price moves, it pulls.",
]);
add("iv.first.cats", { on: "intro.val", pri: 1, when: { firstMatch: true, herd: "cats" } }, "val", [
  "For anyone new, every cat is a coin. When its price moves, it pulls.",
]);
add("iv.first.frogs", { on: "intro.val", pri: 1, when: { firstMatch: true, herd: "frogs" } }, "val", [
  "For anyone new, every frog is a coin. When its price moves, it pulls.",
]);
add("iv.first.mixed", { on: "intro.val", pri: 1, when: { firstMatch: true, herd: "mixed" } }, "val", [
  "For anyone new, every animal on that rope is a coin. When its price moves, it pulls.",
]);
add("iv.revenge", { on: "intro.val", pri: 1, when: { rematch: true, revenge: true } }, "val", ["Round two, Rick. And somebody wants revenge.", "It's a rematch. Same opponent, brand-new prices."]);
add("iv.rematch", { on: "intro.val", pri: 1, when: { rematch: true } }, "val", ["They're back for more. Same opponent, fresh prices."]);
add("iv.streak", { on: "intro.val", pri: 1, when: { streakMin: 3 } }, "val", ["Three wins in a row coming into this one. Somebody stop them."]);
add("iv.dex", { on: "intro.val", pri: 1, when: { persona: "degen-dex" } }, "val", [
  "It's Degen Dex, Rick. Memecoins, maximum chaos, no stop-loss.",
  "Degen Dex only picks the wildest memecoins. So, buckle up.",
]);
add("iv.stella", { on: "intro.val", pri: 1, when: { persona: "steady-stella" } }, "val", [
  "That's Steady Stella. Blue chips, every single time.",
  "Stella's plan never changes. Big coins, no drama.",
]);
add("iv.momo", { on: "intro.val", pri: 1, when: { persona: "momo" } }, "val", [
  "Momo picked whatever moved in the last fifteen minutes. Let's see if the trend holds.",
  "Momo chases the hot coins. The question is, are they still hot?",
]);
add("iv.cleo", { on: "intro.val", pri: 1, when: { persona: "contra-cleo" } }, "val", [
  "Contra Cleo bought the biggest dips on the board. It's bounce, or bust.",
  "Cleo buys what everyone else is selling. Brave, I'll give her that.",
]);
add("iv.rex", { on: "intro.val", pri: 1, when: { persona: "rando-rex" } }, "val", [
  "Rando Rex picked these with his tail, Rick. Literally. [chuckles]",
  "It's Rando Rex. No research, no fear, just tail.",
]);
add("iv.mvb", { on: "intro.val", pri: 1, when: { matchup: "memeVsBlue" } }, "val", ["Memecoins against blue chips. It's chaos versus a spreadsheet. [chuckles]"]);
add("iv.meme", { on: "intro.val", pri: 1, when: { matchup: "allMeme" } }, "val", ["Memecoins on both sides. So, hold on to your hats."]);
add("iv.blue", { on: "intro.val", pri: 1, when: { matchup: "allBlue" } }, "val", ["Blue chips on both sides. This could be a slow burn."]);
add("iv.pvp", { on: "intro.val", pri: 1, when: { mode: "pvp" } }, "val", ["Two players, one rope. And no computers to blame."]);
add("iv.geckos", { on: "intro.val", pri: 1, when: { herd: "geckos" } }, "val", ["Ten geckos, one rope. Let's see who wants it more."]);
add("iv.dogs", { on: "intro.val", pri: 1, when: { herd: "dogs" } }, "val", ["Ten dogs, one rope. Let's see who wants it more."]);
add("iv.cats", { on: "intro.val", pri: 1, when: { herd: "cats" } }, "val", ["Ten cats, one rope. Let's see who wants it more."]);
add("iv.frogs", { on: "intro.val", pri: 1, when: { herd: "frogs" } }, "val", ["Ten frogs, one rope. Let's see who wants it more."]);
add("iv.mixed", { on: "intro.val", pri: 1, when: { pair: "dog+gecko" }, weight: 2 }, "val", [
  "Dogs against geckos, Rick. Fur against scales.",
  "Dogs on one side, geckos on the other. This should be fun.",
]);
add("iv.catdog", { on: "intro.val", pri: 1, when: { pair: "cat+dog" }, weight: 2 }, "val", ["Cats against dogs, Rick. This one's personal."]);
add("iv.catgecko", { on: "intro.val", pri: 1, when: { pair: "cat+gecko" }, weight: 2 }, "val", ["Cats against geckos. Somebody's getting chased."]);
add("iv.froggecko", { on: "intro.val", pri: 1, when: { pair: "frog+gecko" }, weight: 2 }, "val", ["Frogs against geckos. Sticky fingers on both sides."]);
add("iv.dogfrog", { on: "intro.val", pri: 1, when: { pair: "dog+frog" }, weight: 2 }, "val", ["Dogs against frogs. That's a lot of jumping."]);
add("iv.catfrog", { on: "intro.val", pri: 1, when: { pair: "cat+frog" }, weight: 2 }, "val", ["Cats against frogs. And the cats look hungry."]);
add("iv.any", { on: "intro.val", pri: 1 }, "val", [
  "Prices are live, Rick. Anything can happen.",
  "Two very different teams. Let's see who wakes up first.",
]);

// ───────────────────────────────────────────── kickoff
add("kickoff", { on: "kickoff", pri: 1, energy: 2 }, "rick", [
  "[excited] And we're under way!",
  "[excited] Here we go!",
  "[excited] And they're pulling!",
  "[excited] Away we go!",
  "[excited] And the tug is on!",
]);

// ───────────────────────────────────────────── coin calls (Rick names the coin, then the call)
const heave = (id: string, when: Cond, energy: 1 | 2 | 3, lines: string[], invites: MomentKind = "react.heave", rank = 0) =>
  add(id, { on: "heave", pri: 2, when, energy, invites, rank }, "rick", lines.map((t) => [Rc("hype", t)]));
const slip = (id: string, when: Cond, energy: 1 | 2 | 3, lines: string[], invites: MomentKind = "react.slip", rank = 0) =>
  add(id, { on: "slip", pri: 2, when, energy, invites, rank }, "rick", lines.map((t) => [Rc("down", t)]));

heave("hv.first", { first: true }, 2, ["First pull of the match!", "Gets us started!", "Off the mark!"], "react.heave", 1);
heave("hv.n", { size: "normal" }, 2, ["Nice pull!", "Digs in!", "Pulling hard!", "Gets a grip!", "Leaning back!", "There's a heave!", "Finds some grip!"]);
heave("hv.b", { size: "big" }, 3, ["What a heave!", "Huge pull!", "Big, big heave!", "Look at it go!", "Hauling!"]);
heave("hv.m", { size: "monster" }, 3, ["Monster pull!", "Oh, that's enormous!", "What a haul!", "Unbelievable!"]);
heave("hv.late", { size: ["big", "monster"], phase: "closing" }, 3, ["Right when it matters!", "In the nick of time!"]);
heave("hv.blue", { size: ["big", "monster"], coinBlue: true }, 3, ["The big one moves!", "A blue chip wakes up!"]);
heave("hv.meme", { size: ["big", "monster"], coinMeme: true }, 3, ["Memecoin mayhem!", "Pure chaos!"]);
heave("hv.hot", { hot: true }, 3, ["Again!", "Can't stop pulling!", "Another one! It's carrying the team!"], "react.heave", 2);
heave("hv.rescue", { rescue: true }, 3, ["To the rescue!", "Hauls them back!", "Saves them!"], "react.heave", 2);
heave("hv.tip", { tipped: true }, 3, ["There it is! You called it, Val!", "Val called it!"], "react.tip", 3);
heave("hv.bounce", { bounce: true }, 2, ["Straight back up!", "Bounces right back!"], "react.heave", 1);

slip("sl.first", { first: true }, 2, ["First to slip!", "First one in trouble!"], "react.slip", 1);
slip("sl.n", { size: "normal" }, 2, ["Loses its footing!", "Slipping!", "Gives some ground.", "Loosens its grip!", "Sliding back!", "Wobbles!"]);
slip("sl.b", { size: "big" }, 3, ["Big slip!", "That's a tumble!", "Oh, that hurts!", "Flat on its back!"]);
slip("sl.m", { size: "monster" }, 3, ["Disaster!", "Oh, that's a collapse!", "Face first!"]);
slip("sl.tip", { tipped: true }, 3, ["Val did say it was jumpy!"], "react.tip", 3);
slip("sl.back", { bounce: true }, 2, ["Gives it straight back!", "Can't hold on to it!"], "react.slip", 1);

// ───────────────────────────────────────────── the rope: lead changes, the mud, comebacks
add("ld.first", { on: "lead", pri: 2, when: { firstLead: true }, energy: 2, rank: 1 }, "rick", ["{team} in front!", "{team} {takes/take} the lead!"]);
add("ld", { on: "lead", pri: 2, when: { phase: ["opening", "middle"], lcMin: 1 }, energy: 2, invites: "react.lead" }, "rick", [
  [R("Lead change!"), R("{team} in front!", 0.08)],
  [R("And they swap!"), R("{team} {takes/take} over!", 0.08)],
  [R("It's turned!"), R("{team} in front!", 0.08)],
]);
add("ld.by", { on: "lead", pri: 2, when: { byCoin: true, lcMin: 1, phase: ["opening", "middle"] }, energy: 2, invites: "react.lead", rank: 1 }, "rick", [
  [Rc("hype", "And that turns it!"), R("{team} in front!", 0.08)],
  [Rc("hype", "Swings it!"), R("{team} {takes/take} over!", 0.08)],
]);
add("ld.by.late", { on: "lead", pri: 1, when: { byCoin: true, lcMin: 1, phase: "closing" }, energy: 3, invites: "react.lead", rank: 1 }, "rick", [
  [Rc("hype", "[shouting] That turns it!"), R("{team} in front!", 0.06)],
]);
add("ld.late", { on: "lead", pri: 1, when: { phase: "closing", lcMin: 1 }, energy: 3, invites: "react.lead" }, "rick", [
  [R("[shouting] LEAD CHANGE!"), R("{team} in front!", 0.06)],
  [R("[shouting] Oh, it's turned!"), R("{team} {takes/take} over!", 0.06)],
]);
add("edge", { on: "edge", pri: 1, energy: 3, invites: "react.edge" }, "rick", [
  [R("[tense] Sliding… sliding…"), R("{team} at the edge of the mud!", 0.1)],
  [R("{team}, one step from the mud!")],
  [R("[excited] Toes at the edge!"), R("{team}, one step from the mud!", 0.1)],
]);
add("escape", { on: "escape", pri: 1, energy: 2 }, "rick", [
  [R("And they hold!"), R("{team} {hangs/hang} on!", 0.08)],
  "Toes dug in, right on the edge!",
  "Pulled back from the brink!",
]);
add("comeback", { on: "comeback", pri: 1, energy: 3, invites: "react.comeback" }, "rick", [
  [R("[excited] What a turnaround!"), R("{team} {is/are} back in front!", 0.08)],
  [R("{team} {is/are} back in front!")],
]);
add("ko.threat", { on: "koThreat", pri: 1, energy: 3 }, "rick", ["One more heave and it's over!", "This could be it!", "Hanging on by a toe!", "Right on the brink!"]);
add("dominance", { on: "dominance", pri: 3, energy: 2 }, "rick", [
  [R("{leader} in control!"), V("It's been one-way traffic so far.", 0.3)],
  [R("{leader} in control!"), V("That's control. Pure control.", 0.3)],
  [R("{leader} in control!"), V("They've had a grip on this for a while now.", 0.3)],
]);

// ───────────────────────────────────────────── the clock
add("half.close", { on: "halfway", pri: 2, when: { close: true }, energy: 2 }, "rick", ["Halfway, and there's nothing in it!", "Thirty seconds gone. Still level!"]);
add("half", { on: "halfway", pri: 2, energy: 2 }, "rick", [
  [R("Halfway!"), R("{leader} in front!", 0.1)],
  [R("Thirty seconds left!"), R("{leader} in front!", 0.1)],
]);
add("ten", { on: "ten", pri: 1, energy: 3, invites: "react.ten" }, "rick", ["[excited] Ten seconds! Dig those toes in!", "[excited] Ten seconds to go!", "[excited] Ten seconds left! Here we go!"]);
add("scramble", { on: "scramble", pri: 1, energy: 3, when: { close: true } }, "rick", ["[shouting] It's all on the line!", "[shouting] Final seconds!", "[shouting] Who wants it more?"]);
add("five", { on: "scramble", pri: 1, energy: 3, when: { close: false } }, "rick", ["[excited] Five seconds left!", "[excited] Nearly there!", "[excited] Here comes the whistle!"]);

// ───────────────────────────────────────────── Val's replies
add("rh.blue", { on: "react.heave", pri: 2, when: { coinBlue: true, size: ["big", "monster"] } }, "val", ["For a coin that size, that's an earthquake.", "When the big ones move, the rope moves."]);
add("rh.small", { on: "react.heave", pri: 2, when: { coinBlue: false, size: "monster" } }, "val", ["And that's why you don't sleep on the small ones."]);
add("rh.meme", { on: "react.heave", pri: 2, when: { coinMeme: true } }, "val", ["That's memecoins for you, Rick. Never boring."]);
add("rh", { on: "react.heave", pri: 2 }, "val", ["That's a proper pull.", "Oh, I like that.", "Didn't see that coming.", "Well, look at that."]);
add("rs.meme", { on: "react.slip", pri: 2, when: { coinMeme: true } }, "val", ["Memecoins giveth, memecoins taketh away."]);
add("rs", { on: "react.slip", pri: 2 }, "val", ["Oof. That'll sting.", "Ouch.", "Not ideal.", "They'll want that one back."]);
add("rt", { on: "react.tip", pri: 2 }, "val", ["[chuckles] Told you.", "Jumpy. I said jumpy.", "You're welcome, Rick."]);
add("rl.4", { on: "react.lead", pri: 2, when: { lcMin: 4 } }, "val", ["I've lost count. What a tug."]);
add("rl.3", { on: "react.lead", pri: 2, when: { lcMin: 3 } }, "val", ["That's the third lead change already. Neither side's giving an inch.", "Back and forth, back and forth."]);
add("rl.2", { on: "react.lead", pri: 2, when: { lcMin: 2, lcMax: 2 } }, "val", ["That's the second lead change already."]);
add("rl.late", { on: "react.lead", pri: 1, when: { phase: "closing" } }, "val", ["What a time to do it.", "Timing is everything."]);
add("rl", { on: "react.lead", pri: 2 }, "val", ["And just like that, it's turned.", "Game on."]);
add("re", { on: "react.edge", pri: 1 }, "val", ["They need a hero now. Anyone.", "This is getting muddy.", "They need a coin to wake up. Any coin.", "Deep breaths."]);
add("rc.edge", { on: "react.comeback", pri: 1, when: { edgeEver: true } }, "val", ["Remember when they were one step from the mud? Look at them now.", "From the edge to the lead. That's a tug of war."]);
add("rc", { on: "react.comeback", pri: 1, when: { edgeEver: false } }, "val", ["They were well behind a moment ago. Look at them now."]);
add("rc.gecko", { on: "react.comeback", pri: 1, when: { edgeEver: false, sideAnimal: "gecko" } }, "val", ["Never count a gecko out."]);
add("rc.dog", { on: "react.comeback", pri: 1, when: { edgeEver: false, sideAnimal: "dog" } }, "val", ["Never count a dog out."]);
add("rc.cat", { on: "react.comeback", pri: 1, when: { edgeEver: false, sideAnimal: "cat" } }, "val", ["Never count a cat out."]);
add("rc.frog", { on: "react.comeback", pri: 1, when: { edgeEver: false, sideAnimal: "frog" } }, "val", ["Never count a frog out."]);
add("rten", { on: "react.ten", pri: 1, when: { close: true } }, "val", ["It's anybody's game.", "Don't blink.", "Nerves now."]);

// ───────────────────────────────────────────── quiet spells: analysis and chat (P3)
const lull = (id: string, topic: string, when: Cond, who: "rick" | "val", lines: (string | Turn[])[], coin?: Unit["coin"]) =>
  add(id, { on: "lull", pri: 3, when, topic, coin }, who, lines);

lull("tip.1h", "tip", { phase: "opening", tip: "none", tipFrom: "1h" }, "val", [
  [Vc("calm", "Keep an eye on that one, Rick. It's been jumpy all hour.", 0), R("Noted!", 0.25)],
  [Vc("calm", "That's one to watch. It's been busy this past hour.", 0), R("Eyes on it!", 0.25)],
], "tip");
lull("tip.24h", "tip", { phase: "opening", tip: "none", tipFrom: "24h" }, "val", [
  [Vc("calm", "Keep an eye on that one. It's been restless all day.", 0), R("Noted!", 0.25)],
  [Vc("calm", "That's my pick to move first. It's been jumpy all day.", 0), R("Bold!", 0.25)],
], "tip");
lull("fact.up", "fact", { fact: "up" }, "val", [[Vc("calm", "It was up big today, before this even started.")], [Vc("calm", "It's already had a big day. Anything left in the tank?")]], "fact");
lull("fact.down", "fact", { fact: "down" }, "val", [[Vc("calm", "It had a rough day before this one started.")], [Vc("calm", "It's down a lot today. Looking for a bounce.")]], "fact");
lull("fact.quiet", "fact", { fact: "quiet" }, "val", [[Vc("calm", "It's barely moved all day. Can it wake up now?")]], "fact");
lull("fact.big", "fact", { fact: "biggest" }, "val", [[Vc("calm", "That's the heavyweight out there.")], [Vc("calm", "It's the biggest coin on the field.")]], "fact");
lull("fact.small", "fact", { fact: "smallest", herd: "geckos" }, "val", [[Vc("calm", "It's the smallest gecko out there. Don't let that fool you.")]], "fact");
lull("fact.small.coin", "fact", { fact: "smallest", herd: ["dogs", "cats", "frogs", "mixed"] }, "val", [[Vc("calm", "It's the smallest coin out there. Don't let that fool you.")]], "fact");
lull("carry", "carry", { carrying: true }, "val", [[Vc("calm", "It's doing all the heavy lifting.")], [Vc("calm", "It's carrying that whole team.")]], "carry");
lull("rule.first", "rule", { firstMatch: true }, "val", [
  [V("Quick tip for anyone new. It's not the size of the move, it's the surprise."), R("Surprise pulls!", 0.25)],
]);
lull("rule", "rule", { blueHeave: true }, "rick", [
  [R("Val, how does a tiny move pull that hard?"), V("Ah, it's not the size of the move, Rick. It's the surprise. When a sleepy coin wakes up, it pulls.", 0.3), R("Surprise pulls! I love it.", 0.25)],
  [R("A big coin, barely moving, and the rope flies. Explain that, Val."), V("Well, every coin is measured against its own normal. So for a steady coin, a small move is a shock.", 0.3)],
]);
const persona = (p: string, short: string, ask: string, good: string[], bad: string[]) => {
  lull(`p.${short}.w`, "persona", { persona: p, personaState: "working", phase: "middle" }, "rick", good.map((g) => [R(ask), V(g, 0.3)]));
  lull(`p.${short}.s`, "persona", { persona: p, personaState: "struggling", phase: "middle" }, "rick", bad.map((b) => [R(ask), V(b, 0.3)]));
};
persona("degen-dex", "dex", "Val, are Dex's memecoins delivering?", ["Oh, they're wide awake. The chaos is working."], ["They're fast asleep. Not what Dex ordered."]);
persona("steady-stella", "stella", "Is Stella's plan working, Val?", ["So far, yes. Nothing flashy, just a grip that never lets go."], ["Not yet. Steady is one thing, asleep is another."]);
persona("momo", "momo", "Is Momo's trend-chasing paying off?", ["So far, yes. The hot coins are still hot."], ["Not really. The hot coins have cooled right off."]);
persona("contra-cleo", "cleo", "Is Cleo's dip-buying paying off?", ["So far, yes. The coins everyone gave up on are bouncing."], ["Not yet. The dips are still dipping."]);
persona("rando-rex", "rex", "Is Rex's tail-picking working?", ["Somehow, yes. I give up, Rick. [chuckles]"], ["They were picked with a tail. And it shows."]);
lull("p.even", "persona", { mode: "cpu", personaState: "even", phase: "middle" }, "val", ["The computer's holding its own. So far."]);
lull("mu.mvb", "matchup", { matchup: "memeVsBlue", phase: ["opening", "middle"] }, "val", ["So, wild memecoins against steady blue chips. One of these plans is about to look very smart."]);
lull("mu.meme", "matchup", { matchup: "allMeme", phase: ["opening", "middle"] }, "val", ["It's all memecoins out there. This could swing at any second."]);
lull("mu.blue", "matchup", { matchup: "allBlue", phase: ["opening", "middle"] }, "val", ["Blue chips everywhere. So it's small moves, big pulls."]);
lull("mu.bvs", "matchup", { matchup: "bigVsSmall", phase: ["opening", "middle"] }, "val", ["Big coins against small ones. The small ones swing harder, but the rules even it out."]);
lull("close", "close", { close: true, phase: ["opening", "middle"] }, "val", ["There's nothing in it. Could go either way.", "It's inches between them."]);
lull("close.r", "close", { close: true, phase: ["opening", "middle"] }, "rick", ["Tight as you like!", "Neither side giving an inch!"]);
lull("banter.nap", "banter", { quiet: true, danger: false, herd: "geckos" }, "rick", [[R("Quiet out there."), V("The market's having a nap. Geckos don't mind, though. They're cold-blooded.", 0.3)]]);
lull("banter.nap.dogs", "banter", { quiet: true, danger: false, herd: "dogs" }, "rick", [[R("Quiet out there."), V("The market's having a nap. And honestly, the dogs could use one too.", 0.3)]]);
lull("banter.nap.cats", "banter", { quiet: true, danger: false, herd: "cats" }, "rick", [[R("Quiet out there."), V("The market's having a nap. Honestly, so are the cats.", 0.3)]]);
lull("banter.nap.frogs", "banter", { quiet: true, danger: false, herd: "frogs" }, "rick", [[R("Quiet out there."), V("The market's having a nap. The frogs are just sitting there, blinking.", 0.3)]]);
lull("banter.nap.mixed", "banter", { quiet: true, danger: false, pair: "dog+gecko" }, "rick", [[R("Quiet out there."), V("The market's having a nap. The geckos love it. The dogs, not so much.", 0.3)]]);
lull("banter.pick", "banter", { phase: ["opening", "middle"], danger: false }, "rick", [[R("Val, who've you got?"), V("I never pick, Rick. That's how I stay right.", 0.3), R("[laughs] Coward!", 0.15)]]);
lull("banter.bonk", "banter", { bonk: true, danger: false }, "rick", [[R("Come on, BONK… I mean, nobody in particular."), V("Very neutral, Rick.", 0.25)]]);
lull("banter.calm", "banter", { memeHeavy: true, quiet: true, danger: false }, "val", [[V("For memecoins, this is suspiciously calm."), R("Don't jinx it!", 0.2)]]);
lull("danger", "danger", { danger: true }, "rick", ["Can they hold on?", "Hanging on by their toes!", "Still right on the edge!"]);
lull("danger.v", "danger", { danger: true, phase: ["opening", "middle"] }, "val", ["They need something to move. Anything.", "One more slip and that's it."]);
lull("st.open", "status", { phase: "opening", danger: false }, "val", ["It's early days.", "Neither side has found a rhythm yet.", "Everyone's feeling each other out."]);
lull("st.open.r", "status", { phase: "opening", danger: false }, "rick", ["Plenty of time left!", "Toes dug in on both sides!"]);
lull("st.mid", "status", { phase: "middle", danger: false }, "rick", ["Still all to play for!", "Rope's tight!", "Who blinks first?"]);
lull("st.mid.v", "status", { phase: "middle", danger: false }, "val", ["Patience. Somebody will blink.", "This is where it gets interesting.", "This is the quiet before the storm."]);
lull("st.close", "status", { phase: "closing" }, "rick", ["[excited] Here we go!", "[excited] Final stretch!", "[excited] Hold on tight!", "[excited] It's going to the wire!"]);

// ───────────────────────────────────────────── the finish (P0)
add("ko", { on: "ko", pri: 0, energy: 3, invites: "verdict" }, "rick", [
  [R("[shouting] And it's a knockout!"), R("{loser}, into the mud!", 0.12)],
  [R("[shouting] Knockout!"), R("{loser}, into the mud!", 0.12)],
  [R("[shouting] Into the mud they go!"), R("It's a knockout!", 0.12)],
]);
add("ft", { on: "fulltime", pri: 0, energy: 3, invites: "verdict" }, "rick", [
  [R("[excited] That's full time!"), R("{winner} {wins/win} it!", 0.12)],
  [R("[excited] And that's the whistle!"), R("{winner} {takes/take} it!", 0.12)],
]);
add("ft.narrow", { on: "fulltime", pri: 0, energy: 3, invites: "verdict", when: { narrow: true } }, "rick", [
  [R("[excited] That's full time!"), R("{winner} {wins/win} it!", 0.12), R("By a whisker!", 0.12)],
]);
add("draw", { on: "draw", pri: 0, energy: 3, invites: "verdict" }, "rick", [
  [R("[excited] The rope's snapped!"), R("It's a draw!", 0.12)],
  [R("[excited] Nothing between them!"), R("It's a draw!", 0.12)],
]);
const verdict = (id: string, story: Cond["story"], lines: string[]) => {
  add(`${id}.mvp`, { on: "verdict", pri: 0, when: { story, mvp: true }, coin: "mvp", invites: "signoff" }, "val", lines.map((l, i) => [V(l), Vc("calm", ["Take a bow.", "That's your player of the match.", "It carried them home."][i % 3], 0.35)]));
  // a dog team's star gets a dog's praise
  add(`${id}.mvp.dog`, { on: "verdict", pri: 0, when: { story, mvp: true, winnerAnimal: "dog" }, coin: "mvp", invites: "signoff" }, "val", lines.map((l, i) => [V(l), Vc("calm", ["Good dog.", "Somebody give that dog a treat.", "Very good dog."][i % 3], 0.35)]));
  add(`${id}.mvp.cat`, { on: "verdict", pri: 0, when: { story, mvp: true, winnerAnimal: "cat" }, coin: "mvp", invites: "signoff" }, "val", lines.map((l, i) => [V(l), Vc("calm", ["Good kitty.", "Somebody give that cat a fish.", "Nine lives, one win."][i % 3], 0.35)]));
  add(`${id}.mvp.frog`, { on: "verdict", pri: 0, when: { story, mvp: true, winnerAnimal: "frog" }, coin: "mvp", invites: "signoff" }, "val", lines.map((l, i) => [V(l), Vc("calm", ["What a frog.", "That frog can really pull.", "Hoppy days."][i % 3], 0.35)]));
  add(id, { on: "verdict", pri: 0, when: { story }, invites: "signoff" }, "val", lines);
};
verdict("v.ko", "ko", ["Straight into the mud. Somebody fetch a towel.", "As clean a knockout as you'll see.", "No coming back from that."]);
verdict("v.comeback", "comeback", ["From one step off the mud to the win. Remarkable.", "They were nearly in the mud. Look at them now."]);
verdict("v.lastgasp", "lastgasp", ["Stolen right at the death.", "Won it in the final seconds. Cruel, but brilliant."]);
verdict("v.seesaw", "seesaw", ["What a tug of war. Lead changes everywhere.", "That's one to watch twice."]);
verdict("v.wire", "wire", ["In front from the first pull to the last. That's how it's done.", "They never looked back."]);
verdict("v.narrow", "narrow", ["That could've gone either way.", "Tiny margins, Rick. Tiny margins."]);
verdict("v.dominant", "dominant", ["That was comfortable in the end.", "It was never really in doubt."]);
verdict("v.plain", "plain", ["That was a good, honest tug.", "They earned that one."]);
add("v.draw", { on: "verdict", pri: 0, when: { story: "draw" }, invites: "signoff" }, "val", ["Nothing between them. It's honours even.", "A draw. And both teams need a lie down. [chuckles]"]);
add("v.tip", { on: "verdict.tip", pri: 0, when: { tip: "missed" }, coin: "tip", invites: "signoff" }, "val", [[Vc("calm", "It never woke up. I take it all back.")]]);
add("signoff", { on: "signoff", pri: 0, energy: 2 }, "rick", ["[excited] What a tug!", "[excited] Brilliant stuff!", "[excited] Mud everywhere!", "[excited] What a match!"]);

// ───────────────────────────────────────────── hand-overs and interruptions
add("prompt", { on: "prompt", pri: 3, energy: 2 }, "rick", ["Val, what are you seeing?", "What do you make of it, Val?", "Talk to me, Val.", "Val?"]);
add("int", { on: "interrupt", pri: 1, energy: 3 }, "rick", ["Sorry, Val!", "Hold that thought!", "Whoa, whoa!", "Oh, wait!"]);
add("pick", { on: "pickup", pri: 3 }, "val", ["[chuckles] Anyway. As I was saying.", "Anyway. Where was I?", "Right. As I was saying."]);

export const BANK: readonly Unit[] = bank;
