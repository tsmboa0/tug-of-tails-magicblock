// Record oracle prices (builds data/oracle-history.json for sigma, changes and sparklines).
import { Connection } from "@solana/web3.js";
import { Oracle } from "../src/oracle.ts";
const o = new Oracle(new Connection(process.env.ROLLUP_RPC ?? "https://devnet-us.magicblock.app", "confirmed"));
o.start(1000);
setInterval(() => console.log(new Date().toISOString().slice(11, 19), JSON.stringify(o.status())), 60_000);
const stop = () => { o.stop(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
