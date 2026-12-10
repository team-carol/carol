# WEB KNOWLEDGE BASE

## OVERVIEW

Raw Node HTTP server and browser-facing sync surface: install guide, settings UI/API, bookmarklet JS delivery, maimai DX NET HTML ingestion, and asset endpoints.

## STRUCTURE

```
src/web/
├── index.ts         # http.createServer routes, inline guide pages, /sync ingest
├── bookmarklet.ts   # baseUrl helpers, preset list, generated bookmarklet JS
├── settingsPage.ts  # full settings HTML/CSS/JS string
├── optionPreset.ts  # 게임 옵션 프리셋: /option.js 클라이언트 + 저장 요청 검증
├── optionsPage.ts   # /options 게임 설정 페이지(현재 옵션 + 프리셋 편집)
├── patchNotesAdminPage.ts # /admin/patch-notes 패치노트 작성·게시 탭
├── artistAliasAdminPage.ts # /admin/artists 아티스트 별명·한국어 번역 탭(artist_aliases)
├── fortuneAdminPage.ts # /admin/fortune /운세 보면별 해설 탭(fortune_comments)
├── fortuneTextsAdminPage.ts # /admin/fortune-texts /운세 운세 문장 탭(등수별 한마디·버튼/색/조심할 것 문장·색 이름, fortune_texts)
├── chartPlayer.ts   # simai 채보 플레이어 페이지 껍데기 (HTML/CSS + 컨트롤)
├── chartRenderer.ts # 플레이어 그리기 코어를 담은 JS 문자열 (서버 GIF 생성과 공용)
├── activityPage.ts  # 디스코드 Activity 보면 플레이어(/activity + /activity/*.js·css, 인라인 스크립트 없음)
├── chartSound.ts    # 플레이어 타격음 JS 문자열(SOUND_JS) + 서버용 WAV 읽기·영상 가이드음 섞기(guideMix)
├── soundLabPage.ts  # npm run preview → /sounds 효과음 후보 비교(미리보기 전용)
├── guidePage.ts     # /sync 추가 북마클릿 설치 안내
├── preview.ts       # npm run preview: 가짜 데이터로 모든 페이지·북마클릿 오버레이를 띄우는 디자인 미리보기 (운영 서버는 안 씀)
└── dev.ts           # web-only local entrypoint
```

## WHERE TO LOOK

