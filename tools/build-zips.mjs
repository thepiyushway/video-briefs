#!/usr/bin/env node
// Builds dist/<skill>.zip for every skill (Claude desktop / claude.ai upload: one skill per zip,
// skill folder at the top level). Run by .github/workflows/release.yml on each v* tag.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipDir } from '../skills/summarize-video/scripts/zip.mjs';
import { SKILL_NAMES, VERSION } from '../skills/summarize-video/scripts/runtime.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || path.join(ROOT, 'dist'));
fs.mkdirSync(out, { recursive: true });
for (const name of SKILL_NAMES) {
  const zip = path.join(out, `${name}.zip`);
  const entries = zipDir(path.join(ROOT, 'skills', name), zip);
  if (!entries.includes(`${name}/SKILL.md`)) throw new Error(`${zip} has no ${name}/SKILL.md`);
  console.log(`${path.relative(process.cwd(), zip)}  (${entries.length} files, ${(fs.statSync(zip).size / 1024).toFixed(0)} KB)`);
}
console.log(`Video Briefs ${VERSION}: upload all three in Claude → Customize → Skills → + → Create skill → Upload a skill.`);
