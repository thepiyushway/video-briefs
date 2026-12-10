# Contributing

Issues and pull requests are welcome.

1. `git clone https://github.com/thepiyushway/video-briefs.git && cd video-briefs`
2. Install the prerequisites from [docs/getting-started.md](docs/getting-started.md).
3. `npm test` — 33 tests, standard library only (`node --test`). Tests that need a browser or FFmpeg skip themselves when those are missing.
4. Keep the scripts dependency-free (Node.js 22+ and Python standard library).
5. Never commit tokens, chat IDs, channel IDs or anything from a private workspace. A test enforces this for the skill folder.
6. If you change what a brief contains or how runs behave, update `SKILL.md` and the relevant page in `docs/` in the same PR.

Vendored skills (`watch/`, `humanizer/`) are kept identical to upstream; send fixes for those upstream.
