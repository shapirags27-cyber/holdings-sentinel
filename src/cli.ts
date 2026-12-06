import { config } from "./config.js";
import { buildSnapshot } from "./snapshot.js";
import { usd, pct, short } from "./format.js";

const args = process.argv.slice(2);
const address = args.find((a) => !a.startsWith("--"));
const showAll = args.includes("--all");
if (!address) { console.error("Usage: npm run holdings -- <address> [--all]"); process.exit(1); }

const MIN_USD = 1;
const s = await buildSnapshot(address, config.maxPoolLookups, MIN_USD);
const shown = s.positions.filter((p) => showAll || (p.value ?? 0) >= MIN_USD);
const hidden = s.positions.length - shown.length;
const unpriced = s.positions.filter((p) => p.value == null).length;

console.log(`\nWallet ${short(address)}  total ${usd(s.total)}`);
console.log(`${s.positions.length} holdings; ${hidden} hidden (<${usd(MIN_USD)} or unpriced: ${unpriced}). Use --all to show.`);
for (const w of s.warnings) console.log("WARN " + w);
console.log("");
for (const p of shown) {
  const h = p.holding, m = p.market;
  console.log(`${short(h.mint)} ${h.program}  ${usd(p.value)} (${pct(p.share)})`);
  console.log(`  price ${usd(m?.priceUsd)}  24h ${pct(m?.priceChange24hPct)}  vol ${usd(m?.volume24hUsd)}  [${m?.evidenceId}]`);
  if (p.pool) console.log(`  pool ${p.pool.name} liq ${usd(p.pool.liquidityUsd)}  [${p.pool.evidenceId}]`);
  if (p.safety) console.log(`  mint auth ${p.safety.mintAuthority ? short(p.safety.mintAuthority) : "renounced"}  [${p.safety.evidenceId}]`);
}
console.log("\nEvidence: data/evidence.jsonl | Market data by CoinGecko (https://www.coingecko.com/en/api)");
