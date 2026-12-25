// 사진 매칭 기준 회귀 테스트 (2026-12-25 사용자 요청).
// 제목은 data/images.json 에 남아 있던 실제 위키미디어 파일 제목 그대로다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agesIn, buildMatchIndex, matchImage, matchWords, requiredTokens } from './match.mjs';
import { hqTitleOk } from './hq.mjs';

const seed = JSON.parse(readFileSync(new URL('../../data/flavor-seed.json', import.meta.url), 'utf8')).whiskies;
const index = buildMatchIndex(seed);
const W = (id) => {
  const w = seed.find((x) => x.id === id);
  assert.ok(w, `시드에 ${id} 없음`);
  return w;
};

/** 걸러져야 하는 사례: 2026-12-25 사이트에서 내린 23종과 그때 붙어 있던 사진 제목 */
export const MUST_REJECT = [
  // 위스키가 아닌 사진
  ['seed-jura-12', 'File:Monument_morts_Poligny_Jura_12.jpg'],
  ['seed-jura-18', "File:Intérieur_de_l'église_Sainte-Madeleine_de_Frontenay_(Jura)_18.jpg"],
  ['seed-buchanans-18', 'File:Tajon_Buchanan_Canada_v_Qatar_18_June_2026-109.jpg'],
  ['seed-stagg', 'File:Amos_Alonzo_Stagg_1944.jpg'],
  // 같은 브랜드 다른 제품 사진
  ['seed-balvenie-12-american-oak', 'File:Balvenie_Whisky_Doublewood_12_years_old.jpg'],
  ['seed-balvenie-12-single-barrel', 'File:Balvenie_Whisky_Doublewood_12_years_old.jpg'],
  ['seed-makers-mark', "File:Maker's_Mark_Bourbon_Whisky.jpg"], // 사진은 Maker's Mark 101 상자
  ['seed-bulleit-rye', 'File:Bulleit_Bourbon_Frontier_Whiskey.jpg'],
  ['seed-four-roses-small-batch', 'File:Four_Roses_Bourbon.jpg'],
  ['seed-ardbeg-an-oa', 'File:Ardbeg._The_Ultimate_Islay_Single_Malt_Scotch_Whisky._Ten_Years_Old.jpg'],
  ['seed-glen-scotia-double-cask', 'File:Glen_Scotia_Victoriana_Single_Malt_.jpg'],
  ['seed-johnnie-walker-gold', 'File:Johnnie_Walker_-_White_Walker.jpg'],
  ['seed-johnnie-walker-blue', 'File:Johnnie_Walker_-_White_Walker.jpg'],
  ['seed-nikka-yoichi', 'File:Nikka_coffey_grain_whisky_2015.jpg'],
  ['seed-the-chita', 'File:Suntory_whisky_white_2014.jpg'],
  ['seed-glenlivet-founders-reserve', "File:That_Boutique-y_Whisky_Company_-_Braes_o'_Glenlivet_Batch_1.jpg"],
  ['seed-glenlivet-nadurra-oloroso', "File:That_Boutique-y_Whisky_Company_-_Braes_o'_Glenlivet_Batch_1.jpg"],
  ['seed-macallan-rare-cask', 'File:CRW_4088_Macallan.jpg'],
  ['seed-aberlour-casg-annamh', 'File:Aberlour_Abunadh_Highland_Single_Malt_Whisky_Cask_Strength_(14596952096).jpg'],
  ['seed-dalmore-cigar-malt', 'File:The_Dalmore_Port_Wood.jpg'],
  ['seed-glenmorangie-signet', 'File:Glenmorangie_Bottle_and_Box.jpg'],
  ['seed-oban-little-bay', 'File:Oban_west_highland_single_malt_scotch_whisky_1992.jpg'],
  ['seed-tomatin-cu-bocan', 'File:Whisky_Tomatin_Can_Stepro.jpg'],
];

