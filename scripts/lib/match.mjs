// 사진이 도감의 그 위스키(그 제품)인지 판단하는 공통 기준 — 매일 수집(fetch-hq-images)과 주간 수집(fetch-images)이 함께 쓴다.
// 2026-12-25 사용자 요청으로 강화: 엉뚱한 사진 23종(위스키가 아닌 사진 4, 같은 브랜드 다른 제품 19)이 브랜드·숫자만 맞아 붙었다.
//  1) 위스키 사진이라는 근거(제목·분류·설명)가 없으면 제외
//  2) 브랜드가 낱말로 맞아야 하고, 숙성연수가 맞아야 한다(다른 연수가 적혀 있으면 제외)
//  3) 제목에 도감 제품명에 없는 다른 제품명(같은 브랜드 다른 병의 고유 낱말, 독립 병입 회사)이 있으면 제외
//  4) 숙성연수가 있어도 같은 브랜드에 같은 연수의 다른 병이 있으면 제품 고유 낱말을 확인
//  5) 고유 낱말이 없는 위스키는 브랜드와 숫자만으로 통과시키지 않는다
//     (제목에 위스키라는 말·숙성 표기가 있어야 하고, 같은 브랜드에 연수 없는 다른 병이 있으면 제목만으로는 가를 수 없어 제외)
// 잘못된 사진보다 사진 없음이 낫다. 순수 함수만 둔다(테스트 대상: match.test.mjs).

