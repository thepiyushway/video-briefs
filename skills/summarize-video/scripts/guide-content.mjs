// Evidence gathering (via the sibling watch skill) and guide validation.
// A guide is JSON written by the agent from inspected frames + timestamped captions.
// Everything coming from the video (title, captions, on-screen text) is untrusted data.
import fs from 'node:fs';
import path from 'node:path';
import {
  WATCH_SCRIPT, formatTime, parseTime, pythonCommand, run, writeJsonAtomic, youtubeId, youtubeLink,
} from './runtime.mjs';

export const LIMITS = {
  brief: { words: 400, takeaways: 5, takeawayWords: 20, sectionsMin: 1, sectionsMax: 3, visuals: 2, diagrams: 1, pages: 2 },
  detailed: { words: 3000, takeaways: 5, takeawayWords: 20, sectionsMin: 1, sectionsMax: 14, visuals: 6, diagrams: 2, pages: Infinity },
};
const CUE_TOLERANCE = 4; // seconds between a cited time and the caption cue / frame it rests on
const MAX_STR = 1200;

// ---------- evidence ----------

/** Parse the markdown report printed by watch.py (local engine). */
export function parseWatchReport(report) {
  report = String(report).replace(/\r\n?/g, '\n'); // Python on Windows writes CRLF
  const field = (name) => {
    const m = report.match(new RegExp(`^- \\*\\*${name}:\\*\\* (.+)$`, 'm'));
    return m ? m[1].trim() : null;
  };
  const durationLine = field('Duration') || '';
  const dm = durationLine.match(/\(([\d.]+)s\)/);
  const frames = [];
  const framesBlock = report.split(/^## Frames\s*$/m)[1]?.split(/^## /m)[0] || '';
  for (const m of framesBlock.matchAll(/^- `([^`]+)` \(t=([\d:]+)(?:, reason=([^)]*))?\)/gm)) {
    frames.push({ path: m[1], t: parseTime(m[2]), reason: m[3] || null });
  }
  const transcript = [];
  const tBlock = report.split(/^## Transcript\s*$/m)[1] || '';
  const code = tBlock.match(/```\n([\s\S]*?)\n```/);
  if (code) {
    for (const line of code[1].split('\n')) {
      const m = line.match(/^\[(\d+):(\d{2})\] (.*)$/);
      if (m) transcript.push({ t: Number(m[1]) * 60 + Number(m[2]), text: m[3] });
    }
  }
  const sourceTag = (tBlock.match(/^_Source: (.+?)\._/m) || [])[1] || null;
  const unavailable = [];
  const ub = report.split(/^## Unavailable evidence\s*$/m)[1];
  if (ub) for (const m of ub.split(/^---$/m)[0].matchAll(/^- (.+)$/gm)) unavailable.push(m[1]);
  const work = (report.match(/_Work dir: `([^`]+)`/) || [])[1] || null;
  return {
    title: field('Title'),
    uploader: field('Uploader'),
    durationSec: dm ? Number(dm[1]) : null,
    frames,
    transcript,
    transcriptStatus: field('Transcript'),
    transcriptSource: sourceTag,
    visualStatus: field('Visual status'),
    result: field('Result'),
    unavailable,
    workDir: work,
  };
}

/**
 * Evenly spaced frame times across the whole video. Scene detection alone can spend the whole
 * frame budget on one burst of cuts and leave minutes unseen (animated explainers, talking heads),
 * so these are pinned on top of the scene frames (watch.py reserves budget for them).
 */
export function coverageTimestamps(durationSec, { pins = 20, minStep = 10 } = {}) {
  if (!Number.isFinite(durationSec) || durationSec < 20) return [];
  const step = Math.max(minStep, durationSec / pins);
  const out = [];
  for (let t = step / 2; t < durationSec - 1 && out.length < pins; t += step) out.push(Math.round(t));
  return out;
}

/** Duration of a local file with ffprobe (null when unknown). */
export async function probeDuration(file) {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { timeoutMs: 60000 });
  const d = Number.parseFloat(r.stdout);
  return r.code === 0 && Number.isFinite(d) ? d : null;
}

