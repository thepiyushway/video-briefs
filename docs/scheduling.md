# Scheduling

Scheduled runs happen **on your own computer**. They need it to be on, online, and able to reach YouTube. Browser-only chat cannot run this pipeline, and there is no hosted service behind it.

- If the computer is **asleep** at run time, macOS (launchd) runs the job when it wakes. On Windows, open Task Scheduler → the `VideoBriefs` task → **Settings** and tick *Run task as soon as possible after a scheduled start is missed*. Linux cron skips it.
- If it is **off**, the run is skipped. The next run reports the missed window and still catches up, because it re-reads the latest 50 uploads.

**Always do a manual run first:** `node $S/run.mjs scheduled` (`S` = your installed scripts folder).

- [OS schedule (recommended)](#os-schedule-recommended)
- [Claude Code](#claude-code)
- [Claude Cowork](#claude-cowork)
- [ChatGPT desktop / Codex](#chatgpt-desktop--codex)
- [Gemini CLI](#gemini-cli)
- [Health check](#health-check)
- [What a scheduled run does](#what-a-scheduled-run-does)

## OS schedule (recommended)

```bash
node $S/setup.mjs schedule --at 09:00                     # daily
node $S/setup.mjs schedule --at 08:00,20:00 --health-at 18:30
node $S/setup.mjs schedule --at 09:00 --dry-run           # show what would be installed
node $S/setup.mjs unschedule                              # remove it
```

| OS | What gets installed | Logs |
|---|---|---|
| macOS | `~/Library/LaunchAgents/com.videobriefs.run.plist` (+ `.health.plist`), loaded with `launchctl` | `~/Video Briefs/logs/launchd-*.log` |
| Windows | Task Scheduler tasks `VideoBriefs run` (+ `VideoBriefs health`) | `~/Video Briefs/logs/run-*.jsonl` |
| Linux | crontab lines tagged `# com.videobriefs` | `~/Video Briefs/logs/cron-*.log` |

Times are the computer's **local time**; check that your system time zone matches the one you told the agent. The schedule records absolute paths to `node`, `yt-dlp`, `ffmpeg`, `python` and your agent CLI at install time, so background jobs find them even with a minimal `PATH`. If you move or reinstall those tools, run `install` and `schedule` again.

Each run calls your agent CLI only to **write** briefs, and only when there is something new to brief. Scanning, evidence gathering, validation, PDF export and delivery are plain scripts.

## Claude Code

Install with `install claude`, sign in to `claude` once in a terminal, then use the OS schedule. Each brief is written with:

```
claude -p --permission-mode acceptEdits --allowedTools Read,Write,Edit,Glob --disallowedTools Bash,WebFetch,WebSearch
```

with the prompt on stdin. The writer can read the evidence and write `guide.json`, and nothing else.

## Claude Cowork

Cowork can run the skill from a **local folder** on the Claude Desktop app:

1. `install cowork`, then upload the three zips from `~/Video Briefs/cowork-upload/` as skills in Claude.
2. Create a Cowork task with the `~/Video Briefs` folder attached and do a manual run: *"Use summarize-video to do a scheduled run."*
3. If that works, make it a scheduled task with the same prompt.

**Check this first:** Cowork runs commands in a sandbox whose network access follows your account's or organization's allowed-domains setting. The pipeline needs `youtube.com`, `*.googlevideo.com` and `*.ytimg.com`, plus `slack.com` / `files.slack.com` or `api.telegram.org` for delivery, and yt-dlp/FFmpeg installed inside the sandbox. If those aren't available, use the OS schedule with Claude Code instead.

## ChatGPT desktop / Codex

Install with `install codex`. Two options:

- **In the app:** open `~/Video Briefs` as a local project and, if your Codex app offers recurring or scheduled tasks, schedule the prompt *"Use summarize-video to do a scheduled run."* The app has to be running.
- **OS schedule:** `setup.mjs schedule …`. Briefs are written with `codex exec --sandbox workspace-write -` (prompt on stdin).

## Gemini CLI

Install with `install gemini`, then use the OS schedule. Briefs are written with `gemini --approval-mode auto_edit` (prompt on stdin).

> The Codex and Gemini command lines live in `scripts/author.mjs` (`RUNNERS`). CLIs change their flags; if yours differs, set `"runnerCommand"` in `~/Video Briefs/config.json`, e.g.
> `["gemini", "--approval-mode", "auto_edit", "--include-directories", "{SKILL_DIR}"]`.
> Placeholders: `{WORKDIR}`, `{SKILL_DIR}`, `{GUIDE}`, `{EVIDENCE}`, and `{PROMPT}` (if present, the prompt is passed as an argument instead of stdin).

## Health check

`--health-at HH:MM` adds a second daily job that looks for:

- no successful check of all creators within 1.5× the schedule interval (the run job stopped running),
- a missed upload window,
- a broken channel (renamed, removed, blocked),
- deliveries held as unconfirmed, or items that keep failing.

It alerts **once per incident** through Slack or Telegram. A resolved incident that comes back alerts again. Like everything else, it **cannot run while its own computer is off**, so it can't tell you that the computer itself is off.

## What a scheduled run does

1. Takes a run lock (two runs never overlap).
2. Scans each creator's Videos tab (latest 50). New channels get a baseline; unseen entries *below* a known one are treated as back-fill, not new.
3. For up to **three** due items, oldest first: re-checks metadata (Short? live? members-only?), gathers evidence locally, has the agent write `guide.json`, validates it, exports the PDF, delivers.
4. Members-only uploads it can't access → one text notice instead.
5. Writes the digest, records the last scan / last full check / last confirmed delivery, and triggers a health alert for new problems.

Everything else waits for the next run.
