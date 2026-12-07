import { createHash } from "node:crypto";
import { config } from "../config.js";
import type { Breach } from "../policy/policies.js";
import type { Fact } from "./facts.js";
import { verifyNote } from "./verify.js";

const SYSTEM = `You are an incident analyst for Solana token holdings. Write short lines, one idea per line, with a blank line between topics and \u2022 for lists (max about 10 lines).
Rules: use ONLY numbers from the FACTS list, copied as shown, and cite each with [F#]. Never invent, estimate or round a number.
If a fact is missing, say it could not be checked. Describe observations only. Do not state or imply who caused the event or why, and do not call anything a scam or rug.
End by saying what could not be established.`;

async function askClaude(user: string): Promise<string | null> {
  if (!config.anthropicKey) return null;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": config.anthropicKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: config.anthropicModel, max_tokens: 500, system: SYSTEM, messages: [{ role: "user", content: user }] }),
  });
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 120)}`);
  const j: any = await res.json();
  return (j.content ?? []).map((c: any) => c.text ?? "").join("").trim() || null;
}

/** Deterministic note built straight from the fact table; passes the verifier by construction. */
export function templateNote(b: Breach, facts: Fact[], gaps: string[]): string {
  const by = (label: string) => facts.find((f) => f.label === label);
  const cite = (f?: Fact) => (f ? ` [${f.id}]` : "");
  const out: string[] = [`${b.summary}.`];
  const n = by("recent trades analysed"), buys = by("buy trades"), sells = by("sell trades");
  const bv = by("buy volume (recent trades)"), sv = by("sell volume (recent trades)");
  if (n && buys && sells) out.push("", `Recent trades (${n.display} analysed${cite(n)}):`,
    `• ${buys.display} buys${cite(buys)}, ${sells.display} sells${cite(sells)}`,
    `• ${bv?.display ?? "n/a"} bought${cite(bv)} vs ${sv?.display ?? "n/a"} sold${cite(sv)}`);
  const le = by("recent liquidity events"), lr = by("liquidity removals among them"), lrv = by("liquidity removed (recent events)"), lav = by("liquidity added (recent events)");
  if (le && lr && lrv) out.push("", "Liquidity events:",
    `• ${lr.display} removals${cite(lr)} among ${le.display} recent events${cite(le)}`,
    `• ${lrv.display} removed${cite(lrv)} vs ${lav?.display ?? "n/a"} added${cite(lav)}`);
  const hi = by("24h pool high"), lo = by("24h pool low");
  if (hi && lo) out.push("", "24h pool price range:", `• ${lo.display}${cite(lo)} to ${hi.display}${cite(hi)}`);
  const sh = by("share of wallet");
  if (sh) out.push("", "Position size:", `• ${sh.display} of the wallet's priced value${cite(sh)}`);
  if (gaps.length) out.push("", "Could not check:", ...gaps.map((g) => `• ${g}`));
  out.push("", "This is an observation from CoinGecko and Solana data. It does not establish who caused it or why.");
  return out.join("\n");
}

export interface NoteResult { note: string; mode: "claude" | "template"; verified: boolean; rejected: string[]; hash: string }

export async function writeNote(b: Breach, facts: Fact[], gaps: string[]): Promise<NoteResult> {
  const rejected: string[] = [];
  const factText = facts.map((f) => `${f.id}: ${f.label} = ${f.display} (evidence ${f.evidenceId ?? "n/a"})`).join("\n");
  const base = `Policy: ${b.policy}\nSummary: ${b.summary}\nFACTS:\n${factText}\nGAPS: ${gaps.join("; ") || "none"}`;
  let mode: NoteResult["mode"] = "template";
  let note = "";

  if (config.anthropicKey) {
    try {
      let draft = await askClaude(base);
      for (let attempt = 0; draft && attempt < 2; attempt++) {
        const v = verifyNote(draft, facts);
        if (v.ok) { note = draft; mode = "claude"; break; }
        rejected.push(...v.unsupported);
        draft = await askClaude(`${base}\n\nYour previous draft used values not in FACTS: ${v.unsupported.join(", ")}. Rewrite using only FACTS numbers with [F#] citations.`);
      }
    } catch (e) { rejected.push("llm error: " + (e as Error).message); }
  }
  if (!note) note = templateNote(b, facts, gaps);

  const verified = verifyNote(note, facts).ok;
  const hash = createHash("sha256").update(note + JSON.stringify(facts)).digest("hex");
  return { note, mode, verified, rejected, hash };
}
