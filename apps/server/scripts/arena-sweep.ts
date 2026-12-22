// Drive matches to closed (call off / settle / finalize). Usage: tsx scripts/arena-sweep.ts <match pubkey>...
import fs from "node:fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { ROLLUPS, sweep } from "../src/arena.ts";
const key = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p.replace(/^~/, process.env.HOME!), "utf8"))));
const operator = key(process.env.OPERATOR_KEY ?? "~/.tug-mb-keys/operator.json");
const base = new Connection(process.env.BASE_RPC ?? "https://rpc.magicblock.app/devnet", "confirmed");
const rollups = Object.fromEntries(Object.entries(ROLLUPS).map(([k, v]) => [k, new Connection(v.rpc, "confirmed")]));
for (const a of process.argv.slice(2)) {
  const r = await sweep(base, rollups, operator, new PublicKey(a), (s) => console.log(`  ${a.slice(0, 8)} ${s}`));
  console.log(`${a}: ${r}`);
}
