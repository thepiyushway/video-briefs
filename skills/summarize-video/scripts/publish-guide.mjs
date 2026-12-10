#!/usr/bin/env node
// Render a validated guide to a self-contained HTML page, then to PDF with an installed
// Edge, Chrome, or Chromium (headless print). Checks page count and clickable links.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { ASSETS_DIR, formatTime, isMain, log, parseArgs, run, which, writeFileAtomic, writeJsonAtomic } from './runtime.mjs';
import { LIMITS, loadGuideWithEvidence, validateGuide } from './guide-content.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function ts(t, link) {
  if (t === null || t === undefined) return '';
  return link ? `<a class="ts" href="${esc(link)}">${formatTime(t)}</a>` : `<span class="ts plain">${formatTime(t)}</span>`;
}

function wrap(text, max = 16) {
  const out = [];
  let line = '';
  for (const w of String(text).split(/\s+/)) {
    if ((line + ' ' + w).trim().length > max && line) { out.push(line); line = w; } else line = (line + ' ' + w).trim();
  }
  if (line) out.push(line);
  return out.slice(0, 3);
}

/** Original flow diagram (no source timestamp). */
export function diagramSvg(steps, { compact = false } = {}) {
  const n = steps.length;
  const W = compact ? 340 : 520; const gap = compact ? 16 : 22; const boxW = (W - (n - 1) * gap) / n; const boxH = compact ? 70 : 58; const H = boxH + 24; const y = 12;
  const fs = compact ? 10 : 11.5;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img">`;
  svg += '<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#1d5c57"/></marker></defs>';
  steps.forEach((s, i) => {
    const x = i * (boxW + gap);
    svg += `<rect x="${x.toFixed(1)}" y="${y}" width="${boxW.toFixed(1)}" height="${boxH}" rx="7" fill="${i === n - 1 ? '#1d5c57' : '#ffffff'}" stroke="#1d5c57" stroke-width="1.4"/>`;
    const lines = wrap(s, Math.max(6, Math.floor((boxW - 12) / (fs * 0.7))));
    lines.forEach((ln, j) => {
      const ty = y + boxH / 2 + (j - (lines.length - 1) / 2) * (fs + 2) + 4;
      svg += `<text x="${(x + boxW / 2).toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" font-family="-apple-system,Segoe UI,Helvetica,Arial,sans-serif" font-size="${fs}" font-weight="600" fill="${i === n - 1 ? '#ffffff' : '#17181c'}">${esc(ln)}</text>`;
    });
    if (i < n - 1) svg += `<line x1="${(x + boxW + 2).toFixed(1)}" y1="${y + boxH / 2}" x2="${(x + boxW + gap - 3).toFixed(1)}" y2="${y + boxH / 2}" stroke="#1d5c57" stroke-width="1.6" marker-end="url(#ar)"/>`;
  });
  return svg + '</svg>';
}

function imageDataUri(file) {
  const ext = path.extname(file).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}

/** "Five takeaways" only when there are five; an honest brief can have fewer. */
export function takeawayHeading(g) {
  const n = g.takeaways.length;
  return n === 5 ? 'Five takeaways' : n === 1 ? 'Key takeaway' : 'Takeaways';
}

// Untrusted text in Markdown: no raw HTML, no injected links.
const mdEsc = (s) => String(s ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/([[\]])/g, '\\$1');

