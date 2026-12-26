#!/usr/bin/env node
// scan/scan.json(scripts/hq/scan.mjs 결과)의 후보 사진 미리보기(폭 500px)만 다시 내려받는다 (2026-12-26: 640px 요청이 HTTP 400으로 실패해서).
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { getBuffer, getMediaWiki, UA } from '../sources/http.mjs';

process.env.SCAN_THUMBS_ONLY = '1';
const { thumbUrl } = await import('./scan.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scan = JSON.parse(await readFile('scan/scan.json', 'utf8'));
await mkdir('scan/img', { recursive: true });
const keys = Object.keys(scan.files);
// 원본 주소·크기를 다시 묻는다(scan.json 에는 주소가 없음)
const byTitle = new Map();
const titles = keys.map((k) => scan.files[k].title);
for (let i = 0; i < titles.length; i += 40) {
  const part = titles.slice(i, i + 40);
  const r = await getMediaWiki(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size&titles=${encodeURIComponent(part.join('|'))}`, { headers: { 'User-Agent': UA } });
  const norm = new Map((r?.query?.normalized ?? []).map((n) => [n.to, n.from]));
  for (const p of Object.values(r?.query?.pages ?? {})) byTitle.set(norm.get(p.title) ?? p.title, p.imageinfo?.[0]);
  await sleep(1000);
}
let got = 0;
for (const k of keys) {
  const f = scan.files[k];
  const ii = byTitle.get(f.title);
  const ext = /\.png$/i.test(f.title) ? 'png' : 'jpg';
  if (!ii) { f.missing = true; continue; }
  if (existsSync(`scan/img/${k}.${ext}`)) { got++; continue; }
  try {
    await writeFile(`scan/img/${k}.${ext}`, await getBuffer(thumbUrl(ii), { tries: 3, baseDelayMs: 10000, timeoutMs: 60000, headers: { 'User-Agent': UA } }));
    delete f.missing;
    got++;
  } catch (e) {
    f.missing = true;
    console.error(`[thumbs] 실패 ${f.title}: ${e.message.slice(0, 60)}`);
  }
  await sleep(600);
}
await writeFile('scan/scan.json', `${JSON.stringify(scan, null, 1)}\n`);
console.log(`[thumbs] 미리보기 ${got}/${keys.length}장`);
