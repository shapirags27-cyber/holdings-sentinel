import { DEFAULT_POLICY } from "./policy/policies.js";
import { runCycle, checkOnce } from "./cycle.js";
import { addSub, removeSub, listSubs, subCount, walletChats } from "./db/db.js";
import { short, usd } from "./format.js";
import { postJson } from "./notify/http.js";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) { console.error("Set TELEGRAM_BOT_TOKEN in .env"); process.exit(1); }
const API = `https://api.telegram.org/bot${TOKEN}`;
const MAX_PER_CHAT = 3, MAX_GLOBAL = 100, CHECK_COOLDOWN_MS = 45_000;
const INTERVAL_SEC = Number(process.env.MONITOR_INTERVAL_SEC ?? 300);
const MAX_POLLS = Number(process.env.BOT_MAX_POLLS ?? 0); // tests only
const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

async function tg(method: string, body: object): Promise<any> {
  try { return await postJson(`${API}/${method}`, body, 40); }
  catch (e) { console.log(`[telegram] ${method} failed (${(e as Error).message.slice(0, 70)}), retrying`); return { ok: false }; }
}
process.on("unhandledRejection", (e) => console.log("[unhandled]", (e as Error)?.message ?? e));
process.on("uncaughtException", (e) => console.log("[uncaught]", e.message));
const say = (chat: number, text: string) => tg("sendMessage", { chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true });

const HELP = `Holdings Sentinel watches the Solana tokens in any wallet and explains problems with sourced evidence. Read-only: no keys or signing.

/check <address>  instant report + investigation
/watch <address>  alert me when something goes wrong
/list  /stop <address>

Market data by CoinGecko.`;

const lastCheck = new Map<number, number>();
const pending = new Set<Promise<unknown>>();

async function handle(chat: number, text: string) {
  const [cmd, arg] = text.trim().split(/\s+/);
  const c = (cmd ?? "").toLowerCase().split("@")[0];
  if (c === "/start" || c === "/help") return say(chat, HELP);
  if (c === "/list") { const l = listSubs(chat); return say(chat, l.length ? "Watching:\n" + l.join("\n") : "Not watching anything. Use /watch <address>"); }
  if (c === "/stop") return say(chat, arg && removeSub(chat, arg) ? `Stopped watching ${short(arg)}` : "Usage: /stop <address> (see /list)");
  if (c !== "/check" && c !== "/watch") return;
  if (!arg || !ADDR.test(arg)) return say(chat, `Send a Solana address, e.g. ${c} <wallet address>`);

  if (c === "/check") {
    const wait = (lastCheck.get(chat) ?? 0) + CHECK_COOLDOWN_MS - Date.now();
    if (wait > 0) return say(chat, `Please wait ${Math.ceil(wait / 1000)}s before another check.`);
    lastCheck.set(chat, Date.now());
    await say(chat, "Checking, this can take up to a minute...");
    try { return say(chat, await checkOnce(arg, DEFAULT_POLICY)); }
    catch (e) { return say(chat, "Check failed: " + (e as Error).message.slice(0, 150)); }
  }
  // /watch
  const mine = listSubs(chat);
  if (!mine.includes(arg)) {
    if (mine.length >= MAX_PER_CHAT) return say(chat, `Limit is ${MAX_PER_CHAT} wallets per chat. Use /stop first.`);
    if (subCount() >= MAX_GLOBAL) return say(chat, "The shared monitor is full right now. Self-host it from the repo.");
    addSub(chat, arg);
  }
  await say(chat, `Watching ${short(arg)}. Baseline is being taken; alerts follow when a policy breaks (liquidity drop 20%, price move 15%, volume 3x, mint authority, single-token exposure 50%).`);
  try {
    const r = await runCycle(arg, DEFAULT_POLICY, 8);
    for (const a of r.alerts) await say(chat, a.text);
    await say(chat, r.watching
      ? `Baseline taken: watching ${r.watching} position(s) worth $5 or more (wallet total ${usd(r.total)}). Checks run every ${Math.round(INTERVAL_SEC / 60)} minutes.`
      : "Nothing to watch yet: no position in this wallet is worth $5 or more. It stays on your list; use /stop to remove it.");
  } catch { await say(chat, "Could not take the baseline right now. Monitoring will retry automatically."); }
}

async function monitorLoop() {
  while (true) {
    for (const [wallet, chats] of walletChats()) {
      try {
        const r = await runCycle(wallet, DEFAULT_POLICY, 8);
        for (const a of r.alerts) for (const chat of chats) await say(chat, a.text);
        console.log(`[monitor] ${short(wallet)} subscribers ${chats.length} alerts ${r.alerts.length}`);
      } catch (e) { console.log(`[monitor] ${short(wallet)} failed: ${(e as Error).message.slice(0, 100)}`); }
    }
    await new Promise((r) => setTimeout(r, INTERVAL_SEC * 1000));
  }
}

async function main() {
  console.log("Holdings Sentinel bot running (long polling). Ctrl+C to stop.");
  if (!MAX_POLLS) void monitorLoop();
  let offset = 0, polls = 0;
  while (!MAX_POLLS || polls++ < MAX_POLLS) {
    const j = await tg("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] });
    if (!j.ok) { await new Promise((r) => setTimeout(r, 3000)); continue; }
    for (const u of j.result ?? []) {
      offset = u.update_id + 1;
      const m = u.message;
      if (!m?.text) continue;
      const p = handle(m.chat.id, m.text).catch((e) => console.log("handler error", e?.message)).finally(() => pending.delete(p));
      pending.add(p);
    }
  }
  await Promise.all(pending);
}
await main();
