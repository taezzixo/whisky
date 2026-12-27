#!/usr/bin/env node
// 라벨을 눈으로 확인해 고른 사진을 배경 제거해 검수 대기에 넣기 (2026-12-26 사용자 요청).
// 입력: data/hq-pick.json { picks: [{ id, title: "File:…", by, at }] } 또는 Openverse 사진은 { id, ov: Openverse id, title } — scripts/hq/scan.mjs 후보 중 사람(Claude)이 라벨로 제품명·연수를 확인한 것.
// 자유 라이선스인지 다시 확인하고, scripts/hq/cutout.py 로 배경을 지운다. 고화질 기준(hqQuality)을 못 넘으면 이유를 메모(note)로 남겨
// 상태표에서 '사진은 맞지만 품질 낮음'으로 보이게 한다. 사이트는 바꾸지 않는다(승인은 scripts/review-images.mjs).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { freeLicense, frontImageUrl, IMAGE_LICENSE, stripHtml } from '../lib/images.mjs';
import { hqDownloadUrl, hqQuality, qualityNote } from '../lib/hq.mjs';
import { addPending, emptyReview, REVIEW_DIR, reviewFile } from '../lib/review.mjs';
import { getBuffer, getJson, getMediaWiki, UA } from '../sources/http.mjs';
import { ovLicense } from './scan-openverse.mjs';
import { offFullUrl, offImageDir } from './scan-off.mjs';

const PYTHON = process.env.HQ_PYTHON ?? 'python3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (p, d) => (existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : d);
const today = () => new Date().toISOString().slice(0, 10);
const II = 'prop=imageinfo&iiprop=url|size|mime|extmetadata&iiextmetadatafilter=LicenseShortName|Artist';

function startCutter() {
  const py = spawn(PYTHON, ['-I', 'scripts/hq/cutout.py'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: py.stdout });
  const waiting = [];
  lines.on('line', (l) => { if (l.startsWith('{')) waiting.shift()?.(JSON.parse(l)); });
  py.on('exit', (code) => { while (waiting.length) waiting.shift()({ ok: false, error: `파이썬 종료 ${code}` }); });
  return {
    cut: (src, out, crop) => new Promise((res) => { waiting.push(res); py.stdin.write(`${JSON.stringify({ src, out, ...(Array.isArray(crop) ? { crop } : {}) })}\n`); }),
    close: () => py.stdin.end(),
  };
}

const SOURCES = { flickr: '플리커', geographorguk: 'Geograph' };
const sourceName = (x) => SOURCES[x.source] ?? x.source_name ?? x.source ?? 'Openverse';

async function info(titles) {
  const map = new Map();
  for (let i = 0; i < titles.length; i += 40) {
    const part = titles.slice(i, i + 40);
    const r = await getMediaWiki(`https://commons.wikimedia.org/w/api.php?action=query&format=json&${II}&titles=${encodeURIComponent(part.join('|'))}`, { headers: { 'User-Agent': UA } });
    const norm = new Map((r?.query?.normalized ?? []).map((n) => [n.to, n.from]));
    for (const p of Object.values(r?.query?.pages ?? {})) map.set(norm.get(p.title) ?? p.title, p);
    await sleep(1500);
  }
  return map;
}

