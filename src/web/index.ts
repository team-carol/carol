import * as http from "http";
import * as fs from "fs";
import { createHash, timingSafeEqual } from "crypto";
import { gunzip } from "zlib";
import { promisify } from "util";
import { parseFriendCode as parseFC, parseRecentRecords, parsePlaylogHistory, getMaimaiBaseUrl, parseMapAreas, parsePlaylogDetail, parseUserOptions, parseCircle } from "../scraper";
import { saveSyncExtras, getMaishiftLink, achievementProfileKeys, saveUserSession, findUserBySyncToken, getAvatarBlob, getSongJacket, saveSongJacket, getUserDefaultServer, setUserDefaultServer, isMaimaiServer, getMapImage, saveMapImage, backfillEventRatingUp, getAllAliases, listNameTranslations, setNameTranslation, addAlias, deleteAlias, setAliasTranslation, getAllArtistAliases, addArtistAlias, deleteArtistAlias, setArtistAliasTranslation, setMessageOverride, deleteMessageOverride, getTranslateTitles, setTranslateTitles, getTranslateArtists, setTranslateArtists, getDxRankDecimal, setDxRankDecimal, saveProfileCircle, saveSharedCircle, getCirclePublic, setCirclePublic, getRegisteredUserCount, getAchievementMinimum, setAchievementMinimum, getPolicyAck, setPolicyAck, getSimaiChart, saveSimaiChart, listRegistryCharts, auditRegistryCharts, listOptionPresets, saveOptionPreset, deleteOptionPreset, saveOptionSnapshot, getOptionSnapshots, listPatchNotes, savePatchNote, setPatchNotePublished, deletePatchNote, listFortuneComments, setFortuneComment } from "../storage";
import { POLICY_VERSION } from "../policy";
import type { SongAliasRow } from "../storage/types";
import { scheduleMaishiftCheck, peekMaishiftRating } from "../maishift";
import { noteFortuneClears, clearEventsOf } from "../fortuneClears";
import { saveRepeatApEvents } from "../apRepeat";
import { saveRankImages, knownRankImageFiles } from "../rankImages";
import { buildBookmarkletJs, setBaseUrl, getBaseUrl, buildBookmarklet, MAISHIFT_BOOKMARKLET } from "./bookmarklet";
import { OPTION_CLIENT_JS, OPTION_PRESET_MAX, buildOptionBookmarklet, sanitizeOptionPreset } from "./optionPreset";
import { optionsPage } from "./optionsPage";
import { patchNotesAdminPage } from "./patchNotesAdminPage";
import { sanitizePatchNote } from "../patchNotes";
import { appVersion } from "../version";
import { getAllSongTitles, getAllArtists, getFortunePool, getConstant } from "../constants";
import { settingsPage } from "./settingsPage";
import { aliasAdminPage } from "./aliasAdminPage";
import { artistAliasAdminPage } from "./artistAliasAdminPage";
import { chartPlayerPage, chartNotFoundPage, type ChartPlayerData } from "./chartPlayer";
import { activityPage, activityAsset } from "./activityPage";
import { HIT_SOUND_PATH, hitSoundWav } from "./chartSound";
import { chartForInstance, setInstanceChart, verifyInstance, allowOpen, isActivityId } from "../activity";
import { searchAllCharts } from "../simai/chartSearch";
import { resolveSongChartId } from "../simai/songChart";
import { chartFromKey } from "../bot/commands/chart";
import { parseMaidata } from "../simai/parse";
import { sanitizeSong, buildMaidata, atwikiChartId, parseAtwikiId } from "../simai/atwiki";
import { loadRegistryIndex } from "../simai/registryIndex";
import { importBookmarkletPage } from "./importPage";
import { IMPORT_CLIENT_JS } from "./importClient";
import { renderChartGifAsync } from "../bot/utils/chartGif";
import { getReadyVideo } from "../bot/utils/chartVideoQueue";
import type { Chart } from "../simai/types";
import { messagesAdminPage, type MessageRowVM } from "./messagesAdminPage";
import { commandsAdminPage, type CommandRowVM } from "./commandsAdminPage";
import { getCommandDefinitions, getCommandOverride, applyOverride, orderedOptions, canonicalOrder, validateOverride as validateCommandOverride, saveCommandOverride, syncCommandsNow, type CommandJson } from "../commandOverrides";
import { BRAND_AVATAR_PATH } from "./theme";
import { guidePage } from "./guidePage";
import { ICON_PATH_PREFIX, handleIconRequest } from "./iconProxy";
import { privacyPage, termsPage } from "./legalPages";
import { BRAND_AVATAR_PNG } from "./brandAvatar";
import {
  MESSAGE_KEYS, defaultOf, getOverride, rawText, placeholdersOf,
  validateOverride, loadMessages, type MessageKey,
} from "../messages";
import { isValidAdminToken, issueAdminToken } from "./adminAuth";
import { loadAliases, loadArtistAliases } from "../aliases";
import { noteAreaNames, setNameTranslationCache, NAME_KINDS, type NameKind } from "../nameTranslations";
import { namesAdminPage } from "./namesAdminPage";
import { fortuneAdminPage, FORTUNE_COMMENT_MAX, type FortuneAdminRow, type FortuneAdminToday } from "./fortuneAdminPage";
import { fortuneTextsAdminPage } from "./fortuneTextsAdminPage";
import {
  FORTUNE_TEXT_KINDS, DEFAULT_FORTUNE_TEXTS, fortuneTexts, isCustomFortuneText, isFortuneTextKind, cleanFortuneTexts, validateFortuneTexts,
  saveFortuneTexts,
} from "../fortuneTexts";
import { fortuneOfDay } from "../fortuneDaily";
import { fortuneChartKey, tierName, fortuneDay, fortuneDateText, type FortuneChart } from "../fortune";
import { CONFIG, PORT } from "../config";
import { handleDiscordEventRequest } from "./discordEvents";

const isDev = !CONFIG.baseUrl;
// 도메인 이전 공지: 구 도메인(Host가 baseUrl과 다름)으로 들어온 요청에만 경고 표시. 이전 완료 후 삭제할 것.
const DOMAIN_MIGRATION_CUTOFF = "2026-10-01";
const DISCORD_INVITE_BASE_URL = "https://discord.com/oauth2/authorize";
const DISCORD_INVITE_PERMISSIONS = "2415938560";
const DISCORD_INVITE_INTEGRATION_TYPE = "0";
const gunzipAsync = promisify(gunzip);
const MAX_SYNC_BYTES = 20_000_000;

export { setBaseUrl, getBaseUrl, buildBookmarklet };

// 길드 수/게이트웨이 핑은 Discord client에서만 알 수 있어 지연 게터로 주입받는다 (요청 시 호출).
let getGuildCount: (() => number) | null = null;
export function setGuildCountProvider(fn: () => number): void { getGuildCount = fn; }
let getGatewayPing: (() => number) | null = null;
export function setGatewayPingProvider(fn: () => number): void { getGatewayPing = fn; }

const processStartedAt = Date.now();
// /admin/status(carol-ops)용 근사값: 파싱 성공 여부와 무관하게 유효한 /sync 요청을
// 받은 시각. 재시작하면 초기화되며, 별도로 영속화하지 않는다.
let lastSyncAt: number | null = null;

// sha256으로 먼저 다이제스트해서 timingSafeEqual의 "길이가 같아야 함" 제약을
// 우회한다 (원문 길이가 달라도 비교 가능, 비교 자체는 여전히 상수 시간).
function secretsMatch(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a).digest();
  const digestB = createHash("sha256").update(b).digest();
  return timingSafeEqual(digestA, digestB);
}

const OPTION_TYPE_LABEL: Record<number, string> = {
  1: "하위 명령", 2: "명령 묶음", 3: "글", 4: "정수", 5: "예/아니오", 6: "유저", 7: "채널", 8: "역할", 9: "멘션", 10: "숫자", 11: "파일",
};

/** 명령어 관리 페이지의 한 줄: 기본값과 지금 덮어쓴 값(src/commandOverrides.ts). */
function commandRowVM(key: string, json: CommandJson): CommandRowVM {
  const o = getCommandOverride(key);
  const shown = applyOverride(json, o);
  return {
    key,
    defName: json.name,
    name: shown.name,
    defDescription: json.description,
    description: shown.description,
    options: (json.options ?? []).map((op) => ({
      name: op.name,
      shownName: o?.optionNames?.[op.name] ?? op.name,
      type: OPTION_TYPE_LABEL[op.type] ?? String(op.type),
      required: !!op.required,
      defDescription: op.description,
      description: o?.optionDescriptions?.[op.name] ?? op.description,
    })),
    // 원래 이름으로(shown.options 는 디스코드에 보일 이름이라 페이지가 옵션을 못 찾는다)
    order: orderedOptions(json, o).map((op) => op.name),
    changed: !!o,
  };
}

