// Private delivery: a local digest per run, plus optional Slack and Telegram.
// Each channel is tracked per video. A send that may have succeeded but was not confirmed
// is held (never re-sent blindly) until the user confirms with `creator-watch.mjs confirm`.
import fs from 'node:fs';
import path from 'node:path';
import { formatTime, readEnvFile, stamp, writeFileAtomic } from './runtime.mjs';
import { takeawayHeading } from './publish-guide.mjs';
import { slackSendPdf, slackSendText } from './slack.mjs';
import { telegramSendPdf, telegramSendText } from './telegram.mjs';

export function noticeText(item) {
  return `${item.creator} uploaded ${item.title} for channel members. I don't have access, so I couldn't watch or summarize it.\n${item.url}`;
}

/** Slack member ID (U…/W…) to @mention on every Slack post, so Slack notifies that person. */
export const SLACK_MEMBER_ID = /^[UW][A-Z0-9]{6,}$/;

export function withMention(text, mention) {
  return mention && SLACK_MEMBER_ID.test(mention) ? `<@${mention}> ${text}` : text;
}

function slackEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

export function briefTextSlack(item, g) {
  const lines = [`*${slackEsc(item.creator)}* posted *<${g.source.url}|${slackEsc(g.source.title)}>*`, slackEsc(g.whatYoullLearn), '', `*${takeawayHeading(g)}*`];
  g.takeaways.forEach((t, i) => lines.push(`${i + 1}. ${slackEsc(t.text)}${t.link ? ` <${t.link}|${formatTime(t.t)}>` : ''}`));
  if (g.bestSegment) lines.push('', `*Best segment* <${g.bestSegment.link}|${formatTime(g.bestSegment.t)}>: ${slackEsc(g.bestSegment.reason)}`);
  lines.push('', `<${g.source.url}|Watch on YouTube> · full brief attached (PDF)`);
  return lines.join('\n');
}

export function briefTextPlain(item, g, max = 1000) {
  const head = `${item.creator}: ${g.source.title}\n\n`;
  const tk = g.takeaways.map((t, i) => `${i + 1}. ${t.text}${t.t !== null ? ` (${formatTime(t.t)})` : ''}`).join('\n');
  const tail = `\n\n${g.source.url}`;
  return (head + tk).slice(0, max - tail.length) + tail;
}

export function loadDeliveryConfig(ws, list) {
  const secrets = { ...readEnvFile(ws.secrets), ...pickEnv(['SLACK_BOT_TOKEN', 'TELEGRAM_BOT_TOKEN']) };
  return {
    digest: list.delivery?.digest !== false,
    slack: list.delivery?.slack?.enabled && list.delivery.slack.target && secrets.SLACK_BOT_TOKEN
      ? { token: secrets.SLACK_BOT_TOKEN, target: list.delivery.slack.target, mention: list.delivery.slack.mention || null } : null,
    telegram: list.delivery?.telegram?.enabled && list.delivery.telegram.chatId && secrets.TELEGRAM_BOT_TOKEN
      ? { token: secrets.TELEGRAM_BOT_TOKEN, chatId: list.delivery.telegram.chatId } : null,
    misconfigured: [
      list.delivery?.slack?.enabled && !secrets.SLACK_BOT_TOKEN ? 'Slack is enabled but SLACK_BOT_TOKEN is missing from secrets.env' : null,
      list.delivery?.telegram?.enabled && !secrets.TELEGRAM_BOT_TOKEN ? 'Telegram is enabled but TELEGRAM_BOT_TOKEN is missing from secrets.env' : null,
    ].filter(Boolean),
  };
}

function pickEnv(keys) {
  const o = {};
  for (const k of keys) if (process.env[k]) o[k] = process.env[k];
  return o;
}

/**
 * Send one item to every enabled remote channel not already confirmed.
 * payload: {type:'brief', guide, pdf} | {type:'notice'}.  Mutates item.deliveries.
 * Returns 'delivered' | 'held' | 'failed'.
 */
export async function sendRemote(item, payload, dc, senders = {}) {
  const s = { slackSendPdf, slackSendText, telegramSendPdf, telegramSendText, ...senders };
  item.deliveries = item.deliveries || {};
  const jobs = [];
  if (dc.slack) jobs.push(['slack', () => (payload.type === 'notice'
    ? s.slackSendText({ ...dc.slack, text: withMention(noticeText(item), dc.slack.mention) })
    : s.slackSendPdf({ ...dc.slack, text: withMention(briefTextSlack(item, payload.guide), dc.slack.mention), pdf: payload.pdf, title: payload.guide.source.title }))]);
  if (dc.telegram) jobs.push(['telegram', () => (payload.type === 'notice'
    ? s.telegramSendText({ ...dc.telegram, text: noticeText(item) })
    : s.telegramSendPdf({ ...dc.telegram, text: briefTextPlain(item, payload.guide), pdf: payload.pdf }))]);
  for (const [name, send] of jobs) {
    const prev = item.deliveries[name];
    if (prev?.status === 'confirmed' || prev?.status === 'unconfirmed') continue; // never duplicate
    const at = new Date().toISOString();
    try {
      const r = await send();
      item.deliveries[name] = { status: 'confirmed', at, ref: r.ts || r.fileId || r.messageId || null, attachment: payload.type === 'brief' };
    } catch (err) {
      item.deliveries[name] = { status: err.ambiguous ? 'unconfirmed' : 'failed', at, error: String(err.message).slice(0, 400) };
    }
  }
  const st = Object.entries(item.deliveries).filter(([k]) => k !== 'digest').map(([, d]) => d.status);
  if (st.includes('unconfirmed')) return 'held';
  if (st.includes('failed')) return 'failed';
  return 'delivered';
}

/** One private digest per run. Returns its path, or null when there is nothing to say. */
export function writeDigest(ws, { entries, problems, now = new Date() }) {
  if (!entries.length && !problems.length) return null;
  const file = path.join(ws.digests, `${stamp(now)}.md`);
  const rel = (p) => path.relative(path.dirname(file), p).split(path.sep).map(encodeURIComponent).join('/');
  const out = [`# Video briefs — ${now.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`, ''];
  for (const e of entries) {
    if (e.type === 'notice') {
      out.push(`## ${e.item.creator} — ${e.item.title} (members-only)`, '', noticeText(e.item), '');
    } else {
      const g = e.guide;
      out.push(`## ${e.item.creator} — ${g.source.title}`, '', g.whatYoullLearn, '');
      g.takeaways.forEach((t, i) => out.push(`${i + 1}. ${t.text}${t.link ? ` [${formatTime(t.t)}](${t.link})` : ''}`));
      out.push('', `Source: ${g.source.url}  `, `PDF: [${path.basename(e.pdf)}](${rel(e.pdf)})`, '');
    }
    const remote = Object.entries(e.item.deliveries || {}).filter(([k]) => k !== 'digest');
    if (remote.length) out.push(`_Delivery: ${remote.map(([k, d]) => `${k} ${d.status}`).join(', ')}_`, '');
  }
  if (problems.length) {
    out.push('## Needs attention', '');
    for (const p of problems) out.push(`- ${p}`);
    out.push('');
  }
  writeFileAtomic(file, out.join('\n'));
  writeFileAtomic(path.join(ws.digests, 'latest.md'), out.join('\n').replace(/\]\((?!https?:)([^)]+)\)/g, '](./$1)'));
  return file;
}

export function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }
