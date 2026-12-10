// Repository-level checks: packaging for every install path, versions in sync, skill spec,
// no secrets anywhere, the old install path still works, and docs links resolve.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../skills/summarize-video/scripts/runtime.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

function frontmatter(file) {
  const m = fs.readFileSync(file, 'utf8').match(/^---\n([\s\S]*?)\n---/);
  assert.ok(m, `${file} has frontmatter`);
  const fm = {};
  let key = null;
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-z-]+):\s*(.*)$/);
    if (kv) { key = kv[1]; fm[key] = kv[2].replace(/^["']|["']$/g, ''); } else if (key && /^\s+/.test(line)) fm[key] += ` ${line.trim()}`;
  }
  return fm;
}

test('one version everywhere', () => {
  assert.equal(json('package.json').version, VERSION);
  assert.equal(json('.claude-plugin/plugin.json').version, VERSION);
  assert.equal(json('.claude-plugin/marketplace.json').plugins[0].version, VERSION);
  assert.match(read('skills/summarize-video/SKILL.md'), new RegExp(`version: "${VERSION.replace(/\./g, '\\.')}"`));
});

test('Claude Code plugin + marketplace manifests are consistent', () => {
  const plugin = json('.claude-plugin/plugin.json');
  const market = json('.claude-plugin/marketplace.json');
  assert.equal(market.plugins[0].name, plugin.name, 'entry name must equal plugin.json name');
  assert.equal(market.plugins[0].source, './');
  assert.match(market.name, /^[a-z0-9][a-z0-9-]*$/);
  assert.ok(!/^(claude|anthropic)/.test(plugin.name) && !/^(claude|anthropic)/.test(market.name), 'reserved prefixes');
  assert.ok(market.owner?.name);
  const icon = path.join(ROOT, '.claude-plugin', 'icon.png');
  assert.ok(fs.existsSync(icon), 'directory listing icon');
  const png = fs.readFileSync(icon);
  const w = png.readUInt32BE(16); const h = png.readUInt32BE(20);
  assert.ok(w === h && w >= 512 && w <= 2048 && png.length < 2e6, `icon is ${w}x${h}`);
});

test('GitHub download archives match a clone (no export-ignore / export-subst rules)', () => {
  // The Claude plugin directory and the no-Git install both use GitHub's archive download.
  const files = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  if (files.status !== 0) return; // not a git checkout (e.g. npm package)
  const attrs = files.stdout.split('\0').filter((f) => path.basename(f) === '.gitattributes');
  for (const f of attrs) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(text, /export-(ignore|subst)/, `${f} changes the GitHub archive`);
  }
});

test('skills follow the Agent Skills spec (agentskills.io) and sit where every installer looks', () => {
  for (const name of ['summarize-video', 'watch', 'humanizer']) {
    const file = path.join(ROOT, 'skills', name, 'SKILL.md');
    assert.ok(fs.existsSync(file), `skills/${name}/SKILL.md`);
    const fm = frontmatter(file);
    assert.equal(fm.name, name, 'name matches folder');
    assert.match(fm.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(fm.description && fm.description.length <= 1024, `${name} description length ${fm.description?.length}`);
    if (fm.compatibility) assert.ok(fm.compatibility.length <= 500, `${name} compatibility ≤500`);
  }
  assert.match(read('skills/summarize-video/SKILL.md'), /^## Write the guide\s*$/m, 'the writer copies this section');
  for (const f of walk(path.join(ROOT, 'skills'))) assert.ok(!/\.test\.mjs$|[\\/]fixtures[\\/]/.test(f), `no tests inside skills: ${f}`);
});

test('no tokens or private recipients anywhere in the repository', () => {
  for (const f of walk(ROOT)) {
    if (!/\.(mjs|js|md|json|html|ya?ml|sh|txt|py|env|toml)$/.test(f) && !/(^|[\\/])\.[\w-]+$/.test(f)) continue;
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!/xox[bpa]-\d{6,}-/.test(s), `Slack token in ${f}`);
    assert.ok(!/\b\d{8,10}:AA[\w-]{30,}/.test(s), `Telegram token in ${f}`);
    assert.ok(!/\bsk-(ant|proj)-[\w-]{20,}/.test(s), `API key in ${f}`);
    const ids = (s.match(/\b[CGU]0[A-Z0-9]{8,}\b/g) || []).filter((id) => !/^(C0TESTCHAN|U0OWNER|C0XXXXXXXXX|U0XXXXXXXXX)$/.test(id));
    assert.deepEqual(ids, [], `real-looking Slack IDs in ${f}`);
  }
});

test('the install command shared before the move still works', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, '.github', 'skills', 'summarize-video', 'scripts', 'setup.mjs'), 'version'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), VERSION);
  assert.match(r.stderr, /moved to skills\//);
  assert.ok(!fs.existsSync(path.join(ROOT, '.github', 'skills', 'summarize-video', 'SKILL.md')), 'no duplicate skill for agents to find');
});