function discordInviteUrl(): string | null {
  const configuredUrl = CONFIG.discordInviteUrl?.trim();
  if (configuredUrl) return configuredUrl;

  const clientId = CONFIG.clientId.trim();
  if (!clientId) return null;

  const params = new URLSearchParams({
    client_id: clientId,
    permissions: DISCORD_INVITE_PERMISSIONS,
    integration_type: DISCORD_INVITE_INTEGRATION_TYPE,
    scope: "applications.commands bot",
  });
  return `${DISCORD_INVITE_BASE_URL}?${params.toString()}`;
}

async function cacheMapImages(areas: readonly { imageUrl: string }[], server: string): Promise<number> {
  const uniqueUrls = Array.from(new Set(areas.map((area) => area.imageUrl).filter((url) => url.length > 0)));
  let saved = 0;
  for (const imageUrl of uniqueUrls) {
    if (await getMapImage(imageUrl)) continue;
    try {
      const resp = await fetch(imageUrl);
      if (!resp.ok) continue;
      await saveMapImage(imageUrl, Buffer.from(await resp.arrayBuffer()));
      saved++;
    } catch (e) {
      console.warn(`[web] map image fetch failed (${server}): ${imageUrl}`, e instanceof Error ? e.message : e);
    }
  }
  return saved;
}

/** 저장된 채보를 재생/렌더에 쓸 Chart 로 만든다. /chart 와 /chart/gif 가 공유한다. */
async function loadChart(id: string): Promise<{ row: NonNullable<Awaited<ReturnType<typeof getSimaiChart>>>; chart: Chart } | null> {
  const row = /^[A-Za-z0-9_-]{8,64}$/.test(id) ? await getSimaiChart(id) : null;
  if (!row) return null;
  // 원본 maidata 가 있으면 열 때마다 다시 파싱한다. 저장된 chart_json 은 업로드
  // 시점의 파서 결과라, 파서를 고쳐도 옛 채보에는 반영되지 않는다.
  let chart: Chart | null = null;
  if (row.maidata) {
    const re = parseMaidata(row.maidata);
    chart = (re.charts[row.difficulty] ?? Object.values(re.charts)[0] ?? null) as Chart | null;
  }
  if (!chart) chart = JSON.parse(row.chartJson) as Chart;
  return { row, chart };
}

// GIF 렌더는 CPU 를 오래 먹는 워커라, 페이지에서 연타로 몰리면 서버가 죽는다.
// 동시에 도는 수를 막는다. 넘치면 429 로 돌려보내 사용자가 다시 누르게 한다.
let gifInFlight = 0;
const GIF_MAX_CONCURRENT = 2;

