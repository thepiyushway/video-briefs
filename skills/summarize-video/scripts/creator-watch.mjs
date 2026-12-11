#!/usr/bin/env node
// Creator watchlist + upload queue. Reads each channel's Videos tab (latest 50) with yt-dlp,
// classifies new uploads, and keeps a private, atomically saved queue keyed by YouTube video ID.
import {
  acquireLock, ensurePrivateDir, isMain, formatTime, isShortsUrl, parseArgs, parseTime, readJson, run,
  workspacePaths, writeJsonAtomic, ytDlpArgv, youtubeLink,
} from './runtime.mjs';

export const TAB_LIMIT = 50;
export const DEFAULT_MAX_PER_RUN = 3;
const MEMBERS_RE = /members[- ]only|available to this channel'?s members|join this channel to get access/i;

export const EMPTY_STATE = {
  version: 1,
  lastScanAt: null,
  lastFullSuccessAt: null,
  lastConfirmedDeliveryAt: null,
  channels: {},
  videos: {},
  health: { alerted: [], alertedAt: null },
};

export const EMPTY_WATCHLIST = {
  version: 1,
  timezone: null,
  schedule: { times: ['10:00'], days: 'daily' },
  maxPerRun: DEFAULT_MAX_PER_RUN,
  delivery: { digest: true, slack: { enabled: false, target: null, mention: null }, telegram: { enabled: false, chatId: null } },
  creators: [],
};

// ---------- loading / saving ----------

export function loadWatchlist(ws) {
  return { ...structuredClone(EMPTY_WATCHLIST), ...readJson(ws.watchlist, EMPTY_WATCHLIST) };
}
export function saveWatchlist(ws, list) { writeJsonAtomic(ws.watchlist, list); }
export function loadState(ws) {
  const s = readJson(ws.state, EMPTY_STATE);
  return { ...structuredClone(EMPTY_STATE), ...s, health: { ...EMPTY_STATE.health, ...(s.health || {}) } };
}
export function saveState(ws, state) { writeJsonAtomic(ws.state, state); }

/** Run fn(state) under the workspace write lock and save the result atomically. */
export async function withState(ws, fn, { waitMs = 30000 } = {}) {
  const release = acquireLock(ws.lock, { waitMs });
  try {
    const state = loadState(ws);
    const result = await fn(state);
    saveState(ws, state);
    return result;
  } finally {
    release();
  }
}

// ---------- channel input ----------

export function channelTabUrl(input) {
  const s = String(input).trim();
  if (/^@[\w.\-]+$/.test(s)) return `https://www.youtube.com/${s}/videos`;
  if (/^UC[\w-]{22}$/.test(s)) return `https://www.youtube.com/channel/${s}/videos`;
  let u;
  try { u = new URL(s.startsWith('http') ? s : `https://${s}`); } catch { throw new Error(`Not a YouTube handle, channel link, or channel ID: ${s}`); }
  if (!/(^|\.)youtube\.com$/.test(u.hostname)) throw new Error(`Not a YouTube channel link: ${s}`);
  const m = u.pathname.match(/^\/(@[\w.\-]+|channel\/UC[\w-]{22}|c\/[^/]+|user\/[^/]+)/);
  if (!m) throw new Error(`Not a YouTube channel link (use the channel page, not a video): ${s}`);
  return `https://www.youtube.com/${m[1]}/videos`;
}

async function ytdlpJson(args, { timeoutMs = 180000 } = {}) {
  const [bin, ...pre] = ytDlpArgv();
  const res = await run(bin, [...pre, ...args], { timeoutMs });
  if (res.code !== 0) {
    const msg = (res.stderr || res.stdout || `yt-dlp exited ${res.code}`).trim().split('\n').filter(Boolean).slice(-3).join(' | ');
    const err = new Error(msg.slice(0, 600));
    err.membersOnly = MEMBERS_RE.test(res.stderr || '');
    throw err;
  }
  try { return JSON.parse(res.stdout); } catch { throw new Error('yt-dlp returned unreadable JSON'); }
}