/** 통과해야 하는 사례: 지금 맞게 붙어 있는 위키미디어 사진의 실제 제목 */
export const MUST_PASS_COMMONS = [
  ['seed-lagavulin-16', 'File:Lagavulin_Single_Islay_Malt_Whisky_16_years_old.jpg'],
  ['seed-glenlivet-12', 'File:The_Glenlivet_-_12_yr_Single_Malt.JPG'],
  ['seed-glenlivet-15', 'File:The_Glenlivet_Single_Malt_Scotch_Whisky_15_years_old.jpg'],
  ['seed-balvenie-12-doublewood', 'File:Balvenie_Whisky_Doublewood_12_years_old.jpg'],
  ['seed-auchentoshan-american-oak', 'File:Auchentoshan_American_OAK.jpg'],
  ['seed-oban-14', 'File:Oban_Single_malt_Whisky_14_years_old.jpg'],
  ['seed-clynelish-14', 'File:Clynelish_Single_Malt_Scotch_Whisky_14_Years.jpg'],
  ['seed-highland-park-12', 'File:Highland_Park_Single_Malt_Whisky_12_years_old.jpg'],
  ['seed-talisker-10', 'File:Talisker_Single_Malt_Scotch_Whisky_10_years_old.jpg'],
  ['seed-ardbeg-10', 'File:Ardbeg_10_Jahre_Flasche.jpg'],
  ['seed-yamazaki-12', 'File:The_Yamazaki_Single_Malt_Whisky_Aged_12_years.JPG'],
  ['seed-dalwhinnie-15', 'File:Dalwhinnie_Single_Highland_Malt_15_years_old.jpg'],
  ['seed-johnnie-walker-red', 'File:Johnnie_Walker_Red_Label_2.jpg'],
  ['seed-suntory-kakubin', 'File:Suntory_Kakubin.jpg'],
  ['seed-glenfarclas-15', 'File:Glenfarclas_15y_bottle.jpg'],
  ['seed-glen-scotia-victoriana', 'File:Glen_Scotia_Victoriana_Single_Malt_.jpg'],
  ['seed-ardbeg-wee-beastie', 'File:20261125_Ardbeg_5_year_old_image_2.jpg'],
  ['seed-kilchoman-loch-gorm', 'File:Kilchoman_Loch_Gorm.jpg'],
  ['seed-william-lawsons', "File:William_Lawson's_blended_Scotch_Whisky.jpg"],
  ['seed-bowmore-12', 'File:Bowmore_Single_Malt_Scotch_Whisky_12_years_old.jpg'],
  ['seed-nikka-coffey-grain', 'File:Nikka_coffey_grain_whisky_2015.jpg'],
  ['seed-nikka-coffey-malt', 'File:Nikka_coffey_malt_whisky_2015.jpg'],
  ['seed-suntory-royal', 'File:Suntory_whisky_royal_2014-2.jpg'],
  ['seed-nikka-super', 'File:Super_nikka_revival_version_2015.jpg'],
  ['seed-starward-nova', 'File:STARWARD_NOVA.jpg'],
  ['seed-glenfarclas-105', 'File:Glenfarclas_105_miniature.jpg'],
  ['seed-craigellachie-13', 'File:Craigellachie_13_years.jpg'],
  ['seed-dalmore-port-wood', 'File:The_Dalmore_Port_Wood.jpg'],
  ['seed-old-pulteney-12', 'File:Bottle_of_Old_Pulteney_12.jpg'],
  ['seed-edradour-10', 'File:Edradour_10_Years_Old_Single_Malt.JPG'],
  ['seed-royal-lochnagar-12', 'File:Royal_Lochnagar_12yrs._Whisky_Bottle.jpg'],
  ['seed-springbank-15', 'File:Springbank15yo_s.jpg'],
];

/**
 * 통과해야 하는 사례(Open Food Facts, 시드 바코드로 찾은 사진).
 * 그때의 제품명은 저장해 두지 않아서, 사진 속 라벨에 보이는 이름을 제품명으로 쓴다.
 * 라벨을 읽을 수 없는 3장(버팔로 트레이스 뒷면, 히비키 하모니 상자 뒷면, 아드벡 코리브레칸 바코드)은 뺐다.
 */
