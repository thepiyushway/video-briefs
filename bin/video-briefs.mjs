#!/usr/bin/env node
// One-command installer: `npx -y github:thepiyushway/video-briefs` (or `npx video-briefs` from npm).
//
//   no arguments            guided setup in a terminal: check tools (offer to install), pick agents,
//                           install, sample PDF. Without a terminal (AI agents, CI) it changes nothing
//                           unless told what to do with --agent and/or --yes.
//   --agent claude,codex    choose agents without asking (claude | codex | gemini | cowork)
//   --yes                   accept defaults, install missing tools with brew/winget without asking
//   <command> [...]         any setup.mjs command, e.g. doctor, init, schedule, uninstall
//   status                  creator-watch status
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS = path.join(ROOT, 'skills', 'summarize-video', 'scripts');
const PASS_THROUGH = new Set(['install', 'init', 'doctor', 'preview', 'slack', 'telegram-pair', 'demo-send', 'schedule', 'unschedule', 'uninstall', 'version', 'help']);

const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  console.error(`Video Briefs needs Node.js 22 or newer (you have ${process.versions.node}).
  macOS:   brew install node
  Windows: winget install -e --id OpenJS.NodeJS.LTS
  Linux:   https://nodejs.org/en/download`);
  process.exit(1);
}

const argv = process.argv.slice(2);
const USAGE = `Video Briefs installer

  npx -y github:thepiyushway/video-briefs                      guided setup (in a terminal)
  npx -y github:thepiyushway/video-briefs --agent claude       install for Claude Code without questions
        --agent claude,codex,gemini,cowork                      several agents (comma-separated)
        --yes                                                   also install missing tools (brew / winget)
        --workspace "DIR"                                       private workspace (default ~/Video Briefs)
  npx -y github:thepiyushway/video-briefs doctor [--json] [--fix]
  npx -y github:thepiyushway/video-briefs status | init | schedule … | uninstall | version | help

Docs: https://github.com/thepiyushway/video-briefs#readme`;
if (argv.includes('--help') || argv.includes('-h')) { console.log(USAGE); process.exit(0); }
if (argv[0] === 'help') {
  console.log(`${USAGE}\n`);
  process.exit(spawnSync(process.execPath, [path.join(SCRIPTS, 'setup.mjs'), 'help'], { stdio: 'inherit' }).status ?? 1);
}
if (argv[0] === 'status') {
  process.exit(spawnSync(process.execPath, [path.join(SCRIPTS, 'creator-watch.mjs'), 'status', ...argv.slice(1)], { stdio: 'inherit' }).status ?? 1);
}
if (argv[0] && PASS_THROUGH.has(argv[0])) {
  process.exit(spawnSync(process.execPath, [path.join(SCRIPTS, 'setup.mjs'), ...argv], { stdio: 'inherit' }).status ?? 1);
}
if (argv[0] && !argv[0].startsWith('--') && argv[0] !== '-y') {
  console.error(`Unknown command "${argv[0]}". Run without arguments for guided setup, or one of: ${[...PASS_THROUGH, 'status'].join(', ')}`);
  process.exit(64);
}
const KNOWN = new Set(['agent', 'yes', 'workspace']);
const unknownFlag = argv.find((a, i) => a.startsWith('-') && a !== '-y' && !KNOWN.has(a.replace(/^--/, '').split('=')[0]) && !['--agent', '--workspace'].includes(argv[i - 1]));
if (unknownFlag) { console.error(`Unknown option "${unknownFlag}".\n\n${USAGE}`); process.exit(64); }

const load = (f) => import(pathToFileURL(path.join(SCRIPTS, f)).href); // file URLs: plain C:\ paths fail on Windows
const { doctor, applyFixes, install } = await load('setup.mjs');
const { renderSample } = await load('publish-guide.mjs');
const { defaultWorkspace, which, VERSION } = await load('runtime.mjs');

const flags = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
if (argv.includes('-y')) flags.yes = true;
const agentFlagIndex = argv.indexOf('--agent');
if (agentFlagIndex >= 0 && argv[agentFlagIndex + 1]) flags.agent = argv[agentFlagIndex + 1];
const wsFlagIndex = argv.indexOf('--workspace');
if (wsFlagIndex >= 0 && argv[wsFlagIndex + 1]) flags.workspace = argv[wsFlagIndex + 1];
const workspace = typeof flags.workspace === 'string' ? flags.workspace : defaultWorkspace();
const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY) && !flags.yes;
// No terminal and no --agent/--yes (an AI agent or a script that didn't say what it wants):
// change nothing. Silently installing into every agent found, or running brew, is not a default.
if (!interactive && !flags.yes && typeof flags.agent !== 'string') {
  console.error(`No terminal to ask in, so nothing was installed. Say what to install, for example:
  npx -y github:thepiyushway/video-briefs --agent claude          (codex | gemini | cowork, or several: claude,codex)
  npx -y github:thepiyushway/video-briefs --agent claude --yes    (also install missing tools with brew / winget)
  npx -y github:thepiyushway/video-briefs doctor --json           (only check; changes nothing)`);
  process.exit(64);
}
const rl = interactive ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;
// Without a terminal, only --yes counts as consent; otherwise the answer is "no".
async function ask(q, def) {
  if (!rl) return flags.yes ? def : '';
  const a = (await rl.question(`${q} ${def ? `[${def}] ` : ''}`)).trim();
  return a || def;
}
const yes = (s) => /^y(es)?$/i.test(String(s));
const h = (s) => console.log(`\n\x1b[1m${s}\x1b[0m`);