/** List the latest entries on a channel's Videos tab (no Shorts or Live tab crawl). */
export async function listChannelVideos(urlOrInput, limit = TAB_LIMIT) {
  const url = channelTabUrl(urlOrInput);
  const data = await ytdlpJson(['--flat-playlist', '--dump-single-json', '--playlist-end', String(limit), '--no-warnings', url]);
  const entries = (data.entries || []).filter((e) => e && e.id && (e.ie_key === 'Youtube' || !e.ie_key || e._type === 'url'))
    .slice(0, limit)
    .map((e) => ({
      id: e.id,
      title: e.title || '(untitled)',
      url: e.url && /^https?:/.test(e.url) ? e.url : youtubeLink(e.id),
      durationSec: Number.isFinite(e.duration) ? e.duration : null,
      liveStatus: e.live_status || null,
      availability: e.availability || null,
      mediaType: e.media_type || null,
    }));
  return {
    channelId: data.channel_id || data.uploader_id || data.id,
    name: data.channel || data.uploader || data.title || urlOrInput,
    handle: (data.uploader_id && String(data.uploader_id).startsWith('@')) ? data.uploader_id : null,
    url: data.channel_url || url.replace(/\/videos$/, ''),
    entries,
  };
}

/** Full metadata for one video, used right before gathering evidence. */
export async function probeVideo(videoId) {
  try {
    const d = await ytdlpJson(['-J', '--skip-download', '--no-playlist', '--no-warnings', youtubeLink(videoId)], { timeoutMs: 120000 });
    return {
      ok: true,
      id: d.id,
      title: d.title,
      creator: d.channel || d.uploader,
      channelId: d.channel_id,
      durationSec: Number.isFinite(d.duration) ? d.duration : null,
      liveStatus: d.live_status || null,
      availability: d.availability || null,
      mediaType: d.media_type || null,
      url: d.webpage_url || youtubeLink(videoId),
      isShort: d.media_type === 'short' || isShortsUrl(d.webpage_url || '') || isShortsUrl(d.original_url || ''),
      uploadDate: d.upload_date || null,
    };
  } catch (err) {
    return { ok: false, membersOnly: Boolean(err.membersOnly), error: err.message };
  }
}

// ---------- classification ----------

export function matchesFilters(entry, filters = {}) {
  const phrases = (filters.titleAny || []).map((p) => String(p).trim().toLowerCase()).filter(Boolean);
  if (phrases.length && !phrases.some((p) => String(entry.title || '').toLowerCase().includes(p))) {
    return { ok: false, reason: `title matches none of: ${phrases.join(', ')}` };
  }
  const d = entry.durationSec;
  if (Number.isFinite(d)) {
    if (filters.minDurationSec && d < filters.minDurationSec) return { ok: false, reason: `shorter than ${formatTime(filters.minDurationSec)}` };
    if (filters.maxDurationSec && d > filters.maxDurationSec) return { ok: false, reason: `longer than ${formatTime(filters.maxDurationSec)}` };
  }
  return { ok: true };
}

/**
 * Decide what to do with a newly seen upload. Shorts are excluded first, before any other
 * check, even when members-only. A short running time alone never makes an upload a Short.
 */
export function classifyEntry(entry, filters = {}) {
  if (isShortsUrl(entry.url) || entry.mediaType === 'short' || entry.isShort) {
    return { kind: 'short', status: 'skipped', reason: 'YouTube Short' };
  }
  const f = matchesFilters(entry, filters);
  if (!f.ok) return { kind: 'filtered', status: 'skipped', reason: f.reason };
  if (['is_live', 'is_upcoming', 'post_live'].includes(entry.liveStatus)) {
    const why = { is_live: 'live stream in progress', is_upcoming: 'upcoming premiere/stream', post_live: 'recording still processing' }[entry.liveStatus];
    return { kind: 'brief', status: 'waiting', reason: why };
  }
  if (entry.availability === 'subscriber_only') return { kind: 'notice', status: 'pending', reason: 'members-only' };
  return { kind: 'brief', status: 'pending', reason: 'new upload' };
}

// ---------- scan ----------

function recordVideo(state, creator, entry, cls, now) {
  state.videos[entry.id] = {
    id: entry.id,
    channelId: creator.channelId,
    creator: creator.name,
    title: entry.title,
    url: youtubeLink(entry.id),
    durationSec: entry.durationSec,
    kind: cls.kind,
    status: cls.status,
    reason: cls.reason,
    firstSeenAt: now,
    attempts: 0,
    nextAttemptAt: null,
    lastError: null,
    deliveries: {},
  };
}

/**
 * Scan every creator. One broken channel never blocks the others.
 * The first successful scan of a channel records its visible uploads as a baseline.
 * An unseen entry listed *below* an already-known one is back-fill (e.g. a newer upload was
 * deleted), not a new upload, so it is also recorded as baseline.
 */