export const MUST_PASS_OFF = [
  ['seed-bruichladdich-classic-laddie', 'Bruichladdich The Classic Laddie Islay Single Malt Scotch Whisky'],
  ['seed-glenfiddich-12', 'Glenfiddich Single Malt Scotch Whisky Aged 12 Years'],
  ['seed-laphroaig-10', 'Laphroaig Islay Single Malt Scotch Whisky 10 Years Old'],
  ['seed-laphroaig-quarter-cask', 'Laphroaig Quarter Cask Islay Single Malt Scotch Whisky'],
  ['seed-caol-ila-12', 'Caol Ila Aged 12 Years Islay Single Malt Scotch Whisky'],
  ['seed-bunnahabhain-12', 'Bunnahabhain 12 Islay Single Malt Scotch Whisky'],
  ['seed-kilchoman-machir-bay', 'Kilchoman Machir Bay Islay Single Malt Scotch Whisky'],
  ['seed-johnnie-walker-black-12', 'Johnnie Walker Black Label 12'],
  ['seed-johnnie-walker-double-black', 'Johnnie Walker Double Black'],
  ['seed-chivas-regal-12', 'Chivas Regal 12 Blended Scotch Whisky'],
  ['seed-ballantines-finest', "Ballantine's Finest Blended Scotch Whisky"],
  ['seed-dewars-white-label', "Dewar's White Label Blended Scotch Whisky"],
  ['seed-famous-grouse', 'The Famous Grouse Blended Scotch Whisky'],
  ['seed-wild-turkey-101', 'Wild Turkey 101 Kentucky Straight Bourbon Whiskey'],
  ['seed-bushmills-original', 'Bushmills The Original Irish Whiskey'],
  ['seed-teeling-small-batch', 'Teeling Whiskey Small Batch Irish Whiskey'],
  ['seed-nikka-from-the-barrel', 'Nikka From The Barrel Double Matured Blended Whisky'],
  ['seed-scapa-skiren', 'Scapa The Orcadian Skiren Single Malt Scotch Whisky'],
  ['seed-talisker-storm', 'Talisker Storm Single Malt Scotch Whisky'],
  ['seed-talisker-skye', 'Talisker Skye Single Malt Scotch Whisky'],
];

/**
 * 사진은 맞지만 제목만으로는 제품을 확인할 수 없어 새 기준의 자동 수집에서는 빠지는 사례.
 * 지금 붙은 사진은 그대로 둔다(수집기는 이미 사진이 있는 위스키를 건드리지 않는다).
 */
export const CORRECT_BUT_TOO_VAGUE = [
  ['seed-aberlour-12', 'File:Aberlour_12_(5744804646).jpg'], // 브랜드+숫자뿐, 같은 연수 Non-Chill-Filtered 병이 있음
  ['seed-jameson', 'File:Jameson_Irish_Whiskey.JPG'], // 고유 낱말 없음, 연수 없는 다른 Jameson 병이 있음
  ['seed-monkey-shoulder', 'File:Monkey_Shoulder_scotch_bottle.jpg'], // 고유 낱말 없음, Smokey Monkey가 있음
  ['seed-jack-daniels-old-no7', "File:70cl_Jack_Daniel's_PL.JPG"], // 제품 번호 No. 7이 제목에 없음
  ['seed-blantons-original', 'File:Blantons_100101.jpg'], // Original·Single Barrel이 제목에 없음
];

test('걸러져야 하는 사례 23건: 두 수집기 모두 제외', () => {
  assert.equal(MUST_REJECT.length, 23);
  for (const [id, title] of MUST_REJECT) {
    const r = matchImage(W(id), { title }, index);
    assert.equal(r.ok, false, `${id} ← ${title} 가 통과함`);
    assert.equal(hqTitleOk(W(id), title, index), false, `고화질: ${id} ← ${title} 가 통과함`);
  }
});

test('걸러지는 이유: 위스키 아님·다른 제품명·고유 낱말 없음', () => {
  const why = (id, title) => matchImage(W(id), { title }, index).why;
  assert.match(why('seed-jura-12', MUST_REJECT[0][1]), /위스키 병이 아닌/);
  assert.match(why('seed-glen-scotia-double-cask', 'File:Glen_Scotia_Victoriana_Single_Malt_.jpg'), /다른 제품명/);
  assert.match(why('seed-nikka-yoichi', 'File:Nikka_coffey_grain_whisky_2015.jpg'), /다른 제품명/);
  assert.match(why('seed-balvenie-12-american-oak', 'File:Balvenie_Whisky_Doublewood_12_years_old.jpg'), /다른 제품명.*DoubleWood/);
  assert.match(why('seed-glenlivet-founders-reserve', MUST_REJECT[15][1]), /독립 병입/);
  assert.match(why('seed-ardbeg-an-oa', MUST_REJECT[9][1]), /숙성연수/); // Ten Years Old → 10년
  assert.match(why('seed-makers-mark', "File:Maker's_Mark_Bourbon_Whisky.jpg"), /가를 수 없음/);
});

