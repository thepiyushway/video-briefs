# Contributing

Issues and pull requests are welcome.

1. `git clone https://github.com/thepiyushway/video-briefs.git && cd video-briefs`
2. Install the tools from [docs/getting-started.md](docs/getting-started.md) (Node.js 22+, Python 3.11+, yt-dlp, FFmpeg, a Chromium browser).
3. `npm test` runs every suite in `test/` with `node --test`. Tests that need a browser or FFmpeg skip themselves when those are missing. CI runs them on macOS, Windows and Linux.
4. Keep the scripts dependency-free: Node.js 22+ and Python standard library only.
5. Tests and fixtures live in `test/`, never under `skills/` (everything there ships to users).
6. Never commit tokens, chat IDs, channel IDs or anything from a private workspace. `test/repo.test.mjs` scans the whole repository.
7. If you change what a brief contains or how runs behave, update `skills/summarize-video/SKILL.md` and the matching page in `docs/` in the same pull request.
8. Bump the version in one go: `runtime.mjs` `VERSION`, `package.json`, `.claude-plugin/plugin.json`, the marketplace entry, and `metadata.version` in `SKILL.md` (a test checks they match). Run `claude plugin validate .` if you touch `.claude-plugin/`.

The vendored skills (`skills/watch/`, `skills/humanizer/`) stay identical to upstream; send fixes for those upstream. The one exception is upstream's `skills/watch/.gitattributes`, which is left out (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

AI agents working on this repository: read [AGENTS.md](AGENTS.md).

## Releasing

1. Bump the version (step 8 above) and merge to `main`.
2. Tag it: `git tag v1.2.3 && git push origin v1.2.3`. The release workflow runs the tests, builds `summarize-video.zip`, `watch.zip` and `humanizer.zip` (`node tools/build-zips.mjs`), and attaches them to a GitHub release.
3. npm (maintainer): `npm publish` from a clean checkout of the tag.
