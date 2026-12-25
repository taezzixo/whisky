// 사진 검수 대기 목록 (2026-12-25 사용자 요청: 새로 찾은 사진은 바로 배포하지 않고, 승인한 것만 사이트에 반영).
// 두 수집기(fetch-images, fetch-hq-images)는 찾은 사진을 data/review-img/ 에 두고 data/image-review.json 의 pending 에 적는다.
// 사이트(public/img/w, data/images.json, public/data/whiskies.json)는 scripts/review-images.mjs 로 승인할 때만 바뀐다.
// 순수 함수만 둔다(테스트 대상: review.test.mjs).

export const REVIEW_DIR = 'data/review-img';
export const emptyReview = () => ({ pending: {}, decided: [] });

/** 검수 대기용 파일 경로: data/review-img/<id에서 seed- 뺀 것>.<확장자> */
export const reviewFile = (id, ext) => `${REVIEW_DIR}/${id.replace(/^seed-/, '')}.${ext}`;

/** 후보 한 장을 대기 목록에 넣는다 (같은 위스키에 이미 후보가 있으면 새 후보로 바꾼다) */
export function addPending(review, id, entry) {
  review.pending ??= {};
  review.pending[id] = { ...entry };
  return review;
}

/**
 * 승인·거절을 반영한다. 파일 작업은 돌려준 목록대로 호출한 쪽이 한다.
 * @param db data/images.json 내용 (images, reject …)
 * @param review data/image-review.json 내용
 * @param decision { approve: id[], reject: id[] }
 * @param fileFor (id, entry) => 사이트에 둘 파일 경로 (예: img/w/<id>.webp)
 * @returns { approved, rejected, unknown, copies: [{from, to}], removes: string[] }
 */
export function applyReview(db, review, { approve = [], reject = [] } = {}, fileFor, today = new Date().toISOString().slice(0, 10)) {
  db.images ??= {};
  db.reject ??= [];
  review.pending ??= {};
  review.decided ??= [];
  const out = { approved: [], rejected: [], unknown: [], copies: [], removes: [] };
  const used = (file, except) => Object.entries(db.images).some(([k, v]) => k !== except && v.file === file);

  for (const id of approve) {
    const p = review.pending[id];
    if (!p) { out.unknown.push(id); continue; }
    const file = fileFor(id, p);
    const old = db.images[id]?.file;
    const { file: from, kind, title, at, replaces, ...meta } = p;
    db.images[id] = { file, ...meta, at: today, reviewed: today };
    out.copies.push({ from, to: `public/${file}` });
    out.removes.push(from);
    if (old && old !== file && !used(old, id)) out.removes.push(`public/${old}`);
    delete review.pending[id];
    delete db.misses?.[id];
    review.decided.push({ id, decision: 'approved', title: title ?? p.product, at: today });
    out.approved.push(id);
  }
  for (const id of reject) {
    const p = review.pending[id];
    if (!p) { out.unknown.push(id); continue; }
    // 이 위스키에서는 다시 고르지 않는다 (다른 위스키에는 맞는 사진일 수 있어 위스키별로 막는다)
    for (const key of new Set([p.title, p.product])) if (key && !db.reject.some((r) => r?.id === id && r.key === key)) db.reject.push({ id, key });
    out.removes.push(p.file);
    delete review.pending[id];
    review.decided.push({ id, decision: 'rejected', title: p.title ?? p.product, at: today });
    out.rejected.push(id);
  }
  return out;
}
