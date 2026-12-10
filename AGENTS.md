# PROJECT KNOWLEDGE BASE

**Generated:** 2026-06-29
**Commit:** ce12773
**Branch:** master

## OVERVIEW

carol is a Discord bot plus raw Node HTTP server for maimai DX NET profiles. Users run a bookmarklet in their own logged-in browser; the server stores encrypted/session-derived profile data, never SEGA credentials.

## STRUCTURE

```
carol/
├── src/                 # shared TS runtime: DB, scraping, constants, crypto, fonts
│   ├── bot/             # Discord client, slash commands, embeds, roles, PNG cards
│   └── web/             # raw http server, bookmarklet JS, settings pages/APIs
├── docs/                # deployment/setup/design references
├── .github/workflows/   # master -> GHCR image -> GCP VM deploy
├── Dockerfile           # node:22-slim two-stage TS build
└── docker-compose.yml   # PostgreSQL + bot + cloudflared tunnel
```

## WHERE TO LOOK

| Task | Location | Notes |
|---|---|---|
| Bot startup / command registration | `src/bot/index.ts` | Also starts the web server and routes button `customId`s. |
| Slash command behavior | `src/bot/commands/` | Korean command names; modules export `data` + `execute`. |
| First-add welcome / 시작 안내 | `src/bot/welcome.ts`, `src/web/discordEvents.ts` | Server add: `GuildCreate` → greeting + start steps in the server (once per server, `guild_welcomes`). App added to a user account: Discord event webhook `POST /discord/events` (APPLICATION_AUTHORIZED) → same guide by DM (once per user, `user_welcomes`). `/도움말` is `src/bot/commands/help.ts`. |
| Recent/search/rating embeds | `src/bot/utils/embeds.ts` | Button builders and paginated embed assembly. |
| Rating-card PNG | `src/bot/utils/ratingCard.ts` | satori + resvg, no JSX; DB render cache by sync time/version. |
| Auto role tiers | `src/bot/utils/roles.ts` | Guild auto-role toggle is `/서버설정`, not user `/설정`. |
| Web routes / sync ingest | `src/web/index.ts` | Manual `req.method` + `url.pathname` chains. |
| Bookmarklet source | `src/web/bookmarklet.ts` | Embedded JS string; preset bookmarklets injected before extras. |
| Web settings UI | `src/web/settingsPage.ts` | Inline HTML/CSS/JS, no React/templates. |
| simai 채보 파싱 | `src/simai/parse.ts` | maidata.txt -> 타임라인. 순수 함수, 유닛 테스트 있음. |
| 채보 플레이어 페이지 | `src/web/chartPlayer.ts` | 페이지 껍데기. 그리기 코어는 `chartRenderer.ts`. |
| 노트 그리기 코어 | `src/web/chartRenderer.ts` | 브라우저와 서버(GIF)가 공용. 템플릿 문자열이라 백틱 금지. |
| 슬라이드 간접(판정 시뮬레이션) | `src/web/chartSim.ts` | 슬라이드 판정을 서버에서 돌려, 다른 슬라이드를 처리하는 손에 궤적이 같이 지워지는 것(간접)과 눌린 센서를 플레이어·GIF·영상에 싣는다. 판정 방식은 MajdataPlay(GPL-3.0)를 옮긴 것 — 브라우저로 내려보내지 말 것. |
| 플레이어 타격음 | `src/web/chartSound.ts`, `assets/sounds/` | 웹·Activity·풀영상 공용(`SOUND_JS`·`guideMix`). 파일은 CC0 이거나 직접 합성한 것만(`hit.wav` 는 `scripts/make-hit-sounds.js`). 영상 소리를 바꾸면 `chartVideoQueue.ts` `RENDER_VERSION` 을 올린다. |
| 디스코드 Activity 플레이어 | `src/web/activityPage.ts`, `src/activity.ts` | (한국 차단으로 `SHOW_ACTIVITY_ENTRIES` 로 꺼 둠: 버튼 없음, "채보 보기"는 mai-notes 보면 페이지로) `/보면` "디스코드에서 보기"(`chartact:`), `/검색` "채보 보기" Activity 링크(custom_id → `src/simai/songChart.ts`). Entry Point 는 봇이 처리(초대 메시지 없음). 인라인 스크립트 금지(CSP), SDK 는 빌드 때 묶음(`scripts/build-activity-sdk.js`). |
| 채보 공급원 추상화 | `src/simai/source.ts` | `registry:` / `mainotes:` 키로 채보를 찾는다. 공급원 추가·제거는 여기만 건드린다. |
| mai-notes 메타데이터 | `src/mainotes/` | manifest.json 사본(곡·난이도·정수). **채보 본문은 받지 않는다** — 아래 제약 참고. |

