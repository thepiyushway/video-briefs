<div align="center">

# Video Briefs

**Follow the YouTube creators you learn from. Get a private, one-to-two-page PDF brief when they post something new — or summarize any single video on demand.**

An installable [Agent Skill](https://agentskills.io) (`summarize-video`) for **Claude Code**, **Claude Cowork**, **ChatGPT / Codex**, and **Gemini CLI**.
Runs on your own computer. No hosted service. No YouTube API key.

[![Tests](https://github.com/thepiyushway/video-briefs/actions/workflows/tests.yml/badge.svg)](https://github.com/thepiyushway/video-briefs/actions/workflows/tests.yml)
![Node 22+](https://img.shields.io/badge/node-22%2B-339933)
![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-3776AB)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

[Quick start](#quick-start) · [Setup guide](docs/getting-started.md) · [Delivery](docs/delivery.md) · [Scheduling](docs/scheduling.md) · [How it works](docs/how-it-works.md) · [Troubleshooting](docs/troubleshooting.md)

</div>

---

<p align="center">
  <img src="docs/images/brief-anatomy.png" alt="Annotated example brief: creator line, what you'll learn, watch link, best segment, five linked takeaways, timestamped sections, a real frame, an original diagram, try this, coverage gaps" width="100%">
</p>

<p align="center"><sub>A real PDF exported by the skill from the bundled sample (fictional creator, placeholder video ID). <a href="docs/examples/sample-brief.pdf">Open the PDF</a> — every timestamp is a clickable link.</sub></p>

## Why

Long tutorials are worth learning from, but not always worth watching end to end. Video Briefs turns a video into the five things worth remembering, each linked to the exact second that supports it, so you can jump straight to the part you need.

What makes the briefs trustworthy:

- **Grounded in evidence.** Built from the video's timestamped captions and frames that were actually extracted and inspected — never just the title or description. Every cited time must match a real caption cue or frame, or the brief is rejected.
- **Honest about gaps.** No captions? Sparse frames? The brief says so. If a video only supports three real lessons, you get three and a note — not five with filler.
- **Short by design.** ≤400 words, ≤2 pages, five takeaways at the top right of page one. Ask for a "detailed walkthrough" when you want more.
- **Private.** Everything runs on your machine. Briefs go to a local digest, and optionally to your own Slack channel/DM or your own Telegram bot.

## Three ways to use it

<p align="center"><img src="docs/images/setup-flow.png" alt="Six setup steps and the three modes: one video, set up creator watch, scheduled run" width="100%"></p>

| Mode | Say this to your agent | What happens |
|---|---|---|
| **One video** | *Use summarize-video to make a brief for this video: `<link or local file>`* | A PDF brief (or a detailed walkthrough on request). No schedule, no watchlist changes, no messages. Shorts only when you explicitly ask. |
| **Set up creator watch** | *Use the summarize-video skill to set up my creator watch.* | Asks once for creators, cadence, time zone and destination; confirms the channels it found; sends a demo; marks existing uploads as already seen; does a manual run; schedules only after you approve. |
| **Scheduled run** | runs by itself | Checks for new uploads, prepares up to three briefs or notices, delivers privately, records what was confirmed. Asks nothing. |

## Quick start

**You need:** Node.js 22+, Python 3.11+, [yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg](https://ffmpeg.org) (with ffprobe), and Edge, Chrome or Chromium. For scheduled briefs, the agent CLI you use (`claude`, `codex` or `gemini`), signed in.

```bash
# macOS (Homebrew) — see the setup guide for Windows and Linux
brew install node python@3.12 yt-dlp ffmpeg

git clone https://github.com/thepiyushway/video-briefs.git
cd video-briefs

node .github/skills/summarize-video/scripts/setup.mjs install claude     # or: codex | gemini | cowork
node ~/.claude/skills/summarize-video/scripts/setup.mjs doctor           # use the path the installer prints
```

<p align="center"><img src="docs/images/terminal-doctor.png" alt="Terminal output of install and doctor: all required checks passed, sample PDF rendered with 10 timestamp links" width="85%"></p>

Then open the private workspace the installer created (`~/Video Briefs`) in your agent and say:

> Use the summarize-video skill to set up my creator watch.

**Full walkthrough for macOS, Windows and Linux: [docs/getting-started.md](docs/getting-started.md).**

## How a scheduled run works

<p align="center"><img src="docs/images/pipeline.png" alt="Pipeline: scan latest 50 uploads, private queue, local evidence via the watch skill, agent writes guide.json, validation, delivery; members-only notices and health check alongside" width="100%"></p>

- Reads the latest 50 entries on each creator's **Videos** tab. Never crawls the Shorts or Live tabs; confirmed Shorts are dropped before any evidence is gathered. A short running time alone does not make something a Short.
- Live streams, upcoming premieres and still-processing videos wait for a playable recording. One failed video never blocks the others; failures retry later.
- Members-only uploads you can't access get one text notice — *"<Creator> uploaded <title> for channel members. I don't have access, so I couldn't watch or summarize it."* — with the link, and no summary or PDF.
- A send that may have gone through but wasn't confirmed is **held**, never re-sent blindly.
- Missed windows (computer off) and broken channels are reported, never treated as "nothing new".

More detail, including the files and state it keeps: [docs/how-it-works.md](docs/how-it-works.md).

## Where briefs are delivered

| Destination | Setup | Notes |
|---|---|---|
| Local digest | automatic | `~/Video Briefs/digests/<date>.md` + PDFs in `briefs/`. Nothing written when there's nothing to say. |
| Slack | [5-minute app setup](docs/delivery.md#slack) | Takeaways + PDF in one message, to a channel or a DM. |
| Telegram | [BotFather + one-time pairing code](docs/delivery.md#telegram) | PDF with takeaways as its caption, to your private chat only. |

## Scheduling

| Runner | Recommended way to schedule |
|---|---|
| Claude Code | `setup.mjs schedule --at 09:00 --health-at 18:30` → launchd (macOS), Task Scheduler (Windows), or cron (Linux) |
| Claude Cowork | Desktop scheduled task with the workspace folder — needs YouTube allowed in Cowork's network settings ([details](docs/scheduling.md#claude-cowork)) |
| ChatGPT desktop / Codex | A recurring task in a local project, or the OS schedule above |
| Gemini CLI | The OS schedule above |

The pipeline runs locally: **nothing runs while your computer is off**, and browser-only chat cannot run it. Always do one manual run first. See [docs/scheduling.md](docs/scheduling.md).

## Tested

```bash
npm test
```

<p align="center"><img src="docs/images/terminal-tests.png" alt="33 passing tests" width="85%"></p>

The suite proves old uploads aren't resent, Shorts never reach the queue, a 45-second regular video is still briefed, members-only notices carry no attachment, one broken channel doesn't block the others, ambiguous sends aren't duplicated, and a brief exports to ≤2 pages with clickable timestamp links. Slack, Telegram, yt-dlp and the agent CLI are mocked; one test runs a generated local video through the real `watch.py`. Before relying on Slack or Telegram, send a demo to your own channel or bot (`setup.mjs demo-send`).

## Repository layout

```
.github/skills/
  summarize-video/      the skill: SKILL.md, scripts/, assets/ (PDF template + sample)
  watch/                companion: video → frames + timestamped captions  (MIT, Bradley Bonanno)
  humanizer/            companion: plain-writing rules for the brief       (MIT, Siqi Chen)
docs/                   setup guide, delivery, scheduling, internals, troubleshooting, images
```

The skill folders use the same `SKILL.md` format for every runner.

## Privacy and safety

- Tokens live only in `~/Video Briefs/secrets.env` (file mode 0600). Never in source, never in examples.
- Your workspace (watchlist, state, briefs, digests) is outside this repo and git-ignored. Don't commit it.
- Captions, titles and on-screen text are treated as untrusted data. The scheduled writer gets file tools only — no shell, no web — and all text is escaped in the PDF.
- Nothing bypasses access restrictions. Members-only, private and age-gated videos are not downloaded without your access.

See [SECURITY.md](SECURITY.md).

## Credits

- [watch](https://github.com/bradautomates/claude-video) by Bradley Bonanno — evidence extraction (frames, captions, transcription fallbacks).
- [humanizer](https://github.com/blader/humanizer) by Siqi Chen — the writing rules that keep briefs plain.

Both are vendored with their original MIT licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE) © Piyush Sharma
