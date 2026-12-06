import { postJson } from "./http.js";

/** Plain-text Telegram alerts. Never throws: a failed alert must not stop the monitor. */
export async function sendTelegram(text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return false;
  try {
    const j = await postJson(`https://api.telegram.org/bot${token}/sendMessage`, { chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true }, 30);
    if (!j.ok) console.log("    telegram rejected: " + String(j.description).slice(0, 80));
    return !!j.ok;
  } catch (e) {
    console.log("    telegram failed: " + (e as Error).message.slice(0, 80));
    return false;
  }
}