test('통과해야 하는 사례: 지금 맞게 붙은 위키미디어 사진', () => {
  for (const [id, title] of MUST_PASS_COMMONS) {
    const r = matchImage(W(id), { title }, index);
    assert.equal(r.ok, true, `${id} ← ${title}: ${r.why}`);
  }
});

test('통과해야 하는 사례: 시드 바코드로 찾은 Open Food Facts 사진', () => {
  for (const [id, title] of MUST_PASS_OFF) {
    const r = matchImage(W(id), { title, categories: ['en:whiskies'], barcode: true }, index);
    assert.equal(r.ok, true, `${id} ← ${title}: ${r.why}`);
  }
});

test('맞는 사진이지만 제목만으로는 확인할 수 없는 사례는 자동 수집에서 뺀다', () => {
  for (const [id, title] of CORRECT_BUT_TOO_VAGUE) assert.equal(matchImage(W(id), { title }, index).ok, false, id);
});

test('숙성연수 있는 위스키도 같은 연수의 다른 병이 있으면 고유 낱말 확인', () => {
  assert.deepEqual(requiredTokens(W('seed-balvenie-12-doublewood'), index), ['doublewood']);
  assert.deepEqual(requiredTokens(W('seed-balvenie-12-american-oak'), index), ['american']);
  assert.deepEqual(requiredTokens(W('seed-lagavulin-16'), index), []); // 같은 연수 다른 병 없음 → 연수로 충분
  assert.equal(matchImage(W('seed-glenlivet-12-illicit-still'), { title: 'File:The_Glenlivet_-_12_yr_Single_Malt.JPG' }, index).ok, false);
  assert.equal(matchImage(W('seed-glenlivet-12'), { title: 'File:The Glenlivet 12 Illicit Still.jpg' }, index).ok, false); // 다른 제품명
});

test('고유 낱말 없는 위스키: 브랜드와 숫자만으로는 통과하지 않는다', () => {
  const dal = W('seed-dalwhinnie-15');
  assert.equal(matchImage(dal, { title: 'File:Dalwhinnie 15.jpg' }, index).ok, false); // 브랜드+숫자뿐
  assert.equal(matchImage(dal, { title: 'File:Dalwhinnie 15 years old.jpg' }, index).ok, true); // 숙성 표기
  assert.equal(matchImage(dal, { title: 'File:Dalwhinnie 15.jpg', categories: ['Dalwhinnie whisky'] }, index).ok, false); // 분류만으로는 부족
});

test('위스키 사진이라는 근거: 제목·분류·설명', () => {
  const kak = W('seed-suntory-kakubin');
  assert.equal(matchImage(kak, { title: 'File:Suntory Kakubin.jpg' }, index).ok, true); // 제품 고유 이름
  const ab = W('seed-aberlour-abunadh');
  assert.equal(matchImage(ab, { title: 'File:Aberlour Abunadh.jpg' }, index).ok, true);
  assert.equal(matchImage(ab, { title: 'File:Aberlour Abunadh Batch 46 tasting.jpg', categories: ['Whisky tastings'] }, index).ok, true);
});

test('낱말·연수 읽기', () => {
  assert.deepEqual(matchWords("Blanton's A'bunadh l'église"), ['blantons', 'a', 'bunadh', 'l', 'eglise']);
  assert.deepEqual(agesIn(matchWords('Ardbeg Ten Years Old')).ages, [10]);
  assert.deepEqual(agesIn(matchWords('Nikka 50cl 51.4% vol No 7')).ages, []); // 용량·도수·번호는 연수가 아님
  assert.equal(agesIn(matchWords('Springbank15yo')).phrased, true);
});
