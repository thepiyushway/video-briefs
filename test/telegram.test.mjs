// Messaging adapters against a mock Slack/Telegram server. No real network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pairingCode, telegramSendPdf, telegramSendText, waitForPairing } from '../skills/summarize-video/scripts/telegram.mjs';
import { slackCheck, slackSendPdf, slackSendText } from '../skills/summarize-video/scripts/slack.mjs';
import { mockServer, SAMPLE_FRAME, tempWorkspace } from './fixtures/helpers.mjs';
import { demoSend, setupSlack } from '../skills/summarize-video/scripts/setup.mjs';
import { loadWatchlist } from '../skills/summarize-video/scripts/creator-watch.mjs';
import { findBrowser } from '../skills/summarize-video/scripts/publish-guide.mjs';
import { updateEnvFile } from '../skills/summarize-video/scripts/runtime.mjs';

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
  // Slack rejects JSON for the two upload methods: they must be form-encoded.
  const get = srv.calls.find((c) => c.method === 'files.getUploadURLExternal');
  assert.match(get.contentType, /x-www-form-urlencoded/);
  assert.equal(get.body.filename, 'brief.pdf');
  assert.match(get.body.length, /^\d+$/);
  assert.match(srv.calls.at(-1).contentType, /x-www-form-urlencoded/);
  assert.deepEqual(JSON.parse(srv.calls.at(-1).body.files), [{ id: 'F1', title: 'Brief' }]);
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

test('demo-send: the message names the creator and video, like a real brief', { skip: !findBrowser() && 'no browser' }, async () => {
  const ws = tempWorkspace([], { slack: { enabled: true, target: 'C0TESTCHAN' }, telegram: { enabled: true, chatId: 42 } });
  updateEnvFile(ws.secrets, { SLACK_BOT_TOKEN: 'xoxb-test', TELEGRAM_BOT_TOKEN: 'T' });
  await setupSlack({ workspace: ws.root, mention: 'U0OWNER01' });
  srv.reset();
  assert.deepEqual(await demoSend({ workspace: ws.root }), { slack: 'sent', telegram: 'sent' });
  const complete = srv.calls.find((c) => c.method === 'files.completeUploadExternal');
  const slack = complete.body.initial_comment;
  assert.match(slack, /^_Video Briefs demo: sample content, not a real video\./);
  assert.match(slack, /\n\n<@U0OWNER01> \*Sample Creator\* posted \*<https:\/\/www\.youtube\.com\/watch\?v=SAMPLEvid01\|Build an AI Automation That Checks Its Own Work>\*/);
  assert.match(slack, /\*Five takeaways\*\n1\. /);
  assert.equal(JSON.parse(complete.body.files)[0].title, 'Build an AI Automation That Checks Its Own Work');
  const tg = srv.calls.find((c) => c.method === 'sendDocument').raw;
  const caption = tg.match(/name="caption"\r\n\r\n([\s\S]*?)\r\n--/)[1];
  assert.match(caption, /Sample Creator: Build an AI Automation That Checks Its Own Work/);
  assert.ok(caption.length <= 1024, 'fits a Telegram caption');
  assert.doesNotMatch(caption, /<@/, 'no Slack mention syntax in Telegram');
});

test('slack --mention: set, kept on re-run, kept when the channel changes, cleared with off', async () => {
  const ws = tempWorkspace();
  updateEnvFile(ws.secrets, { SLACK_BOT_TOKEN: 'xoxb-test' });
  const slack = () => loadWatchlist(ws).delivery.slack;
  await assert.rejects(setupSlack({ workspace: ws.root, mention: 'U0OWNER01' }), /Pass --channel/);
  assert.equal((await setupSlack({ workspace: ws.root, channel: 'C0TESTCHAN', mention: 'U0OWNER01' })).mention, 'U0OWNER01');
  await setupSlack({ workspace: ws.root, channel: 'C0TESTCHAN' });
  assert.deepEqual(slack(), { enabled: true, target: 'C0TESTCHAN', mention: 'U0OWNER01' });
  await setupSlack({ workspace: ws.root, channel: 'C0SECOND' });
  assert.equal(slack().mention, 'U0OWNER01');
  await assert.rejects(setupSlack({ workspace: ws.root, mention: '@Piyush Sharma' }), /Copy member ID/);
  await assert.rejects(setupSlack({ workspace: ws.root, mention: true }), /Copy member ID/, 'bare --mention');
  await setupSlack({ workspace: ws.root, mention: 'off' });
  assert.deepEqual(slack(), { enabled: true, target: 'C0SECOND', mention: null });
});
