# Getting started

This guide takes you from nothing to a working creator watch. It covers macOS, Windows and Linux, and all four supported agents. Budget time for creating a Slack app or Telegram bot if you want messages.

- [1. Install the prerequisites](#1-install-the-prerequisites)
- [2. Get the code](#2-get-the-code)
- [3. Install the skill for your agent](#3-install-the-skill-for-your-agent)
- [4. Check everything with `doctor`](#4-check-everything-with-doctor)
- [5. Try a single video](#5-try-a-single-video)
- [6. Set up the creator watch](#6-set-up-the-creator-watch)
- [7. Schedule it](#7-schedule-it)
- [Doing it by hand (no agent)](#doing-it-by-hand-no-agent)
- [Updating and uninstalling](#updating-and-uninstalling)

![Setup steps](images/setup-flow.png)

## 1. Install the prerequisites

| Tool | Why | Minimum |
|---|---|---|
| Node.js | runs the skill's scripts | 22 |
| Python | runs the bundled `watch` skill | 3.11 |
| yt-dlp | reads channel pages, captions and video files | recent (update often) |
| FFmpeg + ffprobe | extracts frames | any current build |
| Edge, Chrome or Chromium | prints the brief to PDF (headless) | any current version |
| An agent CLI | writes briefs during scheduled runs | `claude`, `codex` or `gemini` |

### macOS

```bash
# Homebrew: https://brew.sh
brew install node python@3.12 yt-dlp ffmpeg
brew install --cask google-chrome      # skip if you already have Chrome or Edge
```

macOS ships an older `python3` (3.9). After installing Homebrew's Python, `python3 --version` should print 3.11 or newer. If it doesn't, open a new terminal or put `/opt/homebrew/bin` first on your `PATH`.

### Windows (PowerShell)

```powershell
winget install OpenJS.NodeJS.LTS Python.Python.3.12 yt-dlp.yt-dlp Gyan.FFmpeg
# Microsoft Edge is already installed on Windows 10/11.
```

Close and reopen PowerShell afterwards so the new commands are on your `PATH`. Check with `node -v`, `python --version`, `yt-dlp --version` and `ffmpeg -version`.

### Linux (Debian/Ubuntu)

```bash
sudo apt install -y ffmpeg python3 pipx chromium   # or google-chrome
pipx install yt-dlp                                # the apt package is usually too old
# Node 22+: https://nodejs.org/en/download (nvm, NodeSource, or your distro if new enough)
```

### Your agent CLI

Scheduled runs call an agent CLI in the background to write each brief. Install and **sign in** to the one you use:

- Claude Code: <https://code.claude.com/docs>
- Codex CLI: <https://github.com/openai/codex>
- Gemini CLI: <https://github.com/google-gemini/gemini-cli>

One-video briefs work in any of these interactively; you don't need the CLI to be scriptable for that.

## 2. Get the code

```bash
git clone https://github.com/thepiyushway/video-briefs.git
cd video-briefs
```

Or download the ZIP from GitHub (**Code → Download ZIP**) and extract it. Make sure the hidden `.github` folder came with it: on macOS press <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>.</kbd> in Finder to show hidden files; on Windows enable **View → Show → Hidden items**.

## 3. Install the skill for your agent

From the repository folder:

| Agent | Command | Skills go to |
|---|---|---|
| Claude Code | `node .github/skills/summarize-video/scripts/setup.mjs install claude` | `~/.claude/skills/` |
| Claude Cowork | `node .github/skills/summarize-video/scripts/setup.mjs install cowork` | zips in `~/Video Briefs/cowork-upload/` |
| ChatGPT / Codex | `node .github/skills/summarize-video/scripts/setup.mjs install codex` | `~/.codex/skills/` (or `$CODEX_HOME/skills`) |
| Gemini CLI | `node .github/skills/summarize-video/scripts/setup.mjs install gemini` | `~/.gemini/skills/` |

On Windows, use backslashes: `node .\.github\skills\summarize-video\scripts\setup.mjs install codex`.

The installer copies three sibling skills (`summarize-video`, `watch`, `humanizer`) and creates your **private workspace**:

```
~/Video Briefs/
  config.json       runner, install paths
  watchlist.json    creators, filters, schedule, delivery target
  secrets.env       tokens (0600) — never share
  state/            queue + lock (keyed by YouTube video ID)
  briefs/           PDFs
  digests/          one digest per run, plus latest.md
  logs/  work/  preview/
```

Want it somewhere else? Add `--workspace "/path/to/folder"` to every command, or set `VIDEO_BRIEFS_HOME`.

**Cowork users:** upload the three zips from `~/Video Briefs/cowork-upload/` as skills in the Claude app, then add the `~/Video Briefs` folder to your Cowork task.

## 4. Check everything with `doctor`

```bash
node ~/.claude/skills/summarize-video/scripts/setup.mjs doctor
```

(Replace the path with the one the installer printed.)

![doctor output](images/terminal-doctor.png)

`doctor` checks every dependency and then **actually renders a sample PDF** in a temporary folder, verifies it fits in two pages with clickable timestamp links, and deletes it. To keep a sample to look at:

```bash
node ~/.claude/skills/summarize-video/scripts/setup.mjs preview
# → ~/Video Briefs/preview/sample-brief.pdf
```

## 5. Try a single video

Open your agent in the workspace folder (`cd ~/Video Briefs` then start `claude`, `codex` or `gemini`; in Claude Desktop or Codex desktop, open that folder as the project) and say:

> Use summarize-video to make a brief for this video: https://www.youtube.com/watch?v=…

The agent runs `run.mjs prepare`, which downloads captions and extracts frames **locally** (the video is never played), then reads the frames, writes `guide.json`, and exports the PDF with `publish-guide.mjs render`. You get the PDF path and the five takeaways.

Variations:

- *"…make a detailed walkthrough of this video"* — longer guide; still opens with five takeaways.
- *"…summarize this file: ~/Movies/talk.mp4"* — local files use plain (non-clickable) timestamps.
- Shorts are refused unless you explicitly ask for a Short.

## 6. Set up the creator watch

In the same place, say:

> Use the summarize-video skill to set up my creator watch.

The agent asks **once** for:

1. **Creators** — handles (`@name`), channel links, or channel IDs (`UC…`).
2. **Cadence** — e.g. daily at 09:00, or twice a day.
3. **Time zone.**
4. **Delivery** — local digest only, a Slack channel/DM, or your own Telegram bot ([delivery guide](delivery.md)).
5. Optional per-creator **filters** — title phrases (any match keeps the video) and min/max duration.

It then:

- shows you the **resolved channel names and IDs** to confirm,
- sets up delivery and sends a **demo brief** — tell it whether it arrived,
- records a **baseline**: everything currently on each channel is marked as seen and will never be sent,
- does **one manual run** and shows the result,
- and asks before installing the schedule.

## 7. Schedule it

When you approve, the agent runs:

```bash
node ~/.claude/skills/summarize-video/scripts/setup.mjs schedule --at 09:00 --health-at 18:30
```

That installs a launchd agent (macOS), Task Scheduler task (Windows) or cron entry (Linux) on **your** computer. Times are your computer's local time. Details, Cowork/Codex options, and caveats: [scheduling.md](scheduling.md).

## Doing it by hand (no agent)

Everything the agent does is a plain command. `S` below is your installed scripts folder (e.g. `~/.claude/skills/summarize-video/scripts`).

```bash
node $S/creator-watch.mjs add @creatorone https://www.youtube.com/@creatortwo --title-any "tutorial|guide" --min-duration 5:00
node $S/creator-watch.mjs list

# Slack (after creating the app — see delivery.md)
node $S/setup.mjs slack --channel C0XXXXXXXXX
node $S/setup.mjs demo-send

node $S/creator-watch.mjs baseline          # mark current uploads as seen
node $S/run.mjs scheduled                   # one real run
node $S/creator-watch.mjs status            # last scan / last full check / last delivery / problems
node $S/setup.mjs schedule --at 09:00 --health-at 18:30
```

The only step that needs an agent is writing the brief itself. Scheduled runs call your agent CLI for that automatically.

## Updating and uninstalling

```bash
cd video-briefs && git pull
node .github/skills/summarize-video/scripts/setup.mjs install claude   # re-copies the skills; your workspace is untouched
```

To stop scheduled runs: `node $S/setup.mjs unschedule`. To remove everything, also delete the three skill folders and `~/Video Briefs`.