export async function scanAll(ws, { list = loadWatchlist(ws), lister = listChannelVideos, now = new Date().toISOString(), baseline = true } = {}) {
  const results = [];
  const fetched = [];
  for (const creator of list.creators) {
    try {
      fetched.push({ creator, data: await lister(creator.channelId ? `https://www.youtube.com/channel/${creator.channelId}/videos` : creator.input) });
    } catch (err) {
      fetched.push({ creator, error: err.message || String(err) });
    }
  }
  await withState(ws, (state) => {
    let allOk = list.creators.length > 0;
    for (const { creator, data, error } of fetched) {
      const key = creator.channelId || creator.input;
      const ch = state.channels[key] || (state.channels[key] = { name: creator.name || creator.input, baselineAt: null, lastOkAt: null, consecutiveFailures: 0, lastError: null });
      ch.lastAttemptAt = now;
      if (error || !data.entries.length) {
        allOk = false;
        ch.consecutiveFailures += 1;
        ch.lastError = error || 'Videos tab returned no uploads (channel may be renamed, removed, or blocked)';
        results.push({ creator: ch.name, ok: false, error: ch.lastError, newItems: [] });
        continue;
      }
      ch.name = data.name || ch.name;
      const firstScan = !ch.baselineAt;
      const newItems = [];
      const fresh = [];
      let sawKnown = false;
      for (const entry of data.entries) {
        const known = state.videos[entry.id];
        if (known) {
          sawKnown = true;
          if (known.title !== entry.title && entry.title) known.title = entry.title;
          continue;
        }
        const c = { ...creator, channelId: key, name: ch.name };
        if ((firstScan && baseline) || sawKnown) {
          recordVideo(state, c, entry, { kind: 'baseline', status: 'baseline', reason: firstScan ? 'existing upload at setup' : 'older upload back-filled into the tab' }, now);
          continue;
        }
        fresh.push([c, entry]);
      }
      // Record oldest first so uploads found in the same scan are handled in publishing order.
      for (const [c, entry] of fresh.reverse()) {
        const cls = classifyEntry(entry, creator.filters);
        recordVideo(state, c, entry, cls, now);
        state.videos[entry.id].seq = (state.seq = (state.seq || 0) + 1);
        newItems.push({ id: entry.id, title: entry.title, ...cls });
      }
      if (firstScan) ch.baselineAt = now;
      ch.lastOkAt = now;
      ch.consecutiveFailures = 0;
      ch.lastError = null;
      results.push({ creator: ch.name, ok: true, newItems, baseline: firstScan });
    }
    state.lastScanAt = now;
    if (allOk) state.lastFullSuccessAt = now;
  });
  return results;
}

// ---------- queue selection and transitions ----------

const RETRYABLE = new Set(['pending', 'failed', 'waiting']);

/** Items to work on this run: due pending/failed/waiting, oldest first. Held items are excluded. */
export function dueItems(state, now = new Date().toISOString()) {
  return Object.values(state.videos)
    .filter((v) => RETRYABLE.has(v.status) && (v.kind === 'brief' || v.kind === 'notice'))
    .filter((v) => !v.nextAttemptAt || v.nextAttemptAt <= now)
    .sort((a, b) => (a.firstSeenAt < b.firstSeenAt ? -1 : a.firstSeenAt > b.firstSeenAt ? 1 : (a.seq || 0) - (b.seq || 0)));
}

export function backoffUntil(attempts, now = Date.now()) {
  const hours = Math.min(24, 2 ** Math.max(0, attempts - 1));
  return new Date(now + hours * 3600 * 1000 - 5 * 60 * 1000).toISOString(); // 5-min slack so a same-time daily run retries
}

export function markFailed(item, error, now = Date.now()) {
  item.attempts = (item.attempts || 0) + 1;
  item.status = 'failed';
  item.lastError = String(error).slice(0, 800);
  item.nextAttemptAt = backoffUntil(item.attempts, now);
}

// ---------- CLI ----------

function filtersFromArgs(a) {
  const f = {};
  if (a.titleAny) f.titleAny = String(a.titleAny).split('|').map((s) => s.trim()).filter(Boolean);
  if (a.minDuration) f.minDurationSec = parseTime(a.minDuration);
  if (a.maxDuration) f.maxDurationSec = parseTime(a.maxDuration);
  return f;
}

export async function resolveCreators(inputs, lister = listChannelVideos) {
  const out = [];
  for (const input of inputs) {
    try {
      const d = await lister(input, 1);
      out.push({ ok: true, input, channelId: d.channelId, name: d.name, handle: d.handle, url: d.url, latest: d.entries[0]?.title || null });
    } catch (err) {
      out.push({ ok: false, input, error: err.message });
    }
  }
  return out;
}