test('npx entry point passes commands through and rejects unknown ones', () => {
  const bin = path.join(ROOT, 'bin', 'video-briefs.mjs');
  const v = spawnSync(process.execPath, [bin, 'version'], { encoding: 'utf8' });
  assert.equal(v.status, 0, v.stderr);
  assert.equal(v.stdout.trim(), VERSION);
  const bad = spawnSync(process.execPath, [bin, 'frobnicate'], { encoding: 'utf8' });
  assert.equal(bad.status, 64);
  assert.equal(json('package.json').bin['video-briefs'], 'bin/video-briefs.mjs');
});

test('the installer never changes anything it was not asked to (help, unknown flags, no terminal)', () => {
  const bin = path.join(ROOT, 'bin', 'video-briefs.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-bin-'));
  const env = { ...process.env, HOME: home, USERPROFILE: home, VIDEO_BRIEFS_HOME: path.join(home, 'Video Briefs'), CODEX_HOME: '' };
  try {
    for (const args of [['--help'], ['-h'], ['--frobnicate'], [], ['--workspace', path.join(home, 'ws')]]) {
      const r = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', env, input: '' });
      assert.equal(r.status, args[0]?.startsWith('-h') || args[0] === '--help' ? 0 : 64, `${args.join(' ')}: ${r.stderr}`);
      assert.deepEqual(fs.readdirSync(home), [], `${args.join(' ') || '(no args)'} must not create files in HOME`);
    }
    const help = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf8', env });
    assert.match(help.stdout, /--agent claude/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('npm package carries the skills and the installer, not tests or private files', { skip: process.platform === 'win32' && 'npm.cmd shim' }, () => {
  const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const files = JSON.parse(r.stdout)[0].files.map((f) => f.path);
  for (const must of ['bin/video-briefs.mjs', 'skills/summarize-video/SKILL.md', 'skills/summarize-video/scripts/setup.mjs', 'skills/watch/scripts/watch.py', 'skills/humanizer/SKILL.md', '.claude-plugin/plugin.json', 'LICENSE']) {
    assert.ok(files.includes(must), `package includes ${must}`);
  }
  for (const f of files) assert.ok(!/\.test\.mjs$|fixtures\/|secrets\.env|local-setup\.sh|^docs\//.test(f), `package excludes ${f}`);
});

test('relative links in the docs point at files that exist', () => {
  const docs = ['README.md', 'AGENTS.md', 'CONTRIBUTING.md', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md', 'llms.txt', ...fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
  for (const doc of docs) {
    if (!fs.existsSync(path.join(ROOT, doc))) assert.fail(`missing ${doc}`);
    const text = read(doc);
    for (const m of text.matchAll(/\]\(([^)\s]+)\)|src="([^"]+)"/g)) {
      const target = (m[1] || m[2]).split('#')[0];
      if (!target || /^(https?:|mailto:|<)/.test(target)) continue;
      assert.ok(fs.existsSync(path.resolve(path.dirname(path.join(ROOT, doc)), decodeURIComponent(target))), `${doc} → ${target}`);
    }
  }
});

test('the one-click Slack link creates an app with exactly the scopes the docs list', () => {
  const doc = read('docs/delivery.md');
  const m = doc.match(/https:\/\/api\.slack\.com\/apps\?new_app=1&manifest_json=([^)\s>]+)/);
  assert.ok(m, 'docs/delivery.md has the one-click link');
  const manifest = JSON.parse(decodeURIComponent(m[1]));
  assert.deepEqual(manifest.oauth_config.scopes.bot.sort(), ['chat:write', 'files:write', 'im:write']);
  assert.equal(manifest.features.bot_user.display_name, 'Video Briefs');
  assert.ok(read('skills/summarize-video/references/setup-guide.md').includes(m[0]), 'the skill carries the same link for offline use');
});

test('release / Claude app zips: one skill per zip, folder at the top level, readable by standard unzip', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-zips-'));
  try {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build-zips.mjs'), out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const py = ['python3', 'python'].find((p) => spawnSync(p, ['--version']).status === 0);
    for (const name of ['summarize-video', 'watch', 'humanizer']) {
      const zip = path.join(out, `${name}.zip`);
      assert.ok(fs.existsSync(zip), zip);
      if (!py) continue;
      const check = spawnSync(py, ['-I', '-c', 'import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps(z.namelist()))', zip], { encoding: 'utf8' });
      assert.equal(check.status, 0, check.stderr);
      const names = JSON.parse(check.stdout);
      assert.ok(names.includes(`${name}/SKILL.md`), `${name}.zip has ${name}/SKILL.md`);
      assert.ok(names.every((n) => n.startsWith(`${name}/`) && !n.includes('\\') && !/__pycache__|\.video-briefs-install\.json/.test(n)), `${name}.zip entries`);
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
