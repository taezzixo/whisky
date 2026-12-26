// 도감 798종 사진 상태 정리 (2026-12-25 사용자 요청, 3단계). 순수 함수만 둔다(테스트 대상).
import { isUserCapture } from './images.mjs';

export const STATUS = {
  ok: '정상',
  low: '사진은 맞지만 품질 낮음',
  unknown: '사용권 불명',
  removed: '다른 제품이라 내림',
  none: '사진 없음',
};

/** 품질이 낮다고 보는 사진 메모(images.json 의 note, 사진을 직접 보고 적음) */
const LOW_NOTES = new Set(['box', 'back', 'barcode', 'closeup', 'multi', 'glass', 'with-box', 'mini', 'hand', 'shelf', 'glare', 'lowres', 'cut']);
/** 상자·뒷면·바코드만 나온 사진 */
export const BOX_NOTES = new Set(['box', 'back', 'barcode']);

/**
 * 위스키 한 종의 사진 상태.
 * @returns {{ status: string, key: keyof STATUS, size: string, credit: string, license: string, url: string, note: string }}
 */
export function imageStatus(w, db, review = {}) {
  const im = db.images?.[w.id];
  const kinds = db.noteKinds ?? {};
  const notes = [];
  const pending = review.pending?.[w.id];
  if (pending) notes.push(`검수 대기 사진 있음(${pending.title ?? pending.product})`);
  if (!im) {
    const rm = db.removed?.[w.id];
    if (rm) return { key: 'removed', status: STATUS.removed, size: '', credit: '', license: '', url: '', note: [`${rm.reason}: ${rm.title} (${rm.at} 내림)`, ...notes].join(' / ') };
    return { key: 'none', status: STATUS.none, size: '', credit: '', license: '', url: '', note: notes.join(' / ') };
  }
  const sizes = im.sizes?.length ? im.sizes : [{ w: im.w, h: im.h }];
  const size = sizes.filter((s) => s.w && s.h).map((s) => `${s.w}×${s.h}`).join(', ');
  const big = sizes[sizes.length - 1] ?? {};
  let key = 'ok';
  if (isUserCapture(im)) key = 'unknown';
  else {
    if (im.note && LOW_NOTES.has(im.note)) notes.unshift(kinds[im.note] ?? im.note);
    if (im.bg) notes.push(`원래 배경 유지${im.bgWhy ? `(${im.bgWhy})` : ''}`);
    if (big.h && big.h < 450) notes.push(`원본이 작음(높이 ${big.h}px)`);
    if ((im.note && LOW_NOTES.has(im.note)) || (big.h && big.h < 450)) key = 'low';
  }
  if (key === 'unknown') notes.unshift('사용자 제공 캡처, 출처·라이선스 미확인');
  return { key, status: STATUS[key], size, credit: im.credit ?? '', license: im.license ?? '', url: im.product ?? im.source ?? '', note: notes.join(' / ') };
}

/**
 * 사용 허락을 요청할 후보: 사진이 없거나 사용권이 불명인 위스키 중 국내 판매·면세 제품을 앞에.
 * 순서: 국내가+면세가 → 국내가 → 면세가 → 가격 정보 있음, 같은 순위 안에서는 시드 순서(주요 병이 앞).
 */
/** 판매처 순위: 0 국내가+면세가, 1 국내가, 2 면세가, 3 가격 정보만, 9 없음 */
export function saleRank(w) {
  const kr = w.prices?.some((p) => p.where === 'kr');
  const df = w.dutyFree || w.prices?.some((p) => p.where === 'dutyfree');
  if (kr && df) return 0;
  if (kr) return 1;
  if (df) return 2;
  return w.price ? 3 : 9;
}

/**
 * 사진을 새로 찾을 대상(2026-12-25 사용자 요청 「사진 없음 제품 사진상태 업데이트」):
 * 사진 없음·다른 제품이라 내림 중 검수 대기에 없는 것, 판매처 순위(국내·면세 먼저) → 시드 순서.
 * since(YYYY-MM-DD)를 주면 그날 이후 이미 못 찾은 것은 빼서, 여러 번 나눠 돌려도 이어서 찾는다.
 */
export function missingTargets(seed, db, review = {}, since = '') {
  const misses = db.hq?.misses ?? {};
  return seed
    .map((w, i) => ({ w, i, r: saleRank(w), st: imageStatus(w, db).key }))
    .filter((x) => (x.st === 'none' || x.st === 'removed') && !review.pending?.[x.w.id])
    .filter((x) => !since || !(misses[x.w.id] >= since)) // 이번 묶음 작업에서 이미 살펴본 것(since 이후 못 찾음)은 건너뜀
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.w);
}

export function permissionCandidates(seed, db, n = 50) {
  const rank = saleRank;
  return seed
    .map((w, i) => ({ w, i, r: rank(w), st: imageStatus(w, db).key }))
    .filter((x) => ['none', 'removed', 'unknown'].includes(x.st) && x.r < 9)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, n)
    .map((x) => ({ w: x.w, status: STATUS[x.st], where: ['국내·면세', '국내', '면세', '가격 정보만'][x.r] }));
}