console.log(`\x1b[1mVideo Briefs ${VERSION}\x1b[0m — private, evidence-grounded PDF briefs from YouTube videos.\n`);

// 1. Tools
h('1. Checking the tools Video Briefs needs');
let report = await doctor({ workspace, render: false });
const show = (r) => r.checks.filter((c) => !/workspace|CLI|copy per agent/i.test(c.name) && !(c.ok && /sibling/i.test(c.name))).forEach((c) => console.log(`  ${c.ok ? '✓' : c.required ? '✗' : '!'} ${c.name}: ${c.detail}`));
show(report);
const fixable = report.checks.filter((c) => !c.ok && c.fix?.auto && !/workspace/i.test(c.name));
if (fixable.length) {
  const go = flags.yes || yes(await ask(`\nInstall or update ${fixable.map((c) => c.name).join(', ')} now? (${[...new Set(fixable.map((c) => c.fix.cmd))].join(' ; ')})`, 'Y'));
  if (go) {
    applyFixes({ checks: fixable }, { log: (s) => console.log(`  ${s}`) });
    report = await doctor({ workspace, render: false });
    show(report);
  }
}
const stillMissing = report.checks.filter((c) => !c.ok && c.required && c.fix);
if (stillMissing.length) {
  console.log(`\n  Still missing.${!interactive && !flags.yes ? ' Add --yes to install them automatically, or run' : ' Run'} these yourself, then run this installer again:`);
  for (const c of stillMissing) console.log(`    ${c.name}: ${c.fix.cmd}${c.fix.note ? `  (${c.fix.note})` : ''}`);
}

// 2. Agents
h('2. Which AI agent do you use?');
const detected = [];
if (which('claude') || fs.existsSync(path.join(os.homedir(), '.claude'))) detected.push('claude');
if (which('codex') || fs.existsSync(path.join(os.homedir(), '.codex'))) detected.push('codex');
if (which('gemini') || fs.existsSync(path.join(os.homedir(), '.gemini'))) detected.push('gemini');
const desktop = ['/Applications/Claude.app', path.join(process.env.LOCALAPPDATA || '', 'AnthropicClaude')].some((p) => p && fs.existsSync(p));
if (desktop) detected.push('cowork');
console.log(`  claude = Claude Code · codex = ChatGPT / Codex · gemini = Gemini CLI · cowork = Claude desktop app (Cowork)`);
console.log(`  Found on this computer: ${detected.join(', ') || 'none of them yet'}`);
const answer = typeof flags.agent === 'string' ? flags.agent : await ask('  Install for (comma-separated):', detected.filter((d) => d !== 'cowork').join(',') || detected[0] || 'claude');
const agents = [...new Set(String(answer).split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
const bad = agents.filter((a) => !['claude', 'codex', 'gemini', 'cowork'].includes(a));
if (bad.length) { console.error(`  Unknown agent: ${bad.join(', ')}`); process.exit(64); }

// 3. Install
h('3. Installing');
const scheduleRunner = agents.find((a) => a !== 'cowork') || 'claude';
let last;
for (const agent of agents) {
  last = await install(agent, { workspace, scheduleRunner });
  console.log(`  ✓ ${agent}: summarize-video, watch, humanizer → ${last.skillsDir}`);
  if (agent === 'cowork') console.log(`    Upload these 3 zips in Claude: Customize → Skills → + → Create skill → Upload a skill\n      ${last.zips.join('\n      ')}`);
}
console.log(`  ✓ Private workspace: ${last.workspace}  (scheduled briefs written by: ${scheduleRunner})`);

// 4. Sample
h('4. Making a sample brief');
try {
  const out = path.join(last.workspace, 'preview', 'sample-brief.pdf');
  const r = await renderSample(out);
  console.log(`  ✓ ${r.pdf} (${r.inspection.pages} page(s), ${r.inspection.uris.filter((u) => /[&?]t=\d+s/.test(u)).length} clickable timestamps)`);
  if (interactive && yes(await ask('  Open it now?', 'Y'))) {
    const opener = process.platform === 'darwin' ? ['open', [r.pdf]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', r.pdf]] : ['xdg-open', [r.pdf]];
    spawnSync(opener[0], opener[1], { stdio: 'ignore' });
  }
} catch (err) {
  console.log(`  ✗ Could not render the sample: ${err.message.split('\n')[0]}`);
}
rl?.close();

// 5. Next
h('5. Done. Next steps');
const ws = last.workspace;
const NAMES = { claude: ['Claude Code', 'claude'], codex: ['Codex', 'codex'], gemini: ['Gemini CLI', 'gemini'] };
for (const a of agents) {
  if (NAMES[a]) console.log(`  ${NAMES[a][0]}: open a new terminal and run these two lines\n      cd "${ws}"\n      ${NAMES[a][1]}`);
  else console.log(`  Claude app: upload the 3 zips above, then start a Cowork task with the folder\n      ${ws}`);
}
console.log(`  Then say:  "Use the summarize-video skill to set up my creator watch."
        or:  "Use summarize-video to make a brief for this video: <YouTube link>"`);
console.log(`\n  Check everything any time:  npx -y github:thepiyushway/video-briefs doctor`);
console.log('  Guide: https://github.com/thepiyushway/video-briefs#readme');
process.exitCode = report.ok ? 0 : 1;