/** 비교용 낱말 목록: 악센트·아포스트로피를 없애고(Blanton's → blantons), 낱말 단위로 자른다 */
export function matchWords(s = '', { camel = true } = {}) {
  const str = String(s);
  return (camel ? str : str.toLowerCase())
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/%27/g, "'")
    .replace(/(\w)['’`´]s\b/gi, '$1s') // Blanton's → Blantons, Maker's → Makers
    .replace(/['’`´]/g, ' ') // l'église → l église, A'bunadh → a bunadh
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const NUMBER_WORDS = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30 };

/** 제품을 가르지 않는 흔한 낱말 (분류·지역·숙성 표기·사진 설명) */
const GENERIC = new Set([
  'the', 'of', 'and', 'de', 'la', 'le', 'du', 'a', 'no', 'nr', 'by',
  'year', 'years', 'yr', 'yrs', 'yo', 'y', 'old', 'aged', 'jahre', 'ans', 'anos', 'anni',
  'whisky', 'whiskey', 'whiskies', 'scotch', 'bourbon', 'straight', 'kentucky', 'tennessee', 'single', 'malt', 'blended', 'blend', 'pure', 'sour', 'mash',
  'islay', 'highland', 'highlands', 'speyside', 'lowland', 'campbeltown', 'orkney', 'skye', 'japanese', 'irish', 'canadian', 'scottish', 'japan', 'scotland', 'ireland',
  'release', 'bottled', 'annual', 'label', 'whisk',
  'bottle', 'bottles', 'flasche', 'botella', 'bouteille', 'photo', 'image', 'img', 'jpg', 'jpeg', 'png', 'cl', 'ml', 'vol', 'abv', 'proof', 'l',
]);

/**
 * 표준 병의 라벨 표기가 바뀌어도 붙는 수식어(숙성연수가 있는 병에서는 고유 낱말로 치지 않는다).
 * 예: Glenlivet 12 "Double Oak", Aberlour 12 "Double Cask", Buchanan's 18 "Special Reserve"
 */
const DESCRIPTOR = new Set(['double', 'oak', 'cask', 'casks', 'french', 'reserve', 'special', 'original', 'signature', 'classic', 'selection', 'edition', 'finish', 'matured', 'strength', 'deluxe']);
/** 연수 없는 병에서 고유 낱말로 치지 않는 말 (Dalmore Port Wood Reserve → port, wood / Glenfarclas 105 Cask Strength → 105) */
const NAS_DESCRIPTOR = new Set(['reserve', 'edition', 'selection', 'finish', 'matured', 'signature', 'strength', 'cask', 'casks']);

/** 독립 병입 회사·다른 회사 병 (같은 증류소 원액이라도 도감의 제품이 아니다) */
const INDEPENDENT = /\b(boutique ?y|that boutique|signatory|cadenhead|gordon (and )?mac ?phail|douglas laing|hunter laing|old particular|berry bros|adelphi|single cask nation|sansibar|murray mc ?david|whisky agency|blackadder|duncan taylor|wemyss|svl)\b/;

/** 위스키 병 사진이 아닌 대상 (사람·건물·풍경 등) — 두 수집기 공통 */
const NOT_WHISKY = /\b(monument|memorial|church|eglise|kirche|cathedral|chapel|statue|sculpture|portrait|player|football|soccer|stadium|match|castle|street|village|town|river|lake|loch ?side|landscape|mountain|map|logo|coat of arms|painting|cartoon|poster|advert\w*|ad|almanac|encyclopedia|catalogue|stamp|coin|train|ship|car|aircraft|person|people)\b/;

/** 위스키라는 근거가 되는 말 (제목·분류·설명) */
const WHISKY_TERMS = /\b(whisk(e)?y|whiskies|scotch|bourbon|single malt|malt|blended|rye whiskey|tennessee|uisge|ウイスキー|ウヰスキー|위스키)\b/i;

const BOTTLE = /\b(bottle|flasche|botella|bouteille|\d{2,3} (cl|ml))\b/;

const AGE_UNIT = new Set(['year', 'years', 'yr', 'yrs', 'yo', 'y', 'jahre', 'ans', 'anos', 'anni', 'old']);
const NOT_AGE_BEFORE = new Set(['no', 'nr', 'number', 'batch', 'cask', 'lot', 'vol', 'release', 'version', 'edition', 'tun']);
const NOT_AGE_AFTER = new Set(['cl', 'ml', 'l', 'vol', 'abv', 'proof', 'percent']);

/** 낱말 목록에서 숙성연수로 보이는 숫자 (3~50, 번호·용량·도수는 뺀다), 그리고 연수 단위가 붙은 숫자 */
export function agesIn(words, ignore = new Set()) {
  const ages = [];
  let phrased = false;
  words.forEach((t, i) => {
    const n = /^\d{1,2}$/.test(t) ? Number(t) : NUMBER_WORDS[t];
    if (n === undefined || n < 3 || n > 50 || ignore.has(t)) return;
    if (NOT_AGE_BEFORE.has(words[i - 1]) || NOT_AGE_AFTER.has(words[i + 1])) return;
    if (/^\d$/.test(words[i - 1] ?? '') || /^\d$/.test(words[i + 1] ?? '')) return; // 51.4 같은 소수
    ages.push(n);
    if (AGE_UNIT.has(words[i + 1]) || words[i - 1] === 'aged') phrased = true;
  });
  return { ages, phrased };
}

// 도감 이름은 붙여 쓴 낱말을 가르지 않는다(DoubleWood → doublewood). 사진 제목은 가른다(GlenfiddichSpecialReserve).
const nameWords = (s) => matchWords(s, { camel: false });
const brandWords = (w) => nameWords((w.brand ?? w.name).replace(/^the\s+/i, '')).filter((t) => t !== 'the');

/** 이름에서 브랜드·흔한 낱말을 뺀 제품 낱말 (숫자 포함: Maker's Mark 46, Wild Turkey 101) */
export function productTokens(w) {
  const brand = new Set(brandWords(w));
  return nameWords(w.name).filter((t) => !brand.has(t) && !GENERIC.has(t) && !(w.age && Number(t) === w.age) && !(t.length === 1 && !/\d/.test(t)));
}

/** 같은 브랜드끼리 묶은 색인 (형제 병의 고유 낱말을 보기 위해) */
export function buildMatchIndex(seed = []) {
  const byBrand = new Map();
  for (const w of seed) {
    const key = brandWords(w).join(' ');
    if (!byBrand.has(key)) byBrand.set(key, []);
    byBrand.get(key).push(w);
  }
  return { byBrand };
}

const siblingsOf = (w, index) => (index?.byBrand.get(brandWords(w).join(' ')) ?? []).filter((x) => x.id !== w.id);

/**
 * 반드시 제목에 있어야 하는 제품 고유 낱말.
 *  - 연수 있는 병: 같은 브랜드에 같은 연수의 다른 병이 있을 때만, 라벨 수식어를 뺀 낱말 (Balvenie 12 American Oak → american)
 *  - 연수 없는 병: 흔한 수식어(reserve·cask 등)를 뺀 낱말, 그것이 비면 모든 제품 낱말 (Glen Scotia Double Cask → double)
 */
export function requiredTokens(w, index) {
  const tokens = productTokens(w);
  if (w.age) return siblingsOf(w, index).some((x) => x.age === w.age) ? tokens.filter((t) => !DESCRIPTOR.has(t)) : [];
  const core = tokens.filter((t) => !NAS_DESCRIPTOR.has(t));
  return core.length ? core : tokens;
}

/** 낱말이 제목에 있는지: 낱말 단위로, 5자 이상이면 붙여 쓴 제목 안에서도 (DoubleWood, AmericanOAK) */
function hasToken(words, compact, t) {
  if (words.includes(t)) return true;
  if (/^\d+$/.test(t)) return false;
  return t.length >= 5 && compact.includes(t);
}

function hasBrand(w, words, compact) {
  const bw = brandWords(w);
  if (!bw.length) return false;
  if (bw.every((t) => words.includes(t))) return true;
  const joined = bw.join('');
  return joined.length >= 6 && compact.includes(joined); // GlenScotia, JohnnieWalker
}

/**
 * 사진 하나가 위스키 w의 병 사진으로 보이는지.
 * @param w 도감 위스키 (name, brand, age)
 * @param ev { title, categories?: string[], description?: string, barcode?: boolean }
 *           title: 위키미디어 파일 제목 또는 Open Food Facts 제품명+브랜드, categories/description: 분류·설명 원문,
 *           barcode: 시드에 적힌 바코드로 찾은 제품(그 제품 자체를 가리킨다)
 * @param index buildMatchIndex(seed) — 같은 브랜드 다른 병 확인용
 * @param opts.ageFromLabel 숙성연수가 제목·설명에 없어도 제품 고유 낱말이 모두 있으면 '라벨로 연수 확인 필요'로 통과(검수 대기 전용 — 사람이 라벨을 보고 확인)
 * @returns {{ ok: boolean, why: string, labelCheck?: boolean }}
 */
export function matchImage(w, ev, index, opts = {}) {
  const title = String(ev.title ?? '').replace(/^File:/i, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/\(\d{6,}\)/g, ' ');
  const words = matchWords(title);
  const compact = words.join('');
  const plain = words.join(' ');
  const context = [plain, ...(ev.categories ?? []), ev.description ?? ''].join(' | ').replace(/_/g, ' ');
  const no = (why) => ({ ok: false, why });

  if (NOT_WHISKY.test(plain)) return no('위스키 병이 아닌 대상(사람·건물 등)');
  if (INDEPENDENT.test(plain)) return no('독립 병입 회사의 다른 제품');
  if (!hasBrand(w, words, compact)) return no('브랜드 불일치');

  // 숙성연수
  const ignore = new Set(brandWords(w)); // Four Roses, Three Ships 의 수 낱말은 연수가 아니다
  if (!w.age) for (const t of nameWords(w.name)) if (/^\d+$/.test(t)) ignore.add(t); // Old No. 7, Tun 1509
  const { ages, phrased } = agesIn(words, ignore);
  let labelCheck = false;
  if (w.age && !ages.length && opts.ageFromLabel) {
    // 제목에 연수가 전혀 없을 때만(다른 연수가 적힌 사진은 그대로 탈락). 제품 고유 낱말이 하나 이상 있고 모두 제목에 있어야 한다
    const tokens = productTokens(w);
    if (!tokens.length || !tokens.every((t) => hasToken(words, compact, t))) return no('숙성연수 확인 불가');
    labelCheck = true;
  } else if (w.age) {
    if (!ages.includes(w.age)) return no('숙성연수 확인 불가');
    if (ages.some((a) => a !== w.age)) return no('다른 숙성연수');
  } else if (ages.length) return no('연수 없는 제품인데 숙성연수가 적힘');

  // 다른 제품명: 같은 브랜드 다른 병의 고유 낱말이 제목에 있고, 이 위스키 이름에는 없다
  const mine = new Set(nameWords(w.name));
  for (const s of siblingsOf(w, index)) {
    const other = requiredTokens(s, index).filter((t) => !mine.has(t));
    if (other.length && other.every((t) => hasToken(words, compact, t))) return no(`다른 제품명(${s.name})`);
  }

  if (labelCheck) {
    // 라벨 확인 후보는 더 엄격하게: 같은 브랜드 다른 병의 제품 낱말이 하나라도 제목에 있으면(두 병이 함께 찍힌 사진 등) 탈락
    for (const s of siblingsOf(w, index)) {
      const other = productTokens(s).filter((t) => !mine.has(t) && !/^\d+$/.test(t));
      if (other.length && other.every((t) => hasToken(words, compact, t))) return no(`다른 제품명(${s.name})`);
    }
    return { ok: true, why: '라벨로 숙성연수 확인 필요', labelCheck: true };
  }

  // 제품 고유 낱말
  const req = requiredTokens(w, index);
  const missing = req.filter((t) => !hasToken(words, compact, t));
  if (missing.length) return no(`제품 고유 낱말 없음(${missing.join(', ')})`);

  // 제목 자체의 근거: 위스키라는 말, 숙성 표기(12 years·15yo·10 Jahre), 병·용량 표기
  const titleSaysWhisky = WHISKY_TERMS.test(plain) || phrased || BOTTLE.test(plain);
  if (req.length === 0) {
    // 고유 낱말이 없는 위스키: 브랜드·숫자만으로는 부족하다
    if (!titleSaysWhisky) return no('고유 낱말 없는 위스키인데 제목에 위스키·숙성 표기가 없음');
    if (!w.age && !ev.barcode && siblingsOf(w, index).some((x) => !x.age)) return no('제목만으로는 같은 브랜드 다른 병과 가를 수 없음');
  }

  // 위스키 사진이라는 근거: 제목·분류·설명에 위스키라는 말, 숙성 표기, 또는 제품 고유 이름(브랜드+고유 낱말)
  const evidence = titleSaysWhisky || WHISKY_TERMS.test(context) || (req.length > 0 && !missing.length);
  if (!evidence) return no('위스키 사진이라는 근거 없음');
  return { ok: true, why: '' };
}
