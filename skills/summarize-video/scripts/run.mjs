#!/usr/bin/env node
// Orchestration: the scheduled run, one-video briefs, and the health check.
import fs from 'node:fs';
import path from 'node:path';
import {
  SCRIPTS_DIR, acquireLock, ensurePrivateDir, isMain, log, parseArgs, parseDays, readJson, slugify, stamp,
  workspacePaths, writeJsonAtomic, youtubeId,
} from './runtime.mjs';
import {
  classifyEntry, dueItems, listChannelVideos, loadWatchlist, markFailed, probeVideo, scanAll, statusReport, withState,
} from './creator-watch.mjs';
import { gatherEvidence, validateGuide } from './guide-content.mjs';
import { authorGuide } from './author.mjs';
import { publish } from './publish-guide.mjs';
import { loadDeliveryConfig, sendRemote, withMention, writeDigest } from './delivery.mjs';
import { slackSendText } from './slack.mjs';
import { telegramSendText } from './telegram.mjs';

const MAX_PROBES = 10;

function loadConfig(ws) { return readJson(ws.config, {}); }

/** Longest normal gap between runs, in hours (e.g. weekdays-only: Friday → Monday is 72 h). */
export function expectedIntervalHours(list) {
  const times = list.schedule?.times?.length || 1;
  let days;
  try { days = parseDays(list.schedule?.days); } catch { return 24 * 7; } // unknown value such as "weekly"
  if (!days) return 24 / times;
  let maxGap = 0;
  days.forEach((d, i) => { maxGap = Math.max(maxGap, (i + 1 < days.length ? days[i + 1] : days[0] + 7) - d); });
  return maxGap * 24;
}

/** Problems worth telling the user about. Missing a window is reported, never treated as "nothing new". */
export function findProblems(state, list, { now = Date.now(), previousScanAt = state.lastScanAt } = {}) {
  const problems = [];
  const hours = expectedIntervalHours(list);
  if (previousScanAt && now - Date.parse(previousScanAt) > hours * 1.5 * 3600e3) {
    problems.push({ key: `missed-window:${previousScanAt}`, text: `Missed upload window: the previous check was ${previousScanAt} (expected every ${hours}h). The computer was probably off or asleep; uploads in that gap are still picked up because the latest 50 are read.` });
  }
  for (const [id, c] of Object.entries(state.channels)) {
    if (c.consecutiveFailures > 0) problems.push({ key: `broken:${id}`, text: `Could not check ${c.name} (${c.consecutiveFailures} failed check${c.consecutiveFailures > 1 ? 's' : ''}): ${c.lastError}` });
  }
  for (const v of Object.values(state.videos)) {
    if (v.status === 'held') problems.push({ key: `held:${v.id}`, text: `Delivery of "${v.title}" may or may not have arrived. Check, then run: creator-watch.mjs confirm ${v.id} --received (or --resend).` });
    if (v.status === 'failed' && v.attempts >= 3) problems.push({ key: `failing:${v.id}`, text: `"${v.title}" failed ${v.attempts} times: ${v.lastError}` });
  }
  return problems;
}

