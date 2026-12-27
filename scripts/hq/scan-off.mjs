#!/usr/bin/env node
// 사진 없는 위스키의 '라벨 확인 후보'를 Open Food Facts(사진 CC BY-SA 3.0)에서 모으기 (2026-12-26 사용자 요청:
// "사진 없는 것들 웹에서 찾아서 조건에 맞게"). 자동 수집은 제품명 글자가 딱 맞아야 붙여서("15", "12 ans" 같은 이름) 많이 놓쳤다.
// 수집 카탈로그(public/data/catalog.json)의 OFF 제품과 OFF 이름 검색에서 브랜드가 같고 연수가 맞는 제품의 앞면 사진을
// 위스키마다 최대 HQ_PER 장 골라 미리보기와 목록을 scan/ 에 둔다(key 는 off-바코드). 사람(Claude)이 라벨을 보고
// 맞는 것만 data/hq-pick.json 에 { id, off: 바코드 } 로 적으면 scripts/hq/pick.mjs 가 처리한다.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { frontImageUrl, IMAGE_LICENSE, inRejectList, rejectKeysFor } from '../lib/images.mjs';
import { missingTargets } from '../lib/image-status.mjs';
import { agesIn, matchWords, productTokens } from '../lib/match.mjs';
import { emptyReview } from '../lib/review.mjs';
import { getBuffer, getJson, UA } from '../sources/http.mjs';