/** Plain Markdown copy of a validated guide, for notes apps (Obsidian, Notion) and search. */
export function renderMarkdown(g) {
  const at = (t, link) => (t === null || t === undefined ? '' : link ? ` [${formatTime(t)}](${link})` : ` (${formatTime(t)})`);
  const meta = [g.source.creator, g.source.durationSec ? formatTime(g.source.durationSec) : null, g.mode === 'detailed' ? 'Detailed guide' : 'Learning brief'].filter(Boolean).map(mdEsc).join(' · ');
  const out = [`# ${mdEsc(g.source.title)}`, '', meta, ''];
  out.push(g.source.url ? `Watch: <${g.source.url}>` : `Local file: ${mdEsc(g.source.file || '')}`, '');
  out.push("## What you'll learn", '', mdEsc(g.whatYoullLearn), '', `## ${takeawayHeading(g)}`, '');
  if (g.coverage.lessonsNote && g.takeaways.length < 5) out.push(`_${mdEsc(g.coverage.lessonsNote)}_`, '');
  g.takeaways.forEach((k, i) => out.push(`${i + 1}. ${mdEsc(k.text)}${at(k.t, k.link)}`));
  out.push('');
  if (g.bestSegment) out.push(`**Best segment**${at(g.bestSegment.t, g.bestSegment.link)}${g.bestSegment.end ? ` to ${formatTime(g.bestSegment.end)}` : ''}: ${mdEsc(g.bestSegment.reason)}`, '');
  for (const s of g.sections) out.push(`## ${mdEsc(s.heading)}${at(s.t, s.link)}`, '', mdEsc(s.body), '');
  for (const v of g.visuals) {
    if (v.type === 'diagram') out.push(`**${mdEsc(v.title || 'Diagram')}** (added for clarity): ${v.steps.map(mdEsc).join(' → ')}${v.caption ? `. ${mdEsc(v.caption)}` : ''}`, '');
    else out.push(`> Frame at${at(v.t, v.link)}${v.caption ? `: ${mdEsc(v.caption)}` : ''}`, '');
  }
  if (g.tryThis) out.push('## Try this', '', mdEsc(g.tryThis), '');
  if (g.coverage.gaps.length) out.push('## Coverage gaps', '', ...g.coverage.gaps.map((x) => `- ${mdEsc(x)}`), '');
  return out.join('\n');
}

export function renderHtml(g) {
  const yt = g.source.type === 'youtube';
  const meta = [g.source.creator && `<b>${esc(g.source.creator)}</b>`, g.source.durationSec ? formatTime(g.source.durationSec) : null,
    g.mode === 'detailed' ? 'Detailed guide' : 'Learning brief'].filter(Boolean).join(' · ');
  const watch = yt
    ? `<a class="watch" href="${esc(g.source.url)}">Watch on YouTube ↗</a>`
    : `<span class="watch local">Local file: ${esc(g.source.file || '')}</span>`;
  const best = g.bestSegment
    ? `<div class="best"><p class="label">Best segment ${ts(g.bestSegment.t, g.bestSegment.link)}${g.bestSegment.end ? ` <span class="ts plain">to ${formatTime(g.bestSegment.end)}</span>` : ''}</p>${esc(g.bestSegment.reason)}</div>`
    : '';
  const takeaways = `<aside class="takeaways"><h2>${takeawayHeading(g)}</h2>${g.coverage.lessonsNote && g.takeaways.length < 5 ? `<p class="note">${esc(g.coverage.lessonsNote)}</p>` : ''}<ol>${g.takeaways.map((t) => `<li>${esc(t.text)}${ts(t.t, t.link)}</li>`).join('')}</ol></aside>`;
  const sections = g.sections.map((s) => `<div class="section"><h3>${ts(s.t, s.link)}<span>${esc(s.heading)}</span></h3><p>${esc(s.body)}</p></div>`);
  const compact = g.visuals.length > 1;
  const figs = g.visuals.map((v) => v.type === 'frame'
    ? `<figure><img src="${imageDataUri(v.path)}" alt=""><figcaption><span class="tag">Frame at ${v.link ? `<a href="${esc(v.link)}">${formatTime(v.t)}</a>` : formatTime(v.t)}</span>${v.caption ? ` — ${esc(v.caption)}` : ''}</figcaption></figure>`
    : `<figure><div class="diagram-box"><span class="clarity">Added for clarity</span>${diagramSvg(v.steps, { compact })}</div><figcaption>${v.title ? `<span class="tag">${esc(v.title)}</span>` : ''}${v.caption ? `${v.title ? ' — ' : ''}${esc(v.caption)}` : ''}</figcaption></figure>`);
  const visuals = figs.length ? `<div class="visuals ${figs.length > 1 ? 'two' : ''}">${figs.join('')}</div>` : '';
  // Visuals sit after the first section so page one keeps the overview + takeaways.
  const main = sections.length ? [sections[0], visuals, ...sections.slice(1)].join('') : visuals;
  const tryThis = g.tryThis ? `<div class="try"><p class="label">Try this</p>${esc(g.tryThis)}</div>` : '';
  const basis = [g.coverage.captions === 'available' ? 'timestamped captions' : null,
    g.coverage.framesInspected ? `${g.coverage.framesInspected} inspected frames` : null].filter(Boolean).join(' and ');
  const coverage = g.coverage.gaps.length
    ? `<div class="coverage"><b>Coverage gaps.</b><ul>${g.coverage.gaps.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  const footer = `<div class="footer"><span>Grounded in ${esc(basis || 'the available evidence')}. Times ${yt ? 'link to the moment on YouTube' : 'refer to the local file'}.</span>${yt ? `<a href="${esc(g.source.url)}">Watch on YouTube</a>` : ''}</div>`;
  const content = `<div class="kicker"><span>${meta}</span><span>${esc(new Date(g.generatedAt).toISOString().slice(0, 10))}</span></div>
<div class="top"><div><h1>${esc(g.source.title)}</h1><p class="learn-label">What you'll learn</p><p class="learn">${esc(g.whatYoullLearn)}</p><div class="actions">${watch}</div>${best}</div>${takeaways}</div>
<div class="sections">${main}</div>${tryThis}${coverage}${footer}`;
  const tpl = fs.readFileSync(path.join(ASSETS_DIR, 'guide.html'), 'utf8');
  return tpl.replace('{{TITLE}}', () => esc(g.source.title)).replace('{{CONTENT}}', () => content);
}

export function findBrowser() {
  if (process.env.VB_BROWSER) return process.env.VB_BROWSER;
  const candidates = {
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium', path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')],
    win32: [`${process.env['PROGRAMFILES(X86)']}\\Microsoft\\Edge\\Application\\msedge.exe`, `${process.env.PROGRAMFILES}\\Microsoft\\Edge\\Application\\msedge.exe`,
      `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
      `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`],
  }[process.platform] || [];
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'msedge', 'chrome']) {
    const p = which(n);
    if (p) return p;
  }
  return null;
}

