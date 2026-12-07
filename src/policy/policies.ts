import type { Obs } from "../db/db.js";
import { usd, pct, short, label } from "../format.js";

export interface PolicyConfig {
  liquidityDropPct: number; priceMovePct: number; volumeSpikeX: number;
  exposurePct: number; minPositionUsd: number; windowSec: number; cooldownSec: number;
}
export const DEFAULT_POLICY: PolicyConfig = {
  liquidityDropPct: 20, priceMovePct: 15, volumeSpikeX: 3, exposurePct: 50,
  minPositionUsd: 5, windowSec: 900, cooldownSec: 6 * 3600,
};

// Assets where an active mint authority or large share is expected, not a red flag.
export const EXPECTED = new Set([
  "So11111111111111111111111111111111111111112",  // wSOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH", // CASH (Phantom stablecoin)
]);

export interface Breach { mint: string; policy: string; summary: string; metrics: Record<string, number | string | null>; evidence: string[]; priority: number }

/** Deterministic policy checks. Priority = share of wallet value affected (0-100). */
export function evaluate(cur: Obs[], prev: Map<string, Obs>, cfg: PolicyConfig): Breach[] {
  const out: Breach[] = [];
  for (const o of cur) {
    if ((o.value ?? 0) < cfg.minPositionUsd) continue;
    const p = prev.get(o.mint);
    const priority = o.share ?? 0;
    const ev = [...o.evidence, ...(p?.evidence ?? [])];
    const name = label(o.mint);

    if (p && p.pool && p.pool === o.pool && p.liquidity && o.liquidity != null) {
      const drop = ((p.liquidity - o.liquidity) / p.liquidity) * 100;
      if (drop >= cfg.liquidityDropPct)
        out.push({ mint: o.mint, policy: "liquidity_drop", priority, evidence: ev,
          summary: `${name} pool liquidity fell ${pct(drop)}: ${usd(p.liquidity)} -> ${usd(o.liquidity)}`,
          metrics: { before: p.liquidity, after: o.liquidity, dropPct: drop, pool: o.pool } });
    }
    if (p && p.price && o.price != null) {
      const mv = ((o.price - p.price) / p.price) * 100;
      if (Math.abs(mv) >= cfg.priceMovePct)
        out.push({ mint: o.mint, policy: "price_move", priority, evidence: ev,
          summary: `${name} price moved ${pct(mv)}: ${usd(p.price)} -> ${usd(o.price)}`,
          metrics: { before: p.price, after: o.price, movePct: mv } });
    }
    if (p && p.volume24h && o.volume24h != null) {
      const x = o.volume24h / p.volume24h;
      if (x >= cfg.volumeSpikeX)
        out.push({ mint: o.mint, policy: "volume_spike", priority, evidence: ev,
          summary: `${name} 24h volume is ${x.toFixed(1)}x higher: ${usd(p.volume24h)} -> ${usd(o.volume24h)}`,
          metrics: { before: p.volume24h, after: o.volume24h, multiple: x } });
    }
    const active = o.mintAuth !== "renounced" && o.mintAuth !== "unknown";
    if (!EXPECTED.has(o.mint)) {
      if (p && p.mintAuth !== o.mintAuth && p.mintAuth !== "unknown" && o.mintAuth !== "unknown")
        out.push({ mint: o.mint, policy: "mint_authority_changed", priority: Math.max(priority, 50), evidence: ev,
          summary: `${name} mint authority changed: ${p.mintAuth} -> ${o.mintAuth}`, metrics: { before: p.mintAuth, after: o.mintAuth } });
      else if (active)
        out.push({ mint: o.mint, policy: "mint_authority_active", priority, evidence: ev,
          summary: `${name} mint authority is still active (${short(o.mintAuth)}); supply can be increased`, metrics: { authority: o.mintAuth } });
      if ((o.share ?? 0) >= cfg.exposurePct)
        out.push({ mint: o.mint, policy: "exposure", priority, evidence: ev,
          summary: `${name} is ${pct(o.share)} of wallet value`, metrics: { sharePct: o.share } });
    }
  }
  return out.sort((a, b) => b.priority - a.priority);
}