async function processBrief(ws, item, { config, dc, senders, mode = 'brief', language = null }) {
  // A retry after a failed send reuses the finished PDF instead of re-watching the video.
  if (item.pdf && fs.existsSync(item.pdf) && fs.existsSync(item.pdf.replace(/\.pdf$/i, '.guide.json'))) {
    const guide = JSON.parse(fs.readFileSync(item.pdf.replace(/\.pdf$/i, '.guide.json'), 'utf8'));
    const status = await sendRemote(item, { type: 'brief', guide, pdf: item.pdf }, dc, senders);
    return { status, guide, pdf: item.pdf };
  }
  const workDir = ensurePrivateDir(path.join(ws.work, item.id));
  const evDir = path.join(workDir, 'evidence');
  const ev = await gatherEvidence(item.url, evDir, { durationSec: item.durationSec ?? null });
  const evidencePath = path.join(evDir, 'evidence.json');
  const validate = (raw) => validateGuide(raw, ev, { mode });
  let raw = await authorGuide({ workDir, evidencePath, mode, config, language, validate });
  const date = new Date().toISOString().slice(0, 10);
  const pdf = path.join(ws.briefs, `${date} ${slugify(item.creator, 30)} - ${slugify(ev.title || item.title, 60)}.pdf`);
  let published;
  try {
    published = await publish({ ...raw, source: { ...(raw.source || {}), creator: item.creator } }, ev, pdf);
  } catch (err) {
    if (!err.inspection) throw err; // too many pages → one shortening round
    raw = await authorGuide({ workDir, evidencePath, mode, config, language, validate, rounds: 1, initialErrors: [err.message] });
    published = await publish({ ...raw, source: { ...(raw.source || {}), creator: item.creator } }, ev, pdf);
  }
  fs.rmSync(path.join(evDir, 'media'), { recursive: true, force: true }); // downloaded video/frames are embedded or no longer needed
  const status = await sendRemote(item, { type: 'brief', guide: published.guide, pdf }, dc, senders);
  return { status, guide: published.guide, pdf };
}

/** One scheduled run: scan, then up to maxPerRun briefs/notices, then digest. */
export async function scheduledRun(ws, { now = new Date(), deps = {} } = {}) {
  const releaseRun = acquireLock(path.join(ws.root, 'state', 'run.lock'));
  const runLog = [];
  const note = (o) => { runLog.push({ at: new Date().toISOString(), ...o }); };
  try {
    const list = loadWatchlist(ws);
    const config = loadConfig(ws);
    const dc = loadDeliveryConfig(ws, list);
    const previousScanAt = (await withState(ws, (s) => s.lastScanAt));
    const scan = await scanAll(ws, { list, lister: deps.lister || listChannelVideos, now: now.toISOString() });
    note({ event: 'scan', scan });

    const entries = [];
    const maxPerRun = list.maxPerRun || 3;
    let handled = 0;
    let probes = 0;
    const due = await withState(ws, (s) => dueItems(s, now.toISOString()).map((v) => v.id));
    for (const id of due) {
      if (handled >= maxPerRun) break;
      let item = await withState(ws, (s) => structuredClone(s.videos[id]));
      if (item.kind === 'brief') {
        if (probes++ >= MAX_PROBES) break;
        const p = await (deps.probe || probeVideo)(id);
        if (!p.ok) {
          if (p.membersOnly) item.kind = 'notice';
          else { await withState(ws, (s) => markFailed(s.videos[id], `metadata check failed: ${p.error}`, now.getTime())); note({ event: 'probe-failed', id, error: p.error }); continue; }
        } else {
          const cls = classifyEntry({ ...item, url: p.url, liveStatus: p.liveStatus, availability: p.availability, mediaType: p.mediaType, isShort: p.isShort, durationSec: p.durationSec ?? item.durationSec },
            (list.creators.find((c) => c.channelId === item.channelId) || {}).filters);
          if (cls.status !== 'pending' || cls.kind !== item.kind) {
            await withState(ws, (s) => Object.assign(s.videos[id], { kind: cls.kind, status: cls.status, reason: cls.reason, title: p.title || item.title, durationSec: p.durationSec }));
            if (cls.status !== 'pending') { note({ event: 'reclassified', id, ...cls }); continue; }
          }
          item = { ...item, kind: cls.kind, title: p.title || item.title };
        }
      }
      handled += 1;
      try {
        let result;
        if (item.kind === 'notice') {
          const status = await sendRemote(item, { type: 'notice' }, dc, deps.senders);
          result = { status, type: 'notice' };
        } else {
          const creator = list.creators.find((c) => c.channelId === item.channelId) || {};
          const r = await (deps.processBrief || processBrief)(ws, item, { config, dc, senders: deps.senders, language: creator.language || list.language || null });
          result = { ...r, type: 'brief' };
        }
        const at = new Date().toISOString();
        item.deliveries = { ...item.deliveries, digest: { status: 'confirmed', at } };
        await withState(ws, (s) => {
          const v = s.videos[id];
          Object.assign(v, { kind: item.kind, title: item.title, deliveries: item.deliveries, pdf: result.pdf || null });
          if (result.status === 'delivered') { v.status = 'delivered'; v.deliveredAt = at; v.lastError = null; s.lastConfirmedDeliveryAt = at; }
          else if (result.status === 'held') { v.status = 'held'; }
          else markFailed(v, Object.values(item.deliveries).map((d) => d.error).filter(Boolean).join('; ') || 'delivery failed', now.getTime());
        });
        entries.push({ type: result.type, item, guide: result.guide, pdf: result.pdf });
        note({ event: 'handled', id, kind: item.kind, status: result.status });
      } catch (err) {
        await withState(ws, (s) => markFailed(s.videos[id], err.message, now.getTime()));
        note({ event: 'failed', id, error: err.message });
        log(`✗ ${item.title}: ${err.message}`);
      }
    }

    const state = await withState(ws, (s) => structuredClone(s));
    const problems = [...findProblems(state, list, { now: now.getTime(), previousScanAt }).map((p) => p.text), ...dc.misconfigured];
    const digest = writeDigest(ws, { entries, problems, now });
    if (problems.length) await healthCheck(ws, { notify: true, now: now.getTime(), previousScanAt, deps });
    note({ event: 'done', handled, digest, problems });
    return { scan, entries: entries.map((e) => ({ id: e.item.id, type: e.type, pdf: e.pdf || null, deliveries: e.item.deliveries })), digest, problems };
  } finally {
    ensurePrivateDir(ws.logs);
    fs.appendFileSync(path.join(ws.logs, `run-${stamp(now).slice(0, 7)}.jsonl`), runLog.map((l) => JSON.stringify(l)).join('\n') + '\n', { mode: 0o600 });
    releaseRun();
  }
}

