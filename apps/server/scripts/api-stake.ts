// A staked CPU match through the HTTP API, with a throwaway keypair standing in for the browser wallet:
// the server returns a transaction it has already signed (fees, match, house stake, delegation); the
// "wallet" adds its signature and sends it, exactly like the web app's StakePanel.
import fs from "node:fs";
import WebSocket from "ws";
import { Connection, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction } from "@solana/web3.js";
import { send } from "../src/arena.ts";
const API = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:8798";
const base = new Connection(process.env.BASE_RPC ?? "https://rpc.magicblock.app/devnet", "confirmed");
const operator = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(`${process.env.HOME}/.tug-mb-keys/operator.json`, "utf8"))));
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(2)}s]`, ...a);
const post = (p: string, b: unknown) => fetch(API + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json() as Promise<any>);
const wallet = Keypair.generate();
const keyFile = `/private/tmp/claude-501/s/758315978311/scratchpad/e2e-keys/${wallet.publicKey.toBase58()}.json`;
fs.writeFileSync(keyFile, JSON.stringify(Array.from(wallet.secretKey)));
const STAKE = 0.02 * LAMPORTS_PER_SOL;
await send(base, [SystemProgram.transfer({ fromPubkey: operator.publicKey, toPubkey: wallet.publicKey, lamports: STAKE + 0.005 * LAMPORTS_PER_SOL })], [operator]);
const start = await base.getBalance(wallet.publicKey);
log(`wallet ${wallet.publicKey.toBase58().slice(0, 8)} funded: ${start / 1e9} SOL`);
const roster = ((await (await fetch(API + "/api/roster")).json()) as any).tokens.map((t: any) => t.id) as string[];
const team = roster.sort(() => Math.random() - 0.5).slice(0, 5);
const res = await post("/api/match", { mode: "cpu", team, name: "Team Stake", animal: "cat", wallet: wallet.publicKey.toBase58(), stakeLamports: STAKE });
if (!res.escrow) throw new Error(JSON.stringify(res));
const tx = Transaction.from(Buffer.from(res.escrow.tx, "base64"));
tx.partialSign(wallet);
const sig = await base.sendRawTransaction(tx.serialize());
log("stake sent", sig.slice(0, 12));
const conf = await post("/api/escrow/confirm", { matchId: res.escrow.matchId, sig });
if (!conf.match) throw new Error(JSON.stringify(conf));
const id = conf.match.id;
log(`confirmed · match ${id} · phase ${conf.match.phase}`);
const ws = new WebSocket(API.replace(/^http/, "ws") + "/ws");
let result: any = null;
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("timed out")), 180_000);
  ws.on("open", () => ws.send(JSON.stringify({ type: "sub", matchId: id })));
  ws.on("message", (raw) => {
    const msg = JSON.parse(String(raw));
    if (msg.type === "result") result = msg.result;
    if (msg.type === "state" && msg.match.chain?.finalized) {
      log(`finalized · escrow ${JSON.stringify(msg.match.escrow)}`);
      clearTimeout(timer);
      resolve();
    }
  });
});
ws.close();
const end = await base.getBalance(wallet.publicKey);
const got = end - start;
const want = result.winner === "A" ? STAKE : result.winner === "draw" ? 0 : -STAKE;
log(`result ${result.winner} by ${result.reason} · wallet ${got >= 0 ? "+" : ""}${got / 1e9} SOL (expected ${want / 1e9}) ${got === want ? "✓" : "✗"}`);
// give the SOL back
if (end > 5000) await send(base, [SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: operator.publicKey, lamports: end - 5000 })], [wallet]).catch(() => {});
fs.rmSync(keyFile, { force: true });
process.exit(got === want ? 0 : 1);
