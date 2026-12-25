import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageStatus, missingTargets, permissionCandidates, STATUS } from './image-status.mjs';

const db = {
  noteKinds: { box: '상자만 나옴' },
  removed: { 'seed-r': { at: '2026-12-25', reason: '다른 제품 사진', title: 'File:X.jpg' } },
  images: {
    'seed-ok': { file: 'img/w/ok-1000.webp', credit: 'A', license: 'CC BY-SA 3.0', product: 'u', cutout: true, sizes: [{ w: 123, h: 450 }, { w: 273, h: 1000 }] },
    'seed-box': { file: 'img/w/box-450.webp', credit: 'B', license: 'CC BY-SA 3.0', note: 'box', bg: true, sizes: [{ w: 242, h: 400 }] },
    'seed-cap': { file: 'img/w/cap.webp', credit: '사용자 제공 이미지', license: '사용권 불명', rights: 'unknown', w: 100, h: 300 },
  },
};

test('사진 상태 다섯 가지', () => {
  const st = (id) => imageStatus({ id }, db);
  assert.equal(st('seed-ok').status, STATUS.ok);
  assert.equal(st('seed-ok').size, '123×450, 273×1000');
  assert.equal(st('seed-box').status, STATUS.low);
  assert.match(st('seed-box').note, /상자만 나옴/);
  assert.equal(st('seed-cap').status, STATUS.unknown);
  assert.equal(st('seed-r').status, STATUS.removed);
  assert.match(st('seed-r').note, /File:X.jpg/);
  assert.equal(st('seed-none').status, STATUS.none);
});

test('허락 요청 후보: 사진 없음·사용권 불명 중 국내·면세 우선', () => {
  const seed = [
    { id: 'seed-ok', price: 5, dutyFree: true },
    { id: 'seed-a', price: 5 },
    { id: 'seed-b', prices: [{ where: 'kr' }, { where: 'dutyfree' }] },
    { id: 'seed-cap', dutyFree: true },
    { id: 'seed-c' }, // 가격 정보 없음 → 빠짐
  ];
  assert.deepEqual(permissionCandidates(seed, db).map((x) => x.w.id), ['seed-b', 'seed-cap', 'seed-a']);
});

test('사진 찾을 대상: 사진 없음·내림만, 국내·면세 먼저, 검수 대기는 빼고, 가격 없는 것도 맨 뒤에 넣음', () => {
  const seed = [
    { id: 'seed-ok', price: 5, dutyFree: true },
    { id: 'seed-c' },
    { id: 'seed-none', price: 5 },
    { id: 'seed-r', prices: [{ where: 'kr' }] },
    { id: 'seed-cap', dutyFree: true },
    { id: 'seed-p', prices: [{ where: 'kr' }, { where: 'dutyfree' }] },
  ];
  const review = { pending: { 'seed-p': { title: 'File:P.jpg' } } };
  assert.deepEqual(missingTargets(seed, db, review).map((w) => w.id), ['seed-r', 'seed-none', 'seed-c']);
});

test('사진 찾을 대상: since 이후 이미 못 찾은 것은 건너뜀', () => {
  const seed = [{ id: 'seed-none', price: 5 }, { id: 'seed-c' }];
  const db2 = { ...db, hq: { misses: { 'seed-none': '2026-12-25', 'seed-c': '2026-12-01' } } };
  assert.deepEqual(missingTargets(seed, db2, {}, '2026-12-25').map((w) => w.id), ['seed-c']);
  assert.deepEqual(missingTargets(seed, db2, {}).map((w) => w.id), ['seed-none', 'seed-c']);
});
