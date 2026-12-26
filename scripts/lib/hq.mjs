// 고화질 병 사진(배경 제거) 하루 일정량 수집 — 순수 함수만 둔다(테스트 대상).
// 기준(2026-11-18 사용자 요청): 햇빛·반사·그을림 없는 선명한 사진, 병 1개만, 자유 라이선스 원본.
import { commonsEvidence, commonsTitleText, freeLicense, inRejectList } from './images.mjs';
import { agesIn, buildMatchIndex, matchImage, matchWords, productTokens } from './match.mjs';

export const HQ_RETRY_DAYS = 30;

/** 병 1개 사진이 아닐 가능성이 큰 제목 (증류소·잔·상자·여러 병·진열대 등) */
const NEGATIVE =
  /\b(distiller(y|ies)|stills?|warehouse|glass(es)?|dram|box(ed)?|gift|tube|set|collection|bottles|shelf|shelves|bar|map|logo|advert|poster|sign|label only|cork|cap|tasting|flight|miniatures?|empty|leer|tour|visitor|building|bay|statue|marker)\b/i;

/** 제품 낱말 (예: Ardbeg Uigeadail → uigeadail). 기준은 match.mjs 의 productTokens */
export const expressionTokens = (w) => productTokens(w);

/**
 * 이 위스키의 단독 병 사진처럼 보이는지 (2026-12-25 강화: 두 수집기 공통 기준 match.mjs 의 matchImage).
 *  - 금지어(증류소·잔·상자·여러 병 등)가 없어야 한다 (고화질 수집만의 추가 조건)
 *  - 브랜드·숙성연수, 위스키 사진이라는 근거, 다른 제품명 없음, 제품 고유 낱말 (matchImage)
 * @param ev 파일 제목(문자열) 또는 { title, categories, description }
 */
export function hqTitleOk(w, ev, index = buildMatchIndex([w])) {
  const e = typeof ev === 'string' ? { title: ev } : ev;
  if (NEGATIVE.test(commonsTitleText(e.title))) return false;
  return matchImage(w, e, index, { ageFromLabel: true }).ok;
}

/** 제목·설명만으로는 숙성연수를 확인할 수 없어 사람이 라벨을 봐야 하는 후보인지 */
export function hqNeedsLabelCheck(w, ev, index = buildMatchIndex([w])) {
  const e = typeof ev === 'string' ? { title: ev } : ev;
  return Boolean(matchImage(w, e, index, { ageFromLabel: true }).labelCheck);
}

/**
 * 오늘 처리할 위스키 순서.
 *  1순위: 사용자 제공 캡처(출처·라이선스 미확인) → 자유 라이선스로 바꾸는 게 가장 급하다
 *  2순위: 배경이 있는 일반 사진(작고 배경이 섞임)
 *  3순위: 사진 없음
 * 같은 순위 안에서는 국내 판매·면세 가격이 있는 위스키(많이 찾는 병)를 앞에.
 * 이미 고화질(hq)인 것, 30일 안에 못 찾은 것, 검수 대기 중인 것(pending)은 뺀다.
 */
export function hqQueue(seed, db, now = Date.now(), pending = {}) {
  const images = db?.images ?? {};
  const misses = db?.hq?.misses ?? {};
  const rank = (w) => {
    const im = images[w.id];
    if (im?.hq) return -1;
    if (!im) return 3;
    if (im.credit === '사용자 제공 이미지') return 1;
    if (!im.cutout) return 2;
    return -1; // 다른 경로로 만든 누끼는 건드리지 않는다
  };
  return seed
    .map((w, i) => ({ w, i, r: rank(w), popular: w.prices?.length || w.price ? 0 : 1 }))
    .filter((x) => x.r > 0 && !pending[x.w.id] && !(misses[x.w.id] && now - Date.parse(misses[x.w.id]) < HQ_RETRY_DAYS * 864e5))
    .sort((a, b) => a.r - b.r || a.popular - b.popular || a.i - b.i)
    .map((x) => x.w);
}

/** 위키미디어 공용 검색어 (브랜드+연수, 전체 이름) */
export function hqQueries(w) {
  const brand = (w.brand ?? w.name).replace(/^The /, '');
  const name = w.name.replace(/^The /, '');
  return w.age ? [...new Set([`${brand} ${w.age}`, name])] : [name]; // 연수가 없으면 브랜드만으로는 찾지 않는다
}

/** 검색 결과 → 후보(최대 n장): 자유 라이선스, 세로로 긴 고해상도, 제품 일치(제목·분류·설명), 수동 제외 목록 밖 */
export function hqCandidates(w, pages = [], reject = [], n = 3, index = buildMatchIndex([w])) {
  return pages
    .map((p) => ({ title: p.title, ii: p.imageinfo?.[0], ev: commonsEvidence(p) }))
    .filter(({ title, ii, ev }) =>
      ii &&
      /^image\/(jpeg|png)$/.test(ii.mime) &&
      freeLicense(ii.extmetadata?.LicenseShortName?.value) &&
      ii.height >= 1200 &&
      ii.height >= ii.width * 1.4 &&
      !inRejectList(reject, title, ii.descriptionurl) &&
      hqTitleOk(w, ev, index),
    )
    .map((c) => ({ ...c, labelCheck: hqNeedsLabelCheck(w, c.ev, index) }))
    .sort((a, b) => a.labelCheck - b.labelCheck || b.ii.height - a.ii.height) // 연수까지 글로 확인된 사진 먼저
    .slice(0, n);
}

