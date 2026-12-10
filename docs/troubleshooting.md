# Troubleshooting

Start with these two. They are safe to run any time and change nothing:

```bash
npx -y github:thepiyushway/video-briefs doctor     # every tool, the workspace, and a real test PDF
npx -y github:thepiyushway/video-briefs status     # last scan, last full check, last delivery, problems
```

`doctor` prints a fix next to each failed check; `doctor --fix` runs the safe ones for you
(brew, winget, pipx; never `sudo`). If you'd rather not type commands, ask your agent:
*"Use summarize-video to check what's wrong."*

`S` below is your installed scripts folder (listed in `~/Video Briefs/README.md`). Logs are in
`~/Video Briefs/logs/`, and each video's working files (evidence, writer prompt and log) are in
`~/Video Briefs/work/<videoId>/`.

## Installing

| Symptom | Fix |
|---|---|
| `npx: command not found` / `node: command not found` | Install Node.js 22+ from <https://nodejs.org>, then **open a new terminal**. |
| `npm error … git` / `spawn git ENOENT` | The `github:` form needs Git. Use `npx -y https://github.com/thepiyushway/video-briefs/archive/refs/heads/main.tar.gz` instead, or install Git (macOS `xcode-select --install`, Windows `winget install -e --id Git.Git`). |
| "No terminal to ask in, so nothing was installed" | You (or your agent) ran the installer without a terminal. Add `--agent claude` (or `codex`, `gemini`, `cowork`), and `--yes` to also install missing tools. |
| `EACCES` / permission denied from npm | Don't use `sudo`. Run `npm config set prefix ~/.npm-global`, or use the [clone method](getting-started.md#from-a-clone). |
| `Python 3.11+ ✗` on macOS | macOS's built-in `python3` is 3.9. `brew install python@3.12`, open a new terminal, check `python3 --version`. |
| `yt-dlp ✗` or `yt-dlp is recent ✗` | `brew install yt-dlp` / `winget install -e --id yt-dlp.yt-dlp` / `pipx install yt-dlp` (use `upgrade` to update). YouTube changes often; keep it fresh. |
| `No Edge, Chrome, or Chromium found` | Install one, or set `VB_BROWSER` to its full path. |
| `watch skill (sibling) ✗` | Only `summarize-video` was installed. Install all three skills (`--skill '*'` with the skills CLI). |
| The skill doesn't show up in my agent | Restart the agent. Check the folder exists, e.g. `~/.claude/skills/summarize-video/SKILL.md`. Plugin users: `claude plugin list`. |
| The skill shows up twice | It was installed two ways (e.g. plugin and npx). `doctor` names the duplicates; remove one with `uninstall` or `claude plugin uninstall video-briefs@thepiyushway`. |
| `Private workspace ✗` | Run `npx -y github:thepiyushway/video-briefs init`, or just use the skill once; it sets this up. |

## Channels and videos

| Symptom | Fix |
|---|---|
| `✗ @handle: …` when adding | Check the handle on youtube.com (handles are case-insensitive but exact, e.g. `@anthropic-ai`). Or use the channel link or `UC…` ID. |
| `Could not check <creator>` | The channel was renamed, removed, or YouTube blocked the request. `node "$S/creator-watch.mjs" scan` shows the error. Other creators keep working. |
| `HTTP Error 403` / `Sign in to confirm you're not a bot` | Update yt-dlp and retry. The video is kept and retried; it is not treated as members-only. |
| A video I expected was skipped | Look up its ID in `~/Video Briefs/state/watch-state.json`: `kind`, `status` and `reason` say whether it was a Short, filtered out, waiting, or already there when you set up. |
| Old videos are being briefed | The baseline was skipped at setup. New creators get one automatically on their first scan; delivered videos are never sent again. |
| "Missed upload window" | The computer was off or asleep through a run. Nothing is lost unless the creator posted more than 50 videos in the gap. |

## Briefs

| Symptom | Fix |
|---|---|
| `Brief could not be written: the agent did not write guide.json` | The agent CLI isn't installed, isn't signed in, or the scheduler can't find it. Run `claude` (or `codex`/`gemini`) once in a terminal, then run `schedule` again so it records the path. See `work/<id>/author-log-*.txt`. |
| `does not match any inspected caption cue or frame` | The writer cited a time it didn't see. It gets another round with this feedback automatically. |
| `… words (max 400)` or `PDF is 3 pages (max 2)` | The brief was too long. The writer gets a shortening round automatically. |
| "No frames were inspected between X and Y" in a brief | Part of a long video had no inspected frames. The brief says so rather than guessing. |
| No captions in the brief | The video has none. Set up a transcription fallback in the `watch` skill (`python3 ~/.claude/skills/watch/scripts/setup.py`), or accept a frames-only brief. |
| Brief in the wrong language | `node "$S/creator-watch.mjs" set --language "English"` (or per creator: `add <creator> --language …`). |

## Delivery

| Symptom | Fix |
|---|---|
| Slack `not_in_channel` / `channel_not_found` | `/invite @Video Briefs` in the channel, and use the channel **ID**, not its name. |
| Slack `missing_scope` | Add `chat:write`, `files:write` and `im:write`, reinstall the app, update the token. Or recreate it with the [one-click link](delivery.md#slack). |
| Slack `invalid_auth` | The token was revoked or mistyped. Replace `SLACK_BOT_TOKEN` in `secrets.env`. |
| Telegram pairing times out | Send `/start CODE` to your bot in a **private** chat within 5 minutes, then rerun `telegram-pair`. |
| `Held (delivery unconfirmed)` | Check whether it arrived, then `creator-watch.mjs confirm <id> --received` or `--resend`. |

## Scheduling

| Symptom | Fix |
|---|---|
| Nothing happens at the scheduled time (macOS) | `launchctl print gui/$(id -u)/com.videobriefs.run` and `~/Video Briefs/logs/launchd-run.log`. Run `schedule` again. |
| Nothing happens (Windows) | `Get-ScheduledTask -TaskName "VideoBriefs run"` should say `Ready`. Check `~/Video Briefs/logs/`. Run `schedule` again. |
| Runs at the wrong hour | Schedules use the computer's local time. Fix the system time zone or change `--at`. |
| Scheduled runs broke after a plugin or npm update | Run `npx -y github:thepiyushway/video-briefs init` (or use the skill once) to refresh `~/Video Briefs/engine`, then `schedule` again. |
| Cowork can't reach YouTube | Allow the domains in [scheduling.md](scheduling.md#claude-desktop-app-cowork), or schedule with Claude Code. |

Still stuck? [Open an issue](https://github.com/thepiyushway/video-briefs/issues) with the output of
`doctor` and the relevant log lines. **Remove tokens and private channel IDs first.**
