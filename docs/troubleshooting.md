# Troubleshooting

Start with:

```bash
node $S/setup.mjs doctor            # dependencies + a real PDF render
node $S/creator-watch.mjs status    # last scan, last full check, last delivery, problems
```

`S` is your installed scripts folder, e.g. `~/.claude/skills/summarize-video/scripts`. Run logs are in `~/Video Briefs/logs/`, and each video's working files (evidence report, author prompts and logs) are in `~/Video Briefs/work/<videoId>/`.

## Install and doctor

| Symptom | Fix |
|---|---|
| `Python 3.11+ ✗` on macOS | macOS's `python3` is 3.9. `brew install python@3.12`, open a new terminal, and check `python3 --version`. |
| `yt-dlp ✗` | Install it (`brew install yt-dlp`, `winget install yt-dlp.yt-dlp`, `pipx install yt-dlp`). |
| `No Edge, Chrome, or Chromium found` | Install one, or point `VB_BROWSER` at its executable. |
| `.github` folder missing after download | Hidden folders weren't extracted. Use `git clone`, or show hidden files and extract again. |
| The skill doesn't show up in my agent | Restart the agent session. Check that the folder exists under the runner's skills directory (`~/.claude/skills/summarize-video/SKILL.md`, etc.). |

## Channels and videos

| Symptom | Fix |
|---|---|
| `✗ @handle: …` when adding | Check the handle on youtube.com. Use the channel page link or `UC…` channel ID instead. |
| `Could not check <creator>` | The channel was renamed, removed, or YouTube blocked the request. Run `creator-watch.mjs scan` by hand to see the error. Other creators keep working. |
| `HTTP Error 403` / `Sign in to confirm you're not a bot` | Update yt-dlp first (`brew upgrade yt-dlp` / `pipx upgrade yt-dlp`) and retry. The item is kept and retried; it is not treated as members-only. |
| A video I expected was skipped | Look it up by video ID in `~/Video Briefs/state/watch-state.json`: its `kind`, `status` and `reason` say whether it was a Short, filtered out, waiting, or part of the baseline at setup. |
| Old videos are being briefed | `baseline` was skipped at setup (or `scan --no-baseline` was used). New creators get a baseline automatically on their first successful scan; delivered items are never sent again. |
| "Missed upload window" | The computer was off or asleep through a run. Nothing is lost if the creator posted fewer than 50 videos in the gap. |

## Briefs

| Symptom | Fix |
|---|---|
| `Brief could not be written: the agent did not write guide.json` | The agent CLI isn't installed, isn't signed in, or isn't on the scheduler's `PATH`. Run `claude` (or `codex`/`gemini`) once in a terminal, then `setup.mjs install …` and `setup.mjs schedule …` again to record its path. See `work/<id>/author-log-*.txt`. |
| `does not match any inspected caption cue or frame` | The agent cited a time it didn't actually see. It gets one retry with this feedback automatically; if it keeps failing, see `work/<id>/author-log-*.txt`. |
| `PDF is 3 pages (max 2)` | The brief was too long. The agent gets one shortening round automatically. |
| No captions in the brief | The video has none. Configure a transcription fallback in the `watch` skill (`python3 ~/.claude/skills/watch/scripts/setup.py`), or accept a frames-only brief. |

## Delivery

| Symptom | Fix |
|---|---|
| Slack `not_in_channel` / `channel_not_found` | Invite the bot to the channel (`/invite @Video Briefs`) and use the channel **ID**, not its name. |
| Slack `missing_scope` | Add `chat:write`, `files:write` (and `im:write` for DMs), reinstall the app, and update the token. |
| Slack `invalid_auth` | The token was revoked or mistyped. Replace `SLACK_BOT_TOKEN` in `secrets.env`. |
| Telegram pairing times out | Send `/start CODE` to the bot in a **private** chat (not a group) within 5 minutes. |
| `Held (delivery unconfirmed)` | Check whether it arrived, then `creator-watch.mjs confirm <id> --received` or `--resend`. |

## Scheduling

| Symptom | Fix |
|---|---|
| Nothing happens at the scheduled time (macOS) | `launchctl print gui/$(id -u)/com.videobriefs.run` and `~/Video Briefs/logs/launchd-run.log`. Re-run `setup.mjs schedule`. |
| Runs at the wrong hour | Schedules use the computer's local time. Fix the system time zone or adjust `--at`. |
| Cowork run can't reach YouTube | Cowork's sandbox network follows your allowed-domains setting. Allow the domains listed in [scheduling.md](scheduling.md#claude-cowork), or use the OS schedule. |

Still stuck? [Open an issue](https://github.com/thepiyushway/video-briefs/issues) with the output of `doctor` and the relevant log lines. **Remove tokens and private channel IDs first.**
