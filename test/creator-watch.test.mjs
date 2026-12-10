import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { acquireLock } from '../skills/summarize-video/scripts/runtime.mjs';
import { channelTabUrl, classifyEntry, dueItems, loadState, scanAll } from '../skills/summarize-video/scripts/creator-watch.mjs';
import { entry, tempWorkspace, vid } from './fixtures/helpers.mjs';

const A = { input: '@alpha', channelId: 'UCalphaaaaaaaaaaaaaaaaaa', name: 'Alpha' };
const B = { input: '@beta', channelId: 'UCbetaaaaaaaaaaaaaaaaaaa', name: 'Beta' };

function lister(tabs) {
  return async (url) => {
    const key = Object.keys(tabs).find((k) => url.includes(k));
    const t = tabs[key];
    if (!t || t instanceof Error) throw t || new Error('channel not found');
    return { channelId: key, name: key, entries: t };
  };
}

test('channel inputs resolve to the Videos tab only', () => {
  assert.equal(channelTabUrl('@examplecreator'), 'https://www.youtube.com/@examplecreator/videos');
  assert.equal(channelTabUrl('https://www.youtube.com/@examplecreator/shorts'), 'https://www.youtube.com/@examplecreator/videos');
  assert.equal(channelTabUrl('UCabcdefghijklmnopqrstuv'), 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv/videos');
  assert.throws(() => channelTabUrl('https://www.youtube.com/watch?v=abcdefghijk'));
});

test('old uploads are a baseline and are never sent; only later uploads queue', async () => {
  const ws = tempWorkspace([A]);
  const tabs = { [A.channelId]: [entry(vid(3)), entry(vid(2)), entry(vid(1))] };
  const first = await scanAll(ws, { lister: lister(tabs), now: '2026-12-01T04:30:00Z' });
  assert.equal(first[0].baseline, true);
  assert.equal(dueItems(loadState(ws)).length, 0);
  tabs[A.channelId].unshift(entry(vid(4)));
  const second = await scanAll(ws, { lister: lister(tabs), now: '2026-12-02T04:30:00Z' });
  assert.deepEqual(second[0].newItems.map((n) => n.id), [vid(4)]);
  const third = await scanAll(ws, { lister: lister(tabs), now: '2026-12-03T04:30:00Z' });
  assert.equal(third[0].newItems.length, 0);
  assert.deepEqual(dueItems(loadState(ws)).map((v) => v.id), [vid(4)]);
});

test('uploads back-filled below a known entry are not treated as new', async () => {
  const ws = tempWorkspace([A]);
  const tabs = { [A.channelId]: [entry(vid(3)), entry(vid(2))] };
  await scanAll(ws, { lister: lister(tabs) });
  tabs[A.channelId] = [entry(vid(3)), entry(vid(2)), entry(vid(1))]; // vid(1) slid into the window
  const r = await scanAll(ws, { lister: lister(tabs) });
  assert.equal(r[0].newItems.length, 0);
  assert.equal(loadState(ws).videos[vid(1)].status, 'baseline');
});

test('Shorts never reach the queue, even members-only ones; a short regular upload does', async () => {
  const ws = tempWorkspace([A]);
  const tabs = { [A.channelId]: [entry(vid(1))] };
  await scanAll(ws, { lister: lister(tabs) });
  tabs[A.channelId].unshift(
    entry(vid(2), { url: `https://www.youtube.com/shorts/${vid(2)}`, durationSec: 30 }),
    entry(vid(3), { mediaType: 'short', availability: 'subscriber_only' }),
    entry(vid(4), { durationSec: 41 }),
  );
  await scanAll(ws, { lister: lister(tabs) });
  const s = loadState(ws);
  assert.equal(s.videos[vid(2)].kind, 'short');
  assert.equal(s.videos[vid(3)].kind, 'short');
  assert.equal(s.videos[vid(3)].status, 'skipped');
  assert.deepEqual(dueItems(s).map((v) => [v.id, v.kind]), [[vid(4), 'brief']]);
});

test('classification: live/upcoming/processing wait; members-only becomes a notice; filters apply', () => {
  assert.equal(classifyEntry(entry('x', { liveStatus: 'is_upcoming' })).status, 'waiting');
  assert.equal(classifyEntry(entry('x', { liveStatus: 'is_live' })).status, 'waiting');
  assert.equal(classifyEntry(entry('x', { liveStatus: 'post_live' })).status, 'waiting');
  assert.equal(classifyEntry(entry('x', { liveStatus: 'was_live' })).status, 'pending');
  assert.equal(classifyEntry(entry('x', { availability: 'subscriber_only' })).kind, 'notice');
  assert.equal(classifyEntry(entry('x', { availability: 'needs_auth' })).kind, 'brief'); // sign-in ≠ members-only
  const f = { titleAny: ['claude', 'n8n'], minDurationSec: 120, maxDurationSec: 3600 };
  assert.equal(classifyEntry(entry('x', { title: 'My n8n setup' }), f).status, 'pending');
  assert.equal(classifyEntry(entry('x', { title: 'Vlog day 3' }), f).status, 'skipped');
  assert.equal(classifyEntry(entry('x', { title: 'Claude tips', durationSec: 60 }), f).status, 'skipped');
  assert.equal(classifyEntry(entry('x', { title: 'Claude tips', durationSec: null }), f).status, 'pending'); // unknown duration: not filtered
});

test('one broken channel does not block the others and is recorded', async () => {
  const ws = tempWorkspace([A, B]);
  const tabs = { [A.channelId]: new Error('HTTP Error 404'), [B.channelId]: [entry(vid(1))] };
  const r = await scanAll(ws, { lister: lister(tabs) });
  assert.equal(r[0].ok, false);
  assert.equal(r[1].ok, true);
  const s = loadState(ws);
  assert.equal(s.channels[A.channelId].consecutiveFailures, 1);
  assert.ok(s.lastScanAt);
  assert.equal(s.lastFullSuccessAt, null); // not every creator was checked
});

test('state writes are locked and atomic', () => {
  const ws = tempWorkspace([]);
  const release = acquireLock(ws.lock);
  assert.throws(() => acquireLock(ws.lock), /lock/);
  release();
  // A lock left by a dead process is reclaimed.
  fs.writeFileSync(ws.lock, JSON.stringify({ pid: 999999, host: os.hostname(), at: new Date().toISOString() }));
  const r2 = acquireLock(ws.lock);
  r2();
  assert.ok(!fs.readdirSync(ws.root + '/state').some((f) => f.endsWith('.tmp')));
});
