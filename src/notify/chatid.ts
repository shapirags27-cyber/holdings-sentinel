// Prints chat IDs that recently messaged your bot. Send /start to the bot first.
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) { console.error("Set TELEGRAM_BOT_TOKEN in .env first."); process.exit(1); }
const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
const j: any = await res.json();
if (!j.ok) { console.error("Telegram error:", j.description); process.exit(1); }
const seen = new Map<number, string>();
for (const u of j.result ?? []) { const c = u.message?.chat; if (c) seen.set(c.id, c.username ?? c.first_name ?? ""); }
if (!seen.size) console.log("No messages found. Open your bot in Telegram, send /start, then run this again.");
for (const [id, name] of seen) console.log(`chat id ${id}  (${name})`);
