// Deploy (or upgrade) an SBF program through the upgradeable loader without the CLI's local ELF
// parser (needed for SBPF v3 binaries when the local Solana CLI is older than the cluster).
// Usage: node scripts/deploy-program.mjs <program.so> <program-keypair.json> <payer-keypair.json>
// If the program already exists, the payer must be its upgrade authority and it's upgraded in place.
import fs from "node:fs";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  ComputeBudgetProgram,
  SYSVAR_RENT_PUBKEY,
  SYSVAR_CLOCK_PUBKEY,
  sendAndConfirmTransaction,
} from "@solana/web3.js";

const [soPath, programKpPath, payerPath] = process.argv.slice(2);
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const rpc = process.env.DEPLOY_RPC ?? "https://api.devnet.solana.com";
const conn = new Connection(rpc, "confirmed");
const kp = (p) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p.replace(/^~/, process.env.HOME), "utf8"))));
const program = kp(programKpPath);
const payer = kp(payerPath);
const bin = fs.readFileSync(soPath);
const CHUNK = 900;
const retry = async (f, n = 5) => {
  for (let i = 0; ; i++) {
    try { return await f(); } catch (e) { if (i >= n) throw e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
};
const cuPrice = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20000 });

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

console.log(`program ${program.publicKey.toBase58()} · ${bin.length} bytes · payer ${payer.publicKey.toBase58()}`);
const upgrading = !!(await retry(() => conn.getAccountInfo(program.publicKey)));
if (upgrading) console.log("program exists: upgrading in place");

// 1. buffer account
const buffer = Keypair.generate();
const bufSize = 37 + bin.length;
const bufRent = await conn.getMinimumBalanceForRentExemption(bufSize);
await sendAndConfirmTransaction(conn, new Transaction().add(
  cuPrice,
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: buffer.publicKey, lamports: bufRent, space: bufSize, programId: LOADER }),
  new TransactionInstruction({ programId: LOADER, keys: [{ pubkey: buffer.publicKey, isSigner: false, isWritable: true }, { pubkey: payer.publicKey, isSigner: false, isWritable: false }], data: u32(0) }),
), [payer, buffer]);
console.log(`buffer ${buffer.publicKey.toBase58()}`);

// 2. write chunks (parallel batches, retry failures)
const offsets = [];
for (let o = 0; o < bin.length; o += CHUNK) offsets.push(o);
const writeIx = (o) => new TransactionInstruction({
  programId: LOADER,
  keys: [{ pubkey: buffer.publicKey, isSigner: false, isWritable: true }, { pubkey: payer.publicKey, isSigner: true, isWritable: false }],
  data: Buffer.concat([u32(1), u32(o), u64(Math.min(CHUNK, bin.length - o)), bin.subarray(o, o + CHUNK)]),
});
let pending = offsets;
for (let round = 0; pending.length && round < 6; round++) {
  const failed = [];
  for (let i = 0; i < pending.length; i += 12) {
    const batch = pending.slice(i, i + 12);
    const res = await Promise.allSettled(batch.map((o) => sendAndConfirmTransaction(conn, new Transaction().add(cuPrice, writeIx(o)), [payer], { skipPreflight: true, commitment: "confirmed" })));
    res.forEach((r, k) => r.status === "rejected" && failed.push(batch[k]));
    console.log(`wrote ${Math.min(i + 12, pending.length)}/${pending.length} (round ${round + 1}, failed ${failed.length})`);
  }
  console.log();
  pending = failed;
}
if (pending.length) throw new Error(`${pending.length} chunks failed`);

// 3. verify buffer bytes
const acc = await retry(() => conn.getAccountInfo(buffer.publicKey, "confirmed"));
if (!acc || !Buffer.from(acc.data.subarray(37)).equals(bin)) throw new Error("buffer contents mismatch");
console.log("buffer verified");

// 4. deploy, or upgrade in place
const [programData] = PublicKey.findProgramAddressSync([program.publicKey.toBuffer()], LOADER);
let sig;
if (upgrading) {
  sig = await sendAndConfirmTransaction(conn, new Transaction().add(
    cuPrice,
    new TransactionInstruction({
      programId: LOADER,
      keys: [
        { pubkey: programData, isSigner: false, isWritable: true },
        { pubkey: program.publicKey, isSigner: false, isWritable: true },
        { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: false, isWritable: true }, // spill: the buffer's rent comes back here
        { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      ],
      data: u32(3),
    }),
  ), [payer], { skipPreflight: false });
  console.log(`upgraded: ${sig}`);
} else {
  const maxLen = bin.length + 64 * 1024;
  const progRent = await conn.getMinimumBalanceForRentExemption(36);
  sig = await sendAndConfirmTransaction(conn, new Transaction().add(
    cuPrice,
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: program.publicKey, lamports: progRent, space: 36, programId: LOADER }),
    new TransactionInstruction({
      programId: LOADER,
      keys: [
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        { pubkey: programData, isSigner: false, isWritable: true },
        { pubkey: program.publicKey, isSigner: false, isWritable: true },
        { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
        { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      ],
      data: Buffer.concat([u32(2), u64(maxLen)]),
    }),
  ), [payer, program], { skipPreflight: false });
  console.log(`deployed: ${sig}`);
}
