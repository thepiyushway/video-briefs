# Third-party notices

This repository vendors two MIT-licensed Agent Skills, unchanged, with their original license files. One packaging file is left out: upstream's `skills/watch/.gitattributes`, whose `export-ignore` rules would make GitHub's download archive differ from a clone (the Claude plugin directory rejects that). It never affected how the skill runs.

| Folder | Upstream | Commit | License |
|---|---|---|---|
| `skills/watch/` | [bradautomates/claude-video](https://github.com/bradautomates/claude-video) (`skills/watch`) | `03ceb42f7fa2c4439aca01752118044baabffb8f` | MIT © 2026 Bradley Bonanno — [LICENSE](skills/watch/LICENSE) |
| `skills/humanizer/` | [blader/humanizer](https://github.com/blader/humanizer) (`SKILL.md`) | `a32f24407364c74c812b43c15926d638bee1e072` | MIT © 2025 Siqi Chen — [LICENSE](skills/humanizer/LICENSE) |

To update them, copy the newer upstream files over these folders, keep their LICENSE files, leave out `skills/watch/.gitattributes`, and run `npm test`.

System tools used at runtime and installed separately by you: yt-dlp (Unlicense), FFmpeg (LGPL/GPL), Node.js (MIT), Python (PSF), and a Chromium-based browser.
