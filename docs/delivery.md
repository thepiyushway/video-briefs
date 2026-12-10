# Private delivery

Every run writes a **local digest**. Slack and Telegram are optional and can be used together. All three only ever go to destinations you set up yourself.

- [Local digest](#local-digest)
- [Slack](#slack)
- [Telegram](#telegram)
- [What gets sent](#what-gets-sent)
- [When a send is uncertain](#when-a-send-is-uncertain)

## Local digest

Always on. After a run that briefed something, sent a notice, or hit a problem:

```
~/Video Briefs/digests/2026-12-11-0900.md   one digest per run
~/Video Briefs/digests/latest.md            copy of the most recent
~/Video Briefs/briefs/<date> <creator> - <title>.pdf
```

Each entry has the creator, video title, what you'll learn, the five takeaways (with timestamp links), the source link, and a link to the PDF. A run with nothing new and nothing wrong writes **nothing** — no empty notifications.

## Slack

Briefs arrive as **one message**: the takeaways (with clickable times) plus the PDF attached. Members-only notices arrive as plain text. You can post to a **channel** or to **your own DMs**.

### 1. Create the Slack app

1. Go to <https://api.slack.com/apps> → **Create New App** → **From a manifest** → pick your workspace.
2. Paste this manifest (YAML) and create the app:

   ```yaml
   display_information:
     name: Video Briefs
   features:
     bot_user:
       display_name: Video Briefs
       always_online: false
   oauth_config:
     scopes:
       bot:
         - chat:write     # post the brief
         - files:write    # attach the PDF
         - im:write       # only needed for DMs
   settings:
     org_deploy_enabled: false
     socket_mode_enabled: false
     token_rotation_enabled: false
   ```

3. **Install to Workspace**, approve, and copy the **Bot User OAuth Token** (starts with `xoxb-`).

### 2. Save the token privately

Open `~/Video Briefs/secrets.env` in a text editor and add:

```
SLACK_BOT_TOKEN=xoxb-your-token
```

Or pipe it in without it appearing in your shell history:

```bash
pbpaste | node $S/setup.mjs slack --channel C0XXXXXXXXX --token-stdin    # macOS, token on clipboard
```

Never paste the token into a chat with an agent, a GitHub issue, or a screenshot.

### 3. Choose where it posts

- **A channel:** in Slack, open the channel and type `/invite @Video Briefs`. The channel ID is the last part of the channel's link (`https://<workspace>.slack.com/archives/C0XXXXXXXXX`) or under *channel name → About*.
- **Your DMs:** use your member ID (`U…`) from *your profile → ⋮ → Copy member ID*.

```bash
node $S/setup.mjs slack --channel C0XXXXXXXXX     # or U0XXXXXXXXX for a DM
node $S/setup.mjs demo-send
```

The demo posts the bundled sample brief. If it arrives, Slack delivery works.

> **Privacy:** everyone in a channel can read what's posted there. Use a private channel or a DM if briefs should stay yours.

## Telegram

1. In Telegram, talk to **@BotFather**, send `/newbot`, pick a name, and copy the token.
2. Save it in `~/Video Briefs/secrets.env` as `TELEGRAM_BOT_TOKEN=…` (or use `--token-stdin` as above).
3. Pair your private chat:

   ```bash
   node $S/setup.mjs telegram-pair
   # Open your bot in Telegram (private chat) and send:  /start 9F3A1C2E
   ```

   Only a message with that one-time code, from a **private** chat, is accepted. Group chats are ignored.
4. `node $S/setup.mjs demo-send`

Regular videos arrive as the PDF with the takeaways as its caption. Members-only notices arrive as text.

## What gets sent

| Event | Local digest | Slack / Telegram |
|---|---|---|
| New regular upload | entry + PDF link | takeaways + PDF together |
| Members-only upload you can't access | the notice | text notice + link, **no summary, no PDF** (sent once) |
| Short | — | — (never queued) |
| Live / upcoming / processing | — | — (waits for the recording) |
| Broken channel, missed run, held send | "Needs attention" section | one health alert per incident |
| Nothing new, nothing wrong | nothing | nothing |

The members-only notice reads exactly:

> &lt;Creator&gt; uploaded &lt;title&gt; for channel members. I don't have access, so I couldn't watch or summarize it.

## When a send is uncertain

If the connection drops on the request that actually posts the message, there is no way to know whether it arrived. Video Briefs **holds** that item instead of sending it again:

```bash
node $S/creator-watch.mjs status
# ? Held (delivery unconfirmed): Creator — Title [VIDEOID] → run: confirm VIDEOID --received | --resend

node $S/creator-watch.mjs confirm VIDEOID --received   # it arrived
node $S/creator-watch.mjs confirm VIDEOID --resend     # it didn't; send on the next run
```

Failures that clearly happened **before** anything was posted (bad token, upload URL refused) are retried automatically on later runs, reusing the finished PDF.
