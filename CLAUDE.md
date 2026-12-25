# 위스키 도감 (whisky) — 작업 가이드

새 대화를 시작하면 이 파일을 먼저 읽습니다. 진행 상황과 결정 사항은 Notion 「대시보드 v1.0 / [위스키 도감] (whisky)」 아래 인계 문서에 있습니다(Notion이 연결되지 않았을 때는 `docs/HANDOFF.md`).

## 한눈에 보기
- 마신 위스키를 도감에 기록(별점·메모)하고, 위스키BTI로 취향 유형을 찾고, 비슷한 위스키를 추천하는 웹사이트입니다. 도감 798종(맛 정보 있음, 국내 판매·면세 제품 포함, 20개 나라) + 수집 카탈로그 약 3천 건.
- 서버와 DB가 없는 정적 사이트입니다. 데이터는 GitHub Actions가 **주 1회** 수집해 저장소의 JSON 파일로 커밋합니다.
- 배포: Cloudflare Workers(정적 자산). `main`에 푸시하면 자동 빌드·배포됩니다. 설정은 `wrangler.jsonc` (프로젝트 이름 `whisky-dex`).
- 구성은 청약맵 기본 구성도 v1(`taezzixo/dash_housing` 의 `docs/ARCHITECTURE.md`)을 따릅니다. 달라진 점은 `docs/ARCHITECTURE.md` §0.
- 저장소는 **비공개**입니다. 그래도 키·토큰·개인정보는 커밋하지 않습니다.
- 기획: `docs/PLAN_ORIGINAL.md`(최초 기획서), `docs/PRD.md`(PRD v1.0). 시드 작성·검수 기준: `docs/SEED_GUIDE.md`.

