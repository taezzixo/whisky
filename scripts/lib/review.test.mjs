import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPending, applyReview, emptyReview, reviewFile } from './review.mjs';

const entry = (over = {}) => ({ file: 'data/review-img/ardbeg-an-oa.webp', kind: 'hq', title: 'File:Ardbeg An Oa.jpg', source: 's', product: 'https://commons.wikimedia.org/wiki/File:Ardbeg_An_Oa.jpg', credit: 'c', license: 'CC BY-SA 4.0', cutout: true, w: 300, h: 1000, at: '2026-12-25', ...over });

test('검수 대기: 새로 찾은 사진은 사이트 목록(images)에 들어가지 않는다', () => {
  const db = { images: {} };
  const review = addPending(emptyReview(), 'seed-ardbeg-an-oa', entry());
  assert.equal(reviewFile('seed-ardbeg-an-oa', 'webp'), 'data/review-img/ardbeg-an-oa.webp');
  assert.deepEqual(Object.keys(review.pending), ['seed-ardbeg-an-oa']);
  assert.deepEqual(db.images, {});
});

test('승인한 것만 사이트에 반영, 거절은 다시 고르지 않게 기록', () => {
  const db = { images: { 'seed-x': { file: 'img/w/x.jpg' } }, misses: { 'seed-ardbeg-an-oa': '2026-12-01' } };
  const review = emptyReview();
  addPending(review, 'seed-ardbeg-an-oa', entry());
  addPending(review, 'seed-x', entry({ file: 'data/review-img/x.webp', title: 'File:X.jpg', replaces: 'img/w/x.jpg' }));
  addPending(review, 'seed-y', entry({ file: 'data/review-img/y.jpg', title: 'File:Y wrong.jpg' }));
  const res = applyReview(db, review, { approve: ['seed-ardbeg-an-oa', 'seed-x', 'seed-zzz'], reject: ['seed-y'] }, (id) => `img/w/${id.slice(5)}.webp`, '2026-12-26');
  assert.deepEqual(res.approved, ['seed-ardbeg-an-oa', 'seed-x']);
  assert.deepEqual(res.rejected, ['seed-y']);
  assert.deepEqual(res.unknown, ['seed-zzz']);
  assert.equal(db.images['seed-ardbeg-an-oa'].file, 'img/w/ardbeg-an-oa.webp');
  assert.equal(db.images['seed-ardbeg-an-oa'].license, 'CC BY-SA 4.0');
  assert.equal(db.images['seed-ardbeg-an-oa'].kind, undefined); // 검수용 칸은 남기지 않는다
  assert.equal(db.images['seed-ardbeg-an-oa'].reviewed, '2026-12-26');
  assert.equal(db.misses['seed-ardbeg-an-oa'], undefined);
  assert.ok(res.removes.includes('public/img/w/x.jpg')); // 바뀐 위스키의 옛 사진은 지운다
  assert.ok(db.reject.some((r) => r.id === 'seed-y' && r.key === 'File:Y wrong.jpg'));
  assert.equal(db.images['seed-y'], undefined);
  assert.deepEqual(review.pending, {});
  assert.equal(review.decided.length, 3);
});

test('제외 목록: 문자열은 모든 위스키, { id, key }는 그 위스키만', async () => {
  const { isRejected, rejectKeysFor } = await import('./images.mjs');
  const db = { reject: ['File:Statue.jpg', { id: 'seed-a', key: 'File:Four_Roses_Bourbon.jpg' }], hq: { reject: ['File:Old.jpg'] } };
  assert.deepEqual(rejectKeysFor(db, 'seed-a'), ['File:Statue.jpg', 'File:Four_Roses_Bourbon.jpg', 'File:Old.jpg']);
  assert.equal(isRejected(db, 'seed-b', 'File:Four_Roses_Bourbon.jpg'), false); // 다른 위스키에는 맞는 사진일 수 있다
  assert.equal(isRejected(db, 'seed-b', 'File:Statue.jpg'), true);
  assert.equal(isRejected(db, 'seed-a', 'File:Four Roses Bourbon.jpg'), true); // API 제목은 공백
  assert.equal(isRejected(db, 'seed-a', 'https://commons.wikimedia.org/wiki/File:Four_Roses_Bourbon.jpg'), true); // 설명 주소
});
