#!/usr/bin/env node
// Test double for watch.py: prints a report in watch.py's format with one real frame image.
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const src = args[0];
const out = args[args.indexOf('--out-dir') + 1];
const work = path.join(out, 'watch-test');
fs.mkdirSync(path.join(work, 'frames'), { recursive: true });
const frame = path.join(work, 'frames', 'frame_0001.png');
fs.copyFileSync(process.env.VB_FAKE_FRAME, frame);
if (process.env.VB_FAKE_WATCH_FAIL) { console.error('download failed: HTTP Error 403'); process.exit(1); }
console.log(`
# watch: video report

- **Source:** ${src}
- **Title:** Test Upload
- **Uploader:** Test Creator
- **Duration:** 00:45 (45.0s)
- **Detail:** balanced
- **Frames:** 1 selected from 3 candidates (scene, full range, budget 30, cap 100)
- **Transcript:** 5 segments (via captions (en, manual, original))

## Frames

- \`${frame}\` (t=00:12, reason=scene)

## Transcript

_Source: captions (en, manual, original)._

\`\`\`
[00:00] Today one quick tip for faster prompts.
[00:08] Put the output format first in the prompt.
[00:12] Here is the template on screen.
[00:25] Then list constraints as short bullets.
[00:38] Test it on three real inputs before shipping.
\`\`\`

---
_Work dir: \`${work}\` — delete when done._`);
