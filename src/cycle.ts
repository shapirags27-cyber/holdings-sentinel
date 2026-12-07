import { buildSnapshot, type Position } from "./snapshot.js";
import { evaluate, EXPECTED, type Breach, type PolicyConfig } from "./policy/policies.js";
import { prevObs, saveObs, recentIncident, saveIncident, saveNote, type Obs } from "./db/db.js";
import { gatherFacts } from "./investigate/facts.js";
import { writeNote, type NoteResult } from "./investigate/note.js";
import { usd, pct, short, label } from "./format.js";
import { anchorMemo, memoFor, explorerTx } from "./solana/memo.js";

export function toObs(p: Position, ts: number): Obs {
  return {
    ts, mint: p.holding.mint, price: p.market?.priceUsd ?? null, value: p.value, share: p.share,
    pool: p.pool?.poolAddress ?? null, liquidity: p.pool?.liquidityUsd ?? null, volume24h: p.market?.volume24hUsd ?? null,
    mintAuth: p.safety ? (p.safety.mintAuthority ?? "renounced") : "unknown",
    evidence: [p.market?.evidenceId, p.pool?.evidenceId, p.safety?.evidenceId].filter(Boolean) as string[],
  };
}

export interface Investigation { note: NoteResult; evIds: string; anchorSig: string | null }

let anchorDay = "", anchorCount = 0;
const MAX_ANCHORS_PER_DAY = Number(process.env.MAX_ANCHORS_PER_DAY ?? 300);
/** Writes the note hash to Solana (memo). Only verified notes, capped per day, never throws. */
async function maybeAnchor(r: NoteResult): Promise<string | null> {
  if (process.env.ANCHOR !== "1" || !r.verified) return null;
  const day = new Date().toISOString().slice(0, 10);
  if (day !== anchorDay) { anchorDay = day; anchorCount = 0; }
  if (anchorCount >= MAX_ANCHORS_PER_DAY) return null;
  try { const sig = await anchorMemo(memoFor(r.hash)); anchorCount++; return sig; }
  catch (e) { console.log("[anchor] failed: " + (e as Error).message.slice(0, 100)); return null; }
}
async function investigate(b: Breach, o: Obs): Promise<Investigation> {
  const { facts, gaps } = await gatherFacts(b, o);
  const note = await writeNote(b, facts, gaps);
  const evIds = [...new Set(facts.map((f) => f.evidenceId).filter(Boolean))].join(", ");
  return { note, evIds, anchorSig: await maybeAnchor(note) };
}

export function formatAlert(wallet: string, b: Breach, inv: Investigation): string {
  return [
    "\u{1F6A8} HOLDINGS SENTINEL ALERT",
    `Wallet ${short(wallet)}`,
    `Policy: ${b.policy} \u00B7 ${b.priority.toFixed(0)}% of wallet affected`,
    "", "WHAT HAPPENED", inv.note.note,
    "", "\u{1F517} PROOF",
    `Verified: ${inv.note.verified} (${inv.note.mode})`,
    `Evidence: ${inv.evIds}`,
    `Hash: ${inv.note.hash.slice(0, 16)}`,
    ...(inv.anchorSig ? [`Anchored on Solana: ${explorerTx(inv.anchorSig)}`] : []),
    "", "Market data by CoinGecko",
  ].join("\n");
}

export interface Alert { breach: Breach; inv: Investigation | null; text: string }
export interface CycleResult { total: number; watching: number; compared: number; warnings: string[]; alerts: Alert[] }

