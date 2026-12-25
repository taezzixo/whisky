#!/usr/bin/env node
// 고화질 병 사진 하루 일정량 수집 (2026-11-18 사용자 요청: 하루 10종, 깔끔한 단독 병, 반사·그을림 없는 선명한 사진).
//  1) 순서: 사용자 제공 캡처 → 배경 있는 사진 → 사진 없음 (scripts/lib/hq.mjs 의 hqQueue)
//  2) 위키미디어 공용에서 자유 라이선스(CC BY·BY-SA·CC0·PD) 원본만 찾는다. 쇼핑몰·리뷰 사이트 이미지는 쓰지 않는다.
//  3) scripts/hq/cutout.py(rembg isnet)로 배경을 지우고 품질 검사(hqQuality)를 통과한 것만 저장.
//  4) 사이트에 바로 넣지 않고 검수 대기 목록(data/image-review.json, 파일은 data/review-img/)에 작성자·라이선스·원본 주소와 함께 넣는다
//     (2026-12-25 사용자 요청). 승인한 것만 scripts/review-images.mjs 가 images.json(hq: true)·whiskies.json 에 반영한다.
//  제품이 맞는지는 scripts/lib/match.mjs 의 matchImage(주간 수집과 같은 기준) + 고화질 전용 금지어(hq.mjs NEGATIVE).
// 못 찾은 위스키는 images.json 의 hq.misses 에 날짜를 남기고 30일 뒤 다시 본다.
// 잘못 고른 사진은 images.json 의 hq.reject 에 위키미디어 파일 제목("File:…")을 넣으면 다시 고르지 않는다.
//
// 환경 변수: HQ_DAILY(하루 목표, 기본 10) · HQ_MAX_WHISKIES(한 번에 살펴볼 위스키 수, 기본 100)
//           HQ_ONLY(쉼표로 나눈 위스키 id — 이것만 처리, 순서·30일 대기 무시)
//           HQ_MINUTES(시간 예산, 기본 30) · HQ_PYTHON(파이썬, 기본 python3)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getBuffer, getMediaWiki, UA } from './sources/http.mjs';
import { rejectKeysFor, stripHtml } from './lib/images.mjs';
import { hqCandidates, hqDownloadUrl, hqQuality, hqQueries, hqQueue, hqRejectReasons } from './lib/hq.mjs';
import { buildMatchIndex } from './lib/match.mjs';
import { missingTargets } from './lib/image-status.mjs';
import { addPending, emptyReview, REVIEW_DIR, reviewFile } from './lib/review.mjs';

const DAILY = Number(process.env.HQ_DAILY ?? 10);
const MAX_WHISKIES = Number(process.env.HQ_MAX_WHISKIES ?? 100);
const DEADLINE = Date.now() + Number(process.env.HQ_MINUTES ?? 30) * 60_000;
const PYTHON = process.env.HQ_PYTHON ?? 'python3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (p, d) => (existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : d);
const today = () => new Date().toISOString().slice(0, 10);

/** 파이썬 배경 제거 프로세스: 모델을 한 번만 올리고 한 줄씩 주고받는다 */
function startCutter() {
  const py = spawn(PYTHON, ['-I', 'scripts/hq/cutout.py'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: py.stdout });
  const waiting = [];
  lines.on('line', (l) => {
    if (!l.startsWith('{')) return console.error(`[hq:py] ${l}`); // 결과 줄이 아닌 출력은 무시
    waiting.shift()?.(JSON.parse(l));
  });
  py.on('exit', (code) => { while (waiting.length) waiting.shift()({ ok: false, error: `파이썬 종료 ${code}` }); });
  return {
    cut: (src, out) => new Promise((res) => { waiting.push(res); py.stdin.write(`${JSON.stringify({ src, out })}\n`); }),
    close: () => py.stdin.end(),
  };
}

async function search(q) {
  const api =
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=20' +
    `&gsrsearch=${encodeURIComponent(q)}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiextmetadatafilter=LicenseShortName|Artist|ImageDescription|ObjectName|Categories`;
  // 위키미디어는 몰아서 부르면 429 → 3초 간격, 429면 20·40초 기다렸다 다시
  const r = await getMediaWiki(api, { headers: { 'User-Agent': UA } }); // 바쁨 오류는 실패로(빈 결과로 읽지 않음)
  await sleep(3000);
  return Object.values(r?.query?.pages ?? {});
}

