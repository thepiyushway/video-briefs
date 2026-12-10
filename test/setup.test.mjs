// Install / init / uninstall, OS schedules, doctor fixes, the brief writer's sandbox flags,
// Markdown export, and the one-video flow exactly as SKILL.md tells an agent to run it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SKILLS_ROOT, SCRIPTS_DIR, parseDays, readJson, workspacePaths, isEphemeralPath } from '../skills/summarize-video/scripts/runtime.mjs';
import { fixCommand, init, install, schedule, uninstall, windowsTaskScript, ytDlpAgeDays, doctor } from '../skills/summarize-video/scripts/setup.mjs';
import { expectedIntervalHours } from '../skills/summarize-video/scripts/run.mjs';
import { authorPrompt, briefRules, resolveRunnerCommand } from '../skills/summarize-video/scripts/author.mjs';
import { findBrowser, renderMarkdown, takeawayHeading } from '../skills/summarize-video/scripts/publish-guide.mjs';
import { validateGuide } from '../skills/summarize-video/scripts/guide-content.mjs';
import { FIXTURES, SAMPLE_FRAME, tempWorkspace } from './fixtures/helpers.mjs';

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const HAS_BROWSER = Boolean(findBrowser());

test('init after a plugin / skills-CLI install: stable copies are used in place, cached copies get a stable engine', async () => {
  const ws = workspacePaths(tmp('vb-init-'));
  const stable = await init({ workspace: ws.root, runner: 'claude' });
  assert.equal(stable.engineCopied, false);
  assert.equal(stable.scriptsDir, SCRIPTS_DIR);
  assert.ok(fs.existsSync(ws.watchlist) && fs.existsSync(ws.secrets));

  const list = readJson(ws.watchlist);
  list.creators.push({ input: '@keep', channelId: 'UCkeepkeepkeepkeepkeepkk', name: 'Keep Me' });
  fs.writeFileSync(ws.watchlist, JSON.stringify(list));

  const cache = tmp('vb-plugin-cache-'); // temp counts as a cache that can vanish
  for (const s of ['summarize-video', 'watch', 'humanizer']) fs.cpSync(path.join(SKILLS_ROOT, s), path.join(cache, s), { recursive: true });
  assert.ok(isEphemeralPath(cache));
  const r = await init({ workspace: ws.root, skillsRoot: cache });
  assert.equal(r.runner, 'claude', 'keeps the runner chosen earlier');
  // A stable copy of the same version already exists, so it is reused rather than copied again.
  assert.equal(r.engineCopied, false);
  assert.equal(r.scriptsDir, SCRIPTS_DIR);

  const ws2 = workspacePaths(tmp('vb-init2-'));
  const r2 = await init({ workspace: ws2.root, runner: 'codex', skillsRoot: cache });
  assert.equal(r2.engineCopied, true);
  assert.ok(r2.scriptsDir.startsWith(path.join(ws2.root, 'engine')));
  assert.ok(fs.existsSync(path.join(ws2.root, 'engine', 'skills', 'watch', 'scripts', 'watch.py')));
  assert.equal(readJson(ws.watchlist).creators[0].name, 'Keep Me', 'init never overwrites the watchlist');
});

test('install copies three skills into the agent folder; uninstall removes only those and keeps the workspace', async () => {
  const home = tmp('vb-home-');
  const ws = path.join(home, 'Video Briefs');
  const r = await install('claude', { workspace: ws, home });
  for (const s of ['summarize-video', 'watch', 'humanizer']) {
    assert.ok(fs.existsSync(path.join(home, '.claude', 'skills', s, 'SKILL.md')), s);
    assert.ok(fs.existsSync(path.join(home, '.claude', 'skills', s, '.video-briefs-install.json')), `${s} marker`);
  }
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'skills', 'summarize-video', 'scripts', 'fixtures')), 'no test fixtures shipped');
  assert.equal(r.config.installedFor, 'claude');
  fs.mkdirSync(path.join(home, '.claude', 'skills', 'someone-else'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'skills', 'someone-else', 'SKILL.md'), '---\nname: someone-else\n---\n');
  const u = await uninstall({ workspace: ws, home, keepSchedule: true });
  assert.equal(u.removed.length, 3);
  assert.ok(fs.existsSync(path.join(home, '.claude', 'skills', 'someone-else', 'SKILL.md')), 'other skills untouched');
  assert.ok(fs.existsSync(path.join(ws, 'watchlist.json')), 'workspace kept');
});