export function startWebServer(port: number): void {
  const server = http.createServer((req, res) => { void (async () => {
    const url = new URL(req.url || "/", `http://localhost:${port}`);
    // 아이콘 중계는 CORS 를 팀 프로젝트로만 연다. 아래 공통 CORS(*) 를 받지 않게 먼저 처리한다.
    if (url.pathname.startsWith(ICON_PATH_PREFIX)) { await handleIconRequest(req, res, url.pathname); return; }

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Content-Encoding");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

    // 디스코드 이벤트 웹후크(앱을 내 계정에 추가 → 시작 안내 DM). 서명 확인·처리는 discordEvents.ts.
    if (req.method === "POST" && url.pathname === "/discord/events") { await handleDiscordEventRequest(req, res); return; }

    if (req.method === "GET" && url.pathname === "/invite") {
      const targetUrl = discordInviteUrl();
      if (!targetUrl) { res.writeHead(500); res.end("missing_client_id"); return; }
      res.writeHead(302, { Location: targetUrl, "cache-control": "no-cache" });
      res.end();
      return;
    }

    // simai 채보 플레이어. id 는 업로드 시 발급한 무작위 토큰이고, 링크를 아는
    // 사람만 열 수 있다(비공개가 아니라 "추측 불가"). 로그인은 요구하지 않는다.
    if (req.method === "GET" && url.pathname === "/chart") {
      const id = (url.searchParams.get("id") || "").trim();
      let loaded;
      try {
        loaded = await loadChart(id);
      } catch {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        res.end("chart_corrupt");
        return;
      }
      if (!loaded) {
        res.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
        res.end(chartNotFoundPage("채보를 찾을 수 없습니다", "링크가 잘못됐거나, 업로드된 채보의 보관 기간이 지났습니다."));
        return;
      }
      const { row, chart } = loaded;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "private, max-age=300" });
      res.end(chartPlayerPage({
        id: row.id, title: row.title, artist: row.artist, designer: row.designer,
        level: row.level, difficulty: row.difficulty, chart,
      }));
      return;
    }

    // ─── 디스코드 Activity 보면 플레이어 (activityPage.ts, src/activity.ts) ─────────
    // 개발자 포털 URL 매핑의 루트(/ → 이 서버)로 열리면 주소에 frame_id 가 붙어 온다. /activity 로 보낸다(쿼리 그대로).
    if (req.method === "GET" && url.pathname === "/" && url.searchParams.has("frame_id")) {
      res.writeHead(302, { Location: `/activity${url.search}`, "cache-control": "no-store" });
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/activity") {
      const instanceId = url.searchParams.get("instance_id") || "";
      const channelId = url.searchParams.get("channel_id") || "";
      const wanted = (url.searchParams.get("chart") || "").trim();
      const customId = (url.searchParams.get("custom_id") || "").trim();
      const loadedAt = Date.now();
      let data: ChartPlayerData | null = null;
      // Activity 링크(/검색 "채보 보기")로 열면 custom_id 에 곡·난이도가 온다(src/simai/songChart.ts). 처음 여는 mai-notes 보면은
      // 본문을 받으므로 /api/activity/open 처럼 진짜 인스턴스에서, 인스턴스마다 3초에 한 번만 받는다. 연 보면은 인스턴스에 묶는다.
      if (!wanted && customId && isActivityId(instanceId) && (await verifyInstance(instanceId)) && allowOpen(instanceId, loadedAt)) {
        const hit = resolveSongChartId(customId);
        const x = hit ? await chartFromKey(hit.key) : null;
        if (x && typeof x !== "string") {
          setInstanceChart(instanceId, x.id, loadedAt);
          data = { id: x.id, title: x.title, artist: x.artist, designer: x.designer, level: x.level, difficulty: x.diff, chart: x.chart };
        }
      }
      const id = data ? "" : wanted || chartForInstance(isActivityId(instanceId) ? instanceId : "", isActivityId(channelId) ? channelId : "", loadedAt)?.chartId || "";
      if (id) {
        try {
          const loaded = await loadChart(id);
          if (loaded) data = { id: loaded.row.id, title: loaded.row.title, artist: loaded.row.artist, designer: loaded.row.designer, level: loaded.row.level, difficulty: loaded.row.difficulty, chart: loaded.chart };
        } catch (e) {
          console.error("[activity] 채보 불러오기 실패:", e);
        }
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(activityPage({ clientId: CONFIG.clientId, data, loadedAt }));
      return;
    }
    if (req.method === "GET" && url.pathname.startsWith("/activity/")) {
      const asset = activityAsset(url.pathname);
      if (!asset) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "content-type": asset.type, "cache-control": url.pathname === "/activity/sdk.js" ? "public, max-age=3600" : "no-cache" });
      res.end(asset.body);
      return;
    }
    if (url.pathname === "/api/activity/state" || url.pathname === "/api/activity/search" || url.pathname === "/api/activity/open") {
      const json = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
      const instanceId = url.searchParams.get("instance_id") || "";
      const channelId = url.searchParams.get("channel_id") || "";
      if (req.method === "GET" && url.pathname === "/api/activity/state") {
        const hit = chartForInstance(isActivityId(instanceId) ? instanceId : "", isActivityId(channelId) ? channelId : "");
        json(200, { chart: hit?.chartId ?? null, at: hit?.at ?? null });
        return;
      }
      // 검색·열기는 진짜 Activity 인스턴스에서만(mai-notes 본문을 처음 받는 요청이 섞여 있다).
      if (!(await verifyInstance(instanceId))) { json(403, { ok: false, error: "디스코드 Activity 안에서만 쓸 수 있습니다." }); return; }
      if (req.method === "GET" && url.pathname === "/api/activity/search") {
        const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
        const items = q ? searchAllCharts(q, 30).map((h) => ({ key: h.key, title: h.title, artist: h.artist, difficulty: h.difficulty, level: h.level, type: h.type })) : [];
        json(200, { ok: true, items });
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/activity/open") {
        let key = "";
        try { key = String((JSON.parse(await readBody(req, 4096)) as { key?: unknown }).key ?? ""); } catch { /* 아래에서 거절 */ }
        if (!key || key.length > 200) { json(400, { ok: false, error: "보면을 다시 골라 주세요." }); return; }
        if (!allowOpen(instanceId)) { json(429, { ok: false, error: "잠시 뒤 다시 골라 주세요." }); return; }
        const x = await chartFromKey(key);
        if (typeof x === "string") { json(200, { ok: false, error: x }); return; }
        setInstanceChart(instanceId, x.id);
        json(200, { ok: true, id: x.id });
        return;
      }
      res.writeHead(405); res.end();
      return;
    }

    // 보면 플레이어 타격음(웹 플레이어·Activity, assets/sounds/hit.wav — CC0)
    if (req.method === "GET" && url.pathname === HIT_SOUND_PATH) {
      const wav = hitSoundWav();
      if (!wav) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "content-type": "audio/wav", "content-length": wav.length, "cache-control": "public, max-age=86400" });
      res.end(wav);
      return;
    }

    // 렌더 완료된 풀영상(MP4)을 스트리밍한다. Range 지원(영상 탐색). 렌더 트리거는
    // Discord 버튼이 하고, 여기서는 이미 만들어진 파일만 서빙한다.
    if (req.method === "GET" && url.pathname === "/chart/video") {
      const id = (url.searchParams.get("id") || "").trim();
      const ready = /^[A-Za-z0-9_-]{8,64}$/.test(id) ? await getReadyVideo(id) : null;
      if (!ready) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); res.end("not_ready"); return; }
      const total = ready.bytes;
      const range = req.headers.range;
      const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
      const headBase = { "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "private, max-age=86400" };
      if (m) {
        let start = m[1] ? parseInt(m[1], 10) : 0;
        let end = m[2] ? parseInt(m[2], 10) : total - 1;
        if (isNaN(start) || isNaN(end) || start > end || end >= total) {
          res.writeHead(416, { "content-range": `bytes */${total}` }); res.end(); return;
        }
        res.writeHead(206, { ...headBase, "content-range": `bytes ${start}-${end}/${total}`, "content-length": end - start + 1 });
        fs.createReadStream(ready.path, { start, end }).pipe(res);
      } else {
        res.writeHead(200, { ...headBase, "content-length": total });
        fs.createReadStream(ready.path).pipe(res);
      }
      return;
    }

    // 플레이어 페이지에서 구간·길이를 골라 GIF 를 내려받는다. Discord 미리보기와
    // 같은 렌더러/워커를 쓰고, 여기서는 옵션만 안전 범위로 자른다.
    if (req.method === "GET" && url.pathname === "/chart/gif") {
      const id = (url.searchParams.get("id") || "").trim();
      const num = (k: string, def: number) => { const v = parseFloat(url.searchParams.get(k) || ""); return Number.isFinite(v) ? v : def; };
      const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

      let loaded;
      try {
        loaded = await loadChart(id);
      } catch {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }); res.end("chart_corrupt"); return;
      }
      if (!loaded) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); res.end("not_found"); return; }

      if (gifInFlight >= GIF_MAX_CONCURRENT) {
        res.writeHead(429, { "content-type": "text/plain; charset=utf-8", "retry-after": "5" });
        res.end("busy"); return;
      }

      const { row, chart } = loaded;
      // 길이 1~60초, 크기 200~800px, 10~30fps, 노트 속도 1~12. 시작은 곡 안으로.
      // 50fps 는 브라우저에서 만들 때만 된다(서버는 프레임 수가 많아지면 오래 붙잡혀 30 까지로 둔다).
      // 클라이언트(OffscreenCanvas)가 안 되는 브라우저를 위한 폴백 경로다.
      const durationMs = clamp(num("dur", 6), 1, 60) * 1000;
      const size = Math.round(clamp(num("size", 400), 200, 800));
      const fps = Math.round(clamp(num("fps", 15), 10, 30));
      const speed = clamp(num("speed", 6.5), 1, 12);
      const maxStart = Math.max(0, chart.durationMs - durationMs);
      const startMs = clamp(num("start", 0) * 1000, 0, maxStart);
      const mirror = url.searchParams.get("mirror") === "1";
      const guide = url.searchParams.get("guide") !== "0";
      const indirect = url.searchParams.get("indirect") !== "0";
      const sensors = url.searchParams.get("sensors") === "1";
      const slideSpeed = clamp(num("sspeed", 0), -1, 1);
      const hud = url.searchParams.get("hud") !== "0";

      gifInFlight++;
      try {
        const gif = await renderChartGifAsync(
          { id: row.id, title: row.title, artist: row.artist, designer: row.designer,
            level: row.level, difficulty: row.difficulty, chart },
          { startMs, durationMs, size, fps, speed, mirror, guide, indirect, sensors, slideSpeed, hud },
        );
        const safe = (row.title || "chart").replace(/[^\w.-]+/g, "_").slice(0, 40) || "chart";
        res.writeHead(200, {
          "content-type": "image/gif",
          "content-length": gif.length,
          "content-disposition": `attachment; filename="${safe}.gif"`,
          "cache-control": "no-store",
        });
        res.end(gif);
      } catch (e) {
        console.error("[chart/gif] 렌더 실패:", e);
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        res.end("render_failed");
      } finally {
        gifInFlight--;
      }
      return;
    }

    // 랜딩페이지용 통계 (carol-web의 STATS_URL 대상)
    if (req.method === "GET" && url.pathname === "/api/stats") {
      const userCount = await getRegisteredUserCount();
      const serverCount = getGuildCount ? getGuildCount() : 0;
      const version = appVersion();
      res.writeHead(200, {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=300",
      });
      res.end(JSON.stringify({ userCount, serverCount, version }));
      return;
    }

    // carol-ops 전용. carolStatusSecret(carol-ops) == opsSharedSecret(여기) 헤더 인증.
    if (req.method === "GET" && url.pathname === "/admin/status") {
      const expected = CONFIG.opsSharedSecret;
      const provided = req.headers["x-carol-ops-secret"];
      if (!expected || typeof provided !== "string" || !secretsMatch(provided, expected)) {
        res.writeHead(401); res.end("unauthorized"); return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        guildCount: getGuildCount ? getGuildCount() : 0,
        gatewayPingMs: getGatewayPing ? getGatewayPing() : -1,
        lastSyncAt: lastSyncAt ? new Date(lastSyncAt).toISOString() : null,
        uptimeSeconds: Math.floor((Date.now() - processStartedAt) / 1000),
        userCount: await getRegisteredUserCount(),
        version: appVersion(),
      }));
      return;
    }

    // 랜딩페이지/외부용 곡 별명 시트 (읽기 전용)
    if (req.method === "GET" && url.pathname === "/api/aliases") {
      const rows = await getAllAliases();
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const translationOnly = url.searchParams.get("translation") === "1";
      let aliases = rows.map((r: SongAliasRow) => ({
        id: r.id,
        title: r.title,
        alias: r.alias,
        isTranslation: !!r.isTranslation,
      }));
      if (translationOnly) aliases = aliases.filter((a) => a.isTranslation);
      if (q) aliases = aliases.filter((a) => a.title.toLowerCase().includes(q) || a.alias.toLowerCase().includes(q));
      res.writeHead(200, {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=300",
      });
      res.end(JSON.stringify({ count: aliases.length, aliases }));
      return;
    }

    if (req.method === "GET" && url.pathname === BRAND_AVATAR_PATH) {
      res.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=604800" });
      res.end(BRAND_AVATAR_PNG);
      return;
    }

    if (req.method === "GET" && url.pathname === "/avatar") {
      const uid = url.searchParams.get("user") || "";
      const serverParam = url.searchParams.get("server") || "";
      const server = isMaimaiServer(serverParam) ? serverParam : undefined;
      const data = await getAvatarBlob(uid, server);
      if (data) {
        res.writeHead(200, { "content-type": "image/png", "cache-control": "max-age=3600" });
        res.end(data);
      } else {
        res.writeHead(404); res.end();
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/jacket") {
      const musicId = url.searchParams.get("id") || "";
      if (!musicId) { res.writeHead(400); res.end(); return; }
      let imgData = await getSongJacket(musicId);
      if (!imgData) {
        try {
          const origins = [getMaimaiBaseUrl("intl"), getMaimaiBaseUrl("jp")];
          for (const origin of origins) {
            const resp = await fetch(`${origin}/maimai-mobile/img/Music/${musicId}.png`);
            if (!resp.ok) continue;
            imgData = Buffer.from(await resp.arrayBuffer());
            await saveSongJacket(musicId, imgData);
            break;
          }
        } catch (e) {
          console.error("[jacket] fetch failed:", e);
        }
      }
      if (imgData) {
        res.writeHead(200, { "content-type": "image/png", "cache-control": "max-age=86400" });
        res.end(imgData);
      } else {
        res.writeHead(404); res.end();
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/bookmarklet.js") {
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache" });
      const code = url.searchParams.get("code") ?? "";
      const userId = code ? await findUserBySyncToken(code) : null;
      const policyNotice = userId ? ((await getPolicyAck(userId)) ?? POLICY_VERSION) < POLICY_VERSION : false;
      const canonicalHost = CONFIG.baseUrl ? new URL(CONFIG.baseUrl).host : "";
      const isLegacyHost = !!canonicalHost && req.headers.host !== canonicalHost;
      res.end(buildBookmarkletJs([MAISHIFT_BOOKMARKLET], { policyNotice, deprecationCutoff: isLegacyHost ? DOMAIN_MIGRATION_CUTOFF : undefined, knownRankImages: { intl: knownRankImageFiles("intl"), jp: knownRankImageFiles("jp") } }));
      return;
    }

    if (req.method === "HEAD" && (url.pathname === "/privacy" || url.pathname === "/terms")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end();
      return;
    }

    if (req.method === "GET" && url.pathname === "/privacy") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(privacyPage());
      return;
    }

    if (req.method === "GET" && url.pathname === "/terms") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(termsPage());
      return;
    }

    if (req.method === "GET" && url.pathname === "/sync") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      if (!userId && !isDev) { res.writeHead(403); res.end("expired"); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(guidePage(token, userId ? buildBookmarklet(token, port) : buildBookmarklet("preview", port)));
      return;
    }

    if (req.method === "GET" && url.pathname === "/settings") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      if (!userId && !isDev) { res.writeHead(403); res.end("expired"); return; }
      const defaultServer = userId ? await getUserDefaultServer(userId) : "intl";
      const translate = userId ? await getTranslateTitles(userId) : false;
      const circlePublic = userId ? await getCirclePublic(userId) : true;
      const dxDecimal = userId ? await getDxRankDecimal(userId) : false;
      const translateArtists = userId ? await getTranslateArtists(userId) : false;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(settingsPage(token, defaultServer, translate, circlePublic, dxDecimal, translateArtists));
      return;
    }

    // ─── 곡 별명 관리 (관리자, /별명 명령으로 발급한 토큰 필요) ──────────────
    // /관리 명령이 여는 진입점. 탭 페이지 중 첫 번째로 보낸다.
    if (req.method === "GET" && url.pathname === "/admin") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403); res.end("expired"); return; }
      res.writeHead(302, { Location: `/admin/aliases?code=${encodeURIComponent(token)}`, "cache-control": "no-cache" });
      res.end();
      return;
    }

    if (req.method === "GET" && url.pathname === "/admin/messages") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403); res.end("expired"); return; }
      const rows: MessageRowVM[] = MESSAGE_KEYS.map((key) => {
        const def = defaultOf(key);
        return {
          key,
          group: key.includes(".") ? key.slice(0, key.indexOf(".")) : "기타",
          text: rawText(key),
          def,
          overridden: getOverride(key) !== null,
          vars: placeholdersOf(def),
        };
      });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(messagesAdminPage(token, rows));
      return;
    }

    if (req.method === "POST" && (url.pathname === "/api/admin/messages" || url.pathname === "/api/admin/messages/reset")) {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "expired" })); return; }
      const reset = url.pathname.endsWith("/reset");
      try {
        const body = JSON.parse(await readBody(req));
        const key = typeof body.key === "string" ? body.key : "";
        if (!(MESSAGE_KEYS as string[]).includes(key)) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "알 수 없는 문구 키입니다" }));
          return;
        }
        if (reset) {
          await deleteMessageOverride(key);
        } else {
          const text = typeof body.text === "string" ? body.text : "";
          const bad = validateOverride(key as MessageKey, text);
          if (bad) {
            res.writeHead(400, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: bad }));
            return;
          }
          await setMessageOverride(key, text);
        }
        await loadMessages();
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        console.error("[admin] 문구 저장 실패:", e);
        const badBody = e instanceof SyntaxError;
        res.writeHead(badBody ? 400 : 500, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: badBody ? "invalid_body" : "서버 오류가 발생했습니다" }));
      }
      return;
    }

    // ─── 슬래시 명령어 이름·설명·옵션 순서 (commandsAdminPage.ts, src/commandOverrides.ts) ─────
    if (req.method === "GET" && url.pathname === "/admin/commands") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403); res.end("expired"); return; }
      const defs = getCommandDefinitions();
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(commandsAdminPage(token, defs.map((d) => commandRowVM(d.key, d.json)), defs.length > 0));
      return;
    }

    if (req.method === "POST" && (url.pathname === "/api/admin/commands" || url.pathname === "/api/admin/commands/sync")) {
      const token = url.searchParams.get("code") || "";
      const json = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
      if (!isValidAdminToken(token)) { json(403, { ok: false, error: "expired" }); return; }
      try {
        if (url.pathname.endsWith("/sync")) {
          const synced = await syncCommandsNow();
          json(200, synced ? { ok: true } : { ok: false, error: "봇이 실행 중이 아니라 다음 시작 때 반영됩니다" });
          return;
        }
        const body = JSON.parse(await readBody(req));
        const key = typeof body.key === "string" ? body.key : "";
        const def = getCommandDefinitions().find((d) => d.key === key);
        if (!def) { json(400, { ok: false, error: "알 수 없는 명령어입니다" }); return; }
        if (body.reset === true) {
          await saveCommandOverride(key, null);
        } else {
          const str = (v: unknown) => (typeof v === "string" ? v.trim() : undefined);
          const override = {
            name: str(body.name),
            description: str(body.description),
            order: Array.isArray(body.order) ? canonicalOrder(key, body.order.filter((n: unknown): n is string => typeof n === "string")) : undefined,
            optionDescriptions: body.optionDescriptions && typeof body.optionDescriptions === "object"
              ? Object.fromEntries(Object.entries(body.optionDescriptions as Record<string, unknown>).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, (v as string).trim()]))
              : undefined,
            optionNames: body.optionNames && typeof body.optionNames === "object"
              ? Object.fromEntries(Object.entries(body.optionNames as Record<string, unknown>).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, (v as string).trim()]))
              : undefined,
          };
          const bad = validateCommandOverride(key, override);
          if (bad) { json(400, { ok: false, error: bad }); return; }
          await saveCommandOverride(key, override);
        }
        json(200, { ok: true, row: commandRowVM(key, def.json) });
      } catch (e) {
        console.error("[admin] 명령어 저장 실패:", e);
        const badBody = e instanceof SyntaxError;
        json(badBody ? 400 : 500, { ok: false, error: badBody ? "invalid_body" : `서버 오류가 발생했습니다${e instanceof Error && e.message ? `: ${e.message.slice(0, 120)}` : ""}` });
      }
      return;
    }

    // ─── simai 채보 등록 (운영자, atwiki 북마클릿) ─────────────────────────
    // 북마클릿이 atwiki 페이지에 주입하는 클라이언트 코드. 코드 자체엔 비밀이 없다
    // (토큰은 window.__carolImport 로 주입). 캐시 없이 최신을 준다.
    // ─── 패치노트 관리 (patchNotesAdminPage.ts) ─────────────────────────────
    if (req.method === "GET" && url.pathname === "/admin/patch-notes") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403); res.end("expired"); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      res.end(patchNotesAdminPage(token, await listPatchNotes(), appVersion()));
      return;
    }
    if (req.method === "POST" && url.pathname.startsWith("/api/admin/patch-notes")) {
      const json = (status: number, data: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
      if (!isValidAdminToken(url.searchParams.get("code") || "")) { json(403, { ok: false, error: "expired" }); return; }
      let body: any;
      try { body = JSON.parse(await readBody(req, 64_000)); } catch { json(400, { ok: false, error: "invalid_body" }); return; }
      const id = body?.id === undefined || body?.id === null ? undefined : Number(body.id);
      if (id !== undefined && !Number.isSafeInteger(id)) { json(400, { ok: false, error: "invalid_id" }); return; }
      try {
        if (url.pathname === "/api/admin/patch-notes") {
          const note = sanitizePatchNote(body);
          if (!note) { json(400, { ok: false, error: "본문은 1~4000자, 제목은 200자, 버전은 30자까지입니다" }); return; }
          const saved = await savePatchNote(note, id);
          if (!saved) { json(404, { ok: false, error: "패치노트를 찾을 수 없습니다" }); return; }
          if (body.publish === true && saved.publishedAt === 0) await setPatchNotePublished(saved.id, true);
          const notes = await listPatchNotes();
          json(200, { ok: true, note: notes.find((n) => n.id === saved.id) ?? saved, notes });
          return;
        }
        if (id === undefined) { json(400, { ok: false, error: "invalid_id" }); return; }
        if (url.pathname === "/api/admin/patch-notes/publish") {
          if (!await setPatchNotePublished(id, body.publish === true)) { json(404, { ok: false, error: "패치노트를 찾을 수 없습니다" }); return; }
        } else if (url.pathname === "/api/admin/patch-notes/delete") {
          await deletePatchNote(id);
        } else { json(404, { ok: false, error: "not_found" }); return; }
        json(200, { ok: true, notes: await listPatchNotes() });
      } catch (e) {
        console.error("[admin] 패치노트 처리 실패:", e);
        json(500, { ok: false, error: "서버 오류가 발생했습니다" });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/import.js") {
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache" });
      res.end(IMPORT_CLIENT_JS);
      return;
    }
    // 북마클릿 설치·진행 UI 페이지. 관리 토큰과 baseUrl 을 심어 내려준다.
    if (req.method === "GET" && url.pathname === "/admin/import") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403, { "content-type": "text/html; charset=utf-8" }); res.end("<h1>만료된 링크입니다. /관리 로 다시 발급하세요.</h1>"); return; }
      // 페이지는 /관리 의 짧은 토큰으로 열리지만, 크롤이 길어 북마클릿엔 12h 토큰을 새로 발급한다.
      const bmToken = issueAdminToken(12 * 60 * 60 * 1000);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      res.end(importBookmarkletPage(getBaseUrl(PORT), token, bmToken));
      return;
    }
    // 이미 등록된 atwiki 페이지 번호 목록 → 북마클릿이 미저장분만 고른다.
    if (req.method === "GET" && url.pathname === "/api/admin/simai/known-pages") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false })); return; }
      try {
        const rows = await listRegistryCharts() as { id: string }[];
        const pages = new Set<number>();
        for (const r of rows) { const p = parseAtwikiId(r.id); if (p) pages.add(p.page); }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, pages: [...pages] }));
      } catch (e) {
        console.error("[simai] known-pages 실패:", e);
        res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false }));
      }
      return;
    }
    // 채보 점검: 등록분 중 재생 길이가 비정상적으로 짧은(추출 절단 의심) 채보를 찾는다.
    if (req.method === "GET" && url.pathname === "/api/admin/simai/audit") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false })); return; }
      try {
        const full = url.searchParams.get("mode") === "full";
        const rows = await auditRegistryCharts() as { id: string; title: string; difficulty: number; level: string; durationMs: number | null; notes: number | null }[];
        const SHORT_MS = 40000; // 40초 미만이면 잘렸을 가능성(대부분의 곡은 60초+)
        const annotated = rows.map((r) => {
          const dur = Number(r.durationMs) || 0;
          const notes = Number(r.notes) || 0;
          const flags: string[] = [];
          if (notes === 0) flags.push("empty");            // 파싱 안 됨/노트 0
          else if (dur < SHORT_MS) flags.push("short");    // 재생 길이 비정상적으로 짧음(절단 의심)
          const p = parseAtwikiId(r.id);
          return { id: r.id, page: p ? p.page : null, title: r.title, difficulty: r.difficulty, level: r.level, durationMs: dur, notes, flags };
        });
        const counts = {
          total: annotated.length,
          ok: annotated.filter((r) => r.flags.length === 0).length,
          short: annotated.filter((r) => r.flags.indexOf("short") >= 0).length,
          empty: annotated.filter((r) => r.flags.indexOf("empty") >= 0).length,
        };
        // full: 모든 채보(문제 먼저). 기본: 의심분만. 목록은 길이 오름차순.
        const list = (full ? annotated : annotated.filter((r) => r.flags.length > 0))
          .sort((a, b) => (a.flags.length !== b.flags.length ? b.flags.length - a.flags.length : a.durationMs - b.durationMs));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, mode: full ? "full" : "suspects", counts, list }));
      } catch (e) {
        console.error("[simai] audit 실패:", e);
        res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false }));
      }
      return;
    }
    // 곡 한 개 등록. 북마클릿이 추출한 구조를 받아 simai 로 재구성→파싱→난이도별 저장.
    if (req.method === "POST" && url.pathname === "/api/admin/simai/import") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "expired" })); return; }
      try {
        const song = sanitizeSong(JSON.parse(await readBody(req)));
        if (!song) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "no_valid_chart" })); return; }
        const maidata = buildMaidata(song);
        const parsed = parseMaidata(maidata);
        const saved: number[] = [];
        for (const c of song.charts) {
          const chart = parsed.charts[c.diff];
          if (!chart || chart.notes.length === 0) continue;
          await saveSimaiChart({
            id: atwikiChartId(song.page, c.diff), ownerId: "", source: "registry",
            title: song.title.slice(0, 200), artist: song.artist.slice(0, 200),
            designer: c.designer.slice(0, 200), level: c.level.slice(0, 20),
            difficulty: c.diff, maidata, chartJson: JSON.stringify(chart), chartType: song.type,
          });
          saved.push(c.diff);
        }
        if (saved.length === 0) { res.writeHead(422, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "parse_empty" })); return; }
        console.log(`[simai] ${song.title || "(제목 없음)"} — ${saved.length}난이도 등록 (p.${song.page})`);
        try { await loadRegistryIndex(); } catch (e) { console.error("[simai] 인덱스 갱신 실패:", e); }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, page: song.page, title: song.title, saved }));
      } catch (e) {
        console.error("[simai] import 실패:", e);
        const bad = e instanceof SyntaxError;
        res.writeHead(bad ? 400 : 500, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: bad ? "invalid_body" : "server_error" }));
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/admin/aliases") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403); res.end("expired"); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(aliasAdminPage(token, getAllSongTitles(), await getAllAliases()));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/admin/aliases") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "expired" })); return; }
      try {
        const body = JSON.parse(await readBody(req));
        const title = typeof body.title === "string" ? body.title : "";
        const alias = (typeof body.alias === "string" ? body.alias : "").trim();
        if (!title || !alias) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "곡과 별명을 모두 입력하세요" }));
          return;
        }
        const created = await addAlias(title, alias);
        if (!created) {
          res.writeHead(409, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "이미 존재하는 별명입니다" }));
          return;
        }
        await loadAliases();
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, alias: created }));
      } catch (e) {
        // 예전에는 DB 오류까지 invalid_body로 뭉개져 원인을 알 수 없었다.
        console.error("[admin] 별명 추가 실패:", e);
        const badBody = e instanceof SyntaxError;
        res.writeHead(badBody ? 400 : 500, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: badBody ? "invalid_body" : "서버 오류가 발생했습니다" }));
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/admin/aliases/delete") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "expired" })); return; }
      try {
        const body = JSON.parse(await readBody(req));
        const id = typeof body.id === "number" ? body.id : parseInt(body.id, 10);
        if (!Number.isInteger(id)) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "invalid_id" }));
          return;
        }
        const removed = await deleteAlias(id);
        if (removed) await loadAliases();
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: removed }));
      } catch (e) {
        console.error("[admin] 별명 요청 실패:", e);
        const badBody = e instanceof SyntaxError;
        res.writeHead(badBody ? 400 : 500, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: badBody ? "invalid_body" : "서버 오류가 발생했습니다" }));
      }
      return;
    }

    // ─── 아티스트 별명·번역 (artistAliasAdminPage.ts, artist_aliases) ─────────
    if (req.method === "GET" && url.pathname === "/admin/artists") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403); res.end("expired"); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      res.end(artistAliasAdminPage(token, getAllArtists(), await getAllArtistAliases()));
      return;
    }
    if (req.method === "POST" && (url.pathname === "/api/admin/artists" || url.pathname === "/api/admin/artists/delete" || url.pathname === "/api/admin/artists/translation")) {
      const json = (status: number, data: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
      if (!isValidAdminToken(url.searchParams.get("code") || "")) { json(403, { ok: false, error: "expired" }); return; }
      try {
        const body = JSON.parse(await readBody(req));
        if (url.pathname === "/api/admin/artists") {
          const artist = typeof body.artist === "string" ? body.artist : "";
          const alias = (typeof body.alias === "string" ? body.alias : "").trim();
          if (!artist || !alias) { json(400, { ok: false, error: "아티스트와 별명을 모두 입력하세요" }); return; }
          if (alias.length > 100) { json(400, { ok: false, error: "100자 이하로 입력하세요" }); return; }
          const created = await addArtistAlias(artist, alias);
          if (!created) { json(409, { ok: false, error: "이미 존재하는 별명입니다" }); return; }
          await loadArtistAliases();
          json(200, { ok: true, alias: created });
          return;
        }
        const id = typeof body.id === "number" ? body.id : parseInt(body.id, 10);
        if (!Number.isInteger(id)) { json(400, { ok: false, error: "invalid_id" }); return; }
        if (url.pathname === "/api/admin/artists/delete") {
          const removed = await deleteArtistAlias(id);
          if (removed) await loadArtistAliases();
          json(200, { ok: removed });
          return;
        }
        // 번역 지정/해제(아티스트당 1개)
        const on = !!body.on;
        const artist = await setArtistAliasTranslation(id, on);
        if (artist === null) { json(404, { ok: false, error: "not_found" }); return; }
        await loadArtistAliases();
        json(200, { ok: true, artist, on });
      } catch (e) {
        console.error("[admin] 아티스트 별명 요청 실패:", e);
        const badBody = e instanceof SyntaxError;
        json(badBody ? 400 : 500, { ok: false, error: badBody ? "invalid_body" : "서버 오류가 발생했습니다" });
      }
      return;
    }

    // ─── /운세 해설 (fortuneAdminPage.ts) ─────────────────────────────────
    if (req.method === "GET" && url.pathname === "/admin/fortune") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403); res.end("expired"); return; }
      const { rows, today } = await fortuneAdminData();
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      res.end(fortuneAdminPage(token, rows, today));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/fortune") {
      const json = (status: number, data: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
      if (!isValidAdminToken(url.searchParams.get("code") || "")) { json(403, { ok: false, error: "expired" }); return; }
      try {
        const b = JSON.parse(await readBody(req));
        const title = typeof b.title === "string" ? b.title : "";
        const kind = b.kind === "ST" || b.kind === "DX" ? b.kind : null;
        const diff = typeof b.diff === "string" ? b.diff : "";
        const body = (typeof b.body === "string" ? b.body : "").replace(/\r\n/g, "\n").trim();
        if (!title || !kind || !diff) { json(400, { ok: false, error: "invalid_body" }); return; }
        if (body.length > FORTUNE_COMMENT_MAX) { json(400, { ok: false, error: `${FORTUNE_COMMENT_MAX}자 이하로 입력하세요` }); return; }
        // 카탈로그에 없는 보면에는 새로 쓰지 않는다(후보에서 빠진 보면의 해설을 지우는 것은 된다).
        if (body && getConstant(title, kind, diff, "intl", true) === null) { json(404, { ok: false, error: "카탈로그에 없는 보면입니다" }); return; }
        await setFortuneComment(title, kind, diff, body);
        json(200, { ok: true, body });
      } catch (e) {
        console.error("[admin] 운세 해설 저장 실패:", e);
        const badBody = e instanceof SyntaxError;
        json(badBody ? 400 : 500, { ok: false, error: badBody ? "invalid_body" : "서버 오류가 발생했습니다" });
      }
      return;
    }

    // ─── /운세 운세 문장 (fortuneTextsAdminPage.ts, src/fortuneTexts.ts) ──────
    if (req.method === "GET" && url.pathname === "/admin/fortune-texts") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403); res.end("expired"); return; }
      const sections = FORTUNE_TEXT_KINDS.map((kind) => ({
        kind, lines: fortuneTexts(kind), custom: isCustomFortuneText(kind), defaultCount: DEFAULT_FORTUNE_TEXTS[kind].length,
      }));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      res.end(fortuneTextsAdminPage(token, sections));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/fortune-texts") {
      const json = (status: number, data: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
      if (!isValidAdminToken(url.searchParams.get("code") || "")) { json(403, { ok: false, error: "expired" }); return; }
      try {
        const b = JSON.parse(await readBody(req));
        if (!isFortuneTextKind(b.kind) || !Array.isArray(b.lines) || !b.lines.every((l: unknown) => typeof l === "string")) {
          json(400, { ok: false, error: "invalid_body" });
          return;
        }
        // 빈 목록은 기본 문장으로 되돌린다는 뜻이다.
        const lines = cleanFortuneTexts(b.lines as string[]);
        const problem = validateFortuneTexts(b.kind, lines);
        if (problem) { json(400, { ok: false, error: problem }); return; }
        const saved = await saveFortuneTexts(b.kind, lines);
        json(200, { ok: true, lines: saved, custom: isCustomFortuneText(b.kind) });
      } catch (e) {
        console.error("[admin] 운세 문장 저장 실패:", e);
        const badBody = e instanceof SyntaxError;
        json(badBody ? 400 : 500, { ok: false, error: badBody ? "invalid_body" : "서버 오류가 발생했습니다" });
      }
      return;
    }

    // ─── 지방·스탬프 카드 이름 번역 (namesAdminPage.ts) ────────────────────
    if (req.method === "GET" && url.pathname === "/admin/names") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403); res.end("expired"); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      res.end(namesAdminPage(token, await listNameTranslations()));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/names") {
      const json = (status: number, data: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
      if (!isValidAdminToken(url.searchParams.get("code") || "")) { json(403, { ok: false, error: "expired" }); return; }
      try {
        const body = JSON.parse(await readBody(req));
        const kind = body.kind as NameKind;
        const source = typeof body.source === "string" ? body.source : "";
        const ko = (typeof body.ko === "string" ? body.ko : "").trim();
        if (!NAME_KINDS.includes(kind) || !source) { json(400, { ok: false, error: "invalid_body" }); return; }
        if (ko.length > 100) { json(400, { ok: false, error: "100자 이하로 입력하세요" }); return; }
        if (!(await setNameTranslation(kind, source, ko))) { json(404, { ok: false, error: "목록에 없는 이름입니다" }); return; }
        setNameTranslationCache(kind, source, ko);
        json(200, { ok: true, ko });
      } catch (e) {
        console.error("[admin] 이름 번역 저장 실패:", e);
        const badBody = e instanceof SyntaxError;
        json(badBody ? 400 : 500, { ok: false, error: badBody ? "invalid_body" : "서버 오류가 발생했습니다" });
      }
      return;
    }

    // 별명을 해당 곡의 한국어 번역으로 지정/해제 (곡당 1개)
    if (req.method === "POST" && url.pathname === "/api/admin/aliases/translation") {
      const token = url.searchParams.get("code") || "";
      if (!isValidAdminToken(token)) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "expired" })); return; }
      try {
        const body = JSON.parse(await readBody(req));
        const id = typeof body.id === "number" ? body.id : parseInt(body.id, 10);
        const on = !!body.on;
        if (!Number.isInteger(id)) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "invalid_id" }));
          return;
        }
        const title = await setAliasTranslation(id, on);
        if (title === null) {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "not_found" }));
          return;
        }
        await loadAliases();
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, title, on }));
      } catch (e) {
        console.error("[admin] 별명 요청 실패:", e);
        const badBody = e instanceof SyntaxError;
        res.writeHead(badBody ? 400 : 500, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: badBody ? "invalid_body" : "서버 오류가 발생했습니다" }));
      }
      return;
    }

    // ─── 게임 옵션 프리셋 (optionPreset.ts) ────────────────────────────────
    // 북마클릿이 DX NET 페이지에 주입하는 클라이언트. 토큰은 스크립트 URL 의 code 로 받는다.
    if (req.method === "GET" && url.pathname === "/option.js") {
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache" });
      res.end(OPTION_CLIENT_JS);
      return;
    }
    // 게임 설정 페이지: 현재 옵션(동기화 스냅샷) + 프리셋 보기·편집.
    if (req.method === "GET" && url.pathname === "/options") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      if (!userId && !isDev) { res.writeHead(403); res.end("expired"); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(optionsPage(token, {
        bookmarklet: buildOptionBookmarklet(getBaseUrl(port), userId ? token : "preview"),
        snapshots: userId ? await getOptionSnapshots(userId) : [],
        presets: userId ? await listOptionPresets(userId) : [],
        max: OPTION_PRESET_MAX,
        defaultServer: userId ? await getUserDefaultServer(userId) : "intl",
      }));
      return;
    }
    if (url.pathname === "/api/options" || url.pathname === "/api/options/snapshot" || url.pathname === "/api/option-presets" || url.pathname === "/api/option-presets/delete") {
      const userId = await findUserBySyncToken(url.searchParams.get("code") || "");
      const json = (status: number, data: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
      if (!userId) { json(403, { error: "expired" }); return; }
      if (req.method === "GET" && (url.pathname === "/api/options" || url.pathname === "/api/option-presets")) {
        json(200, { snapshots: url.pathname === "/api/options" ? await getOptionSnapshots(userId) : undefined, presets: await listOptionPresets(userId), max: OPTION_PRESET_MAX });
        return;
      }
      if (req.method === "POST") {
        let body: any;
        try { body = JSON.parse(await readBody(req, url.pathname === "/api/options/snapshot" ? 2_000_000 : 64_000)); } catch { json(400, { error: "invalid_body" }); return; }
        if (url.pathname === "/api/options/snapshot") {
          // 옵션 북마클릿이 저장·적용 직후 읽은 옵션 페이지 HTML. 동기화와 같은 파서로 스냅샷을 갱신한다.
          const server = typeof body?.server === "string" && isMaimaiServer(body.server) ? body.server : null;
          const fields = server && typeof body.html === "string" ? parseUserOptions(body.html) : [];
          if (!server || !fields.length) { json(400, { error: "invalid_snapshot" }); return; }
          await saveOptionSnapshot(userId, server, fields);
          json(200, { ok: true });
          return;
        }
        if (url.pathname === "/api/option-presets/delete") {
          const id = Number(body?.id);
          if (!Number.isSafeInteger(id)) { json(400, { error: "invalid_id" }); return; }
          json(200, { ok: await deleteOptionPreset(userId, id) });
          return;
        }
        if (url.pathname === "/api/option-presets") {
          const preset = sanitizeOptionPreset(body);
          const presetId = body?.id === undefined || body?.id === null ? undefined : Number(body.id);
          if (!preset || (presetId !== undefined && !Number.isSafeInteger(presetId))) { json(400, { error: "invalid_preset" }); return; }
          const saved = await saveOptionPreset(userId, preset, OPTION_PRESET_MAX, presetId);
          if (typeof saved === "string") { json(saved === "not_found" ? 404 : 400, { error: saved, max: OPTION_PRESET_MAX }); return; }
          json(200, { preset: saved });
          return;
        }
      }
    }

    // ─── Settings API ─────────────────────────────────────────────────────
    if (req.method === "GET" && url.pathname === "/api/settings") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      if (!userId) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "expired" })); return; }
      const defaultServer = await getUserDefaultServer(userId);
      const translate = await getTranslateTitles(userId);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ defaultServer, translate, translateArtists: await getTranslateArtists(userId), circlePublic: await getCirclePublic(userId), minimumAchievement: await getAchievementMinimum(userId) }));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/settings/achievement-filter") {
      const token=url.searchParams.get("code")||"", userId=await findUserBySyncToken(token);
      if(!userId){res.writeHead(403,{"content-type":"application/json"});res.end(JSON.stringify({error:"expired"}));return;}
      try { const body=JSON.parse(await readBody(req)); const value=body.minimumAchievement; if(typeof value!=="number"||!Number.isFinite(value)||value<0||value>101){res.writeHead(400,{"content-type":"application/json"});res.end(JSON.stringify({error:"invalid_minimum_achievement"}));return;} await setAchievementMinimum(userId,value); res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({minimumAchievement:value})); } catch {res.writeHead(400,{"content-type":"application/json"});res.end(JSON.stringify({error:"invalid_body"}));}
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/settings/dx-decimal") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      if (!userId) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "expired" })); return; }
      try {
        const body = JSON.parse(await readBody(req));
        const value = body.decimal === true;
        await setDxRankDecimal(userId, value);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ decimal: value }));
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_body" }));
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/settings/translate") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      if (!userId) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "expired" })); return; }
      try {
        const body = JSON.parse(await readBody(req));
        const value = !!body.translate;
        await setTranslateTitles(userId, value);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ translate: value }));
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_body" }));
      }
      return;
    }

    // 아티스트명 번역 표시(곡명 번역과 따로, sessions.translate_artists)
    if (req.method === "POST" && url.pathname === "/api/settings/translate-artists") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      if (!userId) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "expired" })); return; }
      try {
        const body = JSON.parse(await readBody(req));
        const value = body.translate === true;
        await setTranslateArtists(userId, value);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ translate: value }));
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_body" }));
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/settings/circle") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      if (!userId) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "expired" })); return; }
      try {
        const body = JSON.parse(await readBody(req));
        const value = body.public === true;
        await setCirclePublic(userId, value);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ circlePublic: value }));
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_body" }));
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/settings/default-server") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      if (!userId) { res.writeHead(403, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "expired" })); return; }
      try {
        const body = JSON.parse(await readBody(req));
        const server = typeof body.server === "string" ? body.server : "";
        if (!isMaimaiServer(server)) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_server" }));
          return;
        }
        await setUserDefaultServer(userId, server);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ defaultServer: server }));
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_body" }));
      }
      return;
    }



    if (req.method === "POST" && url.pathname === "/sync") {
      const token = url.searchParams.get("code") || "";
      const userId = await findUserBySyncToken(token);
      const isPreview = isDev && token === "preview" && !userId;
      if (!userId && !isPreview) { res.writeHead(403); res.end("expired"); return; }
      const syncUserId = userId || "preview";
      lastSyncAt = Date.now();

      let raw: string;
      try { raw = await readSyncBody(req); } catch (error) {
        const message = error instanceof Error ? error.message : "invalid_body";
        res.writeHead(message === "body_too_large" ? 413 : 400); res.end(message); return;
      }
      let data: any;
      try { data = JSON.parse(raw); } catch { res.writeHead(400); res.end("invalid_json"); return; }
      const syncServer = typeof data.server === "string" && isMaimaiServer(data.server) ? data.server : "intl";
      // 프로필·레이팅·전체 기록은 maishift 에서 온다. 캐롤봇 북마클릿은 maishift 에 없는 것만 보낸다:
      // 친구 코드(누구의 데이터인지), 최근 플레이와 상세(성과의 플레이 시각·레이팅 상승분), 지방, 게임 설정, 서클.
      const fcHtml: string = data.f || "";
      const recordHtml: string = data.r || "";
      const mapHtml: string = data.m || "";
      const eventMapHtml: string = data.em || "";
      const optionHtml: string = typeof data.uo === "string" ? data.uo : "";
      const circleHtml: string = typeof data.ci === "string" ? data.ci : "";
      const circleMemberHtml: string = typeof data.cm === "string" ? data.cm : "";
      const circleRankingHtml: string = typeof data.cr === "string" ? data.cr : "";
      const detailPayloads = Array.isArray(data.dt) ? data.dt : [];
      console.log(`[web] user=${syncUserId.slice(-6)}, server=${syncServer}, record=${recordHtml.length}B, fc=${fcHtml.length}B, map=${mapHtml.length}B, eventMap=${eventMapHtml.length}B, option=${optionHtml.length}B, circle=${circleHtml.length}B, circleMember=${circleMemberHtml.length}B, circleRanking=${circleRankingHtml.length}B`);
      if (isDev) {
        fs.writeFileSync("debug_fc.html", fcHtml, "utf-8");
        fs.writeFileSync("debug_record.html", recordHtml, "utf-8");
        fs.writeFileSync("debug_map.html", mapHtml, "utf-8");
        fs.writeFileSync("debug_event_map.html", eventMapHtml, "utf-8");
        if (optionHtml) fs.writeFileSync("debug_option.html", optionHtml, "utf-8");
        if (circleHtml) fs.writeFileSync("debug_circle.html", circleHtml, "utf-8");
        if (circleMemberHtml) fs.writeFileSync("debug_circle_member.html", circleMemberHtml, "utf-8");
        if (circleRankingHtml) fs.writeFileSync("debug_circle_ranking.html", circleRankingHtml, "utf-8");
        detailPayloads.forEach((detail: unknown, idx: number) => {
          if (!detail || typeof detail !== "object") return;
          const html = "html" in detail && typeof detail.html === "string" ? detail.html : "";
          if (!html) return;
          fs.writeFileSync(`debug_detail_${idx}.html`, html, "utf-8");
        });
      }

      try {
        const fc = parseFC(fcHtml);
        const recentRecords = parseRecentRecords(recordHtml, syncServer);
        const historyRecords = parsePlaylogHistory(recordHtml, syncServer);
        const detailMap = new Map<string, string>();
        for (const detail of detailPayloads) {
          if (!detail || typeof detail !== "object") continue;
          const idx = "idx" in detail && typeof detail.idx === "string" ? detail.idx : "";
          const html = "html" in detail && typeof detail.html === "string" ? detail.html : "";
          if (!idx || !html) continue;
          detailMap.set(idx, html);
        }
        const enrich = (record: (typeof recentRecords)[number]) => {
          const detailHtml = record.detailIdx ? detailMap.get(record.detailIdx) : undefined;
          return detailHtml ? { ...record, ...parsePlaylogDetail(detailHtml) } : record;
        };
        const enrichedRecentRecords = recentRecords.map(enrich);
        const enrichedHistoryRecords = historyRecords.map(enrich);
        const mapAreas = [
          ...parseMapAreas(mapHtml, "normal", syncServer),
          ...parseMapAreas(eventMapHtml, "event", syncServer),
        ];
        console.log(`[web] fc=${fc ? "ok" : "none"}, recentRecords: ${enrichedRecentRecords.length}, historyRecords: ${enrichedHistoryRecords.length}, mapAreas: ${mapAreas.length}, detailPayloads: ${detailMap.size}`);

        if (!/^\d{13}$/.test(fc) || !recordHtml) {
          console.warn("[web] invalid sync payload", { hasFriendCode: /^\d{13}$/.test(fc), recordBytes: recordHtml.length });
          res.writeHead(400); res.end("invalid_sync_payload");
          return;
        }

        if (isPreview) {
          res.writeHead(200);
          res.end("preview_ok");
          return;
        }

        // 최근 플레이(프로필 카드 표시) + 플레이 이력(성과의 플레이 시각·레이팅 상승분 매칭)을 함께 둔다.
        const savedProfileKey = await saveSyncExtras(fc, syncServer, JSON.stringify({ recent: enrichedRecentRecords, history: enrichedHistoryRecords }), JSON.stringify(mapAreas));

        // 이번 동기화에서 받은 상세 페이지의 (+N) 으로, 이전에 상세 수집에 실패해 rating_up 이 비어 있던 성과를 메운다.
        try {
          const ratingUpByPlayId = new Map<string, number>();
          for (const r of [...enrichedRecentRecords, ...enrichedHistoryRecords]) {
            if (r.detailIdx && typeof r.ratingUp === "number") ratingUpByPlayId.set(r.detailIdx, r.ratingUp);
          }
          if (ratingUpByPlayId.size) {
            const filled = await backfillEventRatingUp(
              savedProfileKey,
              [...ratingUpByPlayId].map(([sourcePlayId, ratingUp]) => ({ sourcePlayId, ratingUp })),
            );
            if (filled) console.log(`[web] 레이팅 상승 백필: ${filled}건 (상세 ${ratingUpByPlayId.size}개 기준)`);
          }
        } catch (backfillError) {
          console.error("[web] 레이팅 상승 백필 실패 (동기화는 계속 진행):", backfillError);
        }
        await saveUserSession(syncUserId, "{}", savedProfileKey, syncServer);

        // 성과·목표·레이팅 스냅샷은 maishift 전체 기록이 바뀔 때 만든다(src/maishift/sync.ts).
        // 함께 실행된 maishift 북마클릿의 업로드가 끝났을 즈음 확인한다.
        if (userId) {
          const link = await getMaishiftLink(userId).catch(() => null);
          if (link) {
            scheduleMaishiftCheck(link);
            // 다시 한 AP: 기록을 갱신하지 않아 maishift 기록이 그대로라 위 경로로는 성과가 생기지 않는다(src/apRepeat.ts).
            try {
              const added = await saveRepeatApEvents(savedProfileKey, enrichedHistoryRecords, await achievementProfileKeys(userId));
              if (added.length) {
                console.log(`[web] 재AP 성과 ${added.length}건`);
                // /운세 행운의 곡이면 남긴다. 레이팅은 받아 둔 maishift 값(없으면 구간을 몰라 건너뛴다 — 묻지 않는다).
                const rating = peekMaishiftRating(link);
                if (rating !== null) await noteFortuneClears(userId, clearEventsOf(added), rating, rating);
              }
            } catch (apError) {
              console.error("[web] 재AP 성과 실패 (동기화는 계속 진행):", apError);
            }
          }
        }

        // 게임 옵션 스냅샷(/options 페이지·프리셋 편집용). 부가 기능이라 실패해도 동기화는 계속.
        if (userId && optionHtml) {
          try {
            const fields = parseUserOptions(optionHtml);
            if (fields.length) await saveOptionSnapshot(userId, syncServer, fields);
          } catch (optionError) {
            console.warn("[web] 게임 옵션 저장 실패:", optionError instanceof Error ? optionError.message : optionError);
          }
        }

        // 서클 정보(/서클, /프로필). 페이지를 못 받았거나 판단할 수 없으면(undefined) 이전 값을 유지한다.
        if (circleHtml) {
          try {
            const circle = parseCircle(circleHtml, circleMemberHtml, syncServer, circleRankingHtml);
            if (circle !== undefined) await saveProfileCircle(savedProfileKey, JSON.stringify(circle));
            // 같은 서클원 모두가 이 동기화로 받은 서클을 본다(src/circleShare.ts).
            if (circle) await saveSharedCircle(syncServer, circle);
          } catch (circleError) {
            console.warn("[web] 서클 정보 저장 실패:", circleError instanceof Error ? circleError.message : circleError);
          }
        }

        // 단위·클래스 이미지(공용 게임 이미지). 북마클릿은 아직 저장되지 않은 것만 보낸다.
        try {
          const added = await saveRankImages(syncServer, data.ri);
          if (added) console.log(`[web] 단위·클래스 이미지 ${added}개 저장`);
        } catch (rankError) {
          console.warn("[web] 단위·클래스 이미지 저장 실패:", rankError instanceof Error ? rankError.message : rankError);
        }

        // 처음 보는 지방 이름은 /관리 이름 번역에 번역 대기로 올린다.
        noteAreaNames(mapAreas).catch((e) => console.error("[names] 지방 이름 기록 실패:", e));
        const savedMapImages = await cacheMapImages(mapAreas, syncServer);
        console.log(`[web] map images saved: ${savedMapImages}`);
        console.log(`[web] 저장: server=${syncServer} fc=${fc}`);
        // 동기화까지 마친 사용자는 현재 방침을 고지받은 것으로 간주 (오버레이 상단에 표시됨)
        if (!isPreview) { try { await setPolicyAck(syncUserId, POLICY_VERSION); } catch (e) { console.error("[web] policy_ack 갱신 실패:", e); } }
        res.writeHead(200); res.end("ok");
      } catch (e) {
        console.error("[web] 동기화 실패:", e);
        res.writeHead(500); res.end("sync error");
      }
      return;
    }

    res.writeHead(404); res.end();
  })().catch((error: unknown) => {
    console.error("[web] request failed:", error);
    if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    if (!res.writableEnded) res.end("internal_server_error");
  }); });

  server.on("error", (error) => console.error("[web] server error:", error));
  server.listen(port, () => console.log(`[maimai] 🌐 http://localhost:${port}`));
}

