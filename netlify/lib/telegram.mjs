// Уведомления мастеру в Telegram. Нужен токен бота (TELEGRAM_BOT_TOKEN на Netlify);
// чат подключается из админки кнопкой «Подключить» после /start в боте.
const api = () => process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
export const telegramToken = () => process.env.TELEGRAM_BOT_TOKEN || '';

export async function sendTelegram(chatId, text) {
  const token = telegramToken();
  if (!token || !chatId) return { sent: false, reason: 'not_configured' };
  try {
    const res = await fetch(`${api()}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(6000),
    });
    return { sent: res.ok, reason: res.ok ? null : `http_${res.status}` };
  } catch {
    return { sent: false, reason: 'network' };
  }
}

/** Последний личный чат, написавший боту (после /start). */
export async function findChat() {
  const token = telegramToken();
  if (!token) return null;
  const res = await fetch(`${api()}/bot${token}/getUpdates?limit=100`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) return null;
  const data = await res.json();
  const chats = (data.result || [])
    .map((u) => (u.message || u.edited_message || u.my_chat_member || {}).chat)
    .filter((c) => c && c.type === 'private');
  return chats.length ? chats[chats.length - 1] : null;
}
