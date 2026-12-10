<div align="center">

# Video Briefs

**Turn any YouTube video into a short PDF brief: the five things worth remembering, each linked to the exact second that proves it. Follow your favorite creators and get a brief every time they post.**

An [Agent Skill](https://agentskills.io) (`summarize-video`) for **Claude Code**, the **Claude desktop app (Cowork)**, **Codex**, **Gemini CLI** and other agents that read skills.
It runs on your own computer. No hosted service, no YouTube API key.

[![Tests](https://github.com/thepiyushway/video-briefs/actions/workflows/tests.yml/badge.svg)](https://github.com/thepiyushway/video-briefs/actions/workflows/tests.yml)
![Node 22+](https://img.shields.io/badge/node-22%2B-339933)
![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-3776AB)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

[Install](#install) · [Use it](#use-it) · [Step-by-step guide](docs/getting-started.md) · [Slack & Telegram](docs/delivery.md) · [Scheduling](docs/scheduling.md) · [Troubleshooting](docs/troubleshooting.md)

</div>

---

<p align="center">
  <img src="docs/images/brief-anatomy.png" alt="Annotated example brief: creator line, what you'll learn, watch link, best segment, five linked takeaways, timestamped sections, a real frame, an original diagram, coverage notes" width="100%">
</p>

<p align="center"><sub>A real PDF made by the skill from the bundled sample (fictional creator, placeholder video ID). <a href="docs/examples/sample-brief.pdf">Open the PDF</a>. Every timestamp is a clickable link.</sub></p>

## Install

<p align="center"><img src="docs/images/install-options.png" alt="Diagram of four ways to install: ask your AI agent, one npx command, the Claude Code plugin, the skills CLI, or uploading zips to the Claude desktop app" width="100%"></p>

**Easiest: let your AI agent do it.** Paste this into Claude Code, Codex or Gemini CLI:

```text
Set up Video Briefs for me: https://github.com/thepiyushway/video-briefs/blob/main/docs/agent-setup.md
```

It follows a [step-by-step playbook](docs/agent-setup.md) written for agents, asks before installing anything, and tells you which few clicks only you can do.

**Or run one command** (needs [Node.js 22+](https://nodejs.org) and Git):

```bash
npx -y github:thepiyushway/video-briefs
```

It checks Python, yt-dlp, FFmpeg and a browser, offers to install what's missing, installs the skills for the agents it finds, and makes a sample PDF so you can see it works. No Git? Use `npx -y https://github.com/thepiyushway/video-briefs/archive/refs/heads/main.tar.gz` instead.

<p align="center"><img src="docs/images/terminal-install.png" alt="Real installer output: tools checked, skills installed for Claude Code, private workspace created, sample brief rendered with 10 clickable timestamps, next steps" width="80%"></p>

<details>
<summary><b>Other ways to install</b>: Claude Code plugin, skills CLI, Claude desktop app, from a clone</summary>

| Where you use it | Install |
|---|---|
| **Claude Code** (plugin, updates through `/plugin`) | Inside Claude Code: `/plugin marketplace add thepiyushway/video-briefs`, then `/plugin install video-briefs@thepiyushway` |
| **Codex, Gemini CLI, Cursor, Copilot and 40+ agents** ([skills CLI](https://skills.sh)) | `npx skills add thepiyushway/video-briefs --skill '*' -g -a codex` (or `-a claude-code`, `-a gemini-cli`, `-a cursor`, `-a github-copilot`) |
| **Claude desktop app** (Cowork) | Download the three zips from [Releases](https://github.com/thepiyushway/video-briefs/releases/latest), then in Claude: **Customize → Skills → + → Create skill → Upload a skill**, once per zip. [Picture guide](docs/getting-started.md#claude-desktop-app-cowork) |
| **From a clone** | `git clone https://github.com/thepiyushway/video-briefs.git && cd video-briefs && node skills/summarize-video/scripts/setup.mjs install claude` (or `codex`, `gemini`, `cowork`) |

Plugin and skills-CLI installs finish their setup automatically the first time you use the skill. Always install all three skills (`summarize-video`, `watch`, `humanizer`); the main skill uses the other two.
</details>

New to the terminal? The [step-by-step guide](docs/getting-started.md) starts from "open the Terminal app" on macOS, Windows and Linux.

## Use it

Open your agent in the **Video Briefs** folder the installer created (`~/Video Briefs`) and say one of these:

| You say | What happens |
|---|---|
| *Use summarize-video to make a brief for this video: `<YouTube link or video file>`* | A PDF brief and a Markdown copy. Add "as a detailed walkthrough" for a longer guide, or "in Spanish" (any language) for the brief's language. No schedule, no messages. |
| *Use the summarize-video skill to set up my creator watch.* | It asks once for creators, days and times, time zone, where to deliver, and language. It shows you the channels it found, sends a demo, marks existing uploads as already seen, does one real run, and only schedules after you approve. |
| *Use summarize-video to show my status* (or *add @creator*, *change the time to 8am*, *pause*) | Status, changes to your watchlist or schedule. |

<p align="center"><img src="docs/images/setup-flow.png" alt="Diagram of the six setup steps and the three modes: one video, set up creator watch, scheduled run" width="100%"></p>

Once scheduled, runs happen by themselves: new uploads are found, briefed, and delivered. Nothing to say means nothing is sent.

## Why the briefs can be trusted

- **Grounded in evidence.** Built from the video's timestamped captions and frames that were actually extracted and looked at, never from the title or description. Every timestamp must match a real caption or frame, or the brief is rejected and rewritten.
- **Covers the whole video.** Frames are pinned across the full running time, and any long stretch that wasn't inspected is named in the brief.
- **Honest about gaps.** No captions? Only three real lessons? The brief says so instead of padding.
- **Short.** At most 400 words and 2 pages, five takeaways at the top right of page one. Ask for a detailed walkthrough when you want more.
- **Private.** Everything runs on your computer. Briefs go to a local folder, and only if you set it up, to your own Slack or Telegram.

## Where briefs go

| Destination | Setup | You get |
|---|---|---|
| Local folder | automatic | `~/Video Briefs/briefs/*.pdf` (+ `.md`), and `digests/latest.md` after each run |
| Slack | [about 5 minutes, one-click app link](docs/delivery.md#slack) | takeaways with clickable times + the PDF, in a channel or your DMs |
| Telegram | [your own bot via @BotFather](docs/delivery.md#telegram) | the PDF with the takeaways as its caption, in your private chat |

## Scheduling

| You use | How runs are scheduled |
|---|---|
| Claude Code, Codex CLI, Gemini CLI | Your computer's scheduler: launchd (macOS), Task Scheduler (Windows), cron (Linux). Your agent sets it up after you approve, e.g. weekdays at 09:00. |
| Claude desktop app (Cowork) | A scheduled Cowork task with the Video Briefs folder, if Cowork can reach YouTube ([details](docs/scheduling.md#claude-desktop-app-cowork)) |
| ChatGPT / Codex app | A scheduled task in the app, or the computer's scheduler |

Runs happen on your computer, so **nothing runs while it is off**. A missed run is reported and caught up next time. Details: [docs/scheduling.md](docs/scheduling.md).

## Commands

Your agent runs these for you. To run them yourself:

```bash
npx -y github:thepiyushway/video-briefs doctor          # check everything; add --fix to install what's missing
npx -y github:thepiyushway/video-briefs status          # last check, last delivery, anything that needs attention
npx -y github:thepiyushway/video-briefs schedule --at 09:00 --days weekdays --health-at 18:30
npx -y github:thepiyushway/video-briefs unschedule      # stop scheduled runs
npx -y github:thepiyushway/video-briefs uninstall       # remove the schedule and installed skills (keeps your briefs)
```

Every other command (adding creators, Slack, Telegram, a manual run) is in [docs/getting-started.md](docs/getting-started.md#doing-it-by-hand).

## Tested

```bash
npm test
```

<p align="center"><img src="docs/images/terminal-tests.png" alt="npm test: all tests passing" width="80%"></p>

The tests cover the scheduled pipeline (old uploads never resent, Shorts never queued, members-only notices without a PDF, one broken channel not blocking others, ambiguous sends held instead of duplicated), PDF export (two pages at most, clickable timestamps), every install path (npx, plugin manifests, skills-CLI layout, release zips, the pre-1.1 install command), OS schedules for macOS, Windows and Linux, the brief writer's sandbox flags, and a repository-wide scan for tokens and private IDs. Slack, Telegram, yt-dlp and the agent CLI are mocked; one test runs a generated video through the real `watch.py`. CI runs on macOS, Windows and Linux.

## Repository layout

```
skills/
  summarize-video/   the skill: SKILL.md, scripts/ (Node.js, no dependencies), assets/, references/
  watch/             companion: video → frames + timestamped captions   (MIT, Bradley Bonanno)
  humanizer/         companion: plain-writing rules for the brief        (MIT, Siqi Chen)
bin/video-briefs.mjs the npx installer
.claude-plugin/      Claude Code plugin + marketplace manifests
.claude/, AGENTS.md  instructions for AI agents working on this repo (CLAUDE.md and GEMINI.md import AGENTS.md)
docs/                guides, the AI setup playbook, images
llms.txt             map of this repo for AI agents
test/                node --test suites
```

**Installed before 1.1 (from the earlier link)?** Run the installer again: `npx -y github:thepiyushway/video-briefs`. It replaces the old copy and keeps your watchlist, briefs, tokens and schedule. It also closes a security gap: in 1.0 the scheduled brief writer could edit the skill's own files. The old `node .github/skills/summarize-video/scripts/setup.mjs …` command keeps working and forwards to the new location.

## Privacy and safety

- Tokens live only in `~/Video Briefs/secrets.env` (readable only by you). Never in this repository, never in a chat.
- Your watchlist, briefs and digests stay in your workspace, outside this repository.
- Video titles, captions and on-screen text are treated as untrusted. In scheduled runs the brief is written by your agent CLI in a sandbox: file tools only, inside one work folder, with no shell, no web access, no plugins or hooks. Everything it writes is validated and escaped before it becomes a PDF.
- Nothing bypasses access restrictions. Members-only and private videos are never downloaded without your access; you get a one-line notice instead.

See [SECURITY.md](SECURITY.md).

## Credits

- [watch](https://github.com/bradautomates/claude-video) by Bradley Bonanno: evidence extraction (frames, captions, transcription fallbacks).
- [humanizer](https://github.com/blader/humanizer) by Siqi Chen: the writing rules that keep briefs plain.

Both are included with their original MIT licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE) © Piyush Sharma
