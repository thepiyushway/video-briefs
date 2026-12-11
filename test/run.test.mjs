// End-to-end scheduled runs with yt-dlp, watch.py, the agent CLI, and Slack/Telegram all mocked.
// Real parts: queue/state, evidence parsing, guide validation, PDF rendering, delivery logic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadState, withState } from '../skills/summarize-video/scripts/creator-watch.mjs';
import { healthCheck, scheduledRun } from '../skills/summarize-video/scripts/run.mjs';
import { findBrowser, inspectPdf } from '../skills/summarize-video/scripts/publish-guide.mjs';
import { updateEnvFile } from '../skills/summarize-video/scripts/runtime.mjs';
import { FIXTURES, SAMPLE_FRAME, mockServer, tempWorkspace, vid } from './fixtures/helpers.mjs';

const HAS_BROWSER = Boolean(findBrowser());
const CH = 'UCalphaaaaaaaaaaaaaaaaaa';
const CH2 = 'UCbrokenaaaaaaaaaaaaaaaa';
let srv;

function setupWorld(ws, { channels, videos }) {
  const dataFile = path.join(ws.root, 'fake-ytdlp.json');
  fs.writeFileSync(dataFile, JSON.stringify({ channels, videos }));
  Object.assign(process.env, {
    VB_YTDLP: JSON.stringify([process.execPath, path.join(FIXTURES, 'fake-ytdlp.mjs')]),
    VB_FAKE_YTDLP: dataFile,
    VB_WATCH_CMD: JSON.stringify([process.execPath, path.join(FIXTURES, 'fake-watch.mjs')]),
    VB_AUTHOR_CMD: JSON.stringify([process.execPath, path.join(FIXTURES, 'fake-author.mjs')]),
    VB_FAKE_FRAME: SAMPLE_FRAME,
    VB_SLACK_API: srv.slackApi,
    VB_TELEGRAM_API: srv.telegramApi,
  });
  return (mutate) => { const d = JSON.parse(fs.readFileSync(dataFile, 'utf8')); mutate(d); fs.writeFileSync(dataFile, JSON.stringify(d)); };
}

const ch = (entries, extra = {}) => ({ channel_id: CH, channel: 'Alpha Creator', handle: '@alpha', entries, ...extra });
const e = (n, extra = {}) => ({ id: vid(n), title: `Upload ${n}`, url: `https://www.youtube.com/watch?v=${vid(n)}`, duration: 640, ...extra });

function slackWorkspace(creators = [{ input: '@alpha', channelId: CH, name: 'Alpha Creator' }], { mention = null } = {}) {
  const ws = tempWorkspace(creators, { slack: { enabled: true, target: 'C0TESTCHAN', mention } });
  updateEnvFile(ws.secrets, { SLACK_BOT_TOKEN: 'xoxb-test' });
  return ws;
}

test.before(async () => { srv = await mockServer(); });
test.after(async () => { await srv.close(); });
test.beforeEach(() => srv.reset());

test('scheduled run: baseline first, then a new regular video becomes a PDF brief posted to Slack', { skip: !HAS_BROWSER && 'no browser' }, async () => {
  const ws = slackWorkspace(undefined, { mention: 'U0OWNER01' });
  const world = setupWorld(ws, { channels: { [CH]: ch([e(1), e(2)]) }, videos: {} });
  const r1 = await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  assert.equal(r1.entries.length, 0);
  assert.equal(r1.digest, null, 'no empty digest');
  assert.equal(srv.calls.length, 0, 'no empty notification');

  world((d) => { d.channels[CH].entries.unshift(e(3, { duration: 45 })); d.videos[vid(3)] = { title: 'Upload 3', duration: 45, channel: 'Alpha Creator' }; });
  const r2 = await scheduledRun(ws, { now: new Date('2026-12-02T04:30:00Z') });
  assert.equal(r2.entries.length, 1, 'a 45-second regular upload is still briefed');
  const pdf = r2.entries[0].pdf;
  const info = inspectPdf(pdf);
  assert.ok(info.pages <= 2);
  assert.ok(info.uris.some((u) => u.includes(`v=${vid(3)}&t=8s`)), 'clickable timestamp links');
  const complete = srv.calls.find((c) => c.method === 'files.completeUploadExternal');
  assert.equal(complete.body.channel_id, 'C0TESTCHAN');
  assert.match(complete.body.initial_comment, /Five takeaways/);
  assert.match(complete.body.initial_comment, /^<@U0OWNER01> \*Alpha Creator\* posted \*<https:\/\/www\.youtube\.com\/watch\?v=vid00000003\|Test Upload>\*/, 'tags the owner, then creator and video');
  const s = loadState(ws);
  assert.equal(s.videos[vid(3)].status, 'delivered');
  assert.ok(s.lastConfirmedDeliveryAt);
  assert.ok(fs.readFileSync(r2.digest, 'utf8').includes('Alpha Creator'));

  srv.reset();
  const r3 = await scheduledRun(ws, { now: new Date('2026-12-03T04:30:00Z') });
  assert.equal(r3.entries.length, 0, 'delivered IDs are skipped');
  assert.equal(srv.calls.length, 0);
});