const DEADLINE = Date.now() + Number(process.env.HQ_MINUTES ?? 120) * 60_000;
const PER = Number(process.env.HQ_PER ?? (process.env.OFF_RAW !== '0' ? 14 : 4));
const FIELDS = 'code,product_name,brands,image_front_url,image_front_small_url,selected_images,images';
// 2026-12-27 사용자 요청("잘린 사진은 조건에 맞는 품질로 대체"): 앞면 사진은 올린 사람이 라벨 쪽으로 자른 것이 많아
// 병 뚜껑·바닥이 잘린다. 같은 제품에 올라온 원본 사진(자르기 전, images 의 숫자 키)도 후보로 모은다.
const RAW = process.env.OFF_RAW !== '0';
const RAW_MAX = Number(process.env.OFF_RAW_MAX ?? 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (p, d) => (existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : d);
const NEG = /\b(gift|coffret|set|miniature|mini|5cl|50ml|tube|box|etui)\b/i;

/** OFF 제품이 이 위스키 후보인지: 브랜드 낱말이 모두 있고, 연수가 있으면 같은 연수만 있고, 연수가 없으면 제품 낱말이 하나라도 있음 */
export function offLoose(w, p) {
  const text = matchWords(`${p.brands ?? ''} ${p.product_name ?? ''}`);
  const brand = matchWords(w.brand ?? '');
  if (!brand.length || !brand.every((b) => text.includes(b))) return false;
  if (NEG.test(p.product_name ?? '')) return false;
  const name = matchWords(p.product_name ?? '');
  const { ages } = agesIn(name, new Set(brand));
  if (w.age) return ages.length > 0 && ages.every((a) => a === w.age);
  if (ages.length) return false;
  const toks = productTokens(w);
  return !toks.length || toks.some((t) => name.includes(t));
}

/** 제품 사진 폴더 (…/images/products/505/580/741/6948/front_de.4.400.jpg → …/images/products/505/580/741/6948) */
export function offImageDir(url) {
  const m = String(url ?? '').match(/^(https:\/\/images\.openfoodfacts\.org\/images\/products\/[0-9/]+?)\/[^/]+\.jpg$/);
  return m ? m[1] : null;
}

/** 올라온 원본 사진 번호들(자르기 전) — 최근 것부터 */
export const offRawIds = (p) => Object.keys(p?.images ?? {}).filter((k) => /^\d+$/.test(k)).sort((a, b) => Number(b) - Number(a));

/** 앞면 사진의 큰 원본 주소 (…/front_en.12.400.jpg → …/front_en.12.full.jpg) */
export const offFullUrl = (url) => String(url ?? '').replace(/\.(\d+)\.(?:100|200|400)\.jpg$/, '.$1.full.jpg');

async function main() {
  const seed = (await readJson('data/flavor-seed.json', { whiskies: [] })).whiskies;
  const db = await readJson('data/images.json', { images: {} });
  const review = await readJson('data/image-review.json', emptyReview());
  const catalog = (await readJson('public/data/catalog.json', { items: [] })).items.filter((x) => x.source === 'off');
  const only = (process.env.HQ_ONLY ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const queue = only.length ? only.map((id) => seed.find((w) => w.id === id)).filter(Boolean) : missingTargets(seed, db, review, '');
  await mkdir('scan/img', { recursive: true });
  const out = { at: new Date().toISOString(), source: 'off', whiskies: [], files: {}, notReached: [] };
  let looked = 0;
  for (const w of queue) {
    if (Date.now() > DEADLINE - 10 * 60_000) { out.notReached.push(w.id); continue; }
    looked++;
    const codes = new Set(catalog.filter((o) => offLoose(w, { brands: o.brand, product_name: o.name })).flatMap((o) => o.barcode ?? []));
    const products = [];
    for (const code of [...codes].slice(0, 6)) {
      try { const r = await getJson(`https://world.openfoodfacts.org/api/v2/product/${code}?fields=${FIELDS}`, { tries: 2, baseDelayMs: 5000, headers: { 'User-Agent': UA } }); if (r?.product) products.push(r.product); } catch { /* 없는 바코드 */ }
      await sleep(700);
    }
    try {
      const r = await getJson(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(w.name)}&search_simple=1&json=1&page_size=12&fields=${FIELDS}`, { tries: 2, baseDelayMs: 15000, headers: { 'User-Agent': UA } });
      products.push(...(r?.products ?? []));
    } catch (e) { console.error(`[off] ${w.id}: ${e.message.slice(0, 60)}`); }
    await sleep(6500); // 검색은 분당 10회 이하
    const reject = rejectKeysFor(db, w.id);
    const seen = new Set();
    const top = [];
    for (const p of products) {
      if (!p?.code || seen.has(p.code)) continue;
      seen.add(p.code);
      const img = frontImageUrl(p);
      if (!img || !offLoose(w, p)) continue;
      const page = `https://world.openfoodfacts.org/product/${p.code}`;
      if (inRejectList(reject, page)) continue;
      const key = `off-${p.code}`;
      const title = `${p.brands ?? ''} ${p.product_name ?? ''}`.trim();
      out.files[key] ??= { off: p.code, title, license: IMAGE_LICENSE, artist: 'Open Food Facts 기여자', page, url: offFullUrl(img), thumb: p.image_front_small_url || img };
      top.push(key);
      if (RAW) for (const n of offRawIds(p).slice(0, RAW_MAX)) {
        const base = offImageDir(img);
        if (!base) break;
        const rk = `off-${p.code}-${n}`;
        out.files[rk] ??= { off: p.code, img: n, title, license: IMAGE_LICENSE, artist: 'Open Food Facts 기여자', page, url: `${base}/${n}.jpg`, thumb: `${base}/${n}.400.jpg` };
        top.push(rk);
      }
      if (top.length >= PER) break;
    }
    out.whiskies.push({ id: w.id, name: w.name, brand: w.brand, age: w.age ?? null, pool: seen.size, cands: top.map((key) => ({ key })) });
    if (looked % 25 === 0) console.log(`[off] ${looked}/${queue.length}종, 후보 ${Object.keys(out.files).length}장`);
  }
  let got = 0;
  for (const [key, f] of Object.entries(out.files)) {
    try { await writeFile(`scan/img/${key}.jpg`, await getBuffer(f.img ? f.thumb : f.url.replace('.full.jpg', '.400.jpg'), { tries: 2, baseDelayMs: 3000, timeoutMs: 30000, headers: { 'User-Agent': UA } })); got++; } catch {
      try { await writeFile(`scan/img/${key}.jpg`, await getBuffer(f.thumb, { tries: 2, timeoutMs: 30000, headers: { 'User-Agent': UA } })); got++; } catch { f.missing = true; }
    }
    await sleep(300);
  }
  await writeFile('scan/scan.json', `${JSON.stringify(out, null, 1)}\n`);
  const summary = `## Open Food Facts 라벨 확인 후보 ${out.at.slice(0, 10)}\n${looked}종 살펴봄, 후보가 있는 위스키 ${out.whiskies.filter((x) => x.cands.length).length}종, 후보 사진 ${Object.keys(out.files).length}장(미리보기 ${got}장), 못 본 위스키 ${out.notReached.length}종`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`, { flag: 'a' });
}

if (import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1] ?? '').href) main().catch((e) => { console.error(e); process.exit(1); });