/**
 * Health check: alert once per incident. An incident is the set of current problem keys;
 * an alert goes out only when a key appears that was not already alerted.
 * Also flags a schedule that stopped running altogether.
 */
export async function healthCheck(ws, { notify = true, now = Date.now(), previousScanAt, deps = {} } = {}) {
  const list = loadWatchlist(ws);
  return withState(ws, async (state) => {
    const problems = findProblems(state, list, { now, previousScanAt: previousScanAt === undefined ? state.lastScanAt : previousScanAt });
    const hours = expectedIntervalHours(list);
    if (list.creators.length && (!state.lastFullSuccessAt || now - Date.parse(state.lastFullSuccessAt) > hours * 1.5 * 3600e3)) {
      problems.push({ key: `stale:${state.lastFullSuccessAt}`, text: `No successful check of all creators since ${state.lastFullSuccessAt || 'setup'}. The scheduled run may not be running.` });
    }
    const keys = problems.map((p) => p.key);
    const fresh = problems.filter((p) => !state.health.alerted.includes(p.key));
    let sent = null;
    if (notify && fresh.length) {
      const text = `Video briefs need attention:\n${fresh.map((p) => `• ${p.text}`).join('\n')}`;
      const dc = loadDeliveryConfig(ws, list);
      try {
        if (dc.slack) sent = await (deps.slackSendText || slackSendText)({ ...dc.slack, text: withMention(text, dc.slack.mention) });
        else if (dc.telegram) sent = await (deps.telegramSendText || telegramSendText)({ ...dc.telegram, text });
      } catch (err) { log(`health alert not sent: ${err.message}`); }
    }
    // Only remember alerted keys once the alert went out (or there is no remote channel).
    if (!notify || sent || !fresh.length || !(loadDeliveryConfig(ws, list).slack || loadDeliveryConfig(ws, list).telegram)) {
      state.health.alerted = keys; // resolved incidents drop out, so a recurrence alerts again
      state.health.alertedAt = new Date(now).toISOString();
    }
    return { problems: problems.map((p) => p.text), alerted: fresh.length && sent ? fresh.map((p) => p.text) : [] };
  });
}