| Task | Location | Notes |
|---|---|---|
| Add HTTP route | `index.ts` | Follow `if (req.method && url.pathname)` chains. |
| 디스코드 이벤트 웹후크 | `discordEvents.ts` | `POST /discord/events`: 앱 공개 키로 Ed25519 서명(timestamp + 원문 본문) 확인(틀리면 401), PING·이벤트는 본문 없이 204. APPLICATION_AUTHORIZED 는 봇이 넣은 처리 함수(`setDiscordEventHandler`)로 → 앱을 내 계정에 추가한 사람에게 시작 안내 DM(`src/bot/welcome.ts`). 봇 없이 웹만 띄우면 503. |
| Change install guide | `guidePage()` in `index.ts` | PC/mobile tabs. |
| Change settings UI | `settingsPage.ts` | Inline HTML/CSS/JS; no framework. |
| Change settings API | `index.ts` settings API block | `/api/settings`, `/privacy`, `/preset`, `/bookmarklet`. |
| Change bookmarklet payload | `bookmarklet.ts` | Huge embedded JS string plus injection marker. |
| Web-only local preview | `dev.ts` | Starts server without Discord token/login. |
| 채보 플레이어 껍데기 | `chartPlayer.ts` | HTML/CSS와 컨트롤. 그리기 코어는 `chartRenderer.ts` 를 인라인한다. |
| 디스코드 Activity 플레이어 | `activityPage.ts`, `index.ts` 의 `/activity`·`/api/activity/*` | 루트에 `frame_id` 가 붙으면 `/activity` 로 보낸다. CSP 때문에 스크립트·CSS 는 모두 파일(`/activity/app.css`·`app.js`·`player.js`·`sdk.js`), 보면 데이터는 `<script type="application/json">`. 검색·열기와 Activity 링크의 `custom_id`(/검색 "채보 보기", `simai/songChart.ts` 로 곡·난이도 → 채보)는 `verifyInstance`·`allowOpen` 통과 뒤에만. |
| 노트·슬라이드 그리기 | `chartRenderer.ts` | canvas 링 렌더러. **백틱과 `${` 를 쓰지 말 것** (템플릿 문자열로 보관). `/보면` 미리보기 GIF도 이 코드를 vm 에 올려 쓴다. |
| 슬라이드 간접(판정 시뮬레이션) | `chartSim.ts` | 손가락이 별을 따라간다고 치고 슬라이드 판정을 돌린다(MajdataPlay 방식, GPL-3.0 영향). 서버 전용 — 결과(`DATA.sim`: 궤적이 사라지는 기록·눌린 센서)만 싣고 렌더러가 그린다(간접 기본 켜짐, 누른 센서 기본 꺼짐). |
| Scrape sync pipeline | `POST /sync` in `index.ts` | (feat/maishift) 친구 코드·최근 플레이(상세 수집은 COLLECT_PLAY_DETAILS 로 꺼 둠)·지방·게임 설정·서클·단위/클래스 이미지(`ri`, `saveRankImages`)만 받아 `saveSyncExtras` 로 저장하고, 연동돼 있으면 30·90초 뒤 maishift 확인을 예약한다. 프로필·전체 기록·레이팅 대상·성과는 maishift 쪽(`src/maishift/sync.ts`). 서클(`ci`/`cm` → `parseCircle`)은 판단 불가(undefined)면 기존 `circle_json` 을 유지한다. |
| Jacket/avatar endpoints | `GET /jacket`, `GET /avatar` in `index.ts` | Cache-first asset responses. |
| maimai icon relay | `GET /api/icon/{id}` → `iconProxy.ts` | 16-hex SEGA icon id only (no user data); intl → jp DX NET, png ≤512KB, memory cache, 60/min per IP. Handled before the global `Access-Control-Allow-Origin: *`: CORS only for `config.iconCorsOrigins` (exact origin or `https://*.domain`), always `Vary: Origin`, GET only. |

## ROUTES

| Route | Purpose |
|---|---|
| `GET /sync?code=TOKEN` | Bookmarklet install guide; dev preview allowed when `baseUrl` is empty. |
| `POST /sync?code=TOKEN` | Receives bookmarklet HTML payload and caches profile/session data. |
| `GET /settings?code=TOKEN` | User settings page: default server, circle privacy, translation, DX ✦ decimal, achievement filter. |
| `GET /api/settings` | JSON `{ private, presets, bookmarklets }`. |
| `POST /api/settings/privacy` | Toggle profile privacy. |
| `POST /api/settings/circle` | 서클 공개 토글(`sessions.circle_public`, 기본 공개). |
| `GET /bookmarklet.js?code=TOKEN` | Serves generated sync JS with enabled presets/extras. |
| `GET /avatar`, `GET /jacket` | Stored/fetched PNG assets. |
| `GET /api/icon/{id}` | DX NET icon relay for carol keyring (404 not on SEGA, 502 upstream failed, 429 rate limit). |
| `GET /chart?id=TOKEN` | simai 채보 플레이어. 토큰을 아는 사람만 열 수 있고 로그인은 요구하지 않는다. |
| `GET /chart/gif?id=TOKEN&start&dur&size&fps&speed&mirror&guide` | **폴백 전용** GIF 생성. OffscreenCanvas/Worker 가 없는 브라우저(구형 Safari 등)만 여기로 온다. 서버에서 옵션 클램프(길이 ≤60초, 크기 ≤800px), 동시 실행 `GIF_MAX_CONCURRENT`(2) 초과 시 429. `/chart` 와 `loadChart()` 공유. |