test('schedule: days and times for launchd, Task Scheduler (runs missed starts), and cron', async () => {
  const ws = tempWorkspace();
  const mac = await schedule({ workspace: ws.root, at: '08:00,20:30', days: 'mon,wed,fri', healthAt: '18:30', dryRun: true, platform: 'darwin' });
  const plist = mac.jobs[0].content;
  assert.equal((plist.match(/<key>Weekday<\/key>/g) || []).length, 6, '3 days × 2 times');
  assert.match(plist, /<key>Weekday<\/key><integer>1<\/integer><key>Hour<\/key><integer>8<\/integer><key>Minute<\/key><integer>0<\/integer>/);
  assert.match(plist, /<string>scheduled<\/string>/);
  assert.equal(mac.jobs.length, 2, 'run + health');

  const win = await schedule({ workspace: ws.root, at: '09:00,21:00', days: 'weekdays', dryRun: true, platform: 'win32' });
  const ps = win.jobs[0].powershell;
  assert.match(ps, /-StartWhenAvailable/);
  assert.match(ps, /-Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At '09:00'/);
  assert.match(ps, /-At '21:00'/);
  assert.match(ps, /Register-ScheduledTask -TaskName 'VideoBriefs run'/);

  const linux = await schedule({ workspace: ws.root, at: '07:15', dryRun: true, platform: 'linux' });
  assert.match(linux.jobs[0].crontab[0], /^15 7 \* \* \* PATH=/);
  assert.match(linux.jobs[0].crontab[0], /VIDEO_BRIEFS_HOME=/);
  const wk = await schedule({ workspace: ws.root, at: '07:15', days: 'weekends', dryRun: true, platform: 'linux' });
  assert.match(wk.jobs[0].crontab[0], /^15 7 \* \* 0,6 /);
  await assert.rejects(schedule({ workspace: ws.root, at: '25:00', dryRun: true }), /Bad time/);
  assert.throws(() => parseDays('someday'), /Bad day/);
});

test('missed-run detection follows the schedule: weekdays-only does not flag the weekend', () => {
  assert.equal(expectedIntervalHours({ schedule: { times: ['09:00'], days: 'daily' } }), 24);
  assert.equal(expectedIntervalHours({ schedule: { times: ['09:00', '21:00'], days: 'daily' } }), 12);
  assert.equal(expectedIntervalHours({ schedule: { times: ['09:00'], days: 'mon,tue,wed,thu,fri' } }), 72);
  assert.equal(expectedIntervalHours({ schedule: { times: ['09:00'], days: 'mon' } }), 168);
  assert.equal(expectedIntervalHours({ schedule: { times: ['09:00'], days: 'weekly' } }), 168, 'older value');
});

test('Windows task script quotes paths with spaces and apostrophes', () => {
  const s = windowsTaskScript({ name: 'VideoBriefs run', node: 'C:\\Program Files\\nodejs\\node.exe', args: ["C:\\Users\\O'Neil\\run.mjs", 'scheduled', '--workspace', 'C:\\Users\\O\'Neil\\Video Briefs'], times: [[9, 0]], days: null, cwd: 'C:\\Users\\O\'Neil\\Video Briefs' });
  assert.match(s, /-Execute 'C:\\Program Files\\nodejs\\node\.exe'/);
  assert.match(s, /O''Neil/);
  assert.match(s, /New-ScheduledTaskTrigger -Daily -At '09:00'/);
});