### mai-notes 연동 제약

`src/mainotes/` 는 **메타데이터 인덱스 전용**이다. 곡 검색과 난이도 표시에만 쓰고, simai 본문은 가져오지 않는다.

- 채보 본문은 `https://mai-notes.com/data/charts/<UUID>.txt`(공개 /data/ 경로)에서 받는다. **`config.mainotesFetchCharts` 가 켜졌을 때만**이며 커밋 기본값은 false 다 — 이용약관 제7조와 운영자 문의 답변 대기 때문. 지금은 테스트용으로만 로컬에서 켠다.
- `load()` 는 받은 채보를 `simai_charts`(source='mainotes')에 캐시해 다시 받지 않는다. 본문은 헤더가 없어 제목·아티스트·난이도는 메모리 인덱스(manifest)에서 채운다.
- 거절되면 `src/mainotes/` 삭제 + `registerChartSource(mainotesSource)` 한 줄 제거로 끝난다. 나머지 기능은 그대로 남는다.
- 통신은 manifest.json 하루 1회 + ETag 조건부 + User-Agent 식별. 운영자가 요구한 조건이 "대량 통신 금지" 하나뿐이라 이 셋이 그 약속의 구현이다.
| 미리보기 GIF | `src/bot/utils/chartGif.ts` | 같은 렌더러를 vm+napi-canvas 로 돌려 프레임을 뽑는다. |
| DB schema/storage | `src/storage/postgres.ts` | PostgreSQL storage and numbered migrations. |
| maimai parsing | `src/scraper.ts` | Cheerio selectors tied to DX NET markup. |
| Song constants/jackets | `src/constants.ts` | maishift song catalog (ASIA + JAPAN) cached daily in `constants_cache`; startup network failure is non-fatal. JP-only jacket images come from the otoge-db image mirror (maimaidx.jp TLS chain breaks Node fetch). |
| Visual tokens | `@team-carol/design-system`, `src/web/theme.ts` | Shared brand/game tokens for web pages, overlays and PNG cards. Bump `CARD_VERSION`/`ACH_CARD_VERSION` when card colors change. |
| Deploy/runbook | `docs/DEPLOY.md`, `docs/SETUP.md` | Cloudflare tunnel + GCP VM workflow. |

## CODE MAP

TypeScript LSP was unavailable in this workspace, and codegraph is not indexed. Centrality below is based on direct file inspection.

| Symbol / File | Type | Location | Role |
|---|---|---|---|
| `COMMANDS` | registry | `src/bot/index.ts` | Registers all slash commands through Discord REST. |
| `client.on(Events.InteractionCreate)` | router | `src/bot/index.ts` | Dispatches commands plus `serverset:`, `recent:`, `page:`, `share:`, `rt:`, `search:`, `goal:` buttons. |
| `startWebServer` | entry | `src/web/index.ts` | Owns all HTTP routes and `/sync` parse/cache pipeline. |
| `guidePage` | HTML generator | `src/web/index.ts` | `/sync` install UI for PC/mobile plus settings link. |
| `settingsPage` | HTML generator | `src/web/settingsPage.ts` | Default server, circle privacy, translation, DX ✦ decimal, achievement filter. |
| `buildBookmarkletJs` | generator | `src/web/bookmarklet.ts` | Wraps embedded sync JS and evaluates enabled extra scripts. |
| `MAISHIFT_BOOKMARKLET` | constant | `src/web/bookmarklet.ts` | maishift bookmarklet, always run with carol's bookmarklet. |
| `saveSyncExtras` / `saveUserSession` | persistence | `src/storage/postgres.ts` | Main write path after `/sync` (feat/maishift: 부가 데이터만; 프로필은 maishift). |
| `getUserSyncToken` / `findUserBySyncToken` | auth link | `src/storage/postgres.ts` | Token-based web access for `/sync` and `/settings`. |
| `parseHome` / `parseMusicScore` | scraper | `src/scraper.ts` | CSS-selector parsing of DX NET HTML. |
| `renderRatingCard` | PNG render | `src/bot/utils/ratingCard.ts` | Rating image generation and cache population. |

## CONVENTIONS

