#!/usr/bin/env node
// 사진 검수: 수집기가 찾아 둔 후보(data/image-review.json 의 pending)를 승인하거나 거절한다.
// 승인한 사진만 public/img/w 와 data/images.json, public/data/whiskies.json 에 반영된다(→ main 푸시 시 배포).
// 거절한 사진은 images.json 의 reject 에 파일 제목·주소를 남겨 두 수집기가 다시 고르지 않는다.
//
//   node scripts/review-images.mjs                       # 대기 목록 보기
//   node scripts/review-images.mjs --approve seed-a,seed-b --reject seed-c
//   (또는 환경 변수 REVIEW_APPROVE / REVIEW_REJECT — 깃허브 Actions 「사진 검수 반영」)
import { readFile, writeFile, copyFile, rm, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, extname } from 'node:path';
import { attachImages, imageFile } from './lib/images.mjs';
import { applyReview, emptyReview } from './lib/review.mjs';

const readJson = async (p, d) => (existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : d);
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return (i > 0 ? process.argv[i + 1] : process.env[`REVIEW_${name.toUpperCase()}`]) ?? '';
};
const ids = (s) => s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);

const db = await readJson('data/images.json', { images: {}, misses: {} });
const review = await readJson('data/image-review.json', emptyReview());
const approve = ids(arg('approve'));
const reject = ids(arg('reject'));

if (!approve.length && !reject.length) {
  const list = Object.entries(review.pending ?? {});
  console.log(`검수 대기 ${list.length}장`);
  for (const [id, p] of list) console.log(`- ${id} ← ${p.title ?? p.product} (${p.license}, ${p.credit}) ${p.file}${p.replaces ? ` · 지금 사진 ${p.replaces} 대신` : ''}`);
  process.exit(0);
}

const fileFor = (id, p) => imageFile(id, extname(p.file).slice(1) || 'jpg');
const res = applyReview(db, review, { approve, reject }, fileFor);
for (const { from, to } of res.copies) {
  await mkdir(dirname(to), { recursive: true });
  await copyFile(from, to);
}
for (const f of res.removes) if (!res.copies.some((c) => c.to === f)) await rm(f, { force: true });

await writeFile('data/images.json', JSON.stringify(db, null, 1));
await writeFile('data/image-review.json', `${JSON.stringify(review, null, 1)}\n`);
const file = await readJson('public/data/whiskies.json', null);
if (file?.whiskies) await writeFile('public/data/whiskies.json', JSON.stringify({ ...file, whiskies: attachImages(file.whiskies.map(({ image, ...w }) => w), db) }));

console.log(`승인 ${res.approved.length}장, 거절 ${res.rejected.length}장${res.unknown.length ? `, 대기 목록에 없음: ${res.unknown.join(', ')}` : ''}`);
if (process.env.GITHUB_OUTPUT) await writeFile(process.env.GITHUB_OUTPUT, `approved=${res.approved.length}\nrejected=${res.rejected.length}\n`, { flag: 'a' });