/** One monitoring pass for one wallet: snapshot, compare to baseline, investigate new breaches. */
export async function runCycle(address: string, cfg: PolicyConfig, deepN: number, maxInv = 3): Promise<CycleResult> {
  const now = Date.now();
  const s = await buildSnapshot(address, deepN, cfg.minPositionUsd);
  const cur = s.positions.filter((p) => (p.value ?? 0) >= cfg.minPositionUsd).map((p) => toObs(p, now));
  const prev = prevObs(address, now - cfg.windowSec * 1000);
  const breaches = evaluate(cur, prev, cfg);
  for (const o of cur) saveObs(address, o);

  const byMint = new Map(cur.map((o) => [o.mint, o]));
  const alerts: Alert[] = [];
  let n = 0;
  for (const b of breaches) {
    if (recentIncident(address, b.mint, b.policy, now - cfg.cooldownSec * 1000)) continue;
    const id = saveIncident(address, b);
    if (n++ >= maxInv) { alerts.push({ breach: b, inv: null, text: `HOLDINGS SENTINEL ALERT\nWallet ${short(address)} | ${b.policy}\n${b.summary}` }); continue; }
    try {
      const inv = await investigate(b, byMint.get(b.mint)!);
      saveNote({ incidentId: id, mode: inv.note.mode, verified: inv.note.verified, note: inv.note.note, facts: [], hash: inv.note.hash, rejected: inv.note.rejected, anchorSig: inv.anchorSig });
      alerts.push({ breach: b, inv, text: formatAlert(address, b, inv) });
    } catch (e) {
      alerts.push({ breach: b, inv: null, text: `HOLDINGS SENTINEL ALERT\nWallet ${short(address)} | ${b.policy}\n${b.summary}\n(investigation failed)` });
    }
  }
  return { total: s.total, watching: cur.length, compared: prev.size, warnings: s.warnings, alerts };
}

function emptyReport(address: string, s: { positions: unknown[]; warnings: string[] }): string {
  const base = `No priced holdings of $1 or more found for ${short(address)}.`;
  if (s.warnings.some((w) => w.startsWith("RPC")))
    return base + "\nI could not read this wallet reliably right now, so I can't tell whether it is empty. Try again in a minute.";
  if (!s.positions.length)
    return base + "\nThis address holds no SOL or tokens. Make sure it is a wallet address (not a token or contract address).";
  return base + `\nIt holds ${s.positions.length} token(s), but all are worth under $1 or have no CoinGecko price (common for airdrop spam). Try a wallet with at least $1 of priced tokens.`;
}

/** Instant report for judges and new users: always ends with a grounded investigation note. */
export async function checkOnce(address: string, cfg: PolicyConfig): Promise<string> {
  const now = Date.now();
  const s = await buildSnapshot(address, 8, 1);
  const priced = s.positions.filter((p) => (p.value ?? 0) >= 1);
  if (!priced.length) return emptyReport(address, s);
  const cur = priced.map((p) => toObs(p, now));
  const flags = evaluate(cur, new Map(), { ...cfg, minPositionUsd: 1 });

  const lines = ["\u{1F6E1}\uFE0F HOLDINGS SENTINEL CHECK", `Wallet ${short(address)}`,
    `Total value: ${usd(s.total)} \u00B7 ${s.positions.length} holdings (${priced.length} priced at $1 or more)`, "", "TOP POSITIONS"];
  priced.slice(0, 5).forEach((p, i) => lines.push(`${i + 1}. ${label(p.holding.mint)}: ${usd(p.value)} (${pct(p.share)})`));
  lines.push("", flags.length ? "\u26A0\uFE0F FLAGS" : "\u2705 NO POLICY FLAGS RIGHT NOW");
  flags.slice(0, 4).forEach((f) => lines.push(`\u2022 ${f.summary}`));

  const target = flags[0] ?? null;
  const pos = target ? priced.find((p) => p.holding.mint === target.mint)! : priced.find((p) => !EXPECTED.has(p.holding.mint)) ?? priced[0]!;
  const b: Breach = target ?? { mint: pos.holding.mint, policy: "status_check", priority: pos.share ?? 0, evidence: toObs(pos, now).evidence,
    summary: `Status check of ${label(pos.holding.mint)} (${usd(pos.value)}, ${pct(pos.share)} of wallet)`, metrics: {} };
  try {
    const inv = await investigate(b, toObs(pos, now));
    lines.push("", `\u{1F50E} INVESTIGATION: ${b.policy}`, inv.note.note, "", "\u{1F517} PROOF",
      `Verified: ${inv.note.verified} (${inv.note.mode})`, `Evidence: ${inv.evIds}`, `Hash: ${inv.note.hash.slice(0, 16)}`);
    if (inv.anchorSig) lines.push(`Anchored on Solana: ${explorerTx(inv.anchorSig)}`);
  } catch (e) { lines.push("", "Investigation failed: " + (e as Error).message.slice(0, 100)); }
  if (s.warnings.length) lines.push("", "Warnings: " + s.warnings.slice(0, 2).join("; "));
  lines.push("", "Market data by CoinGecko");
  return lines.join("\n");
}
