import { createPrivateKey, createPublicKey, sign, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { b58encode, b58decode } from "./base58.js";

export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"; // SPL Memo v2
const KEY_FILE = "data/attestation-key.json";
const PKCS8_ED25519 = Buffer.from("302e020100300506032b657004220420", "hex");

export const ANCHOR_RPC = () => process.env.ANCHOR_RPC_URL || process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
export const ANCHOR_CLUSTER = () => process.env.ANCHOR_CLUSTER || "mainnet-beta";
export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}` + (ANCHOR_CLUSTER() === "mainnet-beta" ? "" : `?cluster=${ANCHOR_CLUSTER()}`);

export interface Keypair { seed: Buffer; pub: Buffer }

/** Loads (or creates) the dedicated attestation wallet. The secret never leaves this file. */
export function loadOrCreateKey(): Keypair & { created: boolean } {
  mkdirSync("data", { recursive: true });
  let created = false;
  if (!existsSync(KEY_FILE)) {
    const seed = randomBytes(32);
    const pub = pubFromSeed(seed);
    writeFileSync(KEY_FILE, JSON.stringify([...seed, ...pub]), { mode: 0o600 });
    try { chmodSync(KEY_FILE, 0o600); } catch { /* best effort */ }
    created = true;
  }
  const arr = JSON.parse(readFileSync(KEY_FILE, "utf8")) as number[];
  const raw = Buffer.from(arr);
  return { seed: raw.subarray(0, 32), pub: raw.subarray(32, 64), created };
}

function pubFromSeed(seed: Buffer): Buffer {
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, seed]), format: "der", type: "pkcs8" });
  const spki = createPublicKey(priv).export({ format: "der", type: "spki" }) as Buffer;
  return spki.subarray(spki.length - 32);
}

const cu16 = (n: number) => (n < 0x80 ? [n] : [(n & 0x7f) | 0x80, n >> 7]);

/** Serialises a legacy transaction with one Memo instruction and signs it. */
export function buildMemoTx(kp: Keypair, memo: string, blockhash: string): { raw: Buffer; signature: string } {
  const data = Buffer.from(memo, "utf8");
  if (data.length > 500) throw new Error("memo too long");
  const message = Buffer.concat([
    Buffer.from([1, 0, 1]),                                    // 1 signer, 0 readonly signed, 1 readonly unsigned (memo program)
    Buffer.from(cu16(2)), kp.pub, Buffer.from(b58decode(MEMO_PROGRAM)),
    Buffer.from(b58decode(blockhash)),
    Buffer.from(cu16(1)),                                      // one instruction
    Buffer.from([1]),                                          // program id index (memo)
    Buffer.from(cu16(1)), Buffer.from([0]),                    // accounts: payer as signer
    Buffer.from(cu16(data.length)), data,
  ]);
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, kp.seed]), format: "der", type: "pkcs8" });
  const sig = sign(null, message, priv);
  return { raw: Buffer.concat([Buffer.from(cu16(1)), sig, message]), signature: b58encode(sig) };
}

async function rpc(method: string, params: unknown[]): Promise<any> {
  const res = await fetch(ANCHOR_RPC(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j: any = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

export async function balanceLamports(address: string): Promise<number> { return (await rpc("getBalance", [address])).value; }

/** Writes `memo` on Solana, paid by the attestation wallet. Returns the transaction signature. */
export async function anchorMemo(memo: string): Promise<string> {
  const kp = loadOrCreateKey();
  const bh = (await rpc("getLatestBlockhash", [{ commitment: "finalized" }])).value.blockhash as string;
  const { raw } = buildMemoTx(kp, memo, bh);
  return (await rpc("sendTransaction", [raw.toString("base64"), { encoding: "base64", preflightCommitment: "confirmed" }])) as string;
}

/** Reads a transaction back and returns its memo text(s). */
export async function readMemo(signature: string): Promise<{ memos: string[]; slot: number; blockTime: number | null } | null> {
  const tx = await rpc("getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
  if (!tx) return null;
  const memos: string[] = [];
  for (const ix of tx.transaction.message.instructions) {
    if (ix.programId === MEMO_PROGRAM && typeof ix.parsed === "string") memos.push(ix.parsed);
  }
  return { memos, slot: tx.slot, blockTime: tx.blockTime ?? null };
}

export const memoFor = (hash: string) => `holdings-sentinel:v1:${hash}`;
