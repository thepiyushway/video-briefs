// Slack delivery with a bot token (xoxb-…, scopes: chat:write, files:write; im:write only for DMs).
// Target is a channel ID (C…/G…) the bot has been invited to, or a user ID (U…) for a DM.
// The token lives in the private workspace's secrets.env, never in source.
import fs from 'node:fs';
import path from 'node:path';

const API = () => process.env.VB_SLACK_API || 'https://slack.com/api';

export class AmbiguousSendError extends Error {
  constructor(message) { super(message); this.ambiguous = true; }
}

// files.getUploadURLExternal and files.completeUploadExternal reject JSON bodies
// (invalid_arguments), so those two are sent form-encoded.
async function call(token, method, body, { final = false, timeoutMs = 30000, form = false } = {}) {
  let res;
  const payload = form
    ? new URLSearchParams(Object.entries(body).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])).toString()
    : JSON.stringify(body);
  try {
    res = await fetch(`${API()}/${method}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8' },
      body: payload,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    // The request may have reached Slack. For the step that actually posts, we cannot know.
    if (final) throw new AmbiguousSendError(`Slack ${method}: no response (${err.cause?.code || err.name}); the message may or may not have been posted`);
    throw new Error(`Slack ${method}: ${err.cause?.code || err.message}`);
  }
  if (res.status >= 500 && final) throw new AmbiguousSendError(`Slack ${method}: HTTP ${res.status}; delivery unconfirmed`);
  let data;
  try { data = await res.json(); } catch {
    if (final) throw new AmbiguousSendError(`Slack ${method}: unreadable response (HTTP ${res.status})`);
    throw new Error(`Slack ${method}: unreadable response (HTTP ${res.status})`);
  }
  if (!data.ok) throw new Error(`Slack ${method}: ${data.error || 'failed'}`);
  return data;
}

async function resolveChannel(token, target) {
  if (/^[UW][A-Z0-9]+$/.test(target)) return (await call(token, 'conversations.open', { users: target })).channel.id;
  return target;
}

export async function slackCheck({ token, target }) {
  const auth = await call(token, 'auth.test', {});
  const channel = await resolveChannel(token, target);
  return { team: auth.team, bot: auth.user, channel };
}

export async function slackSendText({ token, target, text }) {
  const channel = await resolveChannel(token, target);
  const d = await call(token, 'chat.postMessage', { channel, text, unfurl_links: false, unfurl_media: false }, { final: true });
  return { ok: true, ts: d.ts, channel };
}

/** Upload the PDF and post it with the takeaways as one message (files.uploadV2 flow). */
export async function slackSendPdf({ token, target, text, pdf, title }) {
  const channel = await resolveChannel(token, target);
  const bytes = fs.readFileSync(pdf);
  const filename = path.basename(pdf);
  const up = await call(token, 'files.getUploadURLExternal', { filename, length: String(bytes.length) }, { form: true });
  let put;
  try {
    put = await fetch(up.upload_url, { method: 'POST', body: bytes, headers: { 'content-type': 'application/octet-stream' }, signal: AbortSignal.timeout(120000) });
  } catch (err) {
    throw new Error(`Slack upload: ${err.cause?.code || err.message}`); // nothing is visible until completeUploadExternal
  }
  if (!put.ok) throw new Error(`Slack upload: HTTP ${put.status}`);
  await call(token, 'files.completeUploadExternal', { files: [{ id: up.file_id, title: title || filename }], channel_id: channel, initial_comment: text }, { final: true, timeoutMs: 60000, form: true });
  return { ok: true, fileId: up.file_id, channel };
}
