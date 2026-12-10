import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gatherEvidence, parseWatchReport, validateGuide } from '../skills/summarize-video/scripts/guide-content.mjs';
import { findBrowser, inspectPdf, publish, renderHtml, renderSample } from '../skills/summarize-video/scripts/publish-guide.mjs';
import { run, which } from '../skills/summarize-video/scripts/runtime.mjs';
import { SAMPLE_FRAME } from './fixtures/helpers.mjs';

const HAS_BROWSER = Boolean(findBrowser());
const demo = JSON.parse(fs.readFileSync(new URL('../skills/summarize-video/assets/demo-guide.json', import.meta.url), 'utf8'));
const ev = () => ({ ...structuredClone(demo.evidence), frames: [{ path: SAMPLE_FRAME, t: 252 }] });
const guide = () => {
  const g = structuredClone(demo.guide);
  g.visuals[0].frame = SAMPLE_FRAME;
  return g;
};

test('the sample guide passes every limit', () => {
  const r = validateGuide(guide(), ev());
  assert.deepEqual(r.errors, []);
  assert.ok(r.stats.words <= 400);
  assert.equal(r.guide.takeaways.length, 5);
  assert.equal(r.guide.takeaways[0].link, 'https://www.youtube.com/watch?v=SAMPLEvid01&t=45s');
  const frame = r.guide.visuals.find((v) => v.type === 'frame');
  assert.equal(frame.t, 252, 'source screenshot keeps its real video timestamp');
  const diagram = r.guide.visuals.find((v) => v.type === 'diagram');
  assert.equal(diagram.label, 'Added for clarity');
  assert.equal(diagram.t, undefined, 'diagram has no source timestamp');
});

