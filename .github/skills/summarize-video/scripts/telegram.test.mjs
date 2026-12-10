// Messaging adapters against a mock Slack/Telegram server. No real network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pairingCode, telegramSendPdf, telegramSendText, waitForPairing } from './telegram.mjs';
import { slackCheck, slackSendPdf, slackSendText } from './slack.mjs';
import { mockServer, SAMPLE_FRAME } from './fixtures/helpers.mjs';

let srv;
const pdf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vb-msg-')), 'brief.pdf');
fs.writeFileSync(pdf, '%PDF-1.4\n% test\n');

test.before(async () => {
  srv = await mockServer();
  process.env.VB_SLACK_API = srv.slackApi;
  process.env.VB_TELEGRAM_API = srv.telegramApi;
});
test.after(() => srv.close());
test.beforeEach(() => srv.reset());

test('Telegram pairing accepts only the one-time code from a private chat', async () => {
  const code = pairingCode();
  assert.match(code, /^[0-9A-F]{8}$/);
  srv.updates.push(
    { update_id: 1, message: { chat: { id: -100, type: 'group' }, text: `/start ${code}` } },
    { update_id: 2, message: { chat: { id: 55, type: 'private', first_name: 'Someone' }, text: '/start WRONG' } },
    { update_id: 3, message: { chat: { id: 42, type: 'private', first_name: 'Owner' }, text: `/start ${code}` } },
  );
  const p = await waitForPairing({ token: 'T', code, timeoutMs: 5000, pollSeconds: 0 });
  assert.deepEqual(p, { chatId: 42, name: 'Owner', bot: 'test_brief_bot' });
});

test('Telegram: brief = takeaways caption + PDF together; notice = text only', async () => {
  await telegramSendPdf({ token: 'T', chatId: 42, text: '1. Lesson', pdf });
  const doc = srv.calls.find((c) => c.method === 'sendDocument');
  assert.match(doc.raw, /name="caption"\r\n\r\n1\. Lesson/);
  assert.match(doc.raw, /filename="brief.pdf"/);
  srv.reset();
  await telegramSendText({ token: 'T', chatId: 42, text: 'members notice' });
  assert.deepEqual(srv.calls.map((c) => c.method), ['sendMessage']);
});

test('Telegram: a dropped connection on send is ambiguous, an API error is a plain failure', async () => {
  srv.modes.sendDocument = 'drop';
  await assert.rejects(telegramSendPdf({ token: 'T', chatId: 42, text: 'x', pdf }), (e) => e.ambiguous === true);
  srv.modes.sendDocument = 'error';
  await assert.rejects(telegramSendPdf({ token: 'T', chatId: 42, text: 'x', pdf }), (e) => !e.ambiguous && /chat not found/.test(e.message));
});

test('Slack: posts to a channel ID, opens a DM for a user ID, uploads the PDF with the message', async () => {
  const c = await slackCheck({ token: 'xoxb-t', target: 'C0TESTCHAN' });
  assert.equal(c.channel, 'C0TESTCHAN');
  await slackSendPdf({ token: 'xoxb-t', target: 'C0TESTCHAN', text: 'takeaways', pdf, title: 'Brief' });
  assert.deepEqual(srv.calls.slice(1).map((c) => c.method), ['files.getUploadURLExternal', 'u1', 'files.completeUploadExternal']);
  assert.equal(srv.calls.at(-1).body.channel_id, 'C0TESTCHAN');
  srv.reset();
  await slackSendText({ token: 'xoxb-t', target: 'U0OWNER', text: 'hi' });
  assert.deepEqual(srv.calls.map((c) => c.method), ['conversations.open', 'chat.postMessage']);
  assert.equal(srv.calls[1].body.channel, 'D0DM');
});

test('Slack: failure before posting is retryable; a lost response on the final step is ambiguous', async () => {
  srv.modes['files.getUploadURLExternal'] = 'error';
  await assert.rejects(slackSendPdf({ token: 'x', target: 'C1', text: 't', pdf }), (e) => !e.ambiguous);
  srv.reset();
  srv.modes['files.completeUploadExternal'] = 'drop';
  await assert.rejects(slackSendPdf({ token: 'x', target: 'C1', text: 't', pdf }), (e) => e.ambiguous === true);
  srv.reset();
  srv.modes['chat.postMessage'] = 'drop';
  await assert.rejects(slackSendText({ token: 'x', target: 'C1', text: 't' }), (e) => e.ambiguous === true);
});

test('no tokens or recipients are hard-coded in shipped files', () => {
  const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(mjs|md|json|html)$/.test(f.name)) files.push(p); } };
  walk(root);
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!/xoxb-\d{6,}/.test(s), `Slack token in ${f}`);
    assert.ok(!/\b\d{8,10}:AA[\w-]{30,}/.test(s), `Telegram token in ${f}`);
    const ids = (s.match(/\b[CGU]0[A-Z0-9]{8,}\b/g) || []).filter((id) => !/^(C0TESTCHAN|U0OWNER|C0XXXXXXXXX|U0XXXXXXXXX)$/.test(id));
    assert.deepEqual(ids, [], `real-looking Slack IDs in ${f}`);
  }
});
