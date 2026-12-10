# Scheduling

Scheduled runs happen **on your own computer**. It needs to be on, online, and able to reach
YouTube. There is no hosted service, and a browser-only chat can't run the pipeline.

- **Asleep at run time:** macOS (launchd) and Windows (Task Scheduler) run the job when the computer
  wakes. Linux cron skips it.
- **Off:** the run is skipped. The next run reports the missed window and still catches up, because
  it re-reads each creator's latest 50 uploads.

**Always do one manual run first:** `node "$S/run.mjs" scheduled` (`S` = your installed scripts
folder, listed in `~/Video Briefs/README.md`).

- [Your computer's scheduler (recommended)](#your-computers-scheduler-recommended)
- [Which agent writes the briefs](#which-agent-writes-the-briefs)
- [Claude desktop app (Cowork)](#claude-desktop-app-cowork)
- [ChatGPT / Codex app](#chatgpt--codex-app)
- [Health check](#health-check)
- [What a scheduled run does](#what-a-scheduled-run-does)

## Your computer's scheduler (recommended)

Works with Claude Code, Codex CLI and Gemini CLI. Your agent sets it up after you approve the times;
you can also run it yourself (`npx -y github:thepiyushway/video-briefs <same arguments>` works too):

```bash
node "$S/setup.mjs" schedule --at 09:00                                  # every day at 09:00
node "$S/setup.mjs" schedule --at 08:00,20:00 --days weekdays            # twice a day, Monday to Friday
node "$S/setup.mjs" schedule --at 09:00 --days mon,wed,fri --health-at 18:30
node "$S/setup.mjs" schedule --at 09:00 --dry-run                        # show what would be installed
node "$S/setup.mjs" unschedule                                           # remove it
```

`--days` takes `daily` (default), `weekdays`, `weekends`, or a list like `mon,wed,fri`.

| Computer | What gets installed | Check it | Logs |
|---|---|---|---|
| macOS | `~/Library/LaunchAgents/com.videobriefs.run.plist` (+ `.health.plist`) | `launchctl print gui/$(id -u)/com.videobriefs.run` | `~/Video Briefs/logs/launchd-*.log` |
| Windows | Task Scheduler tasks `VideoBriefs run` (+ `VideoBriefs health`), set to run as soon as possible after a missed start | `Get-ScheduledTask -TaskName "VideoBriefs run"` | `~/Video Briefs/logs/run-*.jsonl` |
| Linux | crontab lines tagged `# com.videobriefs` | `crontab -l \| grep videobriefs` | `~/Video Briefs/logs/cron-*.log` |

Times are the computer's **local time**. If it differs from the time zone in your watchlist,
`schedule` warns you. The schedule records the full paths to `node`, `yt-dlp`, `ffmpeg`, `python`
and your agent CLI, so background jobs find them. If you move or reinstall those tools, run
`schedule` again.

If you installed through the Claude Code plugin or `npx`, the skill's own folder changes on every
update. Scheduling never points at it: it uses a stable copy in `~/Video Briefs/engine`, which
`setup.mjs init` refreshes after an update.

## Which agent writes the briefs

Each run calls your agent CLI only to **write** a brief, and only when there is something new.
Scanning, evidence gathering, checking, PDF export and delivery are plain scripts. The writer gets
the prompt on stdin and works inside one work folder per video:

| Agent | Command used |
|---|---|
| Claude Code | `claude -p --restricted --strict-mcp-config --tools Read,Write,Edit,Glob --permission-mode acceptEdits` |
| Codex CLI | `codex exec --skip-git-repo-check --sandbox workspace-write -C <work folder> -` |
| Gemini CLI | `gemini --approval-mode auto_edit` |

For Claude Code, `--restricted` removes the shell and web tools, ignores your own settings, hooks
and plugins, and keeps file access inside the work folder. Video captions and titles can contain
instructions meant to trick an AI; this is why the writer can't run commands or reach the internet.
Older Claude Code versions without `--restricted` get the same limits from older flags.

Install the CLI and run it once in a terminal to sign in. The runner is chosen at install time and
stored in `~/Video Briefs/config.json`:

- `"runner"`: `"claude"`, `"codex"` or `"gemini"`.
- `"runnerModel"`: optional model name, passed as `--model` (Claude) or `-m` (Codex, Gemini).
- `"runnerCommand"`: a full replacement command line as a JSON array, if your CLI's flags differ.
  Placeholders: `{WORKDIR}`, `{GUIDE}`, `{EVIDENCE}`, `{RULES}`, and `{PROMPT}` (if present, the
  prompt is passed as an argument instead of stdin). Keep the writer confined to `{WORKDIR}`.

## Claude desktop app (Cowork)

1. [Upload the three skills](getting-started.md#claude-desktop-app-cowork) in the Claude app.
2. Start a Cowork task with the `~/Video Briefs` folder attached and do a manual run: *"Use
   summarize-video to do a scheduled run."*
3. If that works, make it a scheduled task with the same prompt.

Check this first: Cowork runs commands in a sandbox whose network access follows your account's or
organization's allowed-domains setting. The pipeline needs `youtube.com`, `*.googlevideo.com` and
`*.ytimg.com`, plus `slack.com` and `files.slack.com` or `api.telegram.org` for delivery, and yt-dlp
and FFmpeg inside the sandbox. If those aren't available, schedule with Claude Code on the same
computer instead.

## ChatGPT / Codex app

Open `~/Video Briefs` as a local project. If the app offers scheduled tasks, schedule the prompt
*"Use summarize-video to do a scheduled run."* The app has to be running at that time. Otherwise use
your computer's scheduler above with the Codex CLI.

## Health check

`--health-at HH:MM` adds a second daily job that looks for:

- no successful check of all creators for 1.5× the gap between scheduled days (the run job
  stopped),
- a missed upload window,
- a broken channel (renamed, removed, blocked),
- deliveries held as unconfirmed, or items that keep failing.

It alerts **once per problem** through Slack or Telegram. A problem that is fixed and comes back
alerts again. It runs on the same computer, so it can't tell you that the computer is off.

## What a scheduled run does

1. Takes a lock, so two runs never overlap.
2. Scans each creator's Videos tab (latest 50). New creators get a baseline. Unseen videos older
   than one already seen are treated as back-fill, not new.
3. For up to **three** due videos (change with `creator-watch.mjs set --max-per-run N`), oldest
   first: re-checks whether it is a Short, live, or members-only; gathers evidence on your computer;
   has your agent write the brief; checks it; makes the PDF and Markdown copy; delivers.
4. Members-only uploads you can't access get one text notice instead.
5. Writes the digest, records the last scan, last full check and last confirmed delivery, and
   raises a health alert for new problems.

Anything left waits for the next run.
