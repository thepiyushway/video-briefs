// Shared helpers: paths, private files, atomic JSON state, write locks, process execution.
// Standard library only (Node.js 22+).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SCRIPTS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const SKILL_DIR = path.dirname(SCRIPTS_DIR);
export const SKILLS_ROOT = path.dirname(SKILL_DIR);
export const ASSETS_DIR = path.join(SKILL_DIR, 'assets');
export const WATCH_SCRIPT = path.join(SKILLS_ROOT, 'watch', 'scripts', 'watch.py');
export const VERSION = '1.1.0';
export const REPO_URL = 'https://github.com/thepiyushway/video-briefs';
export const SKILL_NAMES = ['summarize-video', 'watch', 'humanizer'];

export function defaultWorkspace() {
  return process.env.VIDEO_BRIEFS_HOME || path.join(os.homedir(), 'Video Briefs');
}

const slash = (p) => String(p).split(path.sep).join('/');
function real(p) { try { return fs.realpathSync(p); } catch { return path.resolve(p); } }

/**
 * True when a folder lives in a cache that can disappear or change on update: a Claude Code
 * plugin cache (versioned, old versions are swept), an npx/pnpm/bun download cache, or temp.
 * Scheduled jobs must never point into one of these.
 */
export function isEphemeralPath(p) {
  const s = slash(real(p));
  const tmp = slash(real(os.tmpdir()));
  return /\/plugins\/cache\//.test(s) || /\/_npx\//.test(s) || /\/\.npm\/_cacache\//.test(s)
    || /\/pnpm\/dlx\//.test(s) || /\/\.bun\/install\/cache\//.test(s) || s === tmp || s.startsWith(`${tmp}/`);
}

/** How this copy of the skills got here, judged from its path. */
export function installSource(skillsRoot = SKILLS_ROOT) {
  const s = slash(real(skillsRoot));
  if (/\/plugins\/cache\//.test(s)) return 'claude-plugin';
  if (/\/_npx\//.test(s)) return 'npx';
  if (/\/\.agents\/skills$/.test(s)) return 'skills-cli';
  if (/\/\.(claude|codex|gemini)\/skills$/.test(s)) return 'skills-folder';
  if (fs.existsSync(path.join(skillsRoot, '..', '.claude-plugin', 'plugin.json'))) return 'repo';
  return 'other';
}

/** Which agent CLI should write scheduled briefs: the agent we are running in, else the first installed. */
export function detectRunner(skillsRoot = SKILLS_ROOT, env = process.env) {
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT || env.CLAUDE_PLUGIN_ROOT) return 'claude';
  if (env.CODEX_SANDBOX || env.CODEX_SANDBOX_NETWORK_DISABLED || env.CODEX_THREAD_ID) return 'codex';
  if (env.GEMINI_CLI) return 'gemini';
  const s = slash(real(skillsRoot));
  if (/\/\.claude\//.test(s)) return 'claude';
  if (/\/\.codex\//.test(s)) return 'codex';
  if (/\/\.gemini\//.test(s)) return 'gemini';
  for (const r of ['claude', 'codex', 'gemini']) if (which(r)) return r;
  return 'claude';
}

export function workspacePaths(root = defaultWorkspace()) {
  const ws = path.resolve(root);
  return {
    root: ws,
    config: path.join(ws, 'config.json'),
    watchlist: path.join(ws, 'watchlist.json'),
    state: path.join(ws, 'state', 'watch-state.json'),
    lock: path.join(ws, 'state', 'watch.lock'),
    secrets: path.join(ws, 'secrets.env'),
    briefs: path.join(ws, 'briefs'),
    digests: path.join(ws, 'digests'),
    logs: path.join(ws, 'logs'),
    work: path.join(ws, 'work'),
  };
}

export function ensurePrivateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dir, 0o700); } catch { /* Windows */ }
  return dir;
}

/** Write a file atomically: temp file in the same dir, fsync, rename. Mode 0600. */
export function writeFileAtomic(file, data) {
  ensurePrivateDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

export function writeJsonAtomic(file, value) {
  writeFileAtomic(file, JSON.stringify(value, null, 2) + '\n');
}

export function readJson(file, fallback = undefined) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT' && fallback !== undefined) return structuredClone(fallback);
    throw err;
  }
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

/**
 * Exclusive write lock using O_EXCL. A lock is stale when its owner process is gone
 * or it is older than staleMs. Returns a release function.
 */
export function acquireLock(lockFile, { staleMs = 3 * 60 * 60 * 1000, waitMs = 0 } = {}) {
  ensurePrivateDir(path.dirname(lockFile));
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const fd = fs.openSync(lockFile, 'wx', 0o600);
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, host: os.hostname(), at: new Date().toISOString() }));
      fs.closeSync(fd);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        try { fs.unlinkSync(lockFile); } catch { /* already gone */ }
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let info = {};
      try { info = JSON.parse(fs.readFileSync(lockFile, 'utf8')); } catch { /* partial write */ }
      const age = Date.now() - (Date.parse(info.at) || fs.statSync(lockFile).mtimeMs);
      const sameHost = !info.host || info.host === os.hostname();
      if ((sameHost && info.pid && !pidAlive(info.pid)) || age > staleMs) {
        try { fs.unlinkSync(lockFile); } catch { /* raced */ }
        continue;
      }
      if (Date.now() >= deadline) {
        const e = new Error(`Another run holds the lock (${lockFile}, pid ${info.pid ?? '?'}). Try again later.`);
        e.code = 'ELOCKED';
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

/** Parse a KEY=VALUE env file (no interpolation). */
export function readEnvFile(file) {
  const out = {};
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return out; }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/** Set keys in an env file, preserving other lines. File is 0600. */
export function updateEnvFile(file, updates) {
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { /* new */ }
  const seen = new Set();
  lines = lines.map((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (m && m[1] in updates) { seen.add(m[1]); return `${m[1]}=${updates[m[1]]}`; }
    return line;
  });
  for (const [k, v] of Object.entries(updates)) if (!seen.has(k)) lines.push(`${k}=${v}`);
  writeFileAtomic(file, lines.filter((l, i, a) => !(l === '' && i === a.length - 1)).join('\n') + '\n');
}

/** Run a command without a shell. Resolves {code, stdout, stderr}; never rejects on exit code. */
export function run(cmd, args = [], { cwd, env, timeoutMs = 10 * 60 * 1000, input } = {}) {
  return new Promise((resolve) => {
    let child;
    // Windows .cmd/.bat shims (npm-installed CLIs) can only be started through the shell.
    const viaShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    try {
      child = viaShell
        ? spawn([q(cmd), ...args.map(q)].join(' '), { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: true })
        : spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: String(err.message || err) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 5000); }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; if (stderr.length > 200000) stderr = stderr.slice(-100000); });
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: stderr + String(err.message || err) }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: timedOut ? -2 : code, stdout, stderr: timedOut ? `${stderr}\n[timed out after ${timeoutMs} ms]` : stderr });
    });
    if (input !== undefined) child.stdin.end(input); else child.stdin.end();
  });
}

