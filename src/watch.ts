import { config } from "./config.js";
import { DEFAULT_POLICY } from "./policy/policies.js";
import { runCycle } from "./cycle.js";
import { sendTelegram } from "./notify/telegram.js";
import { usd, short } from "./format.js";

const args = process.argv.slice(2);
const address = args.find((a) => !a.startsWith("--") && isNaN(Number(a)));
const opt = (name: string, d: number) => { const i = args.indexOf("--" + name); return i >= 0 ? Number(args[i + 1]) : d; };
if (!address) { console.error("Usage: npm run watch -- <address> [--once] [--interval 300] [--window 900]"); process.exit(1); }

const cfg = {
  ...DEFAULT_POLICY,
  windowSec: opt("window", DEFAULT_POLICY.windowSec),
  liquidityDropPct: opt("liq", DEFAULT_POLICY.liquidityDropPct),
  priceMovePct: opt("price", DEFAULT_POLICY.priceMovePct),
  volumeSpikeX: opt("vol", DEFAULT_POLICY.volumeSpikeX),
  minPositionUsd: opt("min", DEFAULT_POLICY.minPositionUsd),
};
const intervalSec = opt("interval", 300);
const once = args.includes("--once");

do {
  try {
    const r = await runCycle(address, cfg, config.maxPoolLookups);
    console.log(`[${new Date().toISOString().slice(11, 19)}] ${short(address)} value ${usd(r.total)} | watching ${r.watching} | compared ${r.compared} | new alerts ${r.alerts.length}`);
    for (const w of r.warnings) console.log("  WARN " + w);
    for (const a of r.alerts) { console.log("  ! " + a.text.replace(/\n/g, "\n    ")); await sendTelegram(a.text); }
  } catch (e) { console.log("cycle failed:", (e as Error).message.slice(0, 200)); }
  if (once) break;
  await new Promise((r) => setTimeout(r, intervalSec * 1000));
} while (true);
