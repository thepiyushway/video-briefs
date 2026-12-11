# Agent setup playbook

**For AI agents** (Claude Code, Codex, Gemini CLI, Claude desktop with computer use, or any agent
with a terminal) setting up Video Briefs for a person. People can follow it too; the friendlier
version is [getting-started.md](getting-started.md).

Work top to bottom. After each step, run its **Check** and continue only when it passes. If a step
fails twice, stop and tell the person what failed, with the exact error.

**Ground rules**

- Ask before installing system software. Say exactly what you will run.
- Never run `sudo` yourself; give the person the command.
- Never ask for a Slack or Telegram token in the chat. The person pastes it into a private file.
- Steps marked **[person]** happen in the person's own browser or apps. If you can control the
  screen (computer use), you may do them with the person watching, but they must approve the
  workspace or account choice and any "Allow" screen.
- Everything runs on the person's computer. Nothing is sent anywhere except the delivery
  destination they choose.

---

## 0. Find out where you are

```bash
node -v ; uname -s 2>/dev/null || ver
```

Note the OS (Darwin = macOS, Linux, or Windows) and which agent you are (Claude Code, Codex,
Gemini CLI, or Claude desktop/Cowork). Below, `<agent>` is one of `claude`, `codex`, `gemini`, `cowork`.

**Check:** you know the OS and the agent.

## 1. Node.js 22 or newer

If `node -v` printed `v22` or higher, skip this step.

| OS | Command |
|---|---|
| macOS | `brew install node` (no `brew`? First install Homebrew: `/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"`, then follow the two `eval` lines it prints) |
| Windows | `winget install -e --id OpenJS.NodeJS.LTS`, then open a **new** terminal |
| Linux | `curl -fsSL https://deb.nodesource.com/setup_22.x \| sudo -E bash - && sudo apt install -y nodejs` (person runs it; it needs sudo) |

**Check:** `node -v` prints `v22.x` or newer.

## 2. Install Video Briefs

One command for every agent. It checks the other tools (Python, yt-dlp, FFmpeg, a Chromium
browser) and installs what it safely can with brew/winget/pipx, copies the three skills into the
agent's skills folder, creates the private workspace `~/Video Briefs`, and renders a sample PDF.

```bash
npx -y video-briefs --agent <agent>
```

- Several agents: `--agent claude,codex`.
- If it prints **Still missing** with install commands, show them to the person. With their OK,
  run the same command again with `--yes` added, which runs the brew/winget/pipx installs for them.
  Without `--agent` and without a terminal the installer changes nothing and exits; that is expected.
- If npm can't reach the registry, the same installer runs straight from GitHub:
  `npx -y github:thepiyushway/video-briefs --agent <agent>` (needs Git, `git --version`), or with no Git
  `npx -y https://github.com/thepiyushway/video-briefs/archive/refs/heads/main.tar.gz --agent <agent>`.

<details><summary>Other ways to install (use only if the person asks)</summary>