test('Shorts never reach the queue, even if the Videos tab lists one', async () => {
  const ws = slackWorkspace();
  const world = setupWorld(ws, { channels: { [CH]: ch([e(1)]) }, videos: {} });
  await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  world((d) => {
    d.channels[CH].entries.unshift(e(2, { url: `https://www.youtube.com/shorts/${vid(2)}`, duration: 20 }), e(3, { media_type: 'short', availability: 'subscriber_only' }));
    d.videos[vid(4)] = { media_type: 'short', title: 'Sneaky short' };
    d.channels[CH].entries.unshift(e(4)); // flat entry looks regular; full metadata says Short
  });
  const r = await scheduledRun(ws, { now: new Date('2026-12-02T04:30:00Z') });
  assert.equal(r.entries.length, 0);
  assert.ok(!srv.calls.some((c) => /chat.postMessage|files\./.test(c.method)));
  const s = loadState(ws);
  for (const n of [2, 3, 4]) assert.equal(s.videos[vid(n)].status, 'skipped', `vid ${n}`);
  assert.ok(!fs.existsSync(path.join(ws.work, vid(4))), 'no evidence gathered for a Short');
});

test('members-only upload: one-time text notice with link and no attachment', async () => {
  const ws = slackWorkspace();
  const world = setupWorld(ws, { channels: { [CH]: ch([e(1)]) }, videos: {} });
  await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  world((d) => {
    d.channels[CH].entries.unshift(e(5, { title: 'Members Q&A' }));
    d.videos[vid(5)] = { error: "Join this channel to get access to members-only content like this video, and other exclusive perks." };
  });
  const r = await scheduledRun(ws, { now: new Date('2026-12-02T04:30:00Z') });
  assert.equal(r.entries[0].type, 'notice');
  assert.ok(!srv.calls.some((c) => c.method.startsWith('files.')), 'no PDF upload');
  const post = srv.calls.find((c) => c.method === 'chat.postMessage');
  assert.equal(post.body.text, `Alpha Creator uploaded Members Q&A for channel members. I don't have access, so I couldn't watch or summarize it.\nhttps://www.youtube.com/watch?v=${vid(5)}`);
  srv.reset();
  await scheduledRun(ws, { now: new Date('2026-12-03T04:30:00Z') });
  assert.equal(srv.calls.length, 0, 'notice is one-time');
});

test('a sign-in error is not treated as members-only; the item fails and is retried', async () => {
  const ws = slackWorkspace();
  const world = setupWorld(ws, { channels: { [CH]: ch([e(1)]) }, videos: {} });
  await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  world((d) => { d.channels[CH].entries.unshift(e(6)); d.videos[vid(6)] = { error: "Sign in to confirm you're not a bot." }; });
  await scheduledRun(ws, { now: new Date('2026-12-02T04:30:00Z') });
  const v = loadState(ws).videos[vid(6)];
  assert.equal(v.status, 'failed');
  assert.equal(v.kind, 'brief');
  assert.ok(!srv.calls.some((c) => c.method === 'chat.postMessage'));
});

test('one broken channel does not block another channel\'s brief', { skip: !HAS_BROWSER && 'no browser' }, async () => {
  const ws = slackWorkspace([{ input: '@broken', channelId: CH2, name: 'Broken' }, { input: '@alpha', channelId: CH, name: 'Alpha Creator' }], { mention: 'U0OWNER01' });
  const world = setupWorld(ws, { channels: { [CH2]: { error: 'HTTP Error 404: Not Found' }, [CH]: ch([e(1)]) }, videos: {} });
  await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  world((d) => { d.channels[CH].entries.unshift(e(7)); d.videos[vid(7)] = { title: 'Upload 7' }; });
  const r = await scheduledRun(ws, { now: new Date('2026-12-02T04:30:00Z') });
  assert.equal(r.entries.length, 1);
  assert.ok(r.problems.some((p) => /Could not check Broken/.test(p)));
  const alerts = srv.calls.filter((c) => c.method === 'chat.postMessage' && /need attention/.test(c.body.text));
  assert.equal(alerts.length, 1, 'health alert sent once: ' + JSON.stringify(alerts.map((a) => a.body.text)));
  assert.match(alerts[0].body.text, /^<@U0OWNER01> Video briefs need attention/);
  srv.reset();
  await healthCheck(ws, { now: Date.parse('2026-12-02T05:00:00Z') });
  assert.equal(srv.calls.filter((c) => c.method === 'chat.postMessage').length, 0, 'same incident is not re-alerted');
});