test('doctor gives the exact fix command for each OS', async () => {
  assert.deepEqual(fixCommand('yt-dlp', { platform: 'darwin', hasBrew: true }), { cmd: 'brew install yt-dlp', auto: true });
  assert.equal(fixCommand('yt-dlp', { platform: 'darwin', hasBrew: false }).auto, false);
  assert.match(fixCommand('yt-dlp', { platform: 'darwin', hasBrew: false }).cmd, /Homebrew|brew\.sh|install\.sh/);
  assert.equal(fixCommand('ffmpeg', { platform: 'win32' }).cmd, 'winget install -e --id Gyan.FFmpeg');
  assert.equal(fixCommand('ffmpeg', { platform: 'linux' }).auto, false, 'sudo is never run unattended');
  assert.equal(fixCommand('yt-dlp', { platform: 'darwin', hasBrew: true, update: true }).cmd, 'brew upgrade yt-dlp');
  assert.equal(ytDlpAgeDays('2026.09.01', Date.UTC(2026, 11, 10)), 100);
  assert.equal(ytDlpAgeDays('not a version'), null);

  const prev = process.env.VB_YTDLP;
  process.env.VB_YTDLP = path.join(os.tmpdir(), 'no-such-yt-dlp');
  try {
    const r = await doctor({ workspace: tmp('vb-doc-'), render: false });
    const yt = r.checks.find((c) => c.name === 'yt-dlp');
    assert.equal(yt.ok, false);
    assert.ok(yt.fix?.cmd, 'failed check carries a fix');
    assert.equal(r.ok, false);
    assert.ok(r.checks.find((c) => c.name === 'Private workspace').fix.cmd.includes('init'));
  } finally {
    if (prev === undefined) delete process.env.VB_YTDLP; else process.env.VB_YTDLP = prev;
  }
});

test('brief writer: sandbox flags, no access to the skill folder, language and model options', { skip: process.platform === 'win32' && 'uses a shell-script stand-in for the CLI' }, async () => {
  const dir = tmp('vb-cli-');
  const fake = (name, help) => { const p = path.join(dir, name); fs.writeFileSync(p, `#!/bin/sh\necho '${help}'\n`, { mode: 0o755 }); return p; };
  const saved = process.env.VB_AUTHOR_CMD;
  delete process.env.VB_AUTHOR_CMD;
  try {
    const modern = await resolveRunnerCommand({ runner: 'claude', runnerPath: fake('claude-new', '--restricted  Restricted mode') });
    assert.ok(modern.includes('--restricted') && modern.includes('--strict-mcp-config'));
    assert.ok(!modern.includes('--add-dir') && !modern.includes('Bash'), 'no extra folders, no shell');
    const old = await resolveRunnerCommand({ runner: 'claude', runnerPath: fake('claude-old', '--print'), runnerModel: 'sonnet' });
    assert.ok(old.includes('--setting-sources') && old.includes('project'), 'older CLI: user hooks and plugins stay out');
    assert.ok(!old.includes('--add-dir'));
    assert.deepEqual(old.slice(-2), ['--model', 'sonnet']);
    const codex = await resolveRunnerCommand({ runner: 'codex', runnerPath: '/x/codex', runnerModel: 'gpt-5' });
    assert.deepEqual(codex.slice(-3), ['-m', 'gpt-5', '-'], 'codex options go before the stdin marker');
    const gemini = await resolveRunnerCommand({ runner: 'gemini', runnerPath: '/x/gemini' });
    assert.ok(!gemini.includes('--include-directories'));
  } finally {
    if (saved !== undefined) process.env.VB_AUTHOR_CMD = saved;
  }
  const p = authorPrompt({ evidencePath: '/w/evidence/evidence.json', guidePath: '/w/guide.json', rulesPath: '/w/brief-rules.md', language: 'Spanish' });
  assert.match(p, /Write every prose field in Spanish/);
  assert.doesNotMatch(authorPrompt({ evidencePath: 'e', guidePath: 'g', rulesPath: 'r', language: 'English' }), /Write every prose field/);
  assert.match(briefRules(), /exactly 5/);
});