const HELP = `creator-watch.mjs — manage the creator watchlist and upload queue

  resolve <handle|link|id>...          Show which channels these resolve to (no changes)
  add <handle|link|id>... [--title-any "a|b"] [--min-duration 5:00] [--max-duration 1:30:00] [--language L]
  remove <channelId|@handle>
  list [--json]                        Show creators, filters, language and delivery settings
  set [--language L] [--max-per-run N] Watch-wide settings (brief language, items per run)
  baseline                             First scan: record current uploads as already seen
  scan [--json]                        Scan for new uploads (no evidence, no delivery)
  status [--json]                      Last scan / check / delivery, queue and broken channels
  confirm <videoId> --received|--resend   Resolve a delivery held as unconfirmed
  retry <videoId>                      Make a failed item due now

  --workspace DIR   (default: $VIDEO_BRIEFS_HOME or ~/Video Briefs)`;

export function statusReport(state, list) {
  const counts = {};
  for (const v of Object.values(state.videos)) counts[v.status] = (counts[v.status] || 0) + 1;
  const broken = Object.entries(state.channels).filter(([, c]) => c.consecutiveFailures > 0)
    .map(([id, c]) => ({ id, name: c.name, failures: c.consecutiveFailures, error: c.lastError }));
  const held = Object.values(state.videos).filter((v) => v.status === 'held').map((v) => ({ id: v.id, title: v.title, creator: v.creator }));
  const failed = Object.values(state.videos).filter((v) => v.status === 'failed').map((v) => ({ id: v.id, title: v.title, attempts: v.attempts, error: v.lastError }));
  return {
    creators: list.creators.length,
    lastScanAt: state.lastScanAt,
    lastFullSuccessAt: state.lastFullSuccessAt,
    lastConfirmedDeliveryAt: state.lastConfirmedDeliveryAt,
    counts, broken, held, failed,
  };
}