test('ambiguous send is held, never duplicated, and re-sent only on request', { skip: !HAS_BROWSER && 'no browser' }, async () => {
  const ws = slackWorkspace();
  const world = setupWorld(ws, { channels: { [CH]: ch([e(1)]) }, videos: {} });
  await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  world((d) => { d.channels[CH].entries.unshift(e(8)); d.videos[vid(8)] = { title: 'Upload 8' }; });
  srv.modes['files.completeUploadExternal'] = 'drop';
  await scheduledRun(ws, { now: new Date('2026-12-02T04:30:00Z') });
  assert.equal(loadState(ws).videos[vid(8)].status, 'held');
  srv.reset();
  const r = await scheduledRun(ws, { now: new Date('2026-12-03T04:30:00Z') });
  assert.equal(srv.calls.filter((c) => c.method === 'files.completeUploadExternal').length, 0, 'not re-sent blindly');
  assert.ok(r.problems.some((p) => /may or may not have arrived/.test(p)));
  // The user checks Slack, sees nothing, and asks for a resend.
  await withState(ws, (s) => { const v = s.videos[vid(8)]; v.deliveries.slack.status = 'failed'; v.status = 'failed'; v.nextAttemptAt = null; });
  srv.reset();
  await scheduledRun(ws, { now: new Date('2026-12-04T04:30:00Z') });
  assert.equal(srv.calls.filter((c) => c.method === 'files.completeUploadExternal').length, 1);
  assert.equal(loadState(ws).videos[vid(8)].status, 'delivered');
});

test('a failed send is retained and retried later, reusing the finished PDF', { skip: !HAS_BROWSER && 'no browser' }, async () => {
  const ws = slackWorkspace();
  const world = setupWorld(ws, { channels: { [CH]: ch([e(1)]) }, videos: {} });
  await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  world((d) => { d.channels[CH].entries.unshift(e(9)); d.videos[vid(9)] = { title: 'Upload 9' }; });
  srv.modes['files.getUploadURLExternal'] = 'error'; // clearly failed before anything was posted
  await scheduledRun(ws, { now: new Date('2026-12-02T04:30:00Z') });
  const v = loadState(ws).videos[vid(9)];
  assert.equal(v.status, 'failed');
  assert.ok(fs.existsSync(v.pdf));
  srv.reset();
  process.env.VB_FAKE_WATCH_FAIL = '1'; // would fail if it re-gathered evidence
  try {
    await scheduledRun(ws, { now: new Date('2026-12-03T04:30:00Z') });
  } finally { delete process.env.VB_FAKE_WATCH_FAIL; }
  assert.equal(loadState(ws).videos[vid(9)].status, 'delivered', JSON.stringify(loadState(ws).videos[vid(9)]));
});

test('at most three items per run; the rest wait for the next run', { skip: !HAS_BROWSER && 'no browser' }, async () => {
  const ws = tempWorkspace([{ input: '@alpha', channelId: CH, name: 'Alpha Creator' }]); // digest only
  const world = setupWorld(ws, { channels: { [CH]: ch([e(1)]) }, videos: {} });
  await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  world((d) => { for (const n of [20, 21, 22, 23, 24]) { d.channels[CH].entries.unshift(e(n)); d.videos[vid(n)] = { title: `Upload ${n}` }; } });
  const r = await scheduledRun(ws, { now: new Date('2026-12-02T04:30:00Z') });
  assert.equal(r.entries.length, 3);
  assert.deepEqual(r.entries.map((x) => x.id), [vid(20), vid(21), vid(22)], 'oldest upload first');
  const r2 = await scheduledRun(ws, { now: new Date('2026-12-03T04:30:00Z') });
  assert.equal(r2.entries.length, 2);
});

test('a missed upload window is reported, not treated as nothing new', async () => {
  const ws = tempWorkspace([{ input: '@alpha', channelId: CH, name: 'Alpha Creator' }]);
  setupWorld(ws, { channels: { [CH]: ch([e(1)]) }, videos: {} });
  await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  const r = await scheduledRun(ws, { now: new Date('2026-12-05T04:30:00Z') });
  assert.ok(r.problems.some((p) => /Missed upload window/.test(p)));
  assert.ok(r.digest, 'the problem is written to the digest');
});

test('brief language and writing rules reach the writer; it gets only the work folder', { skip: !HAS_BROWSER && 'no browser' }, async () => {
  const ws = slackWorkspace([{ input: '@alpha', channelId: CH, name: 'Alpha Creator', language: 'Hindi' }]);
  const world = setupWorld(ws, { channels: { [CH]: ch([e(1)]) }, videos: {} });
  await scheduledRun(ws, { now: new Date('2026-12-01T04:30:00Z') });
  world((d) => { d.channels[CH].entries.unshift(e(9)); d.videos[vid(9)] = { title: 'Upload 9', duration: 640, channel: 'Alpha Creator' }; });
  const r = await scheduledRun(ws, { now: new Date('2026-12-02T04:30:00Z') });
  assert.equal(r.entries.length, 1);
  const work = path.join(ws.work, vid(9));
  const prompt = fs.readFileSync(path.join(work, 'author-prompt-1.md'), 'utf8');
  assert.match(prompt, /Write every prose field in Hindi/);
  assert.ok(!prompt.includes(path.join('skills', 'summarize-video')), 'the prompt never points the writer at the skill folder');
  const rules = fs.readFileSync(path.join(work, 'brief-rules.md'), 'utf8');
  assert.match(rules, /Every `t` must be a caption-cue or frame time/);
  assert.match(rules, /Writing style/);
  assert.ok(fs.existsSync(r.entries[0].pdf.replace(/\.pdf$/, '.md')), 'a Markdown copy sits next to the PDF');
});
