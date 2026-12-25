// 실제 위스키 사진 — Open Food Facts 제품 사진(CC BY-SA 3.0, 사용자 기여)과 위키미디어 공용 자유 라이선스 사진만 쓴다.
// 쇼핑몰·리뷰 사이트·허락 없는 공식 홈페이지 사진은 쓰지 않는다.
// 순수 함수만 둔다(테스트 대상). 제품이 맞는지는 match.mjs 의 matchImage 가 판단한다(2026-12-25 강화).
import { normName } from './normalize.mjs';
import { buildMatchIndex, matchImage } from './match.mjs';

export const IMAGE_LICENSE = 'CC BY-SA 3.0';
export const IMAGE_CREDIT = 'Open Food Facts 기여자';

const firstToken = (s = '') => normName(s).split(' ').find((t) => t.length >= 3) ?? '';

/**
 * (기초 검사) 브랜드·숙성연수만 본다. 수집기는 이것 대신 match.mjs 의 matchImage 를 쓴다.
 * - 브랜드(또는 이름 첫 단어)가 제품명·브랜드에 들어 있어야 한다
 * - 시드에 숙성 연수가 있으면 제품명에도 같은 숫자가 있어야 하고, 다른 연수가 적혀 있으면 안 된다
 */
export function imageMatches(w, product) {
  const hay = ` ${normName(`${product.product_name ?? ''} ${product.brands ?? ''}`)} `;
  const brand = firstToken(w.brand ?? w.name);
  if (!brand || !hay.includes(brand)) return false;
  const ages = [...hay.matchAll(/ (\d{1,2}) /g)].map((m) => Number(m[1])).filter((n) => n >= 3 && n <= 50);
  if (w.age) return ages.includes(w.age) && ages.every((a) => a === w.age);
  return ages.length === 0 || /nas|no age/.test(hay);
}

/** 제품 JSON에서 앞면 사진 400px 주소 */
export function frontImageUrl(product) {
  const sel = product.selected_images?.front?.display;
  return product.image_front_url || sel?.en || sel?.fr || (sel && Object.values(sel)[0]) || null;
}

export const imageFile = (id, ext = 'jpg') => `img/w/${id.replace(/^seed-/, '')}.${ext}`;

/** 규격 사진 파일 (2026-12-25): public/img/w/{id에서 seed- 뺀 것}-450.webp, -1000.webp */
export const sizedFiles = (id) => {
  const base = `img/w/${id.replace(/^seed-/, '')}`;
  return { 450: `${base}-450.webp`, 1000: `${base}-1000.webp` };
};

/** 사용자 제공 캡처(출처·라이선스 미확인 → 사용권 불명) */
export const isUserCapture = (im) => im?.credit === '사용자 제공 이미지' || im?.rights === 'unknown';

/** 위키미디어 공용 파일 제목 → 비교용 문구 ("File:GlenfiddichSpecialReserve12Years.jpg" → "Glenfiddich Special Reserve 12 Years") */
export function commonsTitleText(title = '') {
  return String(title)
    .replace(/^File:/i, '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2');
}

/** 자유 이용 가능한 라이선스만 (CC BY, CC BY-SA, CC0, 퍼블릭 도메인) */
export function freeLicense(name = '') {
  const n = String(name).toLowerCase();
  if (/nc|nd|fair use|non-free/.test(n)) return false;
  return /^cc[ -]by|^cc0|public domain|^pd/.test(n);
}

/** 위키미디어 공용 검색 결과 한 장의 판단 근거: 파일 제목 + 분류 + 설명 (extmetadata Categories·ImageDescription·ObjectName) */
export function commonsEvidence(page) {
  const m = page.imageinfo?.[0]?.extmetadata ?? {};
  const cats = [...(page.categories ?? []).map((c) => c.title ?? c), ...String(m.Categories?.value ?? '').split('|')].map((c) => String(c).replace(/^Category:/, '')).filter(Boolean);
  return { title: page.title, categories: cats, description: stripHtml(`${m.ImageDescription?.value ?? ''} ${m.ObjectName?.value ?? ''}`) };
}

/** Open Food Facts 제품의 판단 근거: 제품명 + 브랜드 + 분류, 바코드로 찾았는지 */
export function offEvidence(product, barcode = false) {
  return {
    title: `${product.product_name ?? ''} ${product.brands ?? ''}`.trim(),
    categories: [...(product.categories_tags ?? []), product.categories ?? ''].filter(Boolean),
    description: product.generic_name ?? '',
    barcode,
  };
}

/**
 * 수동 제외 목록(images.json 의 reject, hq.reject)에서 위스키 id에 해당하는 열쇠(위키미디어 파일 제목·제품 주소).
 * 문자열 항목은 모든 위스키에서 제외(위스키가 아닌 사진), { id, key } 항목은 그 위스키에서만 제외
 * (다른 제품 사진 — 그 사진이 맞는 다른 위스키가 있을 수 있다).
 */
export function rejectKeysFor(db, id) {
  return [...(db?.reject ?? []), ...(db?.hq?.reject ?? [])].flatMap((r) => (typeof r === 'string' ? [r] : r?.id === id ? [r.key] : []));
}

/** 비교용 열쇠: 파일 설명 주소·밑줄 제목·공백 제목을 같은 꼴로 ("https://commons…/wiki/File:A_b.jpg" → "File:A b.jpg") */
export function rejectKey(k = '') {
  let s = String(k);
  try { s = decodeURIComponent(s); } catch { /* 그대로 */ }
  return s.replace(/^https?:\/\/commons\.wikimedia\.org\/wiki\//, '').replace(/_/g, ' ').trim();
}

/** 제외 열쇠 목록 안에 keys 중 하나가 있는지 */
export const inRejectList = (list = [], ...keys) => {
  const set = new Set(list.map(rejectKey));
  return keys.some((k) => k && set.has(rejectKey(k)));
};

export const isRejected = (db, id, ...keys) => inRejectList(rejectKeysFor(db, id), ...keys);

/** 위키미디어 공용 검색 결과에서 가장 알맞은 사진 1장 (세로로 긴 병 사진 우선) */
export function pickCommons(w, pages = [], index = buildMatchIndex([w]), db = null) {
  const cand = pages
    .map((p) => ({ p, ii: p.imageinfo?.[0] }))
    .filter(({ p, ii }) => ii && /^image\/(jpeg|png|webp)$/.test(ii.mime) && freeLicense(ii.extmetadata?.LicenseShortName?.value) && !isRejected(db, w.id, p.title, ii.descriptionurl) && matchImage(w, commonsEvidence(p), index).ok)
    .sort((a, b) => b.ii.height / b.ii.width - a.ii.height / a.ii.width);
  return cand[0] ?? null;
}

export const stripHtml = (s = '') => String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** 사진 정보를 도감 위스키에 붙인다 (data/images.json → whiskies.json) */
export function attachImages(whiskies, db) {
  return whiskies.map((w) => {
    const im = db?.images?.[w.id];
    if (!im) return w;
    const image = { src: im.file, credit: im.credit, license: im.license, url: im.product };
    if (im.cutout) Object.assign(image, { cutout: true, w: im.w, h: im.h }); // 배경을 지운 병 사진 (볼록 효과)
    else if (im.w && im.h) Object.assign(image, { w: im.w, h: im.h });
    // 크기별 파일(작은 것부터): srcset 의 w 값은 실제 이미지 폭
    if (im.sizes?.length > 1) image.srcset = im.sizes.map((s) => ({ src: s.file, w: s.w }));
    if (isUserCapture(im)) image.rights = 'unknown';
    return { ...w, image };
  });
}
