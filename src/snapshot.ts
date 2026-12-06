import { readWallet, readMintSafety, type Holding, type MintSafety } from "./wallet/reader.js";
import { getTokenMarkets, getTopPool, type TokenMarket, type TopPool } from "./coingecko/client.js";

export interface Position {
  holding: Holding;
  market?: TokenMarket;
  value: number | null;
  share: number | null;
  pool?: TopPool | null;
  safety?: MintSafety | null;
}
export interface Snapshot { owner: string; positions: Position[]; total: number; warnings: string[]; zeroAccounts: number }

/** Wallet -> priced positions. Deep lookups (pool + mint authority) only for the biggest positions. */
export async function buildSnapshot(owner: string, deepN: number, minUsd: number): Promise<Snapshot> {
  const warnings: string[] = [];
  const snap = await readWallet(owner);
  warnings.push(...snap.failures.map((f) => "RPC: " + f));

  let markets = new Map<string, TokenMarket>();
  try { markets = await getTokenMarkets(snap.holdings.map((h) => h.mint)); }
  catch (e) { warnings.push("CoinGecko prices: " + (e as Error).message.slice(0, 160)); }

  const positions: Position[] = snap.holdings.map((holding) => {
    const market = markets.get(holding.mint);
    return { holding, market, value: market?.priceUsd != null ? market.priceUsd * holding.amount : null, share: null };
  }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));

  const total = positions.reduce((s, p) => s + (p.value ?? 0), 0);
  for (const p of positions) p.share = p.value != null && total > 0 ? (p.value / total) * 100 : null;

  for (const p of positions.slice(0, deepN)) {
    if (p.value == null || p.value < minUsd) continue;
    const [pool, safety] = await Promise.allSettled([getTopPool(p.holding.mint), readMintSafety(p.holding.mint)]);
    if (pool.status === "fulfilled") p.pool = pool.value; else warnings.push(`pool ${p.holding.mint.slice(0, 6)}: ${pool.reason?.message?.slice(0, 100)}`);
    if (safety.status === "fulfilled") p.safety = safety.value; else warnings.push(`mint ${p.holding.mint.slice(0, 6)}: ${safety.reason?.message?.slice(0, 100)}`);
  }
  return { owner, positions, total, warnings, zeroAccounts: snap.zeroBalanceAccounts };
}