function readBody(req: http.IncomingMessage, maxBytes = 20_000_000): Promise<string> {
  return new Promise((resolve, reject) => { let d = ""; let size = 0; req.on("data", (c) => { size += c.length; if (size > maxBytes) { reject(new Error("body_too_large")); req.destroy(); return; } d += c; }); req.on("end", () => resolve(d)); req.on("error", reject); });
}

async function readSyncBody(req: http.IncomingMessage): Promise<string> {
  const body = Buffer.from(await readBodyBuffer(req, MAX_SYNC_BYTES));
  if (String(req.headers["content-encoding"] || "").toLowerCase() !== "gzip") return body.toString("utf8");
  try {
    const decoded = await gunzipAsync(body, { maxOutputLength: MAX_SYNC_BYTES });
    if (decoded.length > MAX_SYNC_BYTES) throw new Error("body_too_large");
    return decoded.toString("utf8");
  } catch (error) {
    if (error instanceof Error && error.message === "body_too_large") throw error;
    throw new Error("invalid_gzip");
  }
}

function readBodyBuffer(req: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let size = 0;
    req.on("data", (chunk: Buffer) => { size += chunk.length; if (size > maxBytes) { reject(new Error("body_too_large")); req.destroy(); return; } chunks.push(chunk); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** /admin/fortune: 운세 후보 보면(행운의 곡 → 상수 높은 순) + 후보에서 빠졌지만 해설이 있는 보면, 오늘의 배정. */
async function fortuneAdminData(): Promise<{ rows: FortuneAdminRow[]; today: FortuneAdminToday | null }> {
  const [comments, fortune] = await Promise.all([
    listFortuneComments(),
    fortuneOfDay(fortuneDay(), true).catch((e) => { console.error("[admin] 오늘의 운세:", e); return null; }),
  ]);
  const bodies = new Map(comments.map((c) => [`${c.title}|${c.kind}|${c.diff}`, c.body]));
  const todayOf = new Map((fortune?.entries ?? []).map((e) => [fortuneChartKey(e.chart), tierName(e.tier)]));
  const rows: FortuneAdminRow[] = [];
  const seen = new Set<string>();
  const add = (c: Pick<FortuneChart, "title" | "kind" | "diff">, constant: number | null) => {
    const key = fortuneChartKey(c);
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({ title: c.title, kind: c.kind, diff: c.diff, constant, body: bodies.get(key) ?? "", today: todayOf.get(key) ?? "" });
  };
  const pool = getFortunePool().slice().sort((a, b) => b.constant - a.constant || a.title.localeCompare(b.title) || a.diff.localeCompare(b.diff));
  const inPool = new Map(pool.map((c) => [fortuneChartKey(c), c.constant]));
  for (const e of fortune?.entries ?? []) add(e.chart, inPool.get(fortuneChartKey(e.chart)) ?? null);
  for (const c of pool) add(c, c.constant);
  for (const c of comments) if (c.kind === "ST" || c.kind === "DX") add({ title: c.title, kind: c.kind, diff: c.diff }, null);
  const today = fortune ? {
    date: fortuneDateText(fortune.day),
    lines: fortune.entries.map((e) => `${tierName(e.tier)} — ${e.chart.title} [${e.chart.kind}] ${e.chart.diff} ${e.chart.constant.toFixed(1)}`),
  } : null;
  return { rows, today };
}
