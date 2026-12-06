import type { Fact } from "./facts.js";

const NUM = /(?<![A-Za-z0-9_])\$?\d[\d,]*\.?\d*\s?[KMB]?x?(?![\w])/g;

function parse(tok: string): number {
  const t = tok.replace(/[$,\s]/g, "");
  const m = t.match(/^([\d.]+)([KMB])?/);
  if (!m) return NaN;
  const mult = m[2] === "K" ? 1e3 : m[2] === "M" ? 1e6 : m[2] === "B" ? 1e9 : 1;
  return parseFloat(m[1]!) * mult;
}

/** Independent of the model: every number in the note must match a fetched fact, and every [F#] must exist. */
export function verifyNote(note: string, facts: Fact[]): { ok: boolean; unsupported: string[] } {
  const unsupported: string[] = [];
  const ids = new Set(facts.map((f) => f.id));
  for (const m of note.matchAll(/\[(F\d+)\]/g)) if (!ids.has(m[1]!)) unsupported.push(`unknown citation ${m[1]}`);

  const stripped = note
    .replace(/\[F\d+\]/g, " ")
    .replace(/\b[A-Za-z0-9]{2,6}\.\.[A-Za-z0-9]{2,6}\b/g, " ")
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, " ")
    .replace(/\b\d+\s?(h|hr|hrs|m|min|mins|minutes|hours|s)\b/gi, " ");

  for (const m of stripped.matchAll(NUM)) {
    const raw = m[0].trim();
    const n = parse(raw);
    if (Number.isNaN(n)) continue;
    const ok = facts.some((f) => {
      const a = Math.abs(n), b = Math.abs(f.value);
      return Math.abs(a - b) <= Math.max(0.01 * b, 0.051);
    });
    if (!ok) unsupported.push(raw);
  }
  return { ok: unsupported.length === 0, unsupported };
}
