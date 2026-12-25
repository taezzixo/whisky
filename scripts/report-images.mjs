#!/usr/bin/env node
// 사진 상태 보고서 (2026-12-25 사용자 요청, 3단계)
//  docs/IMAGE_STATUS.csv       도감 798종 전체: ID, 제품명, 상태, 이미지 크기, 작성자, 라이선스, 원본 주소, 비고
//  docs/IMAGE_PERMISSIONS.md   사진이 없거나 사용권 불명인 것 중 국내 판매·면세 우선 50종, 허락을 요청할 회사별로 묶음
// 상태: 정상 / 사진은 맞지만 품질 낮음 / 사용권 불명 / 다른 제품이라 내림 / 사진 없음 (scripts/lib/image-status.mjs)
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { imageStatus, permissionCandidates, STATUS } from './lib/image-status.mjs';

const readJson = async (p, d) => (existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : d);
const seed = (await readJson('data/flavor-seed.json', { whiskies: [] })).whiskies;
const db = await readJson('data/images.json', { images: {} });
const review = await readJson('data/image-review.json', { pending: {} });

/**
 * 브랜드 → 소유 회사, 국내 수입·판매사. 2026-12-25 Claude가 알고 있던 정보로 적은 추정이라 연락 전에 확인이 필요하다.
 * 국내 회사가 확실하지 않으면 '확인 필요'로 둔다.
 */
const OWNERS = {
  'Johnnie Walker': ['디아지오', '디아지오코리아'],
  'The Singleton': ['디아지오', '디아지오코리아'],
  Talisker: ['디아지오', '디아지오코리아'],
  Windsor: ['윈저글로벌 (2023년 디아지오코리아에서 분리된 것으로 앎)', '윈저글로벌'],
  "Ballantine's": ['페르노리카', '페르노리카코리아'],
  'Chivas Regal': ['페르노리카', '페르노리카코리아'],
  'Royal Salute': ['페르노리카', '페르노리카코리아'],
  'The Glenlivet': ['페르노리카', '페르노리카코리아'],
  Imperial: ['드링크인터내셔널 (2019년 페르노리카코리아에서 인수한 것으로 앎)', '드링크인터내셔널'],
  Glenfiddich: ['윌리엄그랜트앤선즈', '윌리엄그랜트앤선즈코리아'],
  'The Balvenie': ['윌리엄그랜트앤선즈', '윌리엄그랜트앤선즈코리아'],
  'Monkey Shoulder': ['윌리엄그랜트앤선즈', '윌리엄그랜트앤선즈코리아'],
  'The Macallan': ['에드링턴', '확인 필요'],
  'Highland Park': ['에드링턴', '확인 필요'],
  Glenmorangie: ['LVMH 모엣헤네시', '모엣헤네시코리아'],
  Ardbeg: ['LVMH 모엣헤네시', '모엣헤네시코리아'],
  GlenDronach: ['브라운포맨', '확인 필요'],
  'The Dalmore': ['화이트앤맥케이(엠페라도르)', '확인 필요'],
  'Jim Beam': ['산토리 글로벌 스피리츠', '빔산토리코리아(산토리 글로벌 스피리츠 코리아)'],
  "Maker's Mark": ['산토리 글로벌 스피리츠', '빔산토리코리아(산토리 글로벌 스피리츠 코리아)'],
  Laphroaig: ['산토리 글로벌 스피리츠', '빔산토리코리아(산토리 글로벌 스피리츠 코리아)'],
  Bowmore: ['산토리 글로벌 스피리츠', '빔산토리코리아(산토리 글로벌 스피리츠 코리아)'],
  Hibiki: ['산토리 글로벌 스피리츠', '빔산토리코리아(산토리 글로벌 스피리츠 코리아)'],
  Yamazaki: ['산토리 글로벌 스피리츠', '빔산토리코리아(산토리 글로벌 스피리츠 코리아)'],
  'Golden Blue': ['골든블루', '골든블루 (국내 회사)'],
};

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const rows = seed.map((w) => {
  const s = imageStatus(w, db, review);
  return [w.id, `${w.nameKo ?? w.name} (${w.name})`, s.status, s.size, s.credit, s.license, s.url, s.note];
});
const head = ['ID', '제품명', '상태', '이미지 크기', '작성자', '라이선스', '원본 주소', '비고'];
await writeFile('docs/IMAGE_STATUS.csv', `\ufeff${[head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n')}\n`);

const count = Object.fromEntries(Object.values(STATUS).map((s) => [s, rows.filter((r) => r[2] === s).length]));
const picks = permissionCandidates(seed, db, 50);
const groups = new Map();
for (const p of picks) {
  const [owner, kr] = OWNERS[p.w.brand] ?? ['확인 필요', '확인 필요'];
  const key = `${owner}|${kr}`;
  if (!groups.has(key)) groups.set(key, { owner, kr, items: [] });
  groups.get(key).items.push(p);
}
const sorted = [...groups.values()].sort((a, b) => b.items.length - a.items.length);
const md = [
  '# 사진 사용 허락 요청 후보 50종',
  '',
  `> ${new Date().toISOString().slice(0, 10)} \`node scripts/report-images.mjs\`로 만든 목록입니다. 사진이 없거나 사용권이 불명인 위스키 중 국내 판매·면세 제품을 앞에 두고(국내가+면세가 → 국내가 → 면세가), 허락을 요청할 회사별로 묶었습니다.`,
  '> 소유 회사·국내 수입사는 Claude가 알고 있던 정보로 적은 **추정**입니다. 연락 전에 수입사 홈페이지나 병 뒷면 수입사 표기로 확인해 주세요.',
  '',
  `전체 798종 상태: ${Object.entries(count).map(([k, v]) => `${k} ${v}`).join(', ')} (표: \`docs/IMAGE_STATUS.csv\`)`,
  '',
  ...sorted.flatMap((g) => [
    `## ${g.owner} — 국내: ${g.kr} (${g.items.length}종)`,
    '',
    '| ID | 제품명 | 지금 상태 | 판매처 |',
    '|---|---|---|---|',
    ...g.items.map((p) => `| \`${p.w.id}\` | ${p.w.nameKo ?? p.w.name} (${p.w.name}) | ${p.status} | ${p.where} |`),
    '',
  ]),
].join('\n');
await writeFile('docs/IMAGE_PERMISSIONS.md', `${md}\n`);
console.log(count, `허락 요청 후보 ${picks.length}종, 회사 ${sorted.length}곳`);
