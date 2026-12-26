#!/usr/bin/env node
// 사진 없는 위스키의 '라벨 확인 후보'를 Openverse(플리커 등 CC 사진 모음)에서 모으기 (2026-12-26 사용자 요청:
// "사진 없는 것들 웹에서 찾아서 조건에 맞게"). 위키미디어 공용은 scripts/hq/scan.mjs 가 이미 살펴봐서 뺀다.
// 조건 문서의 자유 라이선스만(CC0·PD·CC BY·CC BY-SA, 상업적 이용·변경 가능) 묻고, 브랜드가 맞고 다른 연수·다른 제품 근거가
// 없는 사진(hqLoose)을 위스키마다 최대 HQ_PER 장 골라 미리보기와 목록을 scan/ 에 둔다(scan.mjs 와 같은 모양, key 는 ov-…).
// 사람(Claude)이 라벨을 보고 맞는 사진만 data/hq-pick.json 에 { id, ov: Openverse id } 로 적으면 scripts/hq/pick.mjs 가 처리한다.
// 환경 변수: HQ_MINUTES · HQ_PER(기본 6) · HQ_ONLY · OV_SKIP(앞에서 건너뛸 위스키 수, 이어 찾기)
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { freeLicense, inRejectList, rejectKeysFor } from '../lib/images.mjs';
import { hqLoose } from '../lib/hq.mjs';
import { missingTargets } from '../lib/image-status.mjs';
import { buildMatchIndex, matchWords, productTokens } from '../lib/match.mjs';
import { emptyReview } from '../lib/review.mjs';
import { getBuffer, getJson, UA } from '../sources/http.mjs';

