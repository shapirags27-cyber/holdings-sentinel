import { loadOrCreateKey, balanceLamports, anchorMemo, readMemo, memoFor, explorerTx, ANCHOR_CLUSTER } from "./solana/memo.js";
import { b58encode } from "./solana/base58.js";
import { createHash } from "node:crypto";

const [cmd, arg] = process.argv.slice(2);
const kp = loadOrCreateKey();
const address = b58encode(kp.pub);

if (!cmd || cmd === "address") {
  console.log(kp.created ? "Created a new attestation wallet." : "Attestation wallet:");
  console.log("  address: " + address);
  try { console.log(`  balance: ${(await balanceLamports(address)) / 1e9} SOL (${ANCHOR_CLUSTER()})`); } catch (e) { console.log("  balance check failed: " + (e as Error).message); }
  console.log("Send a small amount of SOL (0.01 is plenty) to this address. The secret stays in data/attestation-key.json; never share or commit it.");
} else if (cmd === "test") {
  const hash = createHash("sha256").update("holdings-sentinel connectivity test " + Date.now()).digest("hex");
  const sig = await anchorMemo(memoFor(hash));
  console.log("Anchored. Signature: " + sig + "\n" + explorerTx(sig));
} else if (cmd === "verify" && arg) {
  const r = await readMemo(arg);
  if (!r) console.log("Transaction not found (not confirmed yet, or wrong cluster/RPC).");
  else console.log(`Slot ${r.slot}\nMemo(s): ${r.memos.join(" | ") || "none found"}`);
} else console.log("Usage: npm run attest -- [address|test|verify <signature>]");
