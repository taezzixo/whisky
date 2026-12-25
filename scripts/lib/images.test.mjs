import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachImages, isUserCapture, sizedFiles } from './images.mjs';

test('규격 사진: 파일 이름과 srcset (w = 실제 폭)', () => {
  assert.deepEqual(sizedFiles('seed-lagavulin-16'), { 450: 'img/w/lagavulin-16-450.webp', 1000: 'img/w/lagavulin-16-1000.webp' });
  const db = {
    images: {
      'seed-a': { file: 'img/w/a-1000.webp', credit: 'c', license: 'CC BY-SA 3.0', cutout: true, w: 273, h: 1000, sizes: [{ file: 'img/w/a-450.webp', w: 123, h: 450 }, { file: 'img/w/a-1000.webp', w: 273, h: 1000 }] },
      'seed-b': { file: 'img/w/b-1000.webp', credit: 'c', license: 'CC BY-SA 3.0', bg: true, w: 300, h: 400, sizes: [{ file: 'img/w/b-1000.webp', w: 300, h: 400 }] }, // 원본이 작아 하나만
      'seed-c': { file: 'img/w/c.webp', credit: '사용자 제공 이미지', license: '사용권 불명', cutout: true, rights: 'unknown', w: 100, h: 300 },
    },
  };
  const [a, b, c] = attachImages([{ id: 'seed-a' }, { id: 'seed-b' }, { id: 'seed-c' }], db).map((w) => w.image);
  assert.deepEqual(a.srcset, [{ src: 'img/w/a-450.webp', w: 123 }, { src: 'img/w/a-1000.webp', w: 273 }]);
  assert.equal(a.src, 'img/w/a-1000.webp');
  assert.equal(b.srcset, undefined);
  assert.deepEqual([b.w, b.h, b.cutout], [300, 400, undefined]);
  assert.equal(c.rights, 'unknown');
  assert.equal(isUserCapture(db.images['seed-c']), true);
});
