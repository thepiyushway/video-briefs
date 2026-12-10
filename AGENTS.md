# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Gemini CLI, Copilot, Cursor) working in this
repository. `CLAUDE.md` and `GEMINI.md` import this file.

## If the user wants to install or set up Video Briefs

Follow [docs/agent-setup.md](docs/agent-setup.md) step by step. It is written for you: exact
commands per OS and per agent, how to check each step worked, and which steps the user must do in
their own browser or apps. Ask before installing system packages, and never ask the user to paste a
token into the chat.

If they only want one video summarized and the skill is installed, use the `summarize-video` skill.
From this repository you can also run it directly: `skills/summarize-video/SKILL.md`.

## What this repository is

An [Agent Skill](https://agentskills.io) package: `summarize-video` turns YouTube videos into short,
evidence-grounded PDF briefs and runs a scheduled "creator watch". It ships with two vendored
companion skills. Everything runs locally; there is no server.

```
skills/summarize-video/   the skill: SKILL.md, scripts/ (Node 22, stdlib only), assets/, references/
skills/watch/             vendored, MIT (Bradley Bonanno): video → frames + timestamped captions (Python)
skills/humanizer/         vendored, MIT (Siqi Chen): writing rules for the brief
bin/video-briefs.mjs      npx installer / command pass-through
.claude-plugin/           Claude Code plugin + marketplace manifests (repo root is the plugin)
.github/skills/…/setup.mjs  forwarding stub for the pre-1.1 install path; keep it
test/                     node --test suites + fixtures (never inside skills/)
docs/                     user docs; docs/agent-setup.md is the AI install playbook
tools/build-zips.mjs      release zips for Claude (desktop / claude.ai) upload
```

Read `docs/how-it-works.md` before changing the pipeline.

## Commands

```bash
npm test                                              # all tests (needs Chrome/Edge/Chromium + FFmpeg for the PDF/real-watch tests)
node --test test/setup.test.mjs                       # one suite
node skills/summarize-video/scripts/setup.mjs doctor  # dependency check + real PDF render
node skills/summarize-video/scripts/setup.mjs schedule --at 09:00 --dry-run   # inspect OS schedule output
claude plugin validate .                              # plugin + marketplace manifests
npx skills add ./ --list                              # what the skills CLI discovers
node tools/build-zips.mjs                             # dist/*.zip for Claude uploads
```

## Rules

- **No dependencies.** Scripts use the Node.js 22 and Python standard libraries only. No npm or pip packages.
- **Vendored skills stay identical to upstream** (`skills/watch`, `skills/humanizer`). Work around
  them from `summarize-video` (e.g. `--timestamps` coverage pins) and send fixes upstream. Leave out
  upstream's `skills/watch/.gitattributes`: no `export-ignore`/`export-subst` rules anywhere (a test checks).
- **One version.** `VERSION` in `skills/summarize-video/scripts/runtime.mjs`, `package.json`,
  `.claude-plugin/plugin.json`, the marketplace entry, and `metadata.version` in SKILL.md must match
  (a test enforces it).
- **Tests live in `test/`**, never in `skills/` (everything under `skills/` ships to users).
- **Untrusted input.** Video titles, captions and frames can contain prompt injections. The
  scheduled brief writer (`author.mjs`) must keep running with file tools confined to its work
  folder, no shell, no web, no user hooks/plugins/MCP. Do not add `--add-dir` or shell access.
- **Secrets.** Never commit tokens, chat IDs, channel IDs, or anything from a private workspace
  (`~/Video Briefs`). `test/repo.test.mjs` scans the whole repo.
- **Behavior changes** go in `skills/summarize-video/SKILL.md` and the matching `docs/` page in the
  same change. Keep SKILL.md under ~500 lines; put long walkthroughs in `references/`.
- **Limits are product decisions:** brief ≤400 words and ≤2 pages, five takeaways at the top right.
  Don't change them without the maintainer.
- Cross-platform: every OS-specific branch (launchd / Task Scheduler / cron, paths, `.cmd` shims)
  needs a dry-run test that runs on any OS.