웹 플레이어의 GIF 생성은 기본적으로 **브라우저에서** 한다(`chartGifClient.ts`): 같은 렌더러(`chartRenderer.ts`)를 Web Worker 안 OffscreenCanvas 에 올리고 gifenc(브라우저 dist 를 워커에 인라인)로 인코딩한다 → 서버 CPU 0. 렌더러는 `__RJS`(문자열)로 워커에 넘겨 eval 하고, DATA/opts 는 postMessage 로 준다. Discord 미리보기(`utils/chartGif.ts`)는 별개로 여전히 서버에서 만든다. 프레임 간격은 서버의 `gifFrameMs` 와 같은 식을 워커에도 그대로 둔다(15·20·25·30·50fps, 50 은 브라우저에서만 — 서버 폴백은 30 까지).
| `GET /privacy`, `GET /terms` | Static legal pages. |
| `GET /admin/artists?code=ADMIN` | 아티스트 별명·번역(관리 토큰). `POST /api/admin/artists`(추가), `/delete`, `/translation`(아티스트당 번역 1개). 바꾸면 `loadArtistAliases()` 로 메모리 맵을 다시 읽는다. |
| `POST /api/settings/translate-artists?code=TOKEN` | /설정 "아티스트 이름 번역 표시"(`sessions.translate_artists`). |
| `GET /admin/fortune?code=ADMIN` | /운세 해설(관리 토큰). 오늘의 배정과 후보 보면(상수 11.0~15.0 — 행운의 곡 → 높은 순, 수천 개라 한 번에 200개만 그리고 검색으로 좁힌다). 기본 탭은 "오늘". `POST /api/admin/fortune` `{title, kind, diff, body}` — 500자까지, 빈 값이면 지워 특징 한 줄로. 카탈로그에 없는 보면에는 새로 쓰지 않는다. |
| `GET /admin/fortune-texts?code=ADMIN` | /운세 운세 문장(관리 토큰). 묶음(한마디 1~6위, 버튼/색/조심할 것 문장, 색 이름)마다 문장 한 칸씩, − 로 지우고 + 로 더한다(Enter 는 아래 새 칸, 묶음의 "저장"으로 반영). `POST /api/admin/fortune-texts` `{kind, lines}` — 빈 줄은 빼고, 빈 목록이면 기본 문장으로(행 삭제). 묶음마다 100개·한 문장 200자, 버튼/색/조심할 것 문장은 `{button}`/`{color}`/`{caution}` 필수(`src/fortuneTextDefaults.ts` `validateFortuneTexts`). 저장하면 메모리(`src/fortuneTexts.ts`)도 바로 바뀐다. |
| `GET /admin/patch-notes?code=ADMIN` | 패치노트 작성·게시(관리 토큰). 게시 시각이 기준이며 배포·버전과 연동하지 않는다. |
| `POST /api/admin/patch-notes`, `/publish`, `/delete` | 저장(`publish:true` 면 저장과 동시에 게시)·게시/게시 취소·삭제. 응답에 갱신된 목록을 담는다. |
| `GET /option.js?code=TOKEN` | 게임 옵션 프리셋 북마클릿 클라이언트(`optionPreset.ts`). DX NET 어느 페이지에서든 옵션 페이지를 same-origin fetch 해 읽고, 적용은 폼과 같은 POST(모든 select + CSRF `token`)를 보낸 뒤 다시 읽어 확인한다. |
| `GET /options?code=TOKEN` | 게임 설정 페이지. 현재 옵션(`user_options` 스냅샷)을 그룹별로 보여 주고 프리셋을 만들고·편집·삭제한다. 편집 선택지는 스냅샷의 option 목록(그 계정에서 고를 수 있는 값)이다. |
| `GET /api/options` | `{ snapshots, presets, max }`. |
| `POST /api/options/snapshot` | `/option.js` 가 읽은 옵션 페이지 HTML `{server, html}` → `parseUserOptions` 로 스냅샷 갱신. |
| `GET /api/option-presets`, `POST /api/option-presets`, `POST /api/option-presets/delete` | 옵션 프리셋 목록/저장/삭제. `id` 없이 저장하면 같은 이름을 덮어쓰고(최대 `OPTION_PRESET_MAX`), `id` 를 주면 그 프리셋을 수정한다(이름 중복은 `duplicate`). `option_presets` 테이블. |