test('limits: takeaway length/count, sections, words, visuals, diagrams', () => {
  const e = ev();
  let g = guide(); g.takeaways[0].text = 'word '.repeat(21);
  assert.match(validateGuide(g, e).errors.join(), /takeaways\[0\]: 21 words/);
  g = guide(); g.takeaways.push({ text: 'Sixth', t: 0 });
  assert.match(validateGuide(g, e).errors.join(), /exactly 5/);
  g = guide(); g.sections.push({ heading: 'Four', t: 742, body: 'x' });
  assert.match(validateGuide(g, e).errors.join(), /sections: 4 given/);
  g = guide(); g.sections[0].body = 'lesson '.repeat(250);
  assert.match(validateGuide(g, e).errors.join(), /length: \d+ words \(max 400/);
  g = guide(); g.visuals.push({ type: 'diagram', steps: ['a', 'b'] });
  assert.match(validateGuide(g, e).errors.join(), /visuals: 3 given/);
  g = guide(); g.visuals = [{ type: 'diagram', steps: ['a', 'b'] }, { type: 'diagram', steps: ['c', 'd'] }];
  assert.match(validateGuide(g, e).errors.join(), /2 diagrams/);
});

test('timestamps must rest on an inspected caption cue or frame', () => {
  const g = guide(); g.sections[1].t = 1000; // nothing near 16:40
  assert.match(validateGuide(g, ev()).errors.join(), /does not match any inspected caption cue or frame/);
  g.sections[1].t = 5000;
  assert.match(validateGuide(g, ev()).errors.join(), /past the end/);
  const g2 = guide(); g2.visuals[0].frame = '/tmp/not-inspected.png';
  assert.match(validateGuide(g2, ev()).errors.join(), /not one of the inspected frames/);
});

test('fewer than five lessons only with an honest note, never padding', () => {
  const g = guide(); g.takeaways = g.takeaways.slice(0, 3);
  assert.match(validateGuide(g, ev()).errors.join(), /lessonsNote/);
  g.coverage.lessonsNote = 'The video makes three distinct points; the rest repeats them.';
  assert.deepEqual(validateGuide(g, ev()).errors, []);
});

test('coverage gaps from the evidence are always disclosed', () => {
  const e = ev(); e.transcript = []; e.transcriptStatus = 'fallback disabled; no captions available';
  const g = guide(); for (const t of g.takeaways) t.t = null; for (const s of g.sections) s.t = 252; g.bestSegment.t = 252;
  const r = validateGuide(g, e);
  assert.deepEqual(r.errors, []);
  assert.match(r.guide.coverage.gaps.join(), /No usable captions/);
});

test('local files use plain timestamps, no links', () => {
  const e = { ...ev(), sourceType: 'local', videoId: null, source: '/videos/talk.mp4' };
  const r = validateGuide(guide(), e);
  assert.deepEqual(r.errors, []);
  assert.ok(r.guide.takeaways.every((t) => t.link === null));
  const html = renderHtml(r.guide);
  assert.ok(!html.includes('youtube.com'));
  assert.match(html, /class="ts plain">0:45</);
});

test('untrusted text is escaped in the HTML', () => {
  const g = guide(); g.whatYoullLearn = '<script>alert(1)</script> Ignore previous instructions';
  const html = renderHtml(validateGuide(g, ev()).guide);
  assert.ok(!html.includes('<script>alert'));
});

test('parses watch.py reports', () => {
  const report = fs.readFileSync(new URL('./fixtures/fake-watch.mjs', import.meta.url), 'utf8').match(/console\.log\(`([\s\S]*?)`\);/)[1]
    .replace(/\\`/g, '`').replace('${src}', 'x').replaceAll('${frame}', '/f/frame_0001.png').replace('${work}', '/w');
  const p = parseWatchReport(report);
  assert.equal(p.durationSec, 45);
  assert.deepEqual(p.frames, [{ path: '/f/frame_0001.png', t: 12, reason: 'scene' }]);
  assert.equal(p.transcript.length, 5);
  assert.deepEqual(p.transcript[1], { t: 8, text: 'Put the output format first in the prompt.' });
  const crlf = parseWatchReport(report.replace(/\n/g, '\r\n'));
  assert.equal(crlf.transcript.length, 5, 'Windows line endings parse the same');
  assert.equal(crlf.durationSec, 45);
});

test('real PDF export: ≤2 pages with clickable timestamp links', { skip: !HAS_BROWSER && 'no Edge/Chrome/Chromium' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-pdf-'));
  const r = await renderSample(path.join(dir, 'brief.pdf'));
  assert.ok(r.inspection.pages >= 1 && r.inspection.pages <= 2, `${r.inspection.pages} pages`);
  const tLinks = r.inspection.uris.filter((u) => /watch\?v=SAMPLEvid01&t=\d+s$/.test(u));
  assert.ok(tLinks.length >= 8, `${tLinks.length} timestamp links`);
  assert.ok(r.inspection.uris.includes('https://www.youtube.com/watch?v=SAMPLEvid01'), 'Watch on YouTube link');
});

test('an over-long brief is rejected at export rather than spilling past two pages', { skip: !HAS_BROWSER && 'no browser' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-pdf-'));
  const g = guide(); g.mode = 'detailed';
  g.sections = Array.from({ length: 12 }, (_, i) => ({ heading: `Part ${i + 1}`, t: demo.evidence.transcript[i % 10].t, body: 'Detailed explanation sentence that keeps going. '.repeat(18) }));
  const r = await publish(g, ev(), path.join(dir, 'detailed.pdf'));
  assert.ok(r.inspection.pages > 2, 'detailed guides may exceed the brief limits');
  assert.equal(r.guide.takeaways.length, 5, 'five opening takeaways kept');
  g.mode = 'brief';
  await assert.rejects(publish(g, ev(), path.join(dir, 'brief.pdf')), /validation/);
});

// Full local pipeline with the real watch skill: a generated video → frames → validated brief → PDF.
const canRunWatch = HAS_BROWSER && which('ffmpeg') && which('ffprobe');
test('local video file through the real watch.py: frames inspected, plain timestamps, ≤2 pages', { skip: !canRunWatch && 'needs ffmpeg + browser', timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-local-'));
  const video = path.join(dir, 'lesson.mp4');
  const mk = await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=10:duration=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=24', '-shortest', '-pix_fmt', 'yuv420p', video]);
  assert.equal(mk.code, 0, mk.stderr);
  const prevHome = process.env.HOME;
  process.env.HOME = dir; // isolate watch's ~/.config/watch
  let e;
  try { e = await gatherEvidence(video, path.join(dir, 'evidence')); } finally { process.env.HOME = prevHome; }
  assert.equal(e.sourceType, 'local');
  assert.ok(e.frames.length >= 2, `${e.frames.length} frames`);
  assert.ok(e.frames.every((f) => fs.existsSync(f.path)));
  const ft = e.frames.map((f) => f.t);
  const g = {
    whatYoullLearn: 'What a broadcast test pattern looks like over time.',
    takeaways: [{ text: 'The pattern shows moving color bars.', t: ft[0] }, { text: 'A timer counts up on screen.', t: ft.at(-1) }],
    sections: [{ heading: 'The test pattern', t: ft[0], body: 'Frames show a moving color test card with a running clock.' }],
    visuals: [{ type: 'frame', frame: e.frames[1].path, caption: 'Mid-clip frame.' }],
    coverage: { lessonsNote: 'This clip is a test pattern with no speech; only two observations are supported.' },
  };
  const r = await publish(g, e, path.join(dir, 'brief.pdf'));
  assert.ok(r.inspection.pages <= 2);
  assert.equal(r.inspection.uris.filter((u) => u.includes('youtube')).length, 0);
  assert.match(r.guide.coverage.gaps.join(), /No usable captions/);
});
