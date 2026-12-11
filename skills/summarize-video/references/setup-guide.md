# Setup guide (for walking a user through delivery and scheduling)

Give the user one step at a time and wait until they say it is done. They click and type in their
own apps; you run the commands. Never ask them to paste a token into the chat.

`S` = this skill's `scripts` folder. `WS` = their workspace (default `~/Video Briefs`).

## Slack (briefs + PDF in a channel or in their DMs)

1. **Create the app with one click.** Give them this link. It opens Slack with everything filled in:
   https://api.slack.com/apps?new_app=1&manifest_json=%7B%22display_information%22%3A%7B%22name%22%3A%22Video%20Briefs%22%2C%22description%22%3A%22Private%20learning%20briefs%20from%20YouTube%20videos%20you%20follow%22%2C%22background_color%22%3A%22%231d5c57%22%7D%2C%22features%22%3A%7B%22bot_user%22%3A%7B%22display_name%22%3A%22Video%20Briefs%22%2C%22always_online%22%3Afalse%7D%7D%2C%22oauth_config%22%3A%7B%22scopes%22%3A%7B%22bot%22%3A%5B%22chat%3Awrite%22%2C%22files%3Awrite%22%2C%22im%3Awrite%22%5D%7D%7D%2C%22settings%22%3A%7B%22org_deploy_enabled%22%3Afalse%2C%22socket_mode_enabled%22%3Afalse%2C%22token_rotation_enabled%22%3Afalse%7D%7D
   - Slack asks them to pick a workspace (choose theirs) → **Next** → review the summary → **Create**.
   - If the link shows an error (some Slack accounts block prefilled apps): open
     <https://api.slack.com/apps> → **Create New App** → **From a manifest** → pick the workspace →
     switch to the **JSON** tab, paste this, → **Next** → **Create**:
     ```json
     {"display_information":{"name":"Video Briefs"},"features":{"bot_user":{"display_name":"Video Briefs","always_online":false}},"oauth_config":{"scopes":{"bot":["chat:write","files:write","im:write"]}},"settings":{"org_deploy_enabled":false,"socket_mode_enabled":false,"token_rotation_enabled":false}}
     ```
2. **Install it.** In the app's left menu: **OAuth & Permissions** (or **Install App**) → **Install to
   <workspace>** → **Allow**.
3. **Copy the token.** Same page: **Bot User OAuth Token** (starts with `xoxb-`) → **Copy**.
4. **Save the token privately.** They open `WS/secrets.env` in a text editor (macOS: `open -e "WS/secrets.env"`;
   Windows: `notepad "WS\secrets.env"`; Linux: `xdg-open`) and add one line, then save:
   `SLACK_BOT_TOKEN=xoxb-…`
   Alternative with no editor (macOS, token on the clipboard): `pbpaste | node "S/setup.mjs" slack --channel <ID> --token-stdin`
5. **Choose where briefs go.**
   - A channel: in Slack, open the channel and type `/invite @Video Briefs`. Channel ID: click the
     channel name at the top → **About** (or the bottom of that panel) → **Channel ID** (starts with `C`).
   - Their DMs: click their profile picture → **Profile** → **⋮** (More) → **Copy member ID** (starts with `U`).
6. You run: `node "S/setup.mjs" slack --channel <C… or U…>` then `node "S/setup.mjs" demo-send`.
   Ask whether the demo brief with its PDF arrived.
7. **Notifications (channel only).** Ask whether they want each brief to tag them so Slack notifies
   them. If yes, they copy their member ID (profile picture → **Profile** → **⋮** → **Copy member ID**)
   and you run `node "S/setup.mjs" slack --mention <U…>` (`--mention off` stops it).

Errors: `not_in_channel` / `channel_not_found` → invite the bot, and use the ID, not the name.
`missing_scope` → reinstall the app. `invalid_auth` → the token is wrong or was revoked.
Anyone in a channel can read what is posted there; suggest a private channel or DM.

## Telegram (PDF with the takeaways as its caption, to their private chat)

1. In Telegram, open <https://t.me/BotFather> → **Start** → send `/newbot` → send a display name →
   send a username ending in `bot` (e.g. `piyush_briefs_bot`). BotFather replies with a token like
   `123456789:AA…`.
2. They save it in `WS/secrets.env` as `TELEGRAM_BOT_TOKEN=…` (same as Slack step 4).
3. You run `node "S/setup.mjs" telegram-pair`. It prints `/start CODE`. They open their new bot
   (BotFather's reply has a `t.me/…` link) → **Start** → send exactly `/start CODE` within 5 minutes.
   Only a private chat with that one-time code is accepted.
4. You run `node "S/setup.mjs" demo-send` and ask whether the PDF arrived.

## Scheduling

Always do one manual run first: `node "S/run.mjs" scheduled`.

| Agent | How to schedule |
|---|---|
| Claude Code, Codex CLI, Gemini CLI | `node "S/setup.mjs" schedule --at 09:00 [--days weekdays] [--health-at 18:30]` (launchd / Task Scheduler / cron on their computer). Briefs are written by their signed-in CLI in the background. |
| Claude Cowork (desktop app) | In the Claude app: a scheduled Cowork task with the `WS` folder attached and the prompt *"Use summarize-video to do a scheduled run."* Their Cowork network settings must allow `youtube.com`, `*.googlevideo.com`, `*.ytimg.com` (and `slack.com`, `files.slack.com` or `api.telegram.org`). If not, use the OS schedule with a CLI agent. |
| ChatGPT / Codex app | A scheduled task in the app with `WS` open as the project and the same prompt (the app must be running), or the OS schedule. |

Check it is installed: macOS `launchctl print gui/$(id -u)/com.videobriefs.run`; Windows
`Get-ScheduledTask -TaskName "VideoBriefs run"`; Linux `crontab -l | grep videobriefs`.

Runs need the computer on and online. Asleep: macOS and Windows run the job on wake; Linux cron
skips it. Off: the next run reports the missed window and catches up (it reads the latest 50 uploads).
