# Delivery: local folder, Slack, Telegram

Every run saves briefs to your **Video Briefs** folder. Slack and Telegram are optional, can be used
together, and only ever go to a channel, DM or bot that you set up yourself.

- [Local folder](#local-folder)
- [Slack](#slack)
- [Telegram](#telegram)
- [Saving a token safely](#saving-a-token-safely)
- [What gets sent](#what-gets-sent)
- [When a send is uncertain](#when-a-send-is-uncertain)

`S` below is your installed scripts folder (listed in `~/Video Briefs/README.md`). Your agent runs
these commands for you during setup; they are here so you can see what happens.

## Local folder

Always on:

```
~/Video Briefs/briefs/<date> <creator> - <title>.pdf    the brief
~/Video Briefs/briefs/<date> <creator> - <title>.md     the same brief as Markdown (for notes apps)
~/Video Briefs/digests/<date>-<time>.md                 one digest per run that had something to say
~/Video Briefs/digests/latest.md                        a copy of the most recent digest
```

A digest entry has the creator, title, what you'll learn, the takeaways with timestamp links, the
video link and the PDF. A run with nothing new and nothing wrong writes nothing.

## Slack

Briefs arrive as **one message**: the takeaways with clickable times, and the PDF attached. You can
post to a **channel** or to **your own DMs**.

![Slack setup in six steps](images/slack-setup.png)

### 1. Create the app (one click)

**[Create the Video Briefs Slack app](https://api.slack.com/apps?new_app=1&manifest_json=%7B%22display_information%22%3A%7B%22name%22%3A%22Video%20Briefs%22%2C%22description%22%3A%22Private%20learning%20briefs%20from%20YouTube%20videos%20you%20follow%22%2C%22background_color%22%3A%22%231d5c57%22%7D%2C%22features%22%3A%7B%22bot_user%22%3A%7B%22display_name%22%3A%22Video%20Briefs%22%2C%22always_online%22%3Afalse%7D%7D%2C%22oauth_config%22%3A%7B%22scopes%22%3A%7B%22bot%22%3A%5B%22chat%3Awrite%22%2C%22files%3Awrite%22%2C%22im%3Awrite%22%5D%7D%7D%2C%22settings%22%3A%7B%22org_deploy_enabled%22%3Afalse%2C%22socket_mode_enabled%22%3Afalse%2C%22token_rotation_enabled%22%3Afalse%7D%7D)**

The link opens Slack's **Create an app** screen with everything filled in. Pick your workspace,
click **Next** until you see **Create**, then click it. The app asks for three permissions only:

| Permission | Why |
|---|---|
| `chat:write` | post the brief |
| `files:write` | attach the PDF |
| `im:write` | send to your DMs (unused if you pick a channel) |

<details>
<summary>The link shows an error, or your workspace doesn't allow prefilled apps</summary>

Open <https://api.slack.com/apps> → **Create New App** → **From a manifest** → pick your workspace →
**JSON** tab → paste this → **Next** → **Create**:

```json
{"display_information":{"name":"Video Briefs"},"features":{"bot_user":{"display_name":"Video Briefs","always_online":false}},"oauth_config":{"scopes":{"bot":["chat:write","files:write","im:write"]}},"settings":{"org_deploy_enabled":false,"socket_mode_enabled":false,"token_rotation_enabled":false}}
```

Some company workspaces need an admin to approve new apps. If so, Slack tells you after you click
**Install**; ask your admin or use a personal workspace.
</details>

### 2. Install it and copy the token

In the app's left menu: **Install App** (or **OAuth & Permissions**) → **Install to Workspace** →
**Allow**. On the same page, copy the **Bot User OAuth Token**; it starts with `xoxb-`. Save it as
`SLACK_BOT_TOKEN` (see [Saving a token safely](#saving-a-token-safely)).

### 3. Choose where it posts

- **A channel:** open the channel in Slack and type `/invite @Video Briefs`. Then click the
  channel's name at the top; the **Channel ID** (starts with `C`) is at the bottom of **About**.
- **Your DMs:** click your profile picture → **Profile** → **⋮** → **Copy member ID** (starts with `U`).

Everyone in a channel can read what's posted there. Use a private channel or your DMs to keep
briefs to yourself.

### 4. Connect and test

```bash
node "$S/setup.mjs" slack --channel C0XXXXXXXXX     # or U0XXXXXXXXX for your DMs
node "$S/setup.mjs" demo-send
```

`slack` checks the token and prints the workspace and bot names. `demo-send` posts the bundled
sample brief, in the same format as a real one. If it arrives, Slack is done.

### 5. Get notified (optional)

Many people mute channels or only get notified when someone tags them. To have every brief tag you,
add your member ID (your profile picture → **Profile** → **⋮** → **Copy member ID**, starts with `U`):

```bash
node "$S/setup.mjs" slack --mention U0XXXXXXXXX     # --mention off to stop
```

Each brief then starts with `@you`, then the creator and the video title, so Slack notifies you
and the message shows what the video is before you open the PDF. Health alerts tag you too. This
is not needed when briefs go to your DMs, which notify you anyway.

## Telegram

Regular briefs arrive as the PDF with the five takeaways as its caption, in your private chat with
your own bot.

![Telegram setup in four steps](images/telegram-setup.png)

1. In Telegram, open [@BotFather](https://t.me/BotFather) → **Start** → send `/newbot` → send a
   display name → send a username ending in `bot` (for example `maya_briefs_bot`). BotFather replies
   with a token like `123456789:AA…`.
2. Save it as `TELEGRAM_BOT_TOKEN` (see [Saving a token safely](#saving-a-token-safely)).
3. Pair your chat:

   ```bash
   node "$S/setup.mjs" telegram-pair
   # Open your bot in Telegram and send:  /start 9F3A1C2E
   ```

   Open your new bot (BotFather's reply links to it) → **Start** → send exactly the `/start` line it
   printed, within 5 minutes. Only a private chat that sends that one-time code is accepted; group
   chats are ignored.
4. `node "$S/setup.mjs" demo-send`

## Saving a token safely

Tokens go in one private file, `~/Video Briefs/secrets.env`, which only your user account can read.
**Never paste a token into a chat with an AI, a GitHub issue, or a screenshot.**

Open the file:

| Computer | Command |
|---|---|
| macOS | `open -e ~/"Video Briefs"/secrets.env` |
| Windows | `notepad "$HOME\Video Briefs\secrets.env"` |
| Linux | `xdg-open ~/"Video Briefs"/secrets.env` |

Add the line, save, close:

```
SLACK_BOT_TOKEN=xoxb-your-token
TELEGRAM_BOT_TOKEN=123456789:AA-your-token
```

Or, with the token copied to your clipboard and no editor at all:

```bash
pbpaste | node "$S/setup.mjs" slack --channel C0XXXXXXXXX --token-stdin          # macOS
Get-Clipboard | node "$S/setup.mjs" slack --channel C0XXXXXXXXX --token-stdin    # Windows PowerShell
```

(`telegram-pair --token-stdin` works the same way.)

## What gets sent

| Event | Local folder | Slack / Telegram |
|---|---|---|
| New regular upload | brief (PDF + Markdown) and digest entry | takeaways + PDF together |
| Members-only upload you can't access | digest entry | one text notice with the link; no summary, no PDF |
| YouTube Short | nothing | nothing (never queued) |
| Live / upcoming / still processing | nothing yet | nothing yet; briefed once the recording is ready |
| Broken channel, missed run, held send | "Needs attention" section | one alert per problem (health check) |
| Nothing new, nothing wrong | nothing | nothing |

The members-only notice reads:

> &lt;Creator&gt; uploaded &lt;title&gt; for channel members. I don't have access, so I couldn't watch or summarize it.

## When a send is uncertain

If the connection drops while a message is being posted, there's no way to know whether it
arrived. Video Briefs **holds** that item instead of sending it twice:

```bash
node "$S/creator-watch.mjs" status
# ? Held (delivery unconfirmed): Creator — Title [VIDEOID] → run: confirm VIDEOID --received | --resend

node "$S/creator-watch.mjs" confirm VIDEOID --received   # it arrived
node "$S/creator-watch.mjs" confirm VIDEOID --resend     # it didn't; send on the next run
```

Failures that clearly happened before anything was posted (wrong token, upload refused) are retried
automatically on later runs, reusing the finished PDF.