// 분류(카테고리)로 찾기 — 위키미디어 검색(CirrusSearch)이 GitHub Actions에서 "too busy"로 계속 막힐 때 쓰는 길(2026-12-25).
// 분류 목록은 검색 서버를 쓰지 않는다. 브랜드 분류와 그 아래 브랜드 이름이 든 하위 분류 1단계의 파일만 본다.
const II = 'prop=imageinfo&iiprop=url|size|mime|extmetadata&iiextmetadatafilter=LicenseShortName|Artist|ImageDescription|ObjectName|Categories';
const brandPool = new Map();
async function members(cat, type) {
  const out = [];
  let cont = '';
  for (let page = 0; page < 5; page++) {
    const api = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=categorymembers&gcmtitle=${encodeURIComponent(`Category:${cat}`)}&gcmtype=${type}&gcmlimit=100${type === 'file' ? `&${II}` : ''}${cont}`;
    const r = await getMediaWiki(api, { headers: { 'User-Agent': UA } });
    await sleep(1000);
    out.push(...Object.values(r?.query?.pages ?? {}));
    if (!r?.continue?.gcmcontinue) break;
    cont = `&gcmcontinue=${encodeURIComponent(r.continue.gcmcontinue)}`;
  }
  return out;
}
function categoryNames(w) {
  const b = (w.brand ?? w.name).replace(/^The /, '').trim();
  const d = (w.distillery ?? '').replace(/^The /, '').trim();
  const names = [b, `${b} (whisky)`, `${b} (whiskey)`, `${b} whisky`, `${b} whiskey`, `${b} bottles`, `The ${b}`];
  if (d && d !== b) names.push(d, `${d} distillery`, `${d} Distillery`, `${d} (whisky)`);
  else names.push(`${b} distillery`, `${b} Distillery`);
  return [...new Set(names)];
}
async function categoryPages(w) {
  const key = categoryNames(w).join('|');
  if (brandPool.has(key)) return brandPool.get(key);
  const seen = new Map();
  const brandWord = (w.brand ?? w.name).replace(/^The /, '').toLowerCase();
  const subs = new Set();
  // 있는 분류만 고른다(한 번에 최대 50개 이름 확인)
  const info = await getMediaWiki(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=categoryinfo&titles=${encodeURIComponent(categoryNames(w).map((c) => `Category:${c}`).join('|'))}`, { headers: { 'User-Agent': UA } });
  await sleep(1000);
  const existing = Object.values(info?.query?.pages ?? {}).filter((p) => p.categoryinfo && (p.categoryinfo.files || p.categoryinfo.subcats)).map((p) => p.title.replace(/^Category:/, ''));
  for (const cat of existing) {
    for (const p of await members(cat, 'file')) seen.set(p.title, p);
    for (const sc of await members(cat, 'subcat')) {
      const t = sc.title.replace(/^Category:/, '');
      if (t.toLowerCase().includes(brandWord) && !/distiller(y|ies) (buildings|interior)|warehouse|people|events?\b/i.test(t)) subs.add(t);
    }
  }
  for (const t of [...subs].slice(0, 15)) for (const p of await members(t, 'file')) seen.set(p.title, p);
  const pages = [...seen.values()];
  brandPool.set(key, pages);
  return pages;
}