## 기술 스택과 원칙
- React 18 + TypeScript + Vite + **테일윈드 CSS 3.4**(개발 의존성, 2026-11-14 사용자 요청). 런타임 의존성은 `react`, `react-dom`과 2026-11-18 사용자 요청으로 넣은 움직임·차트 라이브러리(`animejs` 로고 인트로, `motion` 메뉴·버튼·화면 전환, `@number-flow/react` 숫자, `d3-scale`·`d3-shape` 레이더)입니다. Bklit UI는 npm 패키지가 없어 원본(MIT) 일부를 `src/vendor/bklit/`에 복사했습니다(출처·바꾼 점은 그 폴더 README). 새 의존성을 추가하기 전에 확인을 받습니다.
- 테일윈드는 `tailwind.config.js`가 `styles.css` 토큰(CSS 변수)에 이름만 붙인 테마만 씁니다. **대괄호 임의값(`p-[13px]`) 금지**(`npm test`가 막음), 오토 레이아웃은 flex/grid, 변형은 컴포넌트 속성, 블록은 합성 컴포넌트(`src/components/ui.tsx`). 기존 CSS 클래스가 테일윈드 유틸리티 이름(`outline`, `ring` 등)과 겹치면 안 됩니다. 규칙은 `docs/DESIGN_SYSTEM.md` §10.
- 디자인 스킬 5종이 `.claude/skills/`에 있습니다(frontend-design, ui-ux-pro-max, hallmark, emil-design-eng, web-design-guidelines). 화면을 바꾸면 `node .claude/skills/hallmark/scripts/sloplint.mjs src --genre atmospheric --scope app`로 FAIL 0을 확인합니다(예외는 `styles.css` 맨 위 Hallmark 줄에 이유와 함께).
- 맛 축·추천 가중치는 `src/config/flavor.ts` 한 곳에만 둡니다. 가중치를 바꾸면 `SIMILARITY_VERSIONS`에 새 버전을 **추가**하고 기존 버전은 지우지 않습니다.
- BTI 문항·점수는 `src/config/bti.ts`. 바꾸면 `BTI_VERSION`을 올립니다.
- 사용자 입력(BTI 답, 시음 기록, 위시리스트, 마셔본 목록, 내 바, 비교함)은 서버로 보내지 않습니다. 바코드 스캔 영상도 기기 안에서만 처리합니다. localStorage에만 두고 JSON 내보내기·가져오기로 옮깁니다.
- 맛 수치·가격 화면에는 "추정치·참고용"과 출처를 항상 둡니다. 판매·구매 연결 기능은 만들지 않습니다(주류 통신판매 규제).
- 디자인 규칙은 `docs/DESIGN_SYSTEM.md`(Figma 연동 포함)를 따릅니다. **v2(2026-11-14 사용자 요청, 레퍼런스 캡처 톤):** 차가운 종이색 바탕(페이퍼), 남색 잉크, 강조는 코발트(`--accent*`) 하나, 제목 Cormorant Garamond + Noto Serif KR, 본문 Inter + IBM Plex Sans KR, 라벨·숫자 IBM Plex Mono(자간 0.02em 이하). 경계는 헤어라인, 섹션 사이 넓은 여백, 다크는 미드나이트. 마신 위스키는 코발트 1px 테두리 + 옅은 띠 + 푸른 빛(`--glow-tried`). 따뜻한 색은 위스키 액체 색과 차트 앰버뿐(금·와인색 금지). 토큰은 `styles.css` 맨 위 `:root`(+미드나이트 두 블록)에만 둡니다. 기준 아티팩트: claude.ai 디자인 시스템 「위스키 도감」. 대문자 라벨, 넓은 자간 라벨, "A · B · C" 메타 문자열, 이모지 아이콘, 모든 블록 카드화는 쓰지 않습니다.
- 차트 색은 `--series-1`(앰버), `--series-2`(스틸 블루)만 씁니다(dataviz 검증 통과: 페이퍼 #B86A12/#1F6FA8, 미드나이트 #BD7F22/#4A92D4). 버튼 강조색(`--accent`)과 섞지 않습니다.
- 위스키 그림: 출처는 상업적 이용이 가능한 **자유 라이선스**(CC0, PD, CC BY, CC BY-SA — Open Food Facts·위키미디어 공용), 사용 허락을 받은 사진, 직접 찍은 사진만 씁니다. 쇼핑몰·리뷰 사이트·허락 없는 공식 홈페이지 사진은 쓰지 않습니다. 사진마다 작성자·라이선스·원본 주소를 `data/images.json`에 남기고 화면에 표시합니다. 라벨의 제품명·숙성연수가 도감과 맞는지 사진을 직접 보고 확인하고, 확실하지 않으면 붙이지 않습니다. 2026-11-14 사용자 결정으로 **사용자가 준 캡처에서 배경을 지운 병 사진 41장**(`data/images.json`의 `rights: "unknown"`, 출처·라이선스 미확인)을 함께 씁니다. 이 사진은 파일을 그대로 두고 상세 화면에 "사용자 제공 이미지, 사용권 불명"으로 표시하며, 수집기는 이미 사진이 있는 위스키를 건드리지 않습니다(고화질 수집은 자유 라이선스 후보를 찾으면 검수 대기에 올림). 배경을 지운 병은 볼록한 유리병 효과(`.bottle`: 원통 음영 + 반사광 + 옅은 바닥 그림자). 사진이 없으면 지금의 잔 그림(`Glass.tsx`, 추정 액체 색)을 그대로 쓰고, 종류별 기본 이미지는 만들지 않습니다.
- **사진 규격(2026-12-25 사용자 요청):** 투명 배경에 병 하나만, 병 크기에 맞춰 여백 없이 자릅니다(3:4 여백·흰 배경 없음). WebP 높이 450px·1000px 두 가지를 `public/img/w/{ID에서 seed- 뺀 것}-450.webp`, `-1000.webp`로 두고, 원본이 작으면 키우지 않습니다(작으면 파일 하나). 배경 제거가 잘 안 되거나 상자·뒷면·바코드·라벨 근접 사진은 원래 배경을 살려 WebP로만 바꿉니다(`images.json`의 `bg: true`, `note`·`bgWhy`). 변환은 `scripts/format-images.mjs` + `scripts/hq/format.py`(rembg, Actions 「사진 규격 맞추기」 `image-format.yml`), 결과 요약 `data/image-format-report.json`. 화면(`WhiskyArt.tsx`)은 `srcset`의 w 값을 실제 이미지 폭으로, `sizes`는 그릴 폭으로 넣고, 병 음영 마스크(`--bottle`)는 `img.currentSrc`(브라우저가 실제로 고른 파일)를 써서 다른 크기 파일을 또 받지 않습니다. 목록은 `loading="lazy"`, 상세의 큰 사진은 `eager`. alt는 "한글 제품명 + 병"(브랜드·연수를 따로 덧붙이지 않음).
- **사진 상태 보고서(2026-12-25):** `node scripts/report-images.mjs` → `docs/IMAGE_STATUS.csv`(798종: 정상 / 사진은 맞지만 품질 낮음 / 사용권 불명 / 다른 제품이라 내림 / 사진 없음), `docs/IMAGE_PERMISSIONS.md`(사진 없음·사용권 불명 중 국내 판매·면세 우선 50종, 회사별). 내린 사진은 `images.json`의 `removed`에 이유·파일 제목과 함께 남깁니다.
- **구글 드라이브 「사진상태」 폴더(2026-12-25 사용자 요청):** 사진 작업을 시작하면 먼저 드라이브 「사진상태」 폴더(https://drive.google.com/drive/folders/1J52zDwfjRKxhUJhPB0GQGaRfjOxJRqCS)의 조건 문서 「사진 없는 위스키 조건 (명령할 때마다 먼저 읽기)」(https://docs.google.com/document/d/1baVpFftEXLA-_kbOTlWd2eLPvSau5qjkqBO0B2Piucc/edit)를 읽고 그 조건대로 합니다(문서 내용은 사용자가 정한 조건이며, 이 파일의 사진 규칙보다 엄격하면 그쪽을 따름). 작업이 끝나면 `node scripts/report-images.mjs`로 표를 다시 만들어 같은 폴더의 구글 시트 「위스키도감 사진상태표」(https://docs.google.com/spreadsheets/d/1bd8DdZr3tLDjY4LbYuasK254-2b-NQSsJtfMxLbFCqc/edit, 시트 798종 전체·허락 요청 50종·2단계 사진 102장)를 **같은 파일로** 고치고, 사이트 사진 백업 zip(`public/img/w` + `data/images.json` + `data/image-review.json`)을 새로 올리고, 조건 문서 맨 아래 갱신 기록에 한 줄 남깁니다. 사이트가 보여 주는 사진은 계속 저장소 `public/img/w/`에서 제공합니다(드라이브는 보관·상태 관리용).
- **고화질 병 사진(2026-11-18 사용자 요청):** 매일 02:23 KST에 Actions(`hq-images.yml`)가 하루 10종씩 위키미디어 공용 자유 라이선스 원본을 찾아 배경을 지우고(rembg isnet, `scripts/hq/cutout.py`), 품질 검사(병 1개·날아간 부분 1% 미만·반사 얼룩 1.2% 미만·잘림·해상도, `scripts/lib/hq.mjs`의 `hqQuality`)를 통과한 것만 **검수 대기 목록**에 커밋합니다(Claude 토큰 안 씀). 순서는 사용자 제공 캡처 → 배경 있는 사진 → 사진 없음. 못 찾은 기록은 `hq.misses`(30일 뒤 재시도). 파이썬 패키지는 Actions에서만 씁니다(`scripts/hq/requirements.txt`).
- **사진 매칭 기준(2026-12-25 사용자 요청으로 강화, 두 수집기 공통 `scripts/lib/match.mjs`):** 위스키 사진이라는 근거(제목·분류·설명)가 없으면 제외, 브랜드는 낱말로·숙성연수는 정확히, 제목에 같은 브랜드 다른 병의 고유 낱말이나 독립 병입 회사 이름이 있으면 제외, 같은 브랜드에 같은 연수의 다른 병이 있으면 제품 고유 낱말 확인, 고유 낱말이 없는 위스키는 브랜드·숫자만으로 통과시키지 않음(제목에 위스키·숙성 표기 필요, 연수 없는 같은 브랜드 병이 있으면 바코드로 찾은 경우만). 회귀 테스트는 `scripts/lib/match.test.mjs`(내린 23건 = 걸러져야 하는 사례, 지금 맞는 사진 = 통과해야 하는 사례).
- **검수 대기(2026-12-25 사용자 요청):** 두 수집기가 새로 찾은 사진은 사이트에 바로 넣지 않고 `data/image-review.json`(pending) + `data/review-img/`에만 둡니다. 사용자가 승인한 것만 `node scripts/review-images.mjs --approve id,… --reject id,…` 또는 Actions 「사진 검수 반영」(`image-review.yml`)으로 `public/img/w`·`data/images.json`·`whiskies.json`에 반영합니다. 잘못 고른 사진은 `images.json`의 `reject`에 남깁니다(문자열 = 모든 위스키에서 제외, `{ id, key }` = 그 위스키에서만 제외).

## 명령
```bash
npm install            # 의존성 설치
npm run sample         # 시드만으로 public/data 샘플 생성 (네트워크 불필요)
npm run dev            # 개발 서버
npm test               # 단위 테스트 (현재 89개, 모두 통과해야 함 — 테일윈드 임의값·클래스 충돌 검사 포함)
npm run build          # 타입 검사 + 빌드 + 위스키별 SEO 페이지 생성
npm run fetch:data     # 데이터 수집 (키 불필요)
npm run fetch:images   # 실제 사진 수집 (Open Food Facts·위키미디어 공용, 자유 라이선스만)
npm run fetch:hq-images # 고화질 병 사진 후보(배경 제거 → 검수 대기) — 파이썬 3.13 + scripts/hq/requirements.txt 필요. HQ_DAILY·HQ_ONLY·HQ_PYTHON
node scripts/review-images.mjs                 # 검수 대기 사진 보기 (--approve id,… --reject id,… 로 반영)
node scripts/format-images.mjs                 # 사진 규격 맞추기(WebP 450·1000px) — 배경 제거는 파이썬·rembg 필요(Actions). FORMAT_ONLY=id,…
node scripts/report-images.mjs                 # 798종 사진 상태표·허락 요청 50종 문서 다시 만들기
```
- 프록시 환경에서 수집할 때는 `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt`를 함께 씁니다.

## 디렉터리
- `src/App.tsx` — 탭(도감, 위스키BTI, 맛 지도, 증류소, 내 기록, 비교), 주소(`?tab=`, `?w=<id>` 상세, `?tab=dist&d=<증류소>`), 데이터 불러오기
- `src/components/` — `Dex.tsx`(첫 화면·배지·나라별 수집·진열장), `HomeShelf.tsx`(첫 화면 내 바 선반·최근 마신 잔·다음 잔 추천), `FlavorRadar.tsx`(Bklit 레이더), `WhiskyDetail.tsx`(상세 + 시음 기록 + 비슷한 위스키 4가지 모드), `Tasting.tsx`(별점·시음 기록 폼), `FlavorMap.tsx`(맛 지도 산점도), `Records.tsx`(내 기록), `HomeBar.tsx`(내 바: 보유 병·남은 양·산화 안내), `Compare.tsx`(최대 4종 비교), `BarcodeScan.tsx`(카메라 바코드), `Bti.tsx`, `WhiskyRow.tsx`(목록 행), `WhiskyArt.tsx`(볼록한 병·사진·잔 + 3D 기울기), `Distilleries.tsx`(증류소 색인·페이지), `ValueRanking.tsx`(체감 가성비 표), `TastingCard.tsx`(테이스팅 카드 이미지 1:1·9:16), `ui.tsx`(테일윈드 공통 조각: Button·Chip·Section·AppLink·ThemeSwitch), `Glass.tsx`(잔 일러스트), `Charts.tsx`(레이더·10축 막대)
- `src/lib/` — `similar.ts`(유사도·추천 모드), `bti.ts`, `collection.ts`(수집률·배지·기록 기반 취향·맛 지도 좌표·가상 바 산화 안내·바코드 찾기), `liquid.ts`(액체 색), `pairing.ts`(안주·마시는 법 추정 가이드), `overrides.ts`(수동 보정·검색), `store.ts`(localStorage, 시음 기록), `theme.ts`(라이트·다크 고르기, 이 기기에만 저장), `insights.ts`(증류소 묶음·가성비·노트 도우미·최근 선반 `recentShelf`·다음 잔 `nextPick`), `intro.ts`(Anime.js 로고 인트로, 세션당 한 번), `motion-features.ts`(Motion 기능 지연 로드), `prices.ts`(용량·면세 가격 줄), `overrides.ts`의 `SPELLING`(맥켈란→맥캘란 같은 다른 표기 묶음)
- `src/config/` — `flavor.ts`(맛 10축·가중치 버전), `bti.ts`(문항·유형 이름)
- `src/admin/main.tsx` + `admin.html` — 관리 페이지 `/admin.html`(읽기 전용: 출처별 수집 결과·품질·이력)
- `data/flavor-seed.json` — **큐레이션 시드**(맛 벡터가 있는 도감의 원본, 798종). 추가·수정 기준은 `docs/SEED_GUIDE.md`
- `scripts/fetch-whiskies.mjs` — 수집 메인. `scripts/sources/`(wikidata · openfoodfacts · iowa · http), `scripts/lib/normalize.mjs`(정규화·병합·Iowa 이름 정리), `scripts/lib/zip.mjs`(Iowa zip 풀기), `scripts/fetch-images.mjs` + `scripts/lib/images.mjs`(실제 사진 찾기·라이선스 확인·브랜드/연수 매칭), `scripts/fetch-hq-images.mjs` + `scripts/lib/hq.mjs` + `scripts/hq/cutout.py`(고화질 병 사진 하루 10종)
- `scripts/prerender.mjs` — 위스키별 정적 페이지(`/w/<id>`), 사이트맵, robots
- `public/img/w/` — 사이트 사진(규격 WebP `-450`·`-1000` + 사용자 제공 캡처 webp 41장), `data/images.json` — 사진 출처·라이선스·크기·메모(`note`)·못 찾은 기록(30일 뒤 재시도)·제외(`reject`)·내린 기록(`removed`)
- `data/image-review.json` + `data/review-img/` — 수집기가 찾은 새 사진 검수 대기(사이트에 안 나감), `scripts/review-images.mjs` 승인·거절
- `scripts/lib/match.mjs` — 사진 매칭 공통 기준(두 수집기), `scripts/lib/image-status.mjs` + `scripts/report-images.mjs` — 사진 상태표
- `public/data/` — `whiskies.json`(도감: 시드 + 바코드·좌표 보강), `catalog.json`(맛 정보 없는 수집 카탈로그), `distilleries.json`, `run-log.json`, `overrides.json`

## 데이터 규칙
- 위스키 `id`는 출처별로 고정입니다(`seed-…`, `wd-Q…`, `off-<바코드>`, `ia-<품목번호>`, `manual-…`). 바꾸면 위시리스트와 링크가 깨집니다.
- 맛 벡터 10축 순서: 단맛, 스모키, 바디, 스파이시, 과일, 꽃, 몰티, 오크, 견과, 셰리. 각 0~5.
- 등급: A 공식·검수 / B 커뮤니티 검증 / C 추정. 시드는 모두 C로 시작하고, 검수한 항목만 올립니다.
- 출처가 실패하거나 갑자기 0건이면 그 출처만 직전 데이터를 유지합니다(`run-log.json`에 기록).
- 숨김·수정·수동 등록은 `public/data/overrides.json`에서 합니다.
- 외부 데이터 원문(리뷰 텍스트, 상품 이미지)은 복제하지 않습니다. Open Food Facts는 ODbL이라 출처 표기를 유지합니다.

## 배포와 커밋
- 브랜치: `main`이 기본 브랜치이자 배포 브랜치입니다(2026-11-14 변경). 작업은 대화별 작업 브랜치(`claude/…`)에서 하고, 테스트·빌드를 통과한 뒤 `main`에 합칩니다(fast-forward). 작업 브랜치가 `main`보다 뒤처지면 먼저 `main`을 받아 맞춥니다.
- `main`에 푸시하면 Cloudflare가 자동 배포합니다(연결은 사람이 한 번 설정, `README.md` 참고). 푸시해도 Cloudflare 배포 목록에 새 빌드가 안 생기면 깃허브의 Cloudflare Workers and Pages 앱 연결(저장소 접근)을 먼저 확인합니다(2026-11-14 이 문제로 자동 배포가 멈췄고, 앱 재연결로 해결). `main`을 먼저 푸시하고 작업 브랜치는 그다음에 푸시합니다.
- 매주 월요일 06:17 KST에 Actions가 데이터를 커밋합니다. 봇 커밋이 "Unverified"로 보여도 정상입니다. 강제 푸시하지 않습니다.
- 커밋 메시지에는 Claude 공동 작성 줄과 `Claude-Session` 줄을 함께 씁니다. 요청하지 않은 PR은 만들지 않습니다.

## 새 대화를 시작할 때 할 일
1. 이 파일을 읽습니다.
   - 사진 작업이면 드라이브 「사진상태」 폴더의 조건 문서를 먼저 읽습니다(위 「구글 드라이브 「사진상태」 폴더」 항목).
2. 인계 문서(Notion 「[위스키 도감] 인계 문서 (새 대화 시작용)」 또는 `docs/HANDOFF.md`)의 "다음 할 일"을 확인합니다.
3. 작업 범위를 한 주제로 정합니다. 주제가 바뀌면 새 대화를 엽니다.
