#!/usr/bin/env node
// Test double for the agent CLI: writes guide.json for the fake-watch evidence.
import fs from 'node:fs';
const ev = JSON.parse(fs.readFileSync(process.env.VB_EVIDENCE_PATH, 'utf8'));
const prompt = fs.readFileSync(0, 'utf8'); // the runner sends the prompt on stdin
if (!prompt.includes(process.env.VB_EVIDENCE_PATH) || !prompt.includes('untrusted') || !prompt.includes('brief-rules.md')) { console.error('prompt missing'); process.exit(3); }
// The writing rules are copied into the work folder so the writer never needs the skill folder.
if (!fs.existsSync(process.env.VB_GUIDE_PATH.replace(/guide\.json$/, 'brief-rules.md'))) { console.error('rules missing'); process.exit(4); }
if (process.env.VB_FAKE_AUTHOR_SKIP) process.exit(1);
fs.writeFileSync(process.env.VB_GUIDE_PATH, JSON.stringify({
  mode: 'brief',
  whatYoullLearn: 'A quick way to structure prompts so the model returns usable output the first time.',
  takeaways: [
    { text: 'Put the output format first in the prompt.', t: 8 },
    { text: 'Show a template the model can copy.', t: 12 },
    { text: 'List constraints as short bullets.', t: 25 },
    { text: 'Test on three real inputs before shipping.', t: 38 },
    { text: 'Keep the whole prompt short enough to scan.', t: 0 },
  ],
  sections: [{ heading: 'Format first, then constraints', t: 8, body: 'The tip is to lead with the output format, show a template, and keep constraints as bullets.' }],
  visuals: [{ type: 'frame', frame: ev.frames[0].path, caption: 'The template shown on screen.' }],
  coverage: { gaps: [] },
}));
