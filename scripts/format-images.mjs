#!/usr/bin/env node
// 사진 규격 맞추기 (2026-12-25 사용자 요청, 2단계). 사용자 제공 캡처(사용권 불명)는 건드리지 않는다.
//  - 투명 배경에 병 하나만, 병 크기에 맞춰 여백 없이 자른다 (3:4 여백·흰 배경 없음)
//  - WebP 높이 450px·1000px 두 가지 (원본이 작으면 키우지 않음) → public/img/w/{id에서 seed- 뺀 것}-450.webp, -1000.webp
//  - 배경 제거가 잘 안 된 사진은 원래 배경을 살려 WebP로만 바꾼다
//  - 상자·뒷면·바코드만 나온 사진 등(images.json 의 note, 사진을 직접 보고 적음)은 배경 제거를 하지 않고 따로 목록으로 남긴다
// 배경 제거는 파이썬(rembg) 이 필요해 GitHub Actions(image-format.yml)에서 돌린다. 결과 요약: data/image-format-report.json
import { readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { attachImages, isUserCapture, sizedFiles } from './lib/images.mjs';

const PYTHON = process.env.HQ_PYTHON ?? 'python3';
const ONLY = (process.env.FORMAT_ONLY ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const readJson = async (p, d) => (existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : d);
/** 배경 제거를 하지 않는 사진: 상자·뒷면·바코드만 나옴, 라벨 근접·병 일부, 여러 병, 손·진열대가 붙어 배경 제거가 깨지는 사진 */
const NO_CUTOUT = new Set(['box', 'back', 'barcode', 'closeup', 'multi', 'hand', 'shelf']);

function startPython() {
  const py = spawn(PYTHON, ['-I', 'scripts/hq/format.py'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: py.stdout });
  const waiting = [];
  lines.on('line', (l) => (l.startsWith('{') ? waiting.shift()?.(JSON.parse(l)) : console.error(`[format:py] ${l}`)));
  py.on('exit', (code) => { while (waiting.length) waiting.shift()({ ok: false, why: `파이썬 종료 ${code}` }); });
  return {
    run: (job) => new Promise((res) => { waiting.push(res); py.stdin.write(`${JSON.stringify(job)}\n`); }),
    close: () => py.stdin.end(),
  };
}

const db = await readJson('data/images.json', { images: {} });
const py = startPython();
const report = [];
for (const [id, im] of Object.entries(db.images)) {
  if (isUserCapture(im)) continue; // 사용자 제공 캡처 41장은 그대로 (사용권 불명)
  if (ONLY.length && !ONLY.includes(id)) continue;
  if (im.sizes && !ONLY.length) continue; // 이미 규격에 맞춘 사진
  const src = `public/${im.file}`;
  if (!existsSync(src)) { report.push({ id, ok: false, why: '원본 파일 없음' }); continue; }
  const out = sizedFiles(id);
  // 이미 배경을 지운 사진(고화질·라벨 확인 누끼)은 다시 지우지 않고 여백만 자른다. 다시 지우면 꼭 맞게 자른 병이 '사진 밖으로 잘림'으로 잘못 걸린다.
  const mode = im.hq || im.cutout ? 'trim' : NO_CUTOUT.has(im.note) ? 'plain' : 'cutout';
  const res = await py.run({ src, out: { 450: `public/${out[450]}`, 1000: `public/${out[1000]}` }, mode });
  if (!res.ok) { report.push({ id, ok: false, mode, why: res.why }); continue; }
  const sizes = [450, 1000]
    .map((h) => ({ file: out[h], w: res.sizes[h][0], h: res.sizes[h][1] }))
    .filter((s, i, arr) => i === 0 || s.w !== arr[i - 1].w || s.h !== arr[i - 1].h); // 원본이 작아 두 크기가 같으면 하나만
  if (sizes.length === 1 && sizes[0].file !== out[1000]) await rm(`public/${out[1000]}`, { force: true });
  const old = im.file;
  const big = sizes[sizes.length - 1];
  const transparent = res.mode !== 'plain';
  db.images[id] = {
    ...im,
    file: big.file,
    sizes,
    w: big.w,
    h: big.h,
    cutout: transparent ? true : undefined,
    bg: transparent ? undefined : true, // 원래 배경을 살린 사진
    formatted: new Date().toISOString().slice(0, 10),
    ...(res.mode === 'plain' && res.why ? { bgWhy: res.why } : {}),
  };
  if (!transparent) delete db.images[id].cutout;
  if (old !== big.file && !sizes.some((s) => s.file === old) && !Object.values(db.images).some((x) => x.file === old)) await rm(`public/${old}`, { force: true });
  report.push({ id, ok: true, mode: res.mode, why: res.why ?? '', note: im.note ?? '', sizes, metrics: res.metrics ?? null });
  console.log(`[format] ${id}: ${res.mode}${res.why ? ` (${res.why})` : ''} ${sizes.map((s) => `${s.w}x${s.h}`).join(', ')}`);
}
py.close();

await writeFile('data/images.json', JSON.stringify(db, null, 1));
const prev = await readJson('data/image-format-report.json', { items: [] });
const merged = [...prev.items.filter((x) => !report.some((r) => r.id === x.id)), ...report].sort((a, b) => a.id.localeCompare(b.id));
await writeFile('data/image-format-report.json', `${JSON.stringify({ at: new Date().toISOString(), items: merged }, null, 1)}\n`);
const file = await readJson('public/data/whiskies.json', null);
if (file?.whiskies) await writeFile('public/data/whiskies.json', JSON.stringify({ ...file, whiskies: attachImages(file.whiskies.map(({ image, ...w }) => w), db) }));
const by = (m) => report.filter((r) => r.mode === m).length;
console.log(`규격 맞춤 ${report.filter((r) => r.ok).length}장 (배경 제거 ${by('cutout')}, 원래 배경 ${by('plain')}, 이미 투명 ${by('trim')}), 실패 ${report.filter((r) => !r.ok).length}`);
