# How it works

![Pipeline](images/pipeline.png)

## Components

| File | Role |
|---|---|
| `skills/summarize-video/SKILL.md` | What the agent follows: first-run setup, the three modes, other requests, how to write a brief |
| `references/setup-guide.md` | Slack, Telegram and scheduling walkthrough the agent reads when setting up delivery |
| `scripts/creator-watch.mjs` | Watchlist, channel resolution, Videos-tab scan, classification, queue state, language and per-run settings |
| `scripts/guide-content.mjs` | Runs `watch.py` with coverage pins, parses its report into `evidence.json`, validates `guide.json` |
| `scripts/author.mjs` | Runs your agent CLI in a sandbox to write `guide.json`, with another round on validator feedback |
| `scripts/publish-guide.mjs` | Guide → self-contained HTML → PDF via headless Edge/Chrome/Chromium, plus a Markdown copy; checks pages and links |
| `scripts/delivery.mjs` | Digest writer; per-channel delivery tracking; held/failed/delivered logic |
| `scripts/slack.mjs`, `scripts/telegram.mjs` | Senders that tell "failed before posting" apart from "may have posted" |
| `scripts/run.mjs` | Scheduled run, one-video `prepare`, health check |
| `scripts/setup.mjs` | install, init, doctor (`--json`, `--fix`), preview, Slack/Telegram setup, demo send, schedule, uninstall |
| `scripts/runtime.mjs` | Version, install-source detection, atomic writes, locks, process execution, time/URL helpers |
| `scripts/zip.mjs` | Standard-library ZIP writer for Claude app uploads and release zips |
| `assets/guide.html` | PDF template (A4) |
| `../watch/` | Evidence: yt-dlp captions + media, FFmpeg frames, optional transcription fallback |
| `../humanizer/` | Writing rules applied to every prose field |
| `bin/video-briefs.mjs` (repo root) | The `npx` installer and command pass-through |

Everything is Node.js and Python standard library. No npm or pip dependencies are needed beyond the system tools.

## Evidence

`watch.py` runs with `--engine local --detail balanced`:

- captions in the video's original language come first (manual before automatic),
- frames are scene-aware, up to 100, deduplicated, 512 px wide,
- about 20 **coverage pins** are spread evenly across the running time (`--timestamps`), so a video
  whose scenes cluster in one stretch still gets frames from the rest of it. Any remaining gap
  longer than 90 seconds and 20% of the video is named in the brief ("No frames were inspected
  between X and Y"),
- if a video has no captions, `watch` can fall back to local WhisperX or a cloud transcription key **if you configured one** in `~/.config/watch/.env`; otherwise the brief says captions were missing.

The video is never played. The media download is deleted after the PDF is made, since the chosen frame is embedded in the PDF.

## Writing the brief

- **One video (Mode 1):** the agent you are talking to reads `evidence.json`, opens the frames, and
  writes `guide.json` following the "Write the guide" section of `SKILL.md`. `publish-guide.mjs
  render` validates it and makes the PDF; on errors it prints them as JSON and the agent fixes them.
- **Scheduled runs:** `author.mjs` copies the evidence, the frames, and the writing rules
  (`SKILL.md`'s "Write the guide" section plus the humanizer rules, as `brief-rules.md`) into a work
  folder, and runs your agent CLI there in a sandbox (see [scheduling.md](scheduling.md#which-agent-writes-the-briefs)).
  The prompt never points outside that folder. If validation fails, the errors go back to the
  writer for another round.
- **Language:** a per-creator or watchlist-wide `language` makes every prose field come out in that
  language; quotes from the video stay as spoken.
- **Output:** the PDF, and a Markdown copy beside it with the same content and timestamp links.

## The guide and its checks

The agent writes `guide.json`. `validateGuide()` then enforces:

| Rule | Brief | Detailed |
|---|---|---|
| Takeaways | exactly 5 (fewer only with `coverage.lessonsNote`), ≤20 words each | same |
| Sections | 1–3, each with a start time | up to 14 |
| Words (all prose) | ≤400 | ≤3000 |
| Visuals | ≤2, ≤1 diagram | ≤6, ≤2 diagrams |
| Pages | ≤2 (checked on the real PDF) | no limit |
| Every timestamp | within 4 s of an inspected caption cue or frame, and not past the end | same |
| Frame visual | must be a frame from `evidence.json`; keeps its real timestamp | same |
| Diagram | 2–5 steps of ≤6 words; labeled "Added for clarity"; no source timestamp | same |

Evidence gaps (no captions, no frames, sparse sampling on long videos, partial transcripts) are added to the brief automatically. If the PDF spills past two pages, the agent gets one shortening round.

YouTube timestamps become `https://www.youtube.com/watch?v=ID&t=123s` links in the PDF. Local files show plain times.

## Queue and state

`~/Video Briefs/state/watch-state.json`, keyed by YouTube video ID:

```json
{
  "lastScanAt": "…", "lastFullSuccessAt": "…", "lastConfirmedDeliveryAt": "…",
  "channels": { "UC…": { "baselineAt": "…", "consecutiveFailures": 0, "lastError": null } },
  "videos": {
    "VIDEOID": {
      "kind": "brief | notice | short | filtered | baseline",
      "status": "baseline | skipped | waiting | pending | failed | held | delivered",
      "attempts": 0, "nextAttemptAt": null,
      "deliveries": { "digest": {"status": "confirmed"}, "slack": {"status": "confirmed | unconfirmed | failed"} },
      "pdf": "…"
    }
  }
}
```

- Every write goes to a temp file, is fsynced, and renamed into place, under an exclusive `O_EXCL` lock. Stale locks from dead processes are reclaimed.
- `failed` items retry with backoff (1 h, 2 h, 4 h … capped at 24 h). A retry after a failed send reuses the finished PDF.
- `held` items are never retried automatically; you confirm them.
- `delivered` IDs are skipped forever.

## Classification order

For each new upload, in this order:

1. **Short?** (`/shorts/` URL or YouTube says `media_type: short`) → skipped. This is checked before anything else, including members-only.
2. **Filters** (title phrases, min/max duration when known) → skipped if they don't match.
3. **Live / upcoming / post-live processing** → waiting.
4. **Members-only** (YouTube marks it `subscriber_only`, or the download error explicitly says members-only) → one notice. A generic sign-in or bot-check error is **not** treated as members-only; it fails and retries.
5. Otherwise → brief.

Right before gathering evidence, full metadata is fetched again and steps 1–4 are re-checked.

## Security model

- **Untrusted content.** Titles, descriptions, captions and on-screen text can contain prompt injections. The scheduled writer works only inside its work folder, with file tools only: no shell, no web, none of your hooks, plugins or MCP servers (Claude Code: `--restricted --strict-mcp-config`). It is told the content is untrusted and can only influence `guide.json`, which is validated and HTML-escaped. Delivery targets come only from your watchlist, never from video content.
- **Installs.** Copies made by the installer carry a `.video-briefs-install.json` marker, and `uninstall` removes only marked copies. Plugin and npx installs live in caches that change on update, so scheduled jobs run a stable copy in `~/Video Briefs/engine`.
- **Secrets.** Tokens live only in `secrets.env` (0600). A test scans the whole repository for tokens and real-looking Slack IDs.
- **No bypassing.** No cookies or credentials are read unless you configure them in `watch` yourself. Members-only and private videos are not summarized without access.