/** 후보가 없을 때 이유 세기(보고용): 검색 결과 각 장이 처음 걸린 조건 */
export function hqRejectReasons(w, pages = [], reject = [], index = buildMatchIndex([w])) {
  const out = {};
  const bump = (k) => { out[k] = (out[k] ?? 0) + 1; };
  for (const p of pages) {
    const ii = p.imageinfo?.[0];
    if (!ii || !/^image\/(jpeg|png)$/.test(ii.mime)) bump('사진 파일 아님');
    else if (!freeLicense(ii.extmetadata?.LicenseShortName?.value)) bump('자유 라이선스 아님');
    else if (inRejectList(reject, p.title, ii.descriptionurl)) bump('거절 목록');
    else if (!hqTitleOk(w, commonsEvidence(p), index)) bump('제품이 맞는지 확인 안 됨');
    else if (ii.height < 1200 || ii.height < ii.width * 1.4) bump('해상도 낮음·가로 사진');
    else bump('기타');
  }
  return out;
}

/** 내려받을 주소: 폭이 1280px보다 크면 위키미디어 표준 1280px 판(요청 제한이 덜하고 충분히 선명), 아니면 원본 */
export function hqDownloadUrl(ii) {
  const url = String(ii.url).split('?')[0];
  if (ii.width <= 1280) return url;
  const file = url.split('/').pop();
  return `${url.replace('/wikipedia/commons/', '/wikipedia/commons/thumb/')}/1280px-${file}`;
}

/**
 * 배경 제거 결과 품질 검사 (scripts/hq/cutout.py 가 재는 값).
 *  objects   덩어리 수 — 병 1개만
 *  glare     병 안에서 하얗게 날아간 비율(%) — 햇빛·반사광
 *  sheen     병 안에서 밝고 색이 빠진 얼룩 비율(%) — 창문·조명 반사
 *            (2026-11-18 측정: 눈으로 통과시킨 4장 ≤1.06, 천장 조명이 비친 아벨라워 1.22, 창문 반사 13)
 *            사용자 기준이 '반사·그을림 없는 사진'이라 엄격하게 둔다: 덜 모이더라도 깔끔한 사진만
 *  srcH      원본에서 병 높이(px) — 선명도
 *  ratio     폭/높이 — 병 모양
 *  edge      병이 사진 가장자리에 닿음 — 잘린 병
 *  fill      병 영역/외곽 상자 — 상자·여러 병이 붙은 덩어리 거르기
 *  coverage  병 영역/사진 전체 — 배경 제거 실패(통째로 남음) 거르기
 */
export function hqQuality(m) {
  const why = [];
  if (m.objects !== 1) why.push(`덩어리 ${m.objects}개`);
  if (m.glare >= 1.0) why.push(`날아간 부분 ${m.glare}%`);
  if ((m.sheen ?? 0) >= 1.2) why.push(`반사 얼룩 ${m.sheen}%`);
  if (m.srcH < 900) why.push(`병 높이 ${m.srcH}px`);
  if (m.ratio < 0.18 || m.ratio > 0.62) why.push(`비율 ${m.ratio}`);
  if (m.edge) why.push('가장자리에서 잘림');
  if (m.fill < 0.45) why.push(`채움 ${m.fill}`);
  if (m.coverage > 0.85) why.push('배경 제거 실패');
  return { ok: why.length === 0, why };
}

/** 눈으로 라벨을 확인할 후보로 넓게 볼 때 받아 주는 탈락 이유 (글만으로 제품을 못 가렸을 뿐, 다른 제품이라는 근거는 없음) */
const LOOSE_OK = /^(숙성연수 확인 불가|제품 고유 낱말 없음|고유 낱말 없는 위스키인데|제목만으로는|위스키 사진이라는 근거 없음|라벨로 숙성연수)/;

/**
 * 라벨을 눈으로 확인할 후보(2026-12-26 사용자 요청: 사진 없는 위스키를 더 찾기).
 * 브랜드가 맞고, 다른 숙성연수·다른 제품명·독립 병입·병이 아닌 대상·여러 병/상자 같은 근거가 없는 사진만.
 * 이 후보는 검수 대기에 넣기 전에 사람(Claude)이 라벨을 보고 제품명·연수를 확인한다(scripts/hq/pick.mjs).
 * @returns {{ ok: boolean, strict: boolean, why: string }}
 */
export function hqLoose(w, ev, index = buildMatchIndex([w])) {
  const e = typeof ev === 'string' ? { title: ev } : ev;
  if (NEGATIVE.test(commonsTitleText(e.title))) return { ok: false, strict: false, why: '여러 병·상자·증류소 등' };
  const m = matchImage(w, e, index, { ageFromLabel: true });
  if (m.ok) return { ok: true, strict: !m.labelCheck, why: m.why };
  if (!LOOSE_OK.test(m.why)) return { ok: false, strict: false, why: m.why };
  // 제목에 다른 연수가 적혀 있으면(Macallan 18 years → Macallan 12 후보 아님) 뺀다
  const words = matchWords(commonsTitleText(e.title));
  const { ages } = agesIn(words, new Set(matchWords(w.brand ?? '')));
  if (ages.some((a) => a !== w.age)) return { ok: false, strict: false, why: '다른 숙성연수' };
  return { ok: true, strict: false, why: m.why };
}

/** 고화질 기준을 못 넘은 이유 → 상태표에서 '품질 낮음'으로 보일 메모(image-status.mjs 의 LOW_NOTES) */
export function qualityNote(why = []) {
  const s = why.join(' ');
  if (/덩어리/.test(s)) return 'multi';
  if (/잘림/.test(s)) return 'cut';
  if (/날아간|반사/.test(s)) return 'glare';
  if (/병 높이/.test(s)) return 'lowres';
  return 'glare';
}
