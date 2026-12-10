// Built-in optional Telegram delivery through the user's own bot (token from @BotFather).
// Pairing: the user sends "/start <one-time code>" to the bot in a private chat; we read
// getUpdates and save that private chat's ID. Token stays in secrets.env.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AmbiguousSendError } from './slack.mjs';

const API = () => process.env.VB_TELEGRAM_API || 'https://api.telegram.org';

async function tg(token, method, body, { final = false, timeoutMs = 30000 } = {}) {
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(`${API()}/bot${token}/${method}`, {
      method: 'POST',
      headers: isForm ? undefined : { 'content-type': 'application/json' },
      body: isForm ? body : JSON.stringify(body || {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (final) throw new AmbiguousSendError(`Telegram ${method}: no response (${err.cause?.code || err.name}); delivery unconfirmed`);
    throw new Error(`Telegram ${method}: ${err.cause?.code || err.message}`);
  }
  if (res.status >= 500 && final) throw new AmbiguousSendError(`Telegram ${method}: HTTP ${res.status}; delivery unconfirmed`);
  let data;
  try { data = await res.json(); } catch {
    if (final) throw new AmbiguousSendError(`Telegram ${method}: unreadable response`);
    throw new Error(`Telegram ${method}: unreadable response`);
  }
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description || data.error_code}`);
  return data.result;
}

export function pairingCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

/** Wait for "/start CODE" (or just CODE) from a private chat. Returns {chatId, name}. */
export async function waitForPairing({ token, code, timeoutMs = 5 * 60 * 1000, pollSeconds = 20 }) {
  const me = await tg(token, 'getMe', {});
  const deadline = Date.now() + timeoutMs;
  let offset = 0;
  while (Date.now() < deadline) {
    const updates = await tg(token, 'getUpdates', { offset, timeout: pollSeconds, allowed_updates: ['message'] }, { timeoutMs: (pollSeconds + 10) * 1000 });
    for (const u of updates) {
      offset = u.update_id + 1;
      const msg = u.message;
      if (!msg || msg.chat?.type !== 'private') continue;
      const text = String(msg.text || '').trim();
      if (text === code || text === `/start ${code}`) {
        await tg(token, 'getUpdates', { offset, timeout: 0 }); // acknowledge
        return { chatId: msg.chat.id, name: [msg.chat.first_name, msg.chat.last_name].filter(Boolean).join(' '), bot: me.username };
      }
    }
  }
  throw new Error(`No pairing message received. Open t.me/${me.username} in a private chat and send: /start ${code}`);
}

export async function telegramSendText({ token, chatId, text }) {
  const r = await tg(token, 'sendMessage', { chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true }, { final: true });
  return { ok: true, messageId: r.message_id };
}

export async function telegramSendPdf({ token, chatId, text, pdf }) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('caption', text.slice(0, 1024));
  form.append('document', new Blob([fs.readFileSync(pdf)], { type: 'application/pdf' }), path.basename(pdf));
  const r = await tg(token, 'sendDocument', form, { final: true, timeoutMs: 120000 });
  return { ok: true, messageId: r.message_id };
}