/** Count pages and collect link URIs from a Chrome-generated PDF (handles Flate streams). */
export function inspectPdf(file) {
  const buf = fs.readFileSync(file);
  let text = buf.toString('latin1');
  for (const m of text.matchAll(/stream\r?\n/g)) {
    const start = m.index + m[0].length;
    const end = text.indexOf('endstream', start);
    if (end < 0) continue;
    try { text += '\n' + zlib.inflateSync(buf.subarray(start, end)).toString('latin1'); } catch { /* not flate / image */ }
  }
  const pages = (text.match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
  const uris = [...text.matchAll(/\/URI\s*\(((?:\\\)|[^)])*)\)/g)].map((m) => m[1].replace(/\\([()\\])/g, '$1'));
  return { pages, uris, bytes: buf.length };
}

export async function htmlToPdf(htmlFile, pdfFile, { browser = findBrowser() } = {}) {
  if (!browser) throw new Error('No Edge, Chrome, or Chromium found. Install one (or set VB_BROWSER to its executable).');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-chrome-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    `--user-data-dir=${profile}`, '--no-pdf-header-footer', '--print-to-pdf-no-header', `--print-to-pdf=${pdfFile}`];
  if (process.platform === 'linux' && process.getuid?.() === 0) args.push('--no-sandbox');
  args.push(pathToFileURL(path.resolve(htmlFile)).href);
  try { fs.unlinkSync(pdfFile); } catch { /* fresh */ }
  const res = await run(browser, args, { timeoutMs: 120000 });
  fs.rmSync(profile, { recursive: true, force: true });
  if (!fs.existsSync(pdfFile) || fs.statSync(pdfFile).size < 500) {
    throw new Error(`Browser did not produce a PDF (exit ${res.code}): ${(res.stderr || '').trim().split('\n').slice(-3).join(' | ').slice(0, 500)}`);
  }
  return pdfFile;
}

/** Validate → HTML → PDF → page/link checks. Returns {pdf, html, guide, inspection}. */
export async function publish(rawGuide, ev, outPdf, { keepHtml = true } = {}) {
  const res = validateGuide(rawGuide, ev);
  if (res.errors.length) {
    const e = new Error(`Guide failed validation:\n- ${res.errors.join('\n- ')}`);
    e.validation = res;
    throw e;
  }
  const g = res.guide;
  fs.mkdirSync(path.dirname(outPdf), { recursive: true, mode: 0o700 });
  const htmlFile = outPdf.replace(/\.pdf$/i, '') + '.html';
  writeFileAtomic(htmlFile, renderHtml(g));
  await htmlToPdf(htmlFile, outPdf);
  const inspection = inspectPdf(outPdf);
  const maxPages = LIMITS[g.mode].pages;
  if (inspection.pages > maxPages) {
    const e = new Error(`PDF is ${inspection.pages} pages (max ${maxPages}). Shorten sections or drop a visual.`);
    e.inspection = inspection;
    throw e;
  }
  if (g.source.type === 'youtube') {
    const wanted = [...g.takeaways, ...g.sections].filter((x) => x.link).length;
    const timeLinks = inspection.uris.filter((u) => /youtube\.com\/watch\?v=.*[&?]t=\d+s/.test(u)).length;
    if (wanted && !timeLinks) throw new Error('PDF has no clickable timestamp links; the browser dropped them.');
  }
  writeJsonAtomic(outPdf.replace(/\.pdf$/i, '') + '.guide.json', g);
  const markdown = outPdf.replace(/\.pdf$/i, '') + '.md';
  writeFileAtomic(markdown, renderMarkdown(g));
  if (!keepHtml) fs.rmSync(htmlFile, { force: true });
  return { pdf: outPdf, html: keepHtml ? htmlFile : null, markdown, guide: g, inspection, warnings: res.warnings, stats: res.stats };
}