const API = 'https://api.openverse.org/v1/images/';
const DEADLINE = Date.now() + Number(process.env.HQ_MINUTES ?? 120) * 60_000;
const PER = Number(process.env.HQ_PER ?? 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (p, d) => (existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : d);

/** Openverse 라이선스 → 조건 문서의 표기 (cc0 → CC0, pdm → Public domain, by-sa 2.0 → CC BY-SA 2.0) */
export function ovLicense(r) {
  const l = String(r.license ?? '').toLowerCase();
  if (l === 'cc0') return 'CC0';
  if (l === 'pdm') return 'Public domain';
  return `CC ${l.toUpperCase()}${r.license_version ? ` ${r.license_version}` : ''}`;
}

/** Openverse 검색어: 영문 이름 그대로, 결과가 적으면 브랜드 + 연수 + whisky */
export function ovQueries(w) {
  const name = String(w.name ?? '').replace(/[’']/g, "'");
  const qs = [name];
  const short = [w.brand, w.age ? `${w.age}` : '', 'whisky'].filter(Boolean).join(' ');
  if (short.toLowerCase() !== name.toLowerCase()) qs.push(short);
  return qs;
}

let gap = Number(process.env.OV_GAP_MS ?? 20000); // 익명 요청 한도가 낮아 20초에 한 번
async function search(q) {
  const url = `${API}?q=${encodeURIComponent(q)}&license=by,by-sa,cc0,pdm&license_type=commercial,modification&excluded_source=wikimedia&page_size=20&mature=false`;
  for (let t = 0; t < 6; t++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
    if (res.ok) return res.json();
    if (res.status === 429) {
      const h = Object.fromEntries([...res.headers].filter(([k]) => /rate|retry/i.test(k)));
      const wait = Math.min(Number(res.headers.get('retry-after') ?? 300), 3600);
      console.error(`[ov] 요청 한도(429) ${JSON.stringify(h)} — ${wait}초 쉼`);
      gap = Math.min(gap * 1.5, 90000);
      if (Date.now() + wait * 1000 > DEADLINE - 20 * 60_000) break;
      await sleep(wait * 1000);
      continue;
    }
    throw new Error(`HTTP ${res.status}`);
  }
  throw new Error('요청 한도가 풀리지 않음');
}

async function main() {
  const seed = (await readJson('data/flavor-seed.json', { whiskies: [] })).whiskies;
  const db = await readJson('data/images.json', { images: {} });
  const review = await readJson('data/image-review.json', emptyReview());
  const index = buildMatchIndex(seed);
  const only = (process.env.HQ_ONLY ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  let queue = only.length ? only.map((id) => seed.find((w) => w.id === id)).filter(Boolean) : missingTargets(seed, db, review, '');
  queue = queue.slice(Number(process.env.OV_SKIP ?? 0));
  await mkdir('scan/img', { recursive: true });
  const out = { at: new Date().toISOString(), source: 'openverse', whiskies: [], files: {}, notReached: [] };
  let looked = 0;
  let stop = false;
  for (const w of queue) {
    if (stop || Date.now() > DEADLINE - 20 * 60_000) { out.notReached.push(w.id); continue; }
    looked++;
    const seen = new Map();
    try {
      for (const q of ovQueries(w)) {
        const r = await search(q);
        for (const x of r?.results ?? []) seen.set(x.id, x);
        await sleep(gap);
        if (seen.size >= 8) break;
      }
    } catch (e) { console.error(`[ov] ${w.id}: ${e.message}`); out.notReached.push(w.id); stop = /한도/.test(e.message); continue; }
    const tokens = productTokens(w);
    const reject = rejectKeysFor(db, w.id);
    const brand = matchWords(w.brand ?? '');
    const cands = [];
    for (const x of seen.values()) {
      const lic = ovLicense(x);
      if (!freeLicense(lic)) continue;
      if ((x.height ?? 0) && x.height < 600) continue;
      if (inRejectList(reject, x.title ?? '', x.foreign_landing_url)) continue;
      const tags = (x.tags ?? []).map((t) => t.name);
      const text = matchWords(`${x.title ?? ''} ${tags.join(' ')}`);
      if (!brand.every((b) => text.includes(b))) continue;
      const m = hqLoose(w, { title: x.title ?? '', categories: tags, description: '' }, index);
      if (!m.ok) continue;
      const hit = tokens.filter((t) => text.includes(t)).length + (w.age && text.includes(String(w.age)) ? 2 : 0);
      cands.push({ x, key: `ov-${x.id.slice(0, 12)}`, strict: m.strict, why: m.why, hit, lic });
    }
    cands.sort((a, b) => b.strict - a.strict || b.hit - a.hit || (b.x.height ?? 0) - (a.x.height ?? 0));
    const top = cands.slice(0, PER);
    for (const c of top) {
      out.files[c.key] ??= {
        ov: c.x.id,
        title: c.x.title ?? '',
        w: c.x.width ?? 0,
        h: c.x.height ?? 0,
        license: c.lic,
        artist: String(c.x.creator ?? '').slice(0, 80),
        source: c.x.source ?? c.x.provider ?? '',
        page: c.x.foreign_landing_url,
        url: c.x.url,
        thumb: c.x.thumbnail,
      };
    }
    out.whiskies.push({ id: w.id, name: w.name, brand: w.brand, age: w.age ?? null, pool: seen.size, cands: top.map((c) => ({ key: c.key, strict: c.strict, why: c.why })) });
    if (looked % 25 === 0) console.log(`[ov] ${looked}/${queue.length}종, 후보 사진 ${Object.keys(out.files).length}장`);
  }
  let got = 0;
  for (const [key, f] of Object.entries(out.files)) {
    if (Date.now() > DEADLINE) { f.missing = true; continue; }
    try {
      await writeFile(`scan/img/${key}.jpg`, await getBuffer(f.thumb, { tries: 2, baseDelayMs: 5000, timeoutMs: 60000, headers: { 'User-Agent': UA } }));
      got++;
    } catch (e) { f.missing = true; console.error(`[ov] 미리보기 실패 ${key}: ${e.message.slice(0, 60)}`); }
    await sleep(800);
  }
  await writeFile('scan/scan.json', `${JSON.stringify(out, null, 1)}\n`);
  const withCands = out.whiskies.filter((x) => x.cands.length).length;
  const summary = `## Openverse 라벨 확인 후보 ${out.at.slice(0, 10)}\n${looked}종 살펴봄, 후보가 있는 위스키 ${withCands}종, 후보 사진 ${Object.keys(out.files).length}장(미리보기 ${got}장), 못 본 위스키 ${out.notReached.length}종`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`, { flag: 'a' });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch((e) => { console.error(e); process.exit(1); });