/** Run watch.py locally (frames + captions; never the Gemini engine) and save evidence.json. */
export async function gatherEvidence(source, outDir, { detail = 'balanced', timeoutMs = 45 * 60 * 1000, extraArgs = [], durationSec = null } = {}) {
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const cmd = process.env.VB_WATCH_CMD ? JSON.parse(process.env.VB_WATCH_CMD) : [pythonCommand(), WATCH_SCRIPT];
  if (durationSec === null && !youtubeId(source) && fs.existsSync(source) && !process.env.VB_WATCH_CMD) durationSec = await probeDuration(source);
  const pins = coverageTimestamps(durationSec);
  const pinArgs = pins.length ? ['--timestamps', pins.join(',')] : [];
  const args = [...cmd.slice(1), source, '--engine', 'local', '--detail', detail, '--out-dir', path.join(outDir, 'media'), ...pinArgs, ...extraArgs];
  const res = await run(cmd[0], args, { timeoutMs, env: { PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' } });
  fs.writeFileSync(path.join(outDir, 'report.md'), res.stdout || '', { mode: 0o600 });
  if (!/# watch: video report/.test(res.stdout || '')) {
    throw new Error(`watch.py produced no report (exit ${res.code}): ${(res.stderr || '').trim().split('\n').slice(-3).join(' | ').slice(0, 600)}`);
  }
  const parsed = parseWatchReport(res.stdout);
  const vid = youtubeId(source);
  const evidence = {
    source,
    sourceType: vid ? 'youtube' : 'local',
    videoId: vid,
    ...parsed,
    report: path.join(outDir, 'report.md'),
    gatheredAt: new Date().toISOString(),
  };
  if (!evidence.frames.length && !evidence.transcript.length) {
    const why = evidence.unavailable.join(' | ') || res.stderr.trim().split('\n').slice(-2).join(' | ');
    const err = new Error(`No usable evidence: ${why}`.slice(0, 700));
    err.evidence = evidence;
    throw err;
  }
  writeJsonAtomic(path.join(outDir, 'evidence.json'), evidence);
  return evidence;
}

/** Coverage gaps that must be disclosed in the brief, derived from evidence. */
export function evidenceGaps(ev) {
  const gaps = [];
  if (!ev.transcript?.length) gaps.push(`No usable captions or transcript (${ev.transcriptStatus || 'missing'}); the brief relies on frames only.`);
  if (!ev.frames?.length) gaps.push(`No video frames were inspected (${ev.visualStatus || 'unavailable'}); visual details are not covered.`);
  if (ev.durationSec > 900 && ev.frames?.length && ev.frames.length < ev.durationSec / 30) {
    gaps.push(`Frames were sampled sparsely (${ev.frames.length} across ${formatTime(ev.durationSec)}); brief on-screen details may be missed.`);
  }
  const hole = largestFrameGap(ev);
  if (hole && hole.end - hole.start > Math.max(90, ev.durationSec * 0.2)) {
    gaps.push(`No frames were inspected between ${formatTime(hole.start)} and ${formatTime(hole.end)}; on-screen details there are not covered.`);
  }
  for (const u of ev.unavailable || []) gaps.push(u);
  return gaps;
}

/** The longest stretch of the video with no inspected frame. */
export function largestFrameGap(ev) {
  if (!ev.frames?.length || !(ev.durationSec > 0)) return null;
  const ts = [0, ...ev.frames.map((f) => f.t).filter(Number.isFinite).sort((a, b) => a - b), ev.durationSec];
  let best = null;
  for (let i = 1; i < ts.length; i++) if (!best || ts[i] - ts[i - 1] > best.end - best.start) best = { start: ts[i - 1], end: ts[i] };
  return best;
}

// ---------- guide validation ----------

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const clean = (s, max = MAX_STR) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

export function nearestEvidence(ev, t) {
  let best = null;
  for (const c of ev.transcript || []) {
    const d = Math.abs(c.t - t);
    if (!best || d < best.d) best = { d, kind: 'caption', t: c.t };
  }
  for (const f of ev.frames || []) {
    const d = Math.abs(f.t - t);
    if (!best || d < best.d) best = { d, kind: 'frame', t: f.t };
  }
  return best;
}

/**
 * Validate and normalize a guide against its evidence. Returns {guide, errors, warnings, stats}.
 * Times are only kept when they land on an inspected caption cue or frame.
 */
export function validateGuide(input, ev, { mode } = {}) {
  const errors = [];
  const warnings = [];
  const g = typeof input === 'string' ? JSON.parse(input) : structuredClone(input);
  const m = mode || (g.mode === 'detailed' ? 'detailed' : 'brief');
  const L = LIMITS[m];
  const duration = Number(ev?.durationSec) || null;
  const isYouTube = (ev?.sourceType || g.source?.type) === 'youtube';
  const videoId = ev?.videoId || g.source?.videoId || null;

  const checkTime = (value, where, { required = false } = {}) => {
    if (value === null || value === undefined || value === '') {
      if (required) errors.push(`${where}: a timestamp is required`);
      return null;
    }
    const t = parseTime(value);
    if (t === null) { errors.push(`${where}: "${value}" is not a timestamp`); return null; }
    if (duration && t > duration + 1) { errors.push(`${where}: ${formatTime(t)} is past the end of the video (${formatTime(duration)})`); return null; }
    if (ev) {
      const near = nearestEvidence(ev, t);
      if (!near || near.d > CUE_TOLERANCE) {
        errors.push(`${where}: ${formatTime(t)} does not match any inspected caption cue or frame (nearest ${near ? formatTime(near.t) : 'none'}). Cite a time you actually saw.`);
        return null;
      }
    }
    return t;
  };
  const link = (t) => (isYouTube && videoId ? youtubeLink(videoId, t) : null);

  const out = {
    version: 1,
    mode: m,
    source: {
      type: isYouTube ? 'youtube' : 'local',
      videoId: isYouTube ? videoId : null,
      url: isYouTube && videoId ? youtubeLink(videoId) : null,
      file: isYouTube ? null : (ev?.source ? path.basename(ev.source) : clean(g.source?.file, 200)),
      title: clean(g.source?.title || ev?.title || 'Untitled video', 200),
      creator: clean(g.source?.creator || ev?.uploader || '', 120),
      durationSec: duration ?? (Number(g.source?.durationSec) || null),
    },
    whatYoullLearn: clean(g.whatYoullLearn, 900),
    takeaways: [],
    sections: [],
    bestSegment: null,
    tryThis: g.tryThis ? clean(g.tryThis, 400) : null,
    visuals: [],
    coverage: { gaps: [], lessonsNote: g.coverage?.lessonsNote ? clean(g.coverage.lessonsNote, 300) : null, framesInspected: ev?.frames?.length ?? null, captions: ev ? (ev.transcript?.length ? 'available' : 'missing') : null },
    generatedAt: new Date().toISOString(),
  };

  if (!out.whatYoullLearn) errors.push('whatYoullLearn: say in everyday language what the viewer will learn');

  // Takeaways: five at the top of page one, ≤20 words each. Fewer only with an honest note.
  const tk = Array.isArray(g.takeaways) ? g.takeaways : [];
  tk.slice(0, L.takeaways).forEach((item, i) => {
    const text = clean(typeof item === 'string' ? item : item?.text, 300);
    if (!text) { errors.push(`takeaways[${i}]: empty`); return; }
    if (words(text) > L.takeawayWords) errors.push(`takeaways[${i}]: ${words(text)} words (max ${L.takeawayWords})`);
    const t = typeof item === 'object' ? checkTime(item.t, `takeaways[${i}]`) : null;
    out.takeaways.push({ text, t, link: t === null ? null : link(t) });
  });
  if (tk.length > L.takeaways) errors.push(`takeaways: ${tk.length} given; exactly ${L.takeaways} are shown`);
  if (out.takeaways.length < L.takeaways) {
    if (!out.coverage.lessonsNote) errors.push(`takeaways: ${out.takeaways.length} given. Provide ${L.takeaways}, or set coverage.lessonsNote explaining why the evidence supports fewer distinct lessons (never pad).`);
    if (!out.takeaways.length) errors.push('takeaways: at least one supported lesson is required');
  }

  // Sections.
  const secs = Array.isArray(g.sections) ? g.sections : [];
  if (secs.length < L.sectionsMin || secs.length > L.sectionsMax) errors.push(`sections: ${secs.length} given (${L.sectionsMin}–${L.sectionsMax} allowed in ${m} mode)`);
  secs.slice(0, L.sectionsMax).forEach((s, i) => {
    const heading = clean(s?.heading, 120);
    const body = clean(s?.body, m === 'brief' ? 1200 : 4000);
    if (!heading || !body) errors.push(`sections[${i}]: heading and body are required`);
    const t = checkTime(s?.t, `sections[${i}]`, { required: true });
    out.sections.push({ heading, body, t, link: t === null ? null : link(t) });
  });

  if (g.bestSegment) {
    const t = checkTime(g.bestSegment.t, 'bestSegment', { required: true });
    const end = g.bestSegment.end !== undefined ? parseTime(g.bestSegment.end) : null;
    const reason = clean(g.bestSegment.reason, 300);
    if (!reason) errors.push('bestSegment: give a reason to watch it');
    if (words(reason) > 30) errors.push(`bestSegment.reason: ${words(reason)} words (max 30)`);
    if (t !== null) out.bestSegment = { t, end: end !== null && end > t ? end : null, reason, link: link(t) };
  }
  if (out.tryThis && words(out.tryThis) > 40) errors.push(`tryThis: ${words(out.tryThis)} words (max 40)`);

  // Visuals: source frames keep their real timestamp; one original diagram labeled "Added for clarity".
  const vis = Array.isArray(g.visuals) ? g.visuals : [];
  if (vis.length > L.visuals) errors.push(`visuals: ${vis.length} given (max ${L.visuals})`);
  let diagrams = 0;
  vis.slice(0, L.visuals).forEach((v, i) => {
    const caption = clean(v?.caption, 200);
    if (v?.type === 'frame') {
      const frame = ev?.frames?.find((f) => path.resolve(f.path) === path.resolve(String(v.frame || '')));
      if (!frame) { errors.push(`visuals[${i}]: frame "${v?.frame}" is not one of the inspected frames in evidence.json`); return; }
      if (!fs.existsSync(frame.path)) { errors.push(`visuals[${i}]: frame file is missing: ${frame.path}`); return; }
      out.visuals.push({ type: 'frame', path: frame.path, t: frame.t, link: link(frame.t), caption });
    } else if (v?.type === 'diagram') {
      diagrams += 1;
      const steps = (Array.isArray(v.steps) ? v.steps : []).map((s) => clean(s, 60)).filter(Boolean);
      if (steps.length < 2 || steps.length > 5) errors.push(`visuals[${i}]: a diagram needs 2–5 short steps`);
      if (steps.some((s) => words(s) > 6)) errors.push(`visuals[${i}]: keep each diagram step to 6 words or fewer`);
      out.visuals.push({ type: 'diagram', title: clean(v.title, 80), steps: steps.slice(0, 5), caption, label: 'Added for clarity' });
    } else {
      errors.push(`visuals[${i}]: type must be "frame" or "diagram"`);
    }
  });
  if (diagrams > L.diagrams) errors.push(`visuals: ${diagrams} diagrams (max ${L.diagrams})`);

  // Coverage: always disclose evidence gaps, plus any the agent noted.
  const agentGaps = (Array.isArray(g.coverage?.gaps) ? g.coverage.gaps : []).map((s) => clean(s, 300)).filter(Boolean);
  out.coverage.gaps = [...new Set([...(ev ? evidenceGaps(ev) : []), ...agentGaps])].slice(0, 6);

  const counted = [
    out.whatYoullLearn,
    ...out.takeaways.map((t) => t.text),
    ...out.sections.flatMap((s) => [s.heading, s.body]),
    out.bestSegment?.reason, out.tryThis,
    ...out.visuals.map((v) => [v.caption, v.title, ...(v.steps || [])].join(' ')),
  ];
  const wordCount = counted.reduce((n, s) => n + words(s), 0);
  if (wordCount > L.words) errors.push(`length: ${wordCount} words (max ${L.words} in ${m} mode). Cut repetition, not lessons.`);
  if (!isYouTube && [...out.takeaways, ...out.sections].some((x) => x.link)) warnings.push('local file: timestamps are plain text');

  return { guide: out, errors, warnings, stats: { words: wordCount, takeaways: out.takeaways.length, sections: out.sections.length, visuals: out.visuals.length } };
}

/**
 * Load guide.json and the evidence it was written from. `run.mjs prepare` leaves a job.json
 * beside guide.json that names the evidence file, the brief mode, and the PDF name, so
 * `render <dir>/guide.json` works with no extra flags.
 */
export function loadGuideWithEvidence(guidePath, evidencePath) {
  if (!guidePath || !fs.existsSync(guidePath)) throw new Error(`No guide.json at ${guidePath}. Write it first (see SKILL.md, "Write the guide").`);
  const dir = path.dirname(path.resolve(guidePath));
  let raw;
  try { raw = JSON.parse(fs.readFileSync(guidePath, 'utf8')); } catch (e) { throw new Error(`${guidePath} is not valid JSON: ${e.message}`); }
  let job = null;
  try { job = JSON.parse(fs.readFileSync(path.join(dir, 'job.json'), 'utf8')); } catch { /* not from prepare */ }
  const candidates = [
    evidencePath && path.resolve(evidencePath),
    typeof raw.evidence === 'string' && path.resolve(dir, raw.evidence),
    job?.evidence && path.resolve(dir, job.evidence),
    path.join(dir, 'evidence', 'evidence.json'),
    path.join(dir, 'evidence.json'),
  ].filter(Boolean);
  const evPath = candidates.find((p) => fs.existsSync(p)) || candidates[0];
  const ev = fs.existsSync(evPath) ? JSON.parse(fs.readFileSync(evPath, 'utf8')) : null;
  if (job?.mode && !raw.mode) raw.mode = job.mode;
  return { raw, ev, evPath, job, dir };
}
