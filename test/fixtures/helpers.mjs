// Shared test helpers: temp workspaces and a mock Slack + Telegram HTTP server.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspacePaths, writeJsonAtomic } from '../../skills/summarize-video/scripts/runtime.mjs';
import { EMPTY_WATCHLIST } from '../../skills/summarize-video/scripts/creator-watch.mjs';

export const FIXTURES = path.dirname(fileURLToPath(import.meta.url));
export const SAMPLE_FRAME = path.join(FIXTURES, '..', '..', 'skills', 'summarize-video', 'assets', 'sample-frame.png');

export function tempWorkspace(creators = [], delivery = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-test-'));
  const ws = workspacePaths(root);
  writeJsonAtomic(ws.watchlist, {
    ...structuredClone(EMPTY_WATCHLIST),
    timezone: 'Asia/Calcutta',
    creators,
    delivery: { ...EMPTY_WATCHLIST.delivery, ...delivery },
  });
  return ws;
}

export function entry(id, extra = {}) {
  return { id, title: `Video ${id}`, url: `https://www.youtube.com/watch?v=${id}`, durationSec: 600, liveStatus: null, availability: null, mediaType: null, ...extra };
}

export const vid = (n) => `vid${String(n).padStart(8, '0')}`; // 11-char IDs

/** Mock Slack Web API + Telegram Bot API. mode: per-method behaviour 'ok' | 'drop' | 'error'. */
export async function mockServer() {
  const calls = [];
  const modes = {};
  const updates = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const method = url.pathname.split('/').pop();
    const ctype = req.headers['content-type'] || '';
    const isJson = ctype.includes('json');
    const isForm = ctype.includes('x-www-form-urlencoded');
    const parsed = isJson ? JSON.parse(body.toString() || '{}') : isForm ? Object.fromEntries(new URLSearchParams(body.toString())) : null;
    calls.push({ path: url.pathname, method, body: parsed, contentType: ctype, raw: isJson || isForm ? null : body.toString('latin1'), bytes: body.length });
    const mode = modes[method] || 'ok';
    if (mode === 'drop') { req.socket.destroy(); return; }
    const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (mode === 'error') return send({ ok: false, error: 'channel_not_found', description: 'Bad Request: chat not found' });
    if (url.pathname.startsWith('/slack/')) {
      const port = server.address().port;
      return send({
        'auth.test': { ok: true, team: 'Test Team', user: 'briefbot' },
        'conversations.open': { ok: true, channel: { id: 'D0DM' } },
        'chat.postMessage': { ok: true, ts: '1.1' },
        'files.getUploadURLExternal': { ok: true, upload_url: `http://127.0.0.1:${port}/upload/u1`, file_id: 'F1' },
        'files.completeUploadExternal': { ok: true, files: [{ id: 'F1' }] },
      }[method] || { ok: true });
    }
    if (url.pathname.startsWith('/upload/')) { res.writeHead(200); return res.end('OK'); }
    if (url.pathname.startsWith('/telegram/')) {
      if (method === 'getMe') return send({ ok: true, result: { username: 'test_brief_bot' } });
      if (method === 'getUpdates') return send({ ok: true, result: updates.splice(0) });
      return send({ ok: true, result: { message_id: 7 } });
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    calls, modes, updates,
    slackApi: `${base}/slack`,
    telegramApi: `${base}/telegram`,
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }),
    reset() { calls.length = 0; for (const k of Object.keys(modes)) delete modes[k]; },
  };
}
