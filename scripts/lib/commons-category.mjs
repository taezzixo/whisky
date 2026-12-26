// 위키미디어 공용 브랜드 분류(카테고리)에서 사진 목록 모으기 (fetch-hq-images.mjs, hq/scan.mjs 공용).
import { getMediaWiki, UA } from '../sources/http.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 분류(카테고리)로 찾기 — 위키미디어 검색(CirrusSearch)이 GitHub Actions에서 "too busy"로 계속 막힐 때 쓰는 길(2026-12-25).
// 분류 목록은 검색 서버를 쓰지 않는다. 브랜드 분류와 그 아래 브랜드 이름이 든 하위 분류 1단계의 파일만 본다.
const II = 'prop=imageinfo&iiprop=url|size|mime|extmetadata&iiextmetadatafilter=LicenseShortName|Artist|ImageDescription|ObjectName|Categories';
const brandPool = new Map();
export async function members(cat, type) {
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
export function categoryNames(w) {
  const b = (w.brand ?? w.name).replace(/^The /, '').trim();
  const d = (w.distillery ?? '').replace(/^The /, '').trim();
  const names = [b, `${b} (whisky)`, `${b} (whiskey)`, `${b} whisky`, `${b} whiskey`, `${b} bottles`, `The ${b}`];
  if (d && d !== b) names.push(d, `${d} distillery`, `${d} Distillery`, `${d} (whisky)`);
  else names.push(`${b} distillery`, `${b} Distillery`);
  return [...new Set(names)];
}
export async function categoryPages(w) {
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

