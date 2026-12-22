import { Connection } from "@solana/web3.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Confirm by polling signature status over HTTP (websocket confirmations are unreliable on devnet). */
export async function pollConfirm(conn: Connection, sig: string, lastValidBlockHeight?: number, raw?: Uint8Array): Promise<boolean> {
  for (let i = 0; i < 120; i++) {
    const st = (await conn.getSignatureStatuses([sig]).catch(() => null))?.value[0];
    if (st?.err) throw new Error(`Transaction failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return true;
    if (raw && i % 2 === 0) conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
    if (lastValidBlockHeight && i % 5 === 4) {
      const h = await conn.getBlockHeight("confirmed").catch(() => 0);
      if (h > lastValidBlockHeight) return false;
    }
    await sleep(1000);
  }
  return false;
}

