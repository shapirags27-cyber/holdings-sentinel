import { cgGet } from "../coingecko/client.js";
import { config } from "../config.js";
import { usd, pct } from "../format.js";
import type { Breach } from "../policy/policies.js";
import type { Obs } from "../db/db.js";

export interface Fact { id: string; label: string; value: number; display: string; evidenceId: string | null }

/** Builds the numbered fact table. The note writer may only use numbers that appear here. */
export async function gatherFacts(b: Breach, o: Obs): Promise<{ facts: Fact[]; gaps: string[] }> {
  const facts: Fact[] = [];
  const gaps: string[] = [];
  const add = (label: string, value: number | null | undefined, display: string, evidenceId: string | null) => {
    if (value == null || Number.isNaN(value)) return;
    facts.push({ id: "F" + (facts.length + 1), label, value, display, evidenceId });
  };
  const ev0 = b.evidence[0] ?? null;

  for (const [k, v] of Object.entries(b.metrics)) {
    if (typeof v !== "number") continue;
    const isPct = /pct$/i.test(k);
    add(`${b.policy}.${k}`, Math.abs(v), isPct ? pct(Math.abs(v)) : k === "multiple" ? v.toFixed(1) + "x" : usd(Math.abs(v)), ev0);
  }
  add("position value", o.value, usd(o.value), o.evidence[0] ?? null);
  add("share of wallet", o.share, pct(o.share), o.evidence[0] ?? null);

  if (!o.pool) { gaps.push("no monitored pool for this token"); return { facts, gaps }; }
  const base = `/onchain/networks/${config.network}/pools/${o.pool}`;

  try {
    const { data, evidence } = await cgGet<any>(`${base}/trades`, {}, 20_000);
    const t: any[] = (data?.data ?? []).map((x: any) => x.attributes);
    const usdOf = (x: any) => Number(x.volume_in_usd ?? 0);
    const buys = t.filter((x) => x.kind === "buy"), sells = t.filter((x) => x.kind === "sell");
    if (t.length) {
      const sum = (a: any[]) => a.reduce((s, x) => s + usdOf(x), 0);
      const times = t.map((x) => Date.parse(x.block_timestamp)).filter((n) => !Number.isNaN(n));
      add("recent trades analysed", t.length, String(t.length), evidence.id);
      add("buy trades", buys.length, String(buys.length), evidence.id);
      add("sell trades", sells.length, String(sells.length), evidence.id);
      add("buy volume (recent trades)", sum(buys), usd(sum(buys)), evidence.id);
      add("sell volume (recent trades)", sum(sells), usd(sum(sells)), evidence.id);
      add("largest single trade", Math.max(...t.map(usdOf)), usd(Math.max(...t.map(usdOf))), evidence.id);
      if (times.length > 1) { const m = (Math.max(...times) - Math.min(...times)) / 60000; add("minutes covered by trades", Math.round(m), String(Math.round(m)), evidence.id); }
    } else gaps.push("no recent trades returned");
  } catch (e) { gaps.push("trades unavailable: " + (e as Error).message.slice(0, 80)); }

  try {
    const { data, evidence } = await cgGet<any>(`${base}/ohlcv/hour`, { aggregate: 1, limit: 24 }, 60_000);
    const c: number[][] = data?.data?.attributes?.ohlcv_list ?? [];
    if (c.length) {
      const hi = Math.max(...c.map((x) => x[2]!)), lo = Math.min(...c.map((x) => x[3]!));
      add("24h pool high", hi, usd(hi), evidence.id);
      add("24h pool low", lo, usd(lo), evidence.id);
      if (lo > 0) add("24h high-to-low range", (hi / lo - 1) * 100, pct((hi / lo - 1) * 100), evidence.id);
    } else gaps.push("no OHLCV candles returned");
  } catch (e) { gaps.push("OHLCV unavailable: " + (e as Error).message.slice(0, 80)); }

  try {
    const { data, evidence } = await cgGet<any>(`${base}/liquidity_events`, {}, 30_000);
    const ev: any[] = (data?.data ?? []).map((x: any) => x.attributes);
    const vol = (x: any) => Number(x.volume_in_usd ?? 0);
    const rems = ev.filter((x) => x.kind === "remove"), adds = ev.filter((x) => x.kind === "add");
    if (ev.length) {
      const sum = (a: any[]) => a.reduce((t, x) => t + vol(x), 0);
      add("recent liquidity events", ev.length, String(ev.length), evidence.id);
      add("liquidity removals among them", rems.length, String(rems.length), evidence.id);
      add("liquidity removed (recent events)", sum(rems), usd(sum(rems)), evidence.id);
      add("liquidity added (recent events)", sum(adds), usd(sum(adds)), evidence.id);
      if (rems.length) add("largest single removal", Math.max(...rems.map(vol)), usd(Math.max(...rems.map(vol))), evidence.id);
    } else gaps.push("no recent liquidity events returned for this pool");
  } catch (e) {
    const m = (e as Error).message;
    gaps.push(/ 400 /.test(m) ? "liquidity events are not covered for this pool's DEX (Solana coverage: PumpSwap, Meteora DAMM v2)" : "liquidity events unavailable: " + m.slice(0, 60));
  }

  return { facts, gaps };
}