async function main() {
  const seed = (await readJson('data/flavor-seed.json', { whiskies: [] })).whiskies;
  const db = await readJson('data/images.json', { images: {}, misses: {} });
  db.hq ??= { misses: {}, reject: [] };
  db.hq.misses ??= {};
  db.hq.reject ??= [];
  const review = await readJson('data/image-review.json', emptyReview());
  const index = buildMatchIndex(seed);
  const tmp = join(tmpdir(), 'whisky-hq');
  await mkdir(tmp, { recursive: true });
  await mkdir(REVIEW_DIR, { recursive: true });

  const only = (process.env.HQ_ONLY ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  // HQ_ONLY: 적은 순서대로 / HQ_TARGET=missing: 사진 없음·내림 전체를 국내·면세 먼저(30일 재시도 대기 무시) / 기본: 하루 순서
  const target = process.env.HQ_TARGET ?? '';
  const queue = only.length
    ? only.map((id) => seed.find((w) => w.id === id)).filter(Boolean)
    : target === 'missing'
      ? missingTargets(seed, db, review, process.env.HQ_SINCE ?? '')
      : hqQueue(seed, db, Date.now(), review.pending ?? {}).slice(0, MAX_WHISKIES);
  console.log(`[hq] 이번 대상 ${queue.length}종${target ? ` (${target})` : ''}, 목표 ${DAILY}종, 시간 예산 ${process.env.HQ_MINUTES ?? 30}분`);
  let looked = 0;
  const cutter = startCutter();
  const added = [];
  const skipped = [];
  let failures = 0;

  for (const w of queue) {
    if (added.length >= DAILY || Date.now() > DEADLINE) break;
    looked++;
    try {
      const seen = new Set();
      const cands = [];
      const reasons = {};
      let hits = 0;
      const useCategory = process.env.HQ_SOURCE === 'category';
      for (const q of useCategory ? ['분류'] : hqQueries(w)) {
        const pages = useCategory ? await categoryPages(w) : await search(q);
        hits += pages.length;
        for (const [k, v] of Object.entries(hqRejectReasons(w, pages, rejectKeysFor(db, w.id), index))) reasons[k] = (reasons[k] ?? 0) + v;
        for (const c of hqCandidates(w, pages, rejectKeysFor(db, w.id), 3, index)) {
          if (seen.has(c.title)) continue;
          seen.add(c.title);
          cands.push(c);
        }
        if (cands.length >= 3) break;
      }
      let done = false;
      let blocked = 0;
      const why = [];
      for (const c of cands.slice(0, 3)) {
        const src = join(tmp, `${w.id}.img`);
        let buf;
        try {
          buf = await getBuffer(hqDownloadUrl(c.ii), { tries: 3, baseDelayMs: 20000, timeoutMs: 60000, headers: { 'User-Agent': UA } });
        } catch (e) {
          blocked++; // 내려받기 실패(요청 제한 등)는 '못 찾음'이 아니다 → 다음 후보로, 다음 회차에 다시
          why.push(`${c.title}: ${e.message.slice(0, 40)}`);
          continue;
        } finally {
          await sleep(2000);
        }
        if (buf.length < 5000 || !(buf[0] === 0xff || buf[0] === 0x89)) { why.push(`${c.title}: 이미지 아님`); continue; }
        await writeFile(src, buf);
        const file = reviewFile(w.id, 'webp');
        const out = join(tmp, `${w.id}.webp`);
        const m = await cutter.cut(src, out);
        const q = m.ok ? hqQuality(m) : { ok: false, why: [m.error] };
        if (!q.ok) { why.push(`${c.title}: ${q.why.join(', ')}`); continue; }
        await writeFile(file, await readFile(out));
        const old = db.images[w.id]?.file;
        const meta = c.ii.extmetadata ?? {};
        addPending(review, w.id, {
          file,
          kind: 'hq',
          title: c.title,
          replaces: old,
          source: hqDownloadUrl(c.ii),
          product: c.ii.descriptionurl,
          credit: `${stripHtml(meta.Artist?.value) || '작성자 미상'}, 위키미디어 공용, 배경 제거`,
          license: meta.LicenseShortName?.value ?? '',
          cutout: true,
          hq: true,
          ...(c.labelCheck ? { labelCheck: true } : {}), // 라벨을 보고 연수 확인 필요(검수 때 Claude·사람이 확인)
          w: m.w,
          h: m.h,
          at: today(),
        });
        delete db.hq.misses[w.id];
        added.push({ id: w.id, name: w.name, title: c.title, license: review.pending[w.id].license, sheen: m.sheen, srcH: m.srcH, labelCheck: Boolean(c.labelCheck) });
        console.log(`[hq] + ${w.id} ← ${c.title} (병 ${m.srcH}px, 날아간 부분 ${m.glare}%, 반사 얼룩 ${m.sheen}%)`);
        done = true;
        break;
      }
      if (!done && blocked) {
        failures++;
        console.error(`[hq] ${w.id}: 후보 사진을 내려받지 못함 (${why.join(' / ')})`);
        if (failures >= 8) { console.error('[hq] 실패가 많아 이번 회차를 멈춥니다(요청 제한 가능성).'); break; }
      } else if (!done) {
        db.hq.misses[w.id] = today();
        skipped.push({ id: w.id, hits, reasons, why: why.length ? why : [hits ? `검색 결과 ${hits}장 모두 조건 미달` : '검색 결과 없음'] });
      }
    } catch (e) {
      failures++;
      console.error(`[hq] ${w.id}: ${e.message}`);
      if (failures >= 8) { console.error('[hq] 실패가 많아 이번 회차를 멈춥니다(요청 제한 가능성).'); break; }
    }
  }
  cutter.close();

  await writeFile('data/images.json', JSON.stringify(db, null, 1));
  await writeFile('data/image-review.json', `${JSON.stringify(review, null, 1)}\n`);
  // 사이트(public/img/w·whiskies.json)는 바꾸지 않는다 — 승인은 scripts/review-images.mjs

  const hqTotal = Object.values(db.images).filter((x) => x.hq).length;
  const summary = [
    `## 고화질 병 사진 후보 ${today()}`,
    `이번에 ${added.length}종 검수 대기에 추가 (목표 ${DAILY}), 대기 ${Object.keys(review.pending).length}장, 사이트 고화질 ${hqTotal}/${seed.length}종, 못 찾음 ${skipped.length}, 오류 ${failures}`,
    '',
    ...added.map((a) => `- 후보: ${a.name} ← ${a.title} (${a.license}, 병 ${a.srcH}px, 반사 얼룩 ${a.sheen}%)`),
    ...skipped.map((s) => `- 건너뜀: ${s.id}: ${s.why.slice(0, 2).join(' / ')}`),
  ].join('\n');
  console.log(summary);
  // 이번 회차 기록(못 찾은 이유 포함) — 사람에게 보고할 때 쓴다
  await writeFile('data/hq-last-run.json', `${JSON.stringify({ at: new Date().toISOString(), target: target || (only.length ? 'ids' : 'daily'), queued: queue.length, looked, added, skipped, failures, notReached: queue.slice(looked).map((w) => w.id) }, null, 1)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`, { flag: 'a' });
  if (process.env.GITHUB_OUTPUT) await writeFile(process.env.GITHUB_OUTPUT, `added=${added.length}\n`, { flag: 'a' });
}

main().catch((e) => { console.error(e); process.exit(1); });