/** On-demand: gather evidence for one video or file. The interactive agent then writes guide.json. */
export async function prepareOne(source, { outRoot, allowShort = false, detailed = false, language = null } = {}) {
  const vid = youtubeId(source);
  let title = path.basename(String(source));
  let durationSec = null;
  if (vid) {
    const p = await probeVideo(vid);
    if (!p.ok) throw new Error(p.membersOnly ? 'This video is members-only and I do not have access, so I cannot watch or summarize it.' : `Could not read the video: ${p.error}`);
    if (p.isShort && !allowShort) throw new Error('This is a YouTube Short. Ask explicitly for a Short brief (--allow-short) if you want one.');
    if (['is_live', 'is_upcoming', 'post_live'].includes(p.liveStatus)) throw new Error('This video is live, upcoming, or still processing; try again once the recording is playable.');
    title = p.title || title;
    durationSec = p.durationSec ?? null;
    source = p.url;
  } else if (!fs.existsSync(source)) {
    throw new Error(`Not a YouTube link or an existing local file: ${source}`);
  }
  const dir = ensurePrivateDir(path.join(outRoot, `${new Date().toISOString().slice(0, 10)} ${slugify(title, 60)}`));
  const ev = await gatherEvidence(vid ? source : path.resolve(source), path.join(dir, 'evidence'), { durationSec });
  const manifest = { source, title: ev.title || title, mode: detailed ? 'detailed' : 'brief', language, evidence: 'evidence/evidence.json', guide: 'guide.json', pdf: `${slugify(ev.title || title, 60)}.pdf` };
  writeJsonAtomic(path.join(dir, 'job.json'), manifest);
  const guide = path.join(dir, 'guide.json');
  return {
    dir, evidence: path.join(dir, 'evidence', 'evidence.json'), report: ev.report, guide,
    title: manifest.title, frames: ev.frames.length, captions: ev.transcript.length, durationSec: ev.durationSec, mode: manifest.mode, language,
    next: [
      'Read the evidence file and open every frame image it lists.',
      `Write ${guide} (SKILL.md, "Write the guide")${language ? `, all prose in ${language}` : ''}.`,
      `node "${path.join(SCRIPTS_DIR, 'publish-guide.mjs')}" render "${guide}"`,
    ],
  };
}

const HELP = `run.mjs
  scheduled                       Scheduled run: scan, ≤3 briefs/notices, private delivery, digest
  prepare <youtube-url|file> [--detailed] [--allow-short] [--language L] [--out DIR]
                                  Gather frames + captions for a one-off brief (no delivery, no watchlist change)
  health [--no-notify]            Check for missed runs, broken channels, held deliveries (alerts once per incident)
  status                          Same as creator-watch.mjs status
  --workspace DIR`;

async function main() {
  const a = parseArgs(process.argv.slice(2), ['detailed', 'allow-short', 'no-notify', 'json']);
  const [cmd, arg] = a._;
  const ws = workspacePaths(a.workspace);
  if (cmd === 'scheduled') {
    if (!fs.existsSync(ws.watchlist)) throw new Error(`No watchlist at ${ws.watchlist}. Run setup.mjs init, then set up the creator watch.`);
    const r = await scheduledRun(ws);
    console.log(JSON.stringify(r, null, 2));
  } else if (cmd === 'prepare') {
    if (!arg) throw new Error('usage: run.mjs prepare <youtube-url|file> [--detailed] [--allow-short] [--language L] [--out DIR]');
    const r = await prepareOne(arg, { outRoot: path.resolve(a.out || ws.briefs), allowShort: Boolean(a.allowShort), detailed: Boolean(a.detailed), language: typeof a.language === 'string' ? a.language : null });
    console.log(JSON.stringify(r, null, 2));
  } else if (cmd === 'health') {
    const r = await healthCheck(ws, { notify: !a.noNotify });
    console.log(JSON.stringify(r, null, 2));
  } else if (cmd === 'status') {
    console.log(JSON.stringify(statusReport((await withState(ws, (s) => s)), loadWatchlist(ws)), null, 2));
  } else {
    console.log(HELP);
    if (cmd) process.exitCode = 64;
  }
}

if (isMain(import.meta.url)) main().catch((err) => { console.error(`run: ${err.message}`); process.exit(1); });