test('Markdown copy: same content, untrusted text cannot inject links or HTML; honest takeaway heading', () => {
  const ev = { sourceType: 'youtube', videoId: 'SAMPLEvid01', durationSec: 100, frames: [], transcript: [{ t: 10, text: 'x' }, { t: 20, text: 'y' }] };
  const { guide, errors } = validateGuide({
    whatYoullLearn: 'Learn <b>this</b> and [click](javascript:alert(1)).',
    takeaways: [{ text: 'One real lesson.', t: 10 }, { text: 'Another lesson.', t: 20 }],
    sections: [{ heading: 'Part', t: 10, body: 'Body.' }],
    coverage: { lessonsNote: 'The video only supports two lessons.' },
  }, ev);
  assert.deepEqual(errors, []);
  const md = renderMarkdown(guide);
  assert.match(md, /## Takeaways/);
  assert.equal(takeawayHeading(guide), 'Takeaways');
  assert.match(md, /\[0:10\]\(https:\/\/www\.youtube\.com\/watch\?v=SAMPLEvid01&t=10s\)/);
  assert.ok(!md.includes('<b>') && !md.includes('[click]('), md);
});

test('one-video flow exactly as SKILL.md runs it: prepare → write guide.json → render (CLI)', { skip: !HAS_BROWSER && 'no browser', timeout: 120000 }, () => {
  const out = tmp('vb-mode1-');
  const clip = path.join(out, 'talk.mp4');
  fs.writeFileSync(clip, 'not really a video; the fake watch.py does not read it');
  const env = { ...process.env, VB_WATCH_CMD: JSON.stringify([process.execPath, path.join(FIXTURES, 'fake-watch.mjs')]), VB_FAKE_FRAME: SAMPLE_FRAME };
  const node = (script, ...args) => spawnSync(process.execPath, [path.join(SCRIPTS_DIR, script), ...args], { env, encoding: 'utf8' });

  const prep = node('run.mjs', 'prepare', clip, '--out', out, '--language', 'German');
  assert.equal(prep.status, 0, prep.stderr);
  const p = JSON.parse(prep.stdout);
  assert.ok(p.next.at(-1).includes('publish-guide.mjs" render'), 'tells the agent the next command');
  const ev = JSON.parse(fs.readFileSync(p.evidence, 'utf8'));
  // The agent writes guide.json beside job.json, citing times it saw.
  fs.writeFileSync(p.guide, JSON.stringify({
    whatYoullLearn: 'How to put the output format first so a prompt works the first time.',
    takeaways: [{ text: 'Put the output format first.', t: 8 }, { text: 'Show a template on screen.', t: 12 }, { text: 'List constraints as bullets.', t: 25 }],
    sections: [{ heading: 'Format first', t: 8, body: 'Lead with the format, then a template, then short constraints.' }],
    visuals: [{ type: 'frame', frame: ev.frames[0].path, caption: 'The template.' }],
    coverage: { lessonsNote: 'A 45-second tip supports three lessons.' },
  }));
  const r = node('publish-guide.mjs', 'render', p.guide); // no --evidence, no --out: as documented
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const res = JSON.parse(r.stdout);
  assert.equal(res.ok, true);
  assert.equal(path.dirname(res.pdf), p.dir);
  assert.equal(path.basename(res.pdf), 'test-upload.pdf', 'named after the video, not guide.pdf');
  assert.ok(fs.existsSync(res.markdown));
  assert.equal(res.takeaways.length, 3);

  fs.writeFileSync(p.guide, JSON.stringify({ whatYoullLearn: 'x', takeaways: [{ text: 'y', t: 30 }], sections: [] }));
  const bad = node('publish-guide.mjs', 'render', p.guide);
  assert.equal(bad.status, 2);
  const errs = JSON.parse(bad.stdout).errors.join('\n');
  assert.match(errs, /does not match any inspected caption cue or frame/);
  assert.match(errs, /sections: 0 given/);
});