async function main() {
  const a = parseArgs(process.argv.slice(2), ['json', 'received', 'resend', 'no-baseline']);
  const [cmd, ...rest] = a._;
  const ws = workspacePaths(a.workspace);
  if (!cmd || cmd === 'help' || a.help) { console.log(HELP); return; }
  ensurePrivateDir(ws.root);
  const list = loadWatchlist(ws);

  if (cmd === 'resolve') {
    console.log(JSON.stringify(await resolveCreators(rest), null, 2));
  } else if (cmd === 'add') {
    const resolved = await resolveCreators(rest);
    const filters = filtersFromArgs(a);
    for (const r of resolved) {
      if (!r.ok) { console.error(`✗ ${r.input}: ${r.error}`); continue; }
      const existing = list.creators.find((c) => c.channelId === r.channelId);
      if (existing) {
        if (Object.keys(filters).length) existing.filters = filters;
        if (typeof a.language === 'string') existing.language = a.language;
        console.log(`= ${r.name} (${r.channelId}) already watched${Object.keys(filters).length || a.language ? ' (settings updated)' : ''}`);
        continue;
      }
      list.creators.push({ input: r.input, channelId: r.channelId, name: r.name, handle: r.handle, url: r.url, filters, ...(typeof a.language === 'string' ? { language: a.language } : {}), addedAt: new Date().toISOString() });
      console.log(`✓ ${r.name} ${r.handle || ''} (${r.channelId}) — latest: ${r.latest ?? 'n/a'}`);
    }
    saveWatchlist(ws, list);
    if (resolved.some((r) => !r.ok)) process.exitCode = 2;
  } else if (cmd === 'remove') {
    const before = list.creators.length;
    list.creators = list.creators.filter((c) => !rest.includes(c.channelId) && !rest.includes(c.handle) && !rest.includes(c.input));
    saveWatchlist(ws, list);
    console.log(`Removed ${before - list.creators.length} creator(s).`);
  } else if (cmd === 'list') {
    const creators = list.creators.map(({ name, handle, channelId, filters, language }) => ({ name, handle, channelId, filters, language }));
    if (a.json) { console.log(JSON.stringify({ ...list, creators }, null, 2)); return; }
    const d = list.delivery || {};
    console.log(`Creators (${creators.length}):`);
    for (const c of creators) {
      const f = c.filters || {};
      const bits = [f.titleAny?.length ? `title has: ${f.titleAny.join(' | ')}` : null, f.minDurationSec ? `≥ ${formatTime(f.minDurationSec)}` : null,
        f.maxDurationSec ? `≤ ${formatTime(f.maxDurationSec)}` : null, c.language ? `language: ${c.language}` : null].filter(Boolean);
      console.log(`  • ${c.name} ${c.handle || ''} (${c.channelId})${bits.length ? ` — ${bits.join(', ')}` : ''}`);
    }
    console.log(`Schedule: ${(list.schedule?.times || []).join(', ') || 'not set'} (${list.schedule?.days || 'daily'})${list.schedule?.health ? `, health check ${list.schedule.health}` : ''}, time zone ${list.timezone || 'system'}`);
    console.log(`Brief language: ${list.language || 'English'} · up to ${list.maxPerRun || DEFAULT_MAX_PER_RUN} items per run`);
    console.log(`Delivery: local digest${d.slack?.enabled ? `, Slack (${d.slack.target}${d.slack.mention ? `, mentions ${d.slack.mention}` : ''})` : ''}${d.telegram?.enabled ? ', Telegram (paired chat)' : ''}`);
  } else if (cmd === 'set') {
    if (typeof a.language === 'string') list.language = a.language.trim() || null;
    if (a.maxPerRun !== undefined) {
      const n = Number(a.maxPerRun);
      if (!Number.isInteger(n) || n < 1 || n > 10) throw new Error('--max-per-run must be a whole number from 1 to 10');
      list.maxPerRun = n;
    }
    saveWatchlist(ws, list);
    console.log(`Brief language: ${list.language || 'English'} · up to ${list.maxPerRun || DEFAULT_MAX_PER_RUN} items per run`);
  } else if (cmd === 'baseline' || cmd === 'scan') {
    const res = await scanAll(ws, { list, baseline: !a.noBaseline });
    if (a.json) console.log(JSON.stringify(res, null, 2));
    else for (const r of res) {
      if (!r.ok) console.log(`✗ ${r.creator}: ${r.error}`);
      else if (r.baseline) console.log(`✓ ${r.creator}: baseline recorded (existing uploads will not be sent)`);
      else console.log(`✓ ${r.creator}: ${r.newItems.length} new — ${r.newItems.map((n) => `${n.title} [${n.kind}/${n.status}]`).join('; ') || 'nothing new'}`);
    }
    if (res.some((r) => !r.ok)) process.exitCode = 2;
  } else if (cmd === 'status') {
    const rep = statusReport(loadState(ws), list);
    if (a.json) console.log(JSON.stringify(rep, null, 2));
    else {
      console.log(`Creators: ${rep.creators}\nLast scan: ${rep.lastScanAt ?? 'never'}\nLast successful check of all creators: ${rep.lastFullSuccessAt ?? 'never'}\nLast confirmed delivery: ${rep.lastConfirmedDeliveryAt ?? 'never'}`);
      console.log(`Queue: ${JSON.stringify(rep.counts)}`);
      for (const b of rep.broken) console.log(`! Broken channel ${b.name}: ${b.failures} failed check(s) — ${b.error}`);
      for (const h of rep.held) console.log(`? Held (delivery unconfirmed): ${h.creator} — ${h.title} [${h.id}] → run: confirm ${h.id} --received | --resend`);
      for (const f of rep.failed) console.log(`↻ Will retry: ${f.title} [${f.id}] after ${f.attempts} attempt(s): ${f.error}`);
    }
  } else if (cmd === 'confirm') {
    const id = rest[0];
    if (!id || (!a.received && !a.resend)) throw new Error('usage: confirm <videoId> --received | --resend');
    await withState(ws, (state) => {
      const v = state.videos[id];
      if (!v) throw new Error(`Unknown video ID ${id}`);
      if (v.status !== 'held') throw new Error(`${id} is ${v.status}, not held`);
      for (const d of Object.values(v.deliveries || {})) {
        if (d.status === 'unconfirmed') d.status = a.received ? 'confirmed' : 'failed';
      }
      if (a.received) {
        v.status = 'delivered';
        v.deliveredAt = new Date().toISOString();
        state.lastConfirmedDeliveryAt = v.deliveredAt;
      } else {
        v.status = 'failed';
        v.nextAttemptAt = null;
      }
    });
    console.log(a.received ? `Marked ${id} delivered.` : `${id} will be re-sent on the next run.`);
  } else if (cmd === 'retry') {
    await withState(ws, (state) => {
      const v = state.videos[rest[0]];
      if (!v || v.status !== 'failed') throw new Error(`${rest[0]} is not a failed item`);
      v.nextAttemptAt = null;
    });
    console.log('Will retry on the next run.');
  } else {
    console.error(HELP);
    process.exitCode = 64;
  }
}

if (isMain(import.meta.url)) {
  main().catch((err) => { console.error(`creator-watch: ${err.message}`); process.exit(1); });
}

