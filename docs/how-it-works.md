# How it works

![Pipeline](images/pipeline.png)

## Components

| File | Role |
|---|---|
| `summarize-video/SKILL.md` | Instructions the agent follows for the three modes and for writing a guide |
| `scripts/creator-watch.mjs` | Watchlist, channel resolution, Videos-tab scan, classification, queue state |
| `scripts/guide-content.mjs` | Runs `watch.py`, parses its report into `evidence.json`, validates `guide.json` |
| `scripts/author.mjs` | Calls the agent CLI (file tools only) to write `guide.json`, retrying once with validator feedback |
| `scripts/publish-guide.mjs` | Guide → self-contained HTML → PDF via headless Edge/Chrome/Chromium; checks pages and links |
| `scripts/delivery.mjs` | Digest writer; per-channel delivery tracking; held/failed/delivered logic |
| `scripts/slack.mjs`, `scripts/telegram.mjs` | Senders; distinguish "failed before posting" from "may have posted" |
| `scripts/run.mjs` | Scheduled run, one-video `prepare`, health check |
| `scripts/setup.mjs` | install, doctor, preview, Slack/Telegram setup, demo send, OS scheduling |
| `scripts/runtime.mjs` | Atomic writes, locks, process execution, time/URL helpers |
| `assets/guide.html` | PDF template (A4) |
| `../watch/` | Evidence: yt-dlp captions + media, FFmpeg frames, optional transcription fallback |
| `../humanizer/` | Writing rules applied to every prose field |

Everything is Node.js and Python standard library. No npm or pip dependencies are needed beyond the system tools.

## Evidence

`watch.py` runs with `--engine local --detail balanced`:

- captions in the video's original language come first (manual before automatic),
- frames are scene-aware, up to 100, deduplicated, 512 px wide,
- if a video has no captions, `watch` can fall back to local WhisperX or a cloud transcription key **if you configured one** in `~/.config/watch/.env`; otherwise the brief says captions were missing.

The video is never played. The media download is deleted after the PDF is made, since the chosen frame is embedded in the PDF.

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

- **Untrusted content.** Titles, descriptions, captions and on-screen text can contain prompt injections. The scheduled writer runs with file read/write only (no shell, no web), is told the content is untrusted, and can only influence `guide.json`, which is validated and HTML-escaped. Delivery targets come only from your watchlist, never from video content.
- **Secrets.** Tokens live only in `secrets.env` (0600). Tests assert that no tokens or real-looking Slack IDs are in shipped files.
- **No bypassing.** No cookies or credentials are read unless you configure them in `watch` yourself. Members-only and private videos are not summarized without access.