- Config is `config.json` in repo root, copied from `config.json.example`; not `.env`. Docker also needs `.env` only for `CF_TUNNEL_TOKEN`.
- Empty `encryptionKey` is generated on first start and written back to `config.json`; do not overwrite the file after first run.
- `baseUrl` controls bookmarklet URLs. Empty means local `http://localhost:{webPort}`; production must set the tunnel/domain URL.
- TypeScript is strict CommonJS targeting ES2022. Build output, declarations, and maps go to `dist/`.
- Runtime storage is PostgreSQL through `DATABASE_URL`; migrations in `src/storage/postgres.ts` are numbered and immutable once released.
- Slash commands use Korean names. User `/설정` links to web settings; guild auto-role lives in `/서버설정`.
- Slash commands also carry English (`en-US`·`en-GB`) and Japanese (`ja`) localizations from one table, `src/commandLocalizations.ts` (command/option/subcommand names and descriptions, choice names). When you add or rename a command, option or choice, add its translations there too — `test/unit/commandLocalizations.test.js` fails otherwise. Discord still sends default (Korean) names in interactions, and `/관리` command overrides change only the Korean defaults.
- Web UI is inline string HTML/CSS/JS. Web pages use `@team-carol/design-system` (team-carol/carol-design-system) through `src/web/theme.ts`: `BASE_CSS` is the design system CSS (`carolCss`: `--crl-*` tokens, reset, `crl-*` components) plus carol-only bits (page frame, status text, switch). Use `crl-*` classes (`crl-btn crl-btn--primary`, `crl-card`, `crl-tabs crl-tabs--contained`, `crl-input`, `crl-tag`, `crl-topbar`, `crl-heading-2` …) and `var(--crl-*)` — don't hard-code colors; if a token looks wrong, fix it in the design system repo. Bookmarklet overlays can't use CSS variables: `bookmarklet.ts` interpolates `T` (= design system `color`), `optionPreset.ts`/`importClient.ts` get the palette via `withOverlayTheme()`. PNG cards and Discord colors import `color`/`toInt` from `@team-carol/design-system`; game colors (difficulty, rank, FC/AP, trophy) come from `@team-carol/design-system/game` (`games.ts` re-exports them; `MAI_MARK_COLOR` also takes the scraper/maishift `FDX`/`FDX+` keys). Game colors the design system does not have yet (ST/DX badge `MAI_KIND_COLOR`, 宴 `MAI_UTAGE_COLOR`, clear/覇者 `MAI_CLEAR_COLOR`, DX ★ `MAI_DX_STAR_COLOR`) live only in `games.ts` — reuse them instead of writing hex values, and move them to the design system repo when it adds them. Discord embed/container colors use `toInt(color.accent)` (status colors: `success`/`warning`/`danger`/`dim`); `0x2b2d31` (Discord embed background, hides the stripe) is intentional. Palettes that copy game art (rating plate gradients, version/stamp-character colors, rating role colors, chart ramps) stay in their card files. `npm run preview` serves every page and overlay with fake data (no DB/config).
- Rating-card UI uses satori without JSX via the local `el()` helper and NotoSansJP fonts cached under `{DATA_DIR}/fonts/`.

## ANTI-PATTERNS (THIS PROJECT)

- Do not store SEGA credentials. Bookmarklet-pushed HTML/cookies are the only current sync path.
- Do not reintroduce SQLite runtime storage, SQLite import tooling, or the removed catalog baseline crawler.
- Do not import Express or routers for web routes; `src/web/index.ts` intentionally uses raw `http` and manual route chains.
- Do not change `customId` formats casually; builder code and `src/bot/index.ts` router must change together.
- Do not rely on `auth.ts` for the current flow; it is a full login/session client but not wired into bookmarklet sync.
- Do not treat DX NET selectors as stable. On scraping breakage, inspect `debug_home.html`, `debug_pd.html`, `debug_fc.html`, `debug_record.html`, `debug_rating_target.html`.
- Do not re-render rating cards unnecessarily; `rating_card_blob` is cached until `lastSyncedAt` or card version changes.

## COMMANDS

```bash
npm run build     # tsc -> dist/
npm start         # node dist/bot/index.js
npm run dev       # ts-node src/bot/index.ts
npm run dev:web   # ts-node src/web/dev.ts, no Discord client
npm run preview   # design preview of pages + bookmarklet overlays, fake data, no DB
docker compose up -d
```

No linter or formatter is configured. Validation is `npm run test:integration` plus manual Discord/web/bookmarklet checks.

## NOTES

- `POST /sync` returns HTTP 200 body `no_change` when play count matches cached data and `clearJson` is non-empty; empty `clearJson` bypasses the guard.
- Debug HTML files are dev artifacts written to repo root, not Docker `/app/data`.
- Runtime state is PostgreSQL; local SQLite files are migration archives only.
- GitHub Actions triggers on `master`, builds/pushes GHCR image, then SSHes to GCP VM and runs `docker compose pull && docker compose up -d && docker image prune -f`.
- `.dockerignore` excludes config, DB/data, debug HTML, `.git`, and local generated artifacts from images.