## CONVENTIONS

- Do not introduce Express. `index.ts` intentionally uses Node `http` and manual routing.
- Route auth is `sync_token` query param resolved by `findUserBySyncToken`; production rejects missing/expired tokens with 403.
- `isDev = !CONFIG.baseUrl` allows local `/sync` and `/settings` preview without a token.
- Web pages use `@team-carol/design-system` (team-carol/carol-design-system) through `src/web/theme.ts`: `BASE_CSS` is the design system CSS (`carolCss`: `--crl-*` tokens, reset, `crl-*` components) plus carol-only bits (page frame, status text, switch). Use `crl-*` classes (`crl-btn crl-btn--primary`, `crl-card`, `crl-tabs crl-tabs--contained`, `crl-input`, `crl-tag`, `crl-topbar`, `crl-heading-2` …) and `var(--crl-*)` — don't hard-code colors; if a token looks wrong, fix it in the design system repo. Bookmarklet overlays can't use CSS variables: `bookmarklet.ts` interpolates `T` (= design system `color`), `optionPreset.ts`/`importClient.ts` get the palette via `withOverlayTheme()`. PNG cards and Discord colors import `color`/`toInt` from `@team-carol/design-system`; game colors (difficulty, rank, FC/AP, trophy) come from `@team-carol/design-system/game` (`games.ts` re-exports them). `npm run preview` serves every page and overlay with fake data (no DB/config). Start every `<style>` with `BASE_CSS` (admin pages add `ADMIN_CSS`) and use `pageHead()`/`topbar()`/`siteFooter()`/`adminTabs()`.
- `/brand/avatar.png` serves the carolbot avatar embedded as base64 in `brandAvatar.ts` (Docker only ships compiled `src/` → `dist/`).
- `settingsPage()` serializes data with `<`/`>` escaped before embedding in `<script>`.
- The injected maishift bookmarklet must not have `window.open` overridden; it opens a popup and needs native browser behavior.
- Bookmarklet execution is restricted to `maimaidx.jp` and `maimaidx-eng.com` before DOM work.
- 옵션 프리셋은 서버가 DX NET 에 직접 적용하지 않는다(세션 비보관). 적용은 항상 사용자 브라우저의 `/option.js` 가 한다. 계정에 없는 option 값(미해금 SE 등)은 건너뛰고 현재 값을 유지한다.

## SYNC GOTCHAS

- `/sync` writes `debug_fc.html`, `debug_record.html`, `debug_map.html` 등 in repo root.
- The old play-count-only `no_change` shortcut was removed; `/sync` should parse/cache posted data even when play count is unchanged.
- `/sync` rejects payloads without a 13-digit friend code or the record page.
- Recent-play storage is intentionally capped to the latest 5 games, not 5 songs; duplicate same-song plays must remain separate records.
- `POST /sync` stores `recent_json` as `{ recent, history }` (최근 플레이 + 성과 매칭용 플레이 이력), `map_json`, circle, options, and session friend code.
- 동기화 페이로드의 `uo`(옵션 설정 페이지 HTML, 선택 수집)는 `parseUserOptions` 로 읽어 `user_options` 에 서버별로 저장한다. 실패해도 동기화는 계속된다. dev 에서는 `debug_option.html` 로 남긴다.
- DX NET HTML selectors live in `src/scraper.ts`; check debug files first when SEGA layout changes.

## ANTI-PATTERNS

- Do not split web UI into React or templates unless explicitly requested; current surface is TS template strings.
- Do not move debug dumps into Docker data silently; docs expect repo-root files during dev.
- Do not remove the domain guard from bookmarklet JS.
- Do not let `baseUrl` drift from the public Cloudflare Tunnel URL in production.

## VALIDATION

```bash
npm run build
npm run dev:web
npm run preview   # http://localhost:3457/ — 디자인 확인용(DB 없음)
```

Manual QA: open `http://localhost:3456/sync` and `/settings` in local mode; use a real maimai DX NET page for bookmarklet sync behavior.
