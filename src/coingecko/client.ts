import { config } from "../config.js";
import { recordEvidence, type EvidenceRecord } from "../evidence/store.js";

const BASE = config.cgPlan === "pro"
  ? "https://pro-api.coingecko.com/api/v3"
  : "https://api.coingecko.com/api/v3";
const KEY_HEADER = config.cgPlan === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key";

export interface CgResult<T> { data: T; evidence: EvidenceRecord }

const cache = new Map<string, { exp: number; value: CgResult<any> }>();
const inflight = new Map<string, Promise<CgResult<any>>>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET with TTL cache, in-flight dedupe, 429 backoff, and evidence recording. */
export async function cgGet<T = any>(
  path: string,
  params: Record<string, string | number | boolean> = {},
  ttlMs = 30_000,
): Promise<CgResult<T>> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const endpoint = qs ? `${path}?${qs}` : path;

  const hit = cache.get(endpoint);
  if (hit && hit.exp > Date.now()) return hit.value;
  const pending = inflight.get(endpoint);
  if (pending) return pending;

  const p = (async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await fetch(BASE + endpoint, {
        headers: { accept: "application/json", [KEY_HEADER]: config.cgKey },
      });
      if (res.status === 429) {
        const wait = Number(res.headers.get("retry-after") ?? 0) * 1000 || 1000 * 2 ** attempt;
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error(`CoinGecko ${res.status} for ${path}: ${await res.text()}`);
      const body = (await res.json()) as T;
      const value = { data: body, evidence: recordEvidence("coingecko", endpoint, body) };
      cache.set(endpoint, { exp: Date.now() + ttlMs, value });
      return value;
    }
    throw new Error(`CoinGecko rate limit: gave up on ${path}`);
  })().finally(() => inflight.delete(endpoint));

  inflight.set(endpoint, p);
  return p;
}

export interface TokenMarket {
  mint: string;
  priceUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  totalReserveUsd: number | null;
  evidenceId: string;
}

const num = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));

/** Batched prices for many mints in few calls. Missing data stays null, never estimated. */
export async function getTokenMarkets(mints: string[], chunk = 30): Promise<Map<string, TokenMarket>> {
  const out = new Map<string, TokenMarket>();
  const unique = [...new Set(mints)];
  for (let i = 0; i < unique.length; i += chunk) {
    const group = unique.slice(i, i + chunk);
    const { data, evidence } = await cgGet<any>(
      `/onchain/simple/networks/${config.network}/token_price/${group.join(",")}`,
      {
        include_market_cap: true,
        include_24hr_vol: true,
        include_24hr_price_change: true,
        include_total_reserve_in_usd: true,
      },
    );
    const a = data?.data?.attributes ?? {};
    for (const mint of group) {
      out.set(mint, {
        mint,
        priceUsd: num(a.token_prices?.[mint]),
        marketCapUsd: num(a.market_cap_usd?.[mint]),
        volume24hUsd: num(a.h24_volume_usd?.[mint]),
        priceChange24hPct: num(a.h24_price_change_percentage?.[mint]),
        totalReserveUsd: num(a.total_reserve_in_usd?.[mint]),
        evidenceId: evidence.id,
      });
    }
  }
  return out;
}

export interface TopPool {
  poolAddress: string;
  name: string;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  evidenceId: string;
}

/** Highest-volume pool for a token (used as the monitored pool). */
export async function getTopPool(mint: string): Promise<TopPool | null> {
  const { data, evidence } = await cgGet<any>(
    `/onchain/networks/${config.network}/tokens/${mint}/pools`,
    { page: 1, sort: "h24_volume_usd_desc" },
    60_000,
  );
  const p = data?.data?.[0]?.attributes;
  if (!p) return null;
  return {
    poolAddress: p.address,
    name: p.name,
    liquidityUsd: num(p.reserve_in_usd),
    volume24hUsd: num(p.volume_usd?.h24),
    evidenceId: evidence.id,
  };
}
