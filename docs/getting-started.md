# Getting started

This guide assumes nothing. It takes you from "never opened a terminal" to a brief in your hands,
then to a creator watch that sends you new briefs by itself. It covers macOS, Windows and Linux.

> **Shortcut:** if you already use Claude Code, Codex or Gemini CLI, paste this into it and let it do
> the work: `Set up Video Briefs for me: https://github.com/thepiyushway/video-briefs/blob/main/docs/agent-setup.md`

- [1. Open a terminal](#1-open-a-terminal)
- [2. Install Node.js](#2-install-nodejs)
- [3. Run the installer](#3-run-the-installer)
- [4. Open your agent in the Video Briefs folder](#4-open-your-agent-in-the-video-briefs-folder)
- [5. Make your first brief](#5-make-your-first-brief)
- [6. Follow creators](#6-follow-creators)
- [7. Schedule it](#7-schedule-it)
- [Other ways to install](#other-ways-to-install)
- [Doing it by hand](#doing-it-by-hand)
- [Updating and uninstalling](#updating-and-uninstalling)

![Setup in six steps](images/setup-flow.png)

## 1. Open a terminal

A terminal is a window where you type commands. You only need it for a few minutes.

| Computer | How |
|---|---|
| macOS | Press <kbd>Cmd</kbd>+<kbd>Space</kbd>, type **Terminal**, press <kbd>Enter</kbd> |
| Windows | Click **Start**, type **Terminal** (or **PowerShell**), press <kbd>Enter</kbd> |
| Linux | Press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>T</kbd> |

To run a command from this guide: copy it, paste it into the terminal, press <kbd>Enter</kbd>.

## 2. Install Node.js

Video Briefs needs Node.js version 22 or newer. Check whether you have it:

```bash
node -v
```

If that prints `v22…` or a higher number, go to step 3. Otherwise:

- **Easiest:** download the **LTS** installer from <https://nodejs.org>, open it, click through, then
  **close the terminal and open a new one**.
- macOS with Homebrew: `brew install node`
- Windows: `winget install -e --id OpenJS.NodeJS.LTS`, then open a new terminal.

## 3. Run the installer

```bash
npx -y github:thepiyushway/video-briefs
```

It does five things and tells you what it is doing at each one:

1. **Checks the tools** Video Briefs uses: Python 3.11+, yt-dlp (reads YouTube), FFmpeg (takes
   frames from the video), and Edge, Chrome or Chromium (prints the PDF). If some are missing it
   shows the install command and asks **"Install … now?"**. Press <kbd>Enter</kbd> for yes.
2. **Asks which AI agent you use**: `claude` (Claude Code), `codex` (ChatGPT / Codex), `gemini`
   (Gemini CLI), `cowork` (Claude desktop app). It suggests the ones it found; press <kbd>Enter</kbd>
   to accept, or type your choice like `claude,codex`.
3. **Installs** the three skills for those agents and creates your private **Video Briefs** folder
   in your home folder.
4. **Makes a sample brief** and offers to open it, so you can see what you'll get.
5. **Prints your next steps.**

![Installer output](images/terminal-install.png)

**If the installer says Git is missing** (`npm error … git`): use this form instead, which needs no
Git:

```bash
npx -y https://github.com/thepiyushway/video-briefs/archive/refs/heads/main.tar.gz
```

**If it couldn't install a tool for you**, install it yourself, then run the installer again:

| Tool | macOS ([Homebrew](https://brew.sh)) | Windows | Linux (Debian/Ubuntu) |
|---|---|---|---|
| Python 3.11+ | `brew install python@3.12` | `winget install -e --id Python.Python.3.12` | `sudo apt install -y python3` |
| yt-dlp | `brew install yt-dlp` | `winget install -e --id yt-dlp.yt-dlp` | `pipx install yt-dlp` |
| FFmpeg | `brew install ffmpeg` | `winget install -e --id Gyan.FFmpeg` | `sudo apt install -y ffmpeg` |
| Browser | `brew install --cask google-chrome` | Edge is already installed | `sudo apt install -y chromium` |

On Windows, close and reopen the terminal after installing anything. macOS has an older built-in
Python (3.9); after installing Homebrew's Python, open a new terminal.

**For scheduled briefs** you also need your agent's command-line tool installed and signed in once:
[Claude Code](https://code.claude.com/docs), [Codex CLI](https://github.com/openai/codex), or
[Gemini CLI](https://github.com/google-gemini/gemini-cli). Single briefs don't need it.

## 4. Open your agent in the Video Briefs folder

| Agent | How |
|---|---|
| Claude Code (terminal) | `cd ~/"Video Briefs"` then `claude` (Windows: `cd "$HOME\Video Briefs"` then `claude`) |
| Codex CLI / Gemini CLI | the same, with `codex` or `gemini` |
| ChatGPT / Codex app, Claude Code desktop | open the **Video Briefs** folder in your home folder as the project |
| Claude desktop app (Cowork) | [upload the skills first](#claude-desktop-app-cowork), then start a Cowork task with the **Video Briefs** folder |

The folder holds your settings, briefs and tokens. It is private to you; don't share it or put it
in a git repository.

## 5. Make your first brief

Say to your agent:

> Use summarize-video to make a brief for this video: https://www.youtube.com/watch?v=…

It downloads the captions and takes frames on your computer (the video is never played), looks at
the frames, writes the brief, checks it, and gives you the PDF path and the five takeaways. A
Markdown copy is saved next to the PDF. This takes a few minutes for a long video.

You can also ask for:

- *"…as a detailed walkthrough"*: a longer guide, still opening with five takeaways.
- *"…in Hindi"* (or any language): the brief is written in that language.
- *"…this file: ~/Movies/talk.mp4"*: a local video. Times are plain text instead of links.
- YouTube Shorts are skipped unless you explicitly ask for one.

## 6. Follow creators

Say:

> Use the summarize-video skill to set up my creator watch.

It asks **once** for everything:

1. **Creators**: `@handles`, channel links, or channel IDs (`UC…`).
2. **When**: days (every day, weekdays, or e.g. Monday/Wednesday/Friday) and times, e.g. 09:00.
3. **Time zone.**
4. **Where briefs go**: just the local folder, a Slack channel or your Slack DMs, or your own
   Telegram bot. Slack and Telegram take about five minutes each; see [delivery.md](delivery.md).
5. **Language** of the briefs, and optional filters (title words, minimum or maximum length).

Then it:

- shows the channels it found, by name and ID, for you to confirm,
- sends a **demo brief** and asks whether it arrived,
- marks every video already on those channels as **seen**, so you only get new uploads,
- does **one real run** and shows you the result,
- and asks before it schedules anything.

## 7. Schedule it

When you approve, your agent runs something like:

```bash
npx -y github:thepiyushway/video-briefs schedule --at 09:00 --days weekdays --health-at 18:30
```

That adds a job to your computer's own scheduler (launchd on macOS, Task Scheduler on Windows, cron
on Linux). Times are your computer's local time. The optional health check sends one alert if runs
stop working. Nothing runs while the computer is off; macOS and Windows catch up when it wakes.
More, including the Claude desktop app and the Codex app: [scheduling.md](scheduling.md).

## Other ways to install

![Ways to install](images/install-options.png)

### Claude Code plugin

Inside Claude Code:

```text
/plugin marketplace add thepiyushway/video-briefs
/plugin install video-briefs@thepiyushway
```

Restart Claude Code if it asks. The first time you use the skill it creates the **Video Briefs**
folder and checks your tools (`setup.mjs init` and `doctor`). Update with
`claude plugin update video-briefs@thepiyushway` (or from the `/plugin` menu). Because plugin folders change on every update, scheduled runs use a stable copy in
`~/Video Briefs/engine`, which `init` keeps current.

### Skills CLI (Codex, Gemini CLI, Cursor, GitHub Copilot and more)

```bash
npx skills add thepiyushway/video-briefs --skill '*' -g -a codex
```

Use `-a claude-code`, `-a gemini-cli`, `-a cursor` or `-a github-copilot` for other agents, or leave
out `-a` to choose from a list. `--skill '*'` installs all three skills, which is required. The
first time you use the skill it finishes setup by itself.

### Claude desktop app (Cowork)

![Uploading the skills to the Claude app](images/claude-app.png)

1. Download `summarize-video.zip`, `watch.zip` and `humanizer.zip` from the
   [latest release](https://github.com/thepiyushway/video-briefs/releases/latest), or run the
   installer with `--agent cowork`, which puts them in `~/Video Briefs/cowork-upload/`.
2. In Claude: **Settings → Capabilities** → turn on code execution and file creation.
3. **Customize → Skills → + → Create skill → Upload a skill**. Upload each of the three zips.
4. Start a Cowork task with your **Video Briefs** folder and say *"Use the summarize-video skill to
   set up my creator watch."*

Cowork runs commands in a sandbox. It needs `youtube.com`, `googlevideo.com` and `ytimg.com`
allowed in its network settings, and yt-dlp and FFmpeg available. If it can't reach YouTube, use
Claude Code on the same computer instead.

### From a clone

```bash
git clone https://github.com/thepiyushway/video-briefs.git
cd video-briefs
node skills/summarize-video/scripts/setup.mjs install claude    # or codex, gemini, cowork
node ~/.claude/skills/summarize-video/scripts/setup.mjs doctor
```

## Doing it by hand

Everything the agent does is a plain command. `S` is your installed scripts folder, which is listed
in `~/Video Briefs/README.md` (for example `~/.claude/skills/summarize-video/scripts`).

```bash
node "$S/creator-watch.mjs" add @creatorone https://www.youtube.com/@creatortwo --title-any "tutorial|guide" --min-duration 5:00
node "$S/creator-watch.mjs" set --language "English" --max-per-run 3
node "$S/creator-watch.mjs" list

node "$S/setup.mjs" slack --channel C0XXXXXXXXX     # after creating the Slack app (delivery.md)
node "$S/setup.mjs" telegram-pair                   # or Telegram
node "$S/setup.mjs" demo-send

node "$S/creator-watch.mjs" baseline                # mark current uploads as seen
node "$S/run.mjs" scheduled                         # one real run
node "$S/creator-watch.mjs" status
node "$S/setup.mjs" schedule --at 09:00 --days weekdays --health-at 18:30
```

One video without an agent session is two commands with the writing in between:
`node "$S/run.mjs" prepare <link>` prints where the evidence is and where to write `guide.json`; then
`node "$S/publish-guide.mjs" render <dir>/guide.json` checks it and makes the PDF. Scheduled runs
call your agent CLI for the writing step automatically.

## Updating and uninstalling

- **Update:** run the installer again (`npx -y github:thepiyushway/video-briefs`). Plugin users:
  `claude plugin update video-briefs@thepiyushway`. Skills CLI: `npx skills update`. Your watchlist, briefs and tokens are kept.
- **Stop scheduled runs:** `npx -y github:thepiyushway/video-briefs unschedule`
- **Remove:** `npx -y github:thepiyushway/video-briefs uninstall` removes the schedule and the
  installed skills and keeps your **Video Briefs** folder. Delete that folder yourself if you also
  want your briefs and settings gone. Plugin users also run `claude plugin uninstall video-briefs@thepiyushway`.
