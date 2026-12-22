// End-to-end staked match against the house, as a throwaway devnet test player.
import { Connection, Keypair, Transaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
const API = process.env.API ?? "http://127.0.0.1:8797";
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const j = async (r) => { const b = await r.json(); if (!r.ok) throw new Error(b.error ?? r.status); return b; };
const post = (p, body) => fetch(API + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(j);
const player = Keypair.generate();
const me = player.publicKey.toBase58();
console.log("test player", me);
console.log("faucet", (await post("/api/faucet", { wallet: me })).sig);
await new Promise((r) => setTimeout(r, 2500));
console.log("balance", (await conn.getBalance(player.publicKey)) / LAMPORTS_PER_SOL);
const roster = (await fetch(API + "/api/roster").then(j)).tokens;
const team = roster.slice(0, 5).map((t) => t.id);
const prep = await post("/api/match", { mode: "cpu", team, name: "E2E Gecko", wallet: me, stakeLamports: 0.05 * LAMPORTS_PER_SOL });
const tx = Transaction.from(Buffer.from(prep.escrow.tx, "base64"));
tx.partialSign(player);
const raw = tx.serialize();
const sig = await conn.sendRawTransaction(raw, { maxRetries: 0 });
for (let i = 0; i < 60; i++) {
  const st = (await conn.getSignatureStatuses([sig])).value[0];
  if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") break;
  if (i % 2 === 0) conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
  await new Promise((r) => setTimeout(r, 1000));
}
console.log("create_match", sig);
const conf = await post("/api/escrow/confirm", { matchId: prep.escrow.matchId, sig });
console.log("house joined:", conf.match.escrow.joinTx, "phase", conf.match.phase, "pda", conf.match.escrow.matchPda);
const id = conf.match.id;
for (;;) {
  await new Promise((r) => setTimeout(r, 5000));
  const m = (await fetch(`${API}/api/match/${id}`).then(j)).match;
  process.stdout.write(`${m.phase} D=${m.D.toFixed(2)} escrow=${m.escrow?.state} \n`);
  if (m.phase === "done" && m.escrow?.settleTx) {
    console.log("RESULT", m.result.winner, m.result.reason, "hash", m.result.resultHash.slice(0, 16));
    console.log("settle", m.escrow.settleTx);
    break;
  }
}
console.log("final balance", (await conn.getBalance(player.publicKey)) / LAMPORTS_PER_SOL);