/** Self-contained sample (demo-guide.json + generated sample frame) for doctor/preview/tests. */
export async function renderSample(outPdf, { keepHtml = false } = {}) {
  const demo = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, 'demo-guide.json'), 'utf8'));
  const ev = structuredClone(demo.evidence);
  const dir = path.dirname(outPdf);
  fs.mkdirSync(dir, { recursive: true });
  const frame = path.join(dir, 'sample-frame.png');
  fs.copyFileSync(path.join(ASSETS_DIR, 'sample-frame.png'), frame);
  ev.frames = ev.frames.map((f) => ({ ...f, path: f.path === 'SAMPLE_FRAME' ? frame : f.path }));
  const guide = structuredClone(demo.guide);
  guide.visuals = guide.visuals.map((v) => (v.frame === 'SAMPLE_FRAME' ? { ...v, frame } : v));
  try {
    return await publish(guide, ev, outPdf, { keepHtml });
  } finally {
    if (!keepHtml) fs.rmSync(frame, { force: true });
  }
}

const HELP = `publish-guide.mjs
  validate <guide.json> [--evidence evidence.json]   Check limits, timestamps, visuals (prints errors)
  render <guide.json> [--evidence e.json] [--out brief.pdf]   Validate and export the PDF
  sample [--out sample-brief.pdf]                    Render the bundled sample brief`;

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const [cmd, file] = a._;
  if (cmd === 'validate') {
    const { raw, ev, evPath } = loadGuideWithEvidence(file, a.evidence);
    if (!ev) log(`warning: no evidence found at ${evPath}; timestamps cannot be verified`);
    const res = validateGuide(raw, ev);
    console.log(JSON.stringify({ ok: !res.errors.length, errors: res.errors, warnings: res.warnings, stats: res.stats }, null, 2));
    if (res.errors.length) process.exitCode = 2;
  } else if (cmd === 'render') {
    const { raw, ev, evPath, job, dir } = loadGuideWithEvidence(file, a.evidence);
    if (!ev) throw new Error(`evidence.json is required to render (timestamps must be verified). Looked for ${evPath}; pass --evidence <path>.`);
    const out = path.resolve(a.out || (job?.pdf ? path.join(dir, job.pdf) : file.replace(/(\.guide)?\.json$/i, '') + '.pdf'));
    let r;
    try {
      r = await publish(raw, ev, out);
    } catch (err) {
      // Print what to fix as JSON so an agent can act on it, then fail.
      console.log(JSON.stringify({ ok: false, errors: err.validation?.errors || [err.message] }, null, 2));
      process.exitCode = 2;
      return;
    }
    console.log(JSON.stringify({ ok: true, pdf: r.pdf, markdown: r.markdown, pages: r.inspection.pages, timestampLinks: r.inspection.uris.filter((u) => /[&?]t=\d+s/.test(u)).length, words: r.stats.words, takeaways: r.guide.takeaways.map((t) => t.text), coverageGaps: r.guide.coverage.gaps }, null, 2));
  } else if (cmd === 'sample') {
    const out = path.resolve(a.out || 'sample-brief.pdf');
    const r = await renderSample(out, { keepHtml: Boolean(a.keepHtml) });
    console.log(JSON.stringify({ ok: true, pdf: r.pdf, pages: r.inspection.pages, links: r.inspection.uris.length }, null, 2));
  } else {
    console.log(HELP);
    if (cmd) process.exitCode = 64;
  }
}

if (isMain(import.meta.url)) main().catch((err) => { console.error(`publish-guide: ${err.message}`); process.exit(1); });