| Way | Commands | Then |
|---|---|---|
| Claude Code plugin | `claude plugin marketplace add thepiyushway/video-briefs` then `claude plugin install video-briefs@thepiyushway` (in the app: `/plugin marketplace add thepiyushway/video-briefs`, `/plugin install video-briefs@thepiyushway`) | restart Claude Code; on first use the skill runs `setup.mjs init` |
| Skills CLI (40+ agents) | `npx skills add thepiyushway/video-briefs --skill '*' -g -a <claude-code\|codex\|gemini-cli\|cursor\|github-copilot> -y` | run `setup.mjs init` from the installed `summarize-video/scripts` folder |
| From a clone | `git clone https://github.com/thepiyushway/video-briefs.git && cd video-briefs && node skills/summarize-video/scripts/setup.mjs install <agent>` | |
| Claude desktop / claude.ai upload | download `summarize-video.zip`, `watch.zip`, `humanizer.zip` from the [latest release](https://github.com/thepiyushway/video-briefs/releases/latest); **[person]** Claude → **Customize → Skills → + → Create skill → Upload a skill**, once per zip. Code execution must be on (**Settings → Capabilities**). | the tools in step 3 must exist where Claude runs code |

Install **all three** skills; `summarize-video` needs `watch` and `humanizer` beside it. Use one
install method per agent, or the agent may list the skill twice.
</details>

**Check:** the installer ends with `5. Done. Next steps`, and the skills folder exists:
`~/.claude/skills/summarize-video/SKILL.md` (Claude Code), `~/.codex/skills/…` (Codex),
`~/.gemini/skills/…` (Gemini CLI), or `~/Video Briefs/cowork-upload/*.zip` (Cowork).

`S` below means the installed scripts folder, for example `~/.claude/skills/summarize-video/scripts`
(the installer prints it; it is also in `~/Video Briefs/README.md`).

## 3. Check every dependency

```bash
node "$S/setup.mjs" doctor --json
```

For each check with `"ok": false`: show the person `fix.cmd`. With their OK, run
`node "$S/setup.mjs" doctor --fix` to run the safe ones (`"auto": true`), then run doctor again.
Commands with `sudo`, and installing Homebrew, are for the person to run.

| Check | Usual fix |
|---|---|
| Python 3.11+ (macOS shows 3.9) | `brew install python@3.12`, open a new terminal |
| yt-dlp / "yt-dlp is recent" | `brew install yt-dlp` · `winget install -e --id yt-dlp.yt-dlp` · `pipx install yt-dlp` (update with `upgrade`) |
| ffmpeg / ffprobe | `brew install ffmpeg` · `winget install -e --id Gyan.FFmpeg` · `sudo apt install -y ffmpeg` |
| Edge, Chrome, or Chromium | `brew install --cask google-chrome` · Edge is built into Windows · `sudo apt install -y chromium` |
| `<agent>` CLI | install the agent CLI and run it once to sign in (needed for scheduled briefs only) |

**Check:** doctor prints `All required checks passed.` (`"ok": true`) and
`Render sample PDF: 1 page(s), 10 timestamp links`.

## 4. Make one real brief

Start the agent in the workspace (`cd ~/Video\ Briefs` then `claude` / `codex` / `gemini`; in a
desktop app, open that folder as the project) and ask:

> Use summarize-video to make a brief for this video: https://www.youtube.com/watch?v=rKV5JcALQoQ

If you are the agent and the skill is loaded, follow its Mode 1. By hand it is:

```bash
node "$S/run.mjs" prepare "https://www.youtube.com/watch?v=rKV5JcALQoQ"
# read the printed evidence file and open the frame images, write the printed guide.json path, then:
node "$S/publish-guide.mjs" render "<dir>/guide.json"
```

**Check:** `render` prints `"ok": true`, `"pages": 1` or `2`, and `timestampLinks` above 0. Show
the person the PDF (`open` on macOS, `start` on Windows, `xdg-open` on Linux).

## 5. Set up the creator watch (optional)

Ask once for: creators (handles like `@name`, channel links, or `UC…` IDs), times and days, time
zone, delivery (local digest only, Slack, or Telegram), and brief language. Then:

```bash
node "$S/creator-watch.mjs" add @creatorone @creatortwo        # show the person the ✓ names and IDs
node "$S/creator-watch.mjs" set --language "English"            # optional
```

**Check:** every creator line starts with `✓`. Fix `✗` lines with the person (wrong handle → use the channel link).

### 5a. Slack [person]

1. Open this link. It creates the app with everything filled in:
   [Create the Video Briefs Slack app](https://api.slack.com/apps?new_app=1&manifest_json=%7B%22display_information%22%3A%7B%22name%22%3A%22Video%20Briefs%22%2C%22description%22%3A%22Private%20learning%20briefs%20from%20YouTube%20videos%20you%20follow%22%2C%22background_color%22%3A%22%231d5c57%22%7D%2C%22features%22%3A%7B%22bot_user%22%3A%7B%22display_name%22%3A%22Video%20Briefs%22%2C%22always_online%22%3Afalse%7D%7D%2C%22oauth_config%22%3A%7B%22scopes%22%3A%7B%22bot%22%3A%5B%22chat%3Awrite%22%2C%22files%3Awrite%22%2C%22im%3Awrite%22%5D%7D%7D%2C%22settings%22%3A%7B%22org_deploy_enabled%22%3Afalse%2C%22socket_mode_enabled%22%3Afalse%2C%22token_rotation_enabled%22%3Afalse%7D%7D).
   On screen: a **Pick a workspace** dropdown → choose the person's workspace → **Next** → a
   summary listing the scopes `chat:write`, `files:write`, `im:write` → **Create**.
2. Left sidebar **Install App** (or **OAuth & Permissions**) → **Install to <workspace>** → **Allow**.
3. Same page: **Bot User OAuth Token** (`xoxb-…`) → **Copy**.
4. The person opens `~/Video Briefs/secrets.env` (macOS `open -e ~/Video\ Briefs/secrets.env`,
   Windows `notepad "%USERPROFILE%\Video Briefs\secrets.env"`), adds `SLACK_BOT_TOKEN=<paste>` on its
   own line, and saves.
5. Destination: a channel (in Slack: `/invite @Video Briefs` in that channel; ID from channel name →
   **About** → **Channel ID**, starts with `C`) or their DMs (profile picture → **Profile** → **⋮** →
   **Copy member ID**, starts with `U`).

```bash
node "$S/setup.mjs" slack --channel <C… or U…> [--mention <their U… member ID>]
node "$S/setup.mjs" demo-send
```

`--mention` (optional, for a channel) tags the person on every brief and health alert so Slack
notifies them; ask whether they want it. `--mention off` removes it.

**Check:** `slack` prints `"ok": true` with the team and bot names (and the `mention`, if set);
`demo-send` prints `"slack": "sent"`, and the person confirms the demo PDF arrived.

### 5b. Telegram [person]

1. Open <https://t.me/BotFather> → **Start** → send `/newbot` → a display name → a username ending in `bot`.
   BotFather replies with a token (`123456789:AA…`).
2. The person adds `TELEGRAM_BOT_TOKEN=<paste>` to `~/Video Briefs/secrets.env` and saves.
3. Run `node "$S/setup.mjs" telegram-pair`. It prints `/start CODE`. The person opens their bot (the
   `t.me/…` link in BotFather's reply) → **Start** → sends exactly `/start CODE` within 5 minutes.
4. `node "$S/setup.mjs" demo-send`

**Check:** pairing prints `"ok": true`; `demo-send` prints `"telegram": "sent"` and the PDF arrives.

### 5c. Baseline and a manual run

```bash
node "$S/creator-watch.mjs" baseline      # current uploads count as seen and are never sent
node "$S/run.mjs" scheduled               # one real run
node "$S/creator-watch.mjs" status
```

**Check:** baseline prints `✓ <creator>: baseline recorded` for each creator; `status` shows
`Last successful check of all creators` with a time and no `!` lines.

## 6. Schedule it (only after the person approves the times)

| Agent | Do |
|---|---|
| Claude Code, Codex CLI, Gemini CLI | `node "$S/setup.mjs" schedule --at 09:00 [--days weekdays] --health-at 18:30` |
| Claude Cowork | **[person]** in the Claude app: new scheduled Cowork task, attach the `~/Video Briefs` folder, prompt *"Use summarize-video to do a scheduled run."* Network settings must allow `youtube.com`, `*.googlevideo.com`, `*.ytimg.com` and the delivery domains. |
| ChatGPT / Codex app | a scheduled task in the app with `~/Video Briefs` as the project and the same prompt, or the OS schedule |

**Check:**

| OS | Command | Expect |
|---|---|---|
| macOS | `launchctl print gui/$(id -u)/com.videobriefs.run \| head -5` | a `state =` line, no "Could not find service" |
| Windows | `Get-ScheduledTask -TaskName "VideoBriefs run" \| Select TaskName,State` | `Ready` |
| Linux | `crontab -l \| grep videobriefs` | one line per time |

If `schedule` printed a `warning` about time zones, tell the person: times are the computer's local time.

## 7. Report to the person

Tell them, in plain words:

- where briefs appear (`~/Video Briefs/briefs`, `digests/latest.md`, Slack/Telegram),
- when runs happen, and that nothing runs while the computer is off (macOS/Windows catch up on wake),
- how to ask for things later: *"Use summarize-video to …"* show my status / add @creator / change the time / make a brief for <link>,
- how to stop: `node "$S/setup.mjs" unschedule`, and to remove it: `node "$S/setup.mjs" uninstall`.

## If something fails

| Symptom | Do |
|---|---|
| `npx` not found | Node.js is missing or the terminal is old: step 1, then open a new terminal |
| `npm error … git` / `spawn git ENOENT` | Git is missing: use the archive form in step 2, or install Git |
| Installer says "No terminal to ask in, so nothing was installed" | add `--agent <agent>` (step 2) |
| `EACCES` / permission errors from npx | don't use sudo; retry with `npm config set prefix ~/.npm-global` or use the clone method |
| doctor: `watch skill (sibling)` ✗ | only one skill was installed; install all three (step 2) |
| `HTTP Error 403` / `Sign in to confirm you're not a bot` | update yt-dlp (`brew upgrade yt-dlp`, `winget upgrade -e --id yt-dlp.yt-dlp`, `pipx upgrade yt-dlp`) and retry |
| `@handle` ✗ | use the channel page link or `UC…` ID |
| Slack `not_in_channel` / `channel_not_found` | `/invite @Video Briefs` in the channel; use the ID, not the name |
| Slack `invalid_auth` / `missing_scope` | token wrong or app not reinstalled; redo 5a steps 2–4 |
| Telegram pairing times out | the code must be sent in a private chat with the bot within 5 minutes; rerun `telegram-pair` |
| `Brief could not be written: the agent did not write guide.json` | the agent CLI is missing or signed out: run it once in a terminal, then rerun `setup.mjs init` and `schedule` |
| Scheduled run never happens | the check in step 6; logs in `~/Video Briefs/logs/` |

More: [troubleshooting.md](troubleshooting.md).
