#!/usr/bin/env node
// 사진 없는 위스키의 '라벨 확인 후보' 모으기 (2026-12-26 사용자 요청: 사진 없음이 그대로라 더 찾기).
// 글(제목·분류·설명)만으로 제품을 못 가려 자동 수집에서 빠진 사진 중, 브랜드가 맞고 다른 연수·다른 제품명 근거가 없는
// 자유 라이선스 사진(scripts/lib/hq.mjs 의 hqLoose)을 위스키마다 최대 8장 골라 작은 사진(폭 500px)과 목록을 scan/ 에 둔다.
// 커밋하지 않는다: 워크플로가 scan/ 을 아티팩트로 올리고, 사람(Claude)이 라벨을 보고 맞는 사진만 data/hq-pick.json 에 적는다.
// 그다음 scripts/hq/pick.mjs 가 고른 사진을 배경 제거해 검수 대기에 넣는다. 사이트는 승인 전에는 바뀌지 않는다.
// 환경 변수: HQ_MINUTES(시간 예산, 기본 120) · HQ_PER(위스키당 후보 수, 기본 8) · HQ_ONLY(쉼표로 나눈 id)
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { categoryPages } from '../lib/commons-category.mjs';
import { commonsEvidence, freeLicense, inRejectList, rejectKeysFor, stripHtml } from '../lib/images.mjs';
import { hqLoose } from '../lib/hq.mjs';
import { missingTargets } from '../lib/image-status.mjs';
import { buildMatchIndex, matchWords, productTokens } from '../lib/match.mjs';
import { emptyReview } from '../lib/review.mjs';
import { getBuffer, UA } from '../sources/http.mjs';

const DEADLINE = Date.now() + Number(process.env.HQ_MINUTES ?? 120) * 60_000;
const PER = Number(process.env.HQ_PER ?? 8);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (p, d) => (existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : d);
const keyOf = (title) => createHash('sha1').update(title).digest('hex').slice(0, 12);

/** 폭 500px 미리보기 주소 (위키미디어 표준 썸네일 폭만 받는다: 250·330·500·960·1280 …, 640은 HTTP 400) */
export function thumbUrl(ii, width = 500) {
  const url = String(ii.url).split('?')[0];
  if (ii.width <= width) return url;
  const file = url.split('/').pop();
  return `${url.replace('/wikipedia/commons/', '/wikipedia/commons/thumb/')}/${width}px-${file}`;
}

async function main() {
  const seed = (await readJson('data/flavor-seed.json', { whiskies: [] })).whiskies;
  const db = await readJson('data/images.json', { images: {} });
  const review = await readJson('data/image-review.json', emptyReview());
  const index = buildMatchIndex(seed);
  const only = (process.env.HQ_ONLY ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const queue = only.length ? only.map((id) => seed.find((w) => w.id === id)).filter(Boolean) : missingTargets(seed, db, review, '');
  await mkdir('scan/img', { recursive: true });
  const out = { at: new Date().toISOString(), whiskies: [], files: {}, notReached: [] };
  const want = new Map();
  let looked = 0;
  for (const w of queue) {
    if (Date.now() > DEADLINE - 25 * 60_000) { out.notReached.push(w.id); continue; } // 미리보기 내려받을 시간을 남긴다
    looked++;
    let pages = [];
    try { pages = await categoryPages(w); } catch (e) { console.error(`[scan] ${w.id}: ${e.message}`); out.notReached.push(w.id); continue; }
    const tokens = productTokens(w);
    const reject = rejectKeysFor(db, w.id);
    const cands = [];
    for (const p of pages) {
      const ii = p.imageinfo?.[0];
      if (!ii || !/^image\/(jpeg|png)$/.test(ii.mime)) continue;
      if (!freeLicense(ii.extmetadata?.LicenseShortName?.value)) continue;
      if (ii.height < 700 || ii.height < ii.width * 0.9) continue;
      if (inRejectList(reject, p.title, ii.descriptionurl)) continue;
      const ev = commonsEvidence(p);
      const m = hqLoose(w, ev, index);
      if (!m.ok) continue;
      const words = matchWords(`${p.title} ${ev.description ?? ''}`);
      const hit = tokens.filter((t) => words.includes(t)).length + (w.age && words.includes(String(w.age)) ? 2 : 0);
      cands.push({ title: p.title, key: keyOf(p.title), strict: m.strict, why: m.why, hit, ii });
    }
    cands.sort((a, b) => b.strict - a.strict || b.hit - a.hit || b.ii.height - a.ii.height);
    const top = cands.slice(0, PER);
    for (const c of top) {
      const meta = c.ii.extmetadata ?? {};
      out.files[c.key] ??= {
        title: c.title,
        w: c.ii.width,
        h: c.ii.height,
        license: meta.LicenseShortName?.value ?? '',
        artist: stripHtml(meta.Artist?.value).slice(0, 80),
        desc: stripHtml(meta.ImageDescription?.value).slice(0, 200),
        page: c.ii.descriptionurl,
      };
      want.set(c.key, c.ii);
    }
    out.whiskies.push({ id: w.id, name: w.name, brand: w.brand, age: w.age ?? null, pool: pages.length, cands: top.map((c) => ({ key: c.key, strict: c.strict, why: c.why })) });
    if (looked % 25 === 0) console.log(`[scan] ${looked}/${queue.length}종, 후보 사진 ${want.size}장`);
  }
  console.log(`[scan] 목록 끝: ${looked}종 살펴봄, 후보 사진 ${want.size}장. 미리보기 내려받기 시작`);
  let got = 0;
  for (const [key, ii] of want) {
    if (Date.now() > DEADLINE) { out.files[key].missing = true; continue; }
    try {
      const buf = await getBuffer(thumbUrl(ii), { tries: 3, baseDelayMs: 15000, timeoutMs: 60000, headers: { 'User-Agent': UA } });
      await writeFile(`scan/img/${key}.${/\.png$/i.test(ii.url) ? 'png' : 'jpg'}`, buf);
      got++;
    } catch (e) {
      out.files[key].missing = true;
      console.error(`[scan] 미리보기 실패 ${out.files[key].title}: ${e.message.slice(0, 60)}`);
    }
    await sleep(700);
  }
  await writeFile('scan/scan.json', `${JSON.stringify(out, null, 1)}\n`);
  const withCands = out.whiskies.filter((x) => x.cands.length).length;
  const summary = `## 라벨 확인 후보 ${out.at.slice(0, 10)}\n${looked}종 살펴봄, 후보가 있는 위스키 ${withCands}종, 후보 사진 ${want.size}장(미리보기 ${got}장), 시간 부족으로 못 본 위스키 ${out.notReached.length}종`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`, { flag: 'a' });
}

if (!process.env.SCAN_THUMBS_ONLY) main().catch((e) => { console.error(e); process.exit(1); });
