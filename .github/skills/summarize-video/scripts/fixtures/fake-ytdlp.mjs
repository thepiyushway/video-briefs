#!/usr/bin/env node
// Test double for yt-dlp. Data comes from the JSON file named by VB_FAKE_YTDLP.
import fs from 'node:fs';
const data = JSON.parse(fs.readFileSync(process.env.VB_FAKE_YTDLP, 'utf8'));
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2099.01.01'); process.exit(0); }
const url = args.find((a) => a.startsWith('http'));
if (args.includes('--flat-playlist')) {
  const ch = Object.entries(data.channels || {}).find(([k]) => url.includes(k));
  if (!ch || ch[1].error) { console.error(`ERROR: [youtube:tab] ${ch ? ch[1].error : 'This channel does not exist.'}`); process.exit(1); }
  const end = Number(args[args.indexOf('--playlist-end') + 1] || 50);
  const c = ch[1];
  console.log(JSON.stringify({ channel_id: c.channel_id, channel: c.channel, uploader_id: c.handle, channel_url: `https://www.youtube.com/channel/${c.channel_id}`, entries: c.entries.slice(0, end).map((e) => ({ _type: 'url', ie_key: 'Youtube', ...e })) }));
  process.exit(0);
}
const id = (url.match(/v=([\w-]{11})/) || url.match(/shorts\/([\w-]{11})/) || [])[1];
const v = (data.videos || {})[id];
if (!v) { console.error(`ERROR: [youtube] ${id}: Video unavailable`); process.exit(1); }
if (v.error) { console.error(`ERROR: [youtube] ${id}: ${v.error}`); process.exit(1); }
console.log(JSON.stringify({ id, webpage_url: `https://www.youtube.com/watch?v=${id}`, live_status: 'not_live', ...v }));
