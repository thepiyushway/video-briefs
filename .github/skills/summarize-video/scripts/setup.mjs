#!/usr/bin/env node
// The skills moved to skills/ at the repository root (v1.1). This file only forwards the
// original install command (node .github/skills/summarize-video/scripts/setup.mjs …) so
// links and instructions shared before the move keep working.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.resolve(here, '..', '..', '..', '..', 'skills', 'summarize-video', 'scripts', 'setup.mjs');
const args = process.argv.slice(2);
console.error(`Note: Video Briefs moved to skills/. Next time run: node skills/summarize-video/scripts/setup.mjs ${args.join(' ')}\n`);
const r = spawnSync(process.execPath, [target, ...args], { stdio: 'inherit' });
process.exit(r.status ?? 1);