async function main() {
  const pick = await readJson('data/hq-pick.json', { picks: [] });
  const db = await readJson('data/images.json', { images: {} });
  const review = await readJson('data/image-review.json', emptyReview());
  const todo = pick.picks.filter((p) => !p.result);
  console.log(`[pick] 처리할 사진 ${todo.length}장`);
  if (!todo.length) return;
  const tmp = join(tmpdir(), 'whisky-pick');
  await mkdir(tmp, { recursive: true });
  await mkdir(REVIEW_DIR, { recursive: true });
  db.noteKinds ??= {};
  Object.assign(db.noteKinds, { glare: db.noteKinds.glare ?? '반사광 있음', lowres: db.noteKinds.lowres ?? '해상도 낮음', cut: db.noteKinds.cut ?? '병 일부 잘림' });
  const pages = await info([...new Set(todo.filter((p) => !p.ov && !p.off).map((p) => p.title))]);
  // Openverse(플리커 등) 사진: 라이선스·작성자·원본 주소를 다시 물어 위키미디어 imageinfo 모양으로 맞춘다
  for (const p of todo.filter((x) => x.ov)) {
    try {
      const x = await getJson(`https://api.openverse.org/v1/images/${p.ov}/`, { tries: 3, baseDelayMs: 10000, headers: { 'User-Agent': UA } });
      pages.set(p.title, { ov: x, imageinfo: [{ url: x.url, width: x.width, height: x.height, descriptionurl: x.foreign_landing_url, extmetadata: { LicenseShortName: { value: ovLicense(x) }, Artist: { value: String(x.creator ?? '') } } }] });
    } catch (e) { console.error(`[pick] Openverse ${p.ov}: ${e.message.slice(0, 60)}`); }
    await sleep(3000);
  }
  // Open Food Facts 사진(CC BY-SA 3.0): 앞면 사진의 큰 원본
  for (const p of todo.filter((x) => x.off)) {
    try {
      const r = await getJson(`https://world.openfoodfacts.org/api/v2/product/${p.off}?fields=code,product_name,brands,image_front_url,selected_images,images`, { tries: 3, baseDelayMs: 5000, headers: { 'User-Agent': UA } });
      const img = r?.product && frontImageUrl(r.product);
      const raw = /^\d+$/.test(String(p.img ?? '')) && offImageDir(img); // 원본 사진(자르기 전)을 고른 경우
      if (img) pages.set(p.title, { off: r.product, imageinfo: [{ url: raw ? `${raw}/${p.img}.jpg` : offFullUrl(img), descriptionurl: `https://world.openfoodfacts.org/product/${p.off}`, extmetadata: { LicenseShortName: { value: IMAGE_LICENSE }, Artist: { value: 'Open Food Facts 기여자' } } }] });
    } catch (e) { console.error(`[pick] OFF ${p.off}: ${e.message.slice(0, 60)}`); }
    await sleep(800);
  }
  const cutter = startCutter();
  const lines = [];
  for (const p of todo) {
    const page = pages.get(p.title);
    const ii = page?.imageinfo?.[0];
    const meta = ii?.extmetadata ?? {};
    if (!ii) { p.result = p.ov ? 'Openverse에서 사진을 찾지 못함' : p.off ? 'Open Food Facts에서 사진을 찾지 못함' : '위키미디어에서 파일을 찾지 못함'; lines.push(`- ${p.id}: ${p.result}`); continue; }
    if (!freeLicense(meta.LicenseShortName?.value)) { p.result = `자유 라이선스 아님(${meta.LicenseShortName?.value ?? '없음'})`; lines.push(`- ${p.id}: ${p.result}`); continue; }
    let buf;
    try {
      buf = await getBuffer(page.ov || page.off ? ii.url : hqDownloadUrl(ii), { tries: 3, baseDelayMs: 20000, timeoutMs: 60000, headers: { 'User-Agent': UA } });
    } catch (e) { lines.push(`- ${p.id}: 내려받기 실패(${e.message.slice(0, 40)}), 다음에 다시`); continue; } finally { await sleep(2000); }
    const src = join(tmp, `${p.id}.img`);
    const out = join(tmp, `${p.id}.webp`);
    await writeFile(src, buf);
    const m = await cutter.cut(src, out, p.crop); // p.crop: 병만 남길 영역 비율 [x0, y0, x1, y1]
    if (!m.ok || m.coverage > 0.85) { p.result = `배경 제거 실패(${m.error ?? '배경이 통째로 남음'})`; lines.push(`- ${p.id}: ${p.result}`); continue; }
    const q = hqQuality(m);
    const note = q.ok ? undefined : qualityNote(q.why);
    const file = reviewFile(p.id, 'webp');
    await writeFile(file, await readFile(out));
    addPending(review, p.id, {
      file,
      kind: 'hq',
      title: p.title,
      replaces: db.images[p.id]?.file,
      source: page.ov || page.off ? ii.url : hqDownloadUrl(ii),
      product: ii.descriptionurl,
      credit: page.off ? 'Open Food Facts 기여자, 배경 제거' : `${stripHtml(meta.Artist?.value) || '작성자 미상'}, ${page.ov ? sourceName(page.ov) : '위키미디어 공용'}, 배경 제거`,
      license: meta.LicenseShortName?.value ?? '',
      cutout: true,
      hq: q.ok,
      ...(note ? { note } : {}),
      labelChecked: p.at ?? today(), // 라벨의 제품명·연수를 눈으로 확인함
      w: m.w,
      h: m.h,
      at: today(),
    });
    p.result = q.ok ? '검수 대기(고화질 기준 통과)' : `검수 대기(품질 낮음: ${q.why.join(', ')})`;
    lines.push(`- ${p.id}: ${p.result} ← ${p.title}`);
    console.log(`[pick] ${p.id}: ${p.result}`);
  }
  cutter.close();
  await writeFile('data/hq-pick.json', `${JSON.stringify(pick, null, 1)}\n`);
  await writeFile('data/images.json', JSON.stringify(db, null, 1));
  await writeFile('data/image-review.json', `${JSON.stringify(review, null, 1)}\n`);
  const summary = `## 고른 사진 배경 제거 ${today()}\n${lines.join('\n')}`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`, { flag: 'a' });
}

main().catch((e) => { console.error(e); process.exit(1); });
