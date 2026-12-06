import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";

export interface EvidenceRecord {
  id: string;            // e.g. ev_3f9a1c2b
  source: "coingecko" | "solana-rpc";
  endpoint: string;      // path + query, never includes keys
  fetchedAt: string;     // ISO timestamp
  bodyHash: string;      // sha256 of the raw body
  body: unknown;         // raw response, so the verifier can re-check claims
}

const FILE = "data/evidence.jsonl";
mkdirSync("data", { recursive: true });

/** Append-only evidence log. Every number the agent later states must trace to one of these. */
export function recordEvidence(
  source: EvidenceRecord["source"],
  endpoint: string,
  body: unknown,
): EvidenceRecord {
  const raw = JSON.stringify(body);
  const bodyHash = createHash("sha256").update(raw).digest("hex");
  const fetchedAt = new Date().toISOString();
  const id = "ev_" + createHash("sha256").update(endpoint + fetchedAt + bodyHash).digest("hex").slice(0, 8);
  const rec: EvidenceRecord = { id, source, endpoint, fetchedAt, bodyHash, body };
  appendFileSync(FILE, JSON.stringify(rec) + "\n");
  return rec;
}