/** Locate an executable on PATH (cross-platform). */
export function which(name) {
  const exts = process.platform === 'win32' ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, name + ext);
      try { fs.accessSync(p, fs.constants.X_OK); if (fs.statSync(p).isFile()) return p; } catch { /* next */ }
    }
  }
  return null;
}

export function pythonCommand() {
  if (process.env.VB_PYTHON) return process.env.VB_PYTHON;
  return process.platform === 'win32' ? (which('python') || which('py') || 'python') : (which('python3') || 'python3');
}

export function ytDlpCommand() {
  return which('yt-dlp') || 'yt-dlp';
}

/** yt-dlp as [bin, ...prefixArgs]; VB_YTDLP may be a path or a JSON array (tests). */
export function ytDlpArgv() {
  const v = process.env.VB_YTDLP;
  if (v) return v.trim().startsWith('[') ? JSON.parse(v) : [v];
  return [ytDlpCommand()];
}

/** Seconds → M:SS or H:MM:SS. */
export function formatTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** "SS", "MM:SS", "H:MM:SS" or number → seconds; null when invalid. */
export function parseTime(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  const parts = String(value).trim().split(':');
  if (!parts.every((p) => /^\d+(\.\d+)?$/.test(p)) || parts.length > 3) return null;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

export function slugify(text, max = 60) {
  return String(text || 'video')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, max).replace(/-+$/, '').toLowerCase() || 'video';
}

export function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}

export function youtubeId(input) {
  const s = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let u;
  try { u = new URL(s); } catch { return null; }
  const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
  if (host === 'youtu.be') return /^[A-Za-z0-9_-]{11}$/.test(u.pathname.slice(1)) ? u.pathname.slice(1) : null;
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  const v = u.searchParams.get('v');
  if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
  const m = u.pathname.match(/^\/(shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/);
  return m ? m[2] : null;
}

export function isShortsUrl(input) {
  try { return /^\/shorts\//.test(new URL(String(input)).pathname); } catch { return false; }
}

export function youtubeLink(videoId, seconds = null) {
  const base = `https://www.youtube.com/watch?v=${videoId}`;
  return seconds === null || seconds === undefined ? base : `${base}&t=${Math.max(0, Math.floor(seconds))}s`;
}

export function log(...args) {
  process.stderr.write(`[summarize-video] ${args.join(' ')}\n`);
}

/** Minimal flag parser: --key value, --flag, positional args. */
export function parseArgs(argv, booleans = []) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split(/=(.*)/s);
      const key = k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (inline !== undefined) out[key] = inline;
      else if (booleans.includes(k) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) out[key] = true;
      else out[key] = argv[++i];
    } else out._.push(a);
  }
  return out;
}

/** True when the module at metaUrl is the script Node was started with. */
export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(metaUrl)); } catch { return false; }
}

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** "daily" → null (every day); "weekdays", "weekends", or "mon,wed,fri" → sorted day numbers (0 = Sunday). */
export function parseDays(value) {
  const v = String(value ?? 'daily').trim().toLowerCase();
  if (!v || v === 'daily' || v === 'everyday' || v === '*') return null;
  if (v === 'weekdays') return [1, 2, 3, 4, 5];
  if (v === 'weekends') return [0, 6];
  const out = v.split(/[\s,]+/).filter(Boolean).map((d) => {
    const i = DAY_NAMES.indexOf(d.slice(0, 3));
    if (i < 0) throw new Error(`Bad day "${d}" (use daily, weekdays, weekends, or names like mon,wed,fri)`);
    return i;
  });
  const days = [...new Set(out)].sort((a, b) => a - b);
  return days.length === 7 ? null : days;
}
