import {
  EmbedBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ActionRowBuilder,
  ContainerBuilder,
  SeparatorSpacingSize,
  SectionBuilder,
  TextDisplayBuilder,
  MessageFlags,
  escapeMarkdown,
} from "discord.js";
import {
  getCachedProfile,
  getAvatarBlob,
  getSongJacket,
  getMapImage,
  saveSongJacket,
  getTranslateTitles,
  getTranslateArtists,
  getCirclePublic,
} from "../../storage";
import { getMaimaiBaseUrl } from "../../scraper";
import type { CachedProfile } from "../../storage/types";
import { hasCarolSync, showsRecentPlays, extrasSyncedAt } from "./syncExtras";
import {
  getConstant,
  getJacketFile,
  levelToNumber,
  calcSongRating,
  isNewSong,
  listCatalogSongKinds,
  resolveSongPick,
  getRegionExclusive,
  getSongGenre,
  getSongArtist,
  getSongVersionName,
  isSongPlus,
  jacketFileUrl,
} from "../../constants";
import { aliasMatches, normalizeQuery, displayTitle, withoutGeunPrefix, artistMatches, displayArtist } from "../../aliases";
import { areaDisplayName } from "../../nameTranslations";
import { ratingColor } from "./roles";
import { nextPlateStep } from "./ratingCard";
import { diffEmoji, rankEmoji, comboEmoji, syncEmoji, dxStarEmoji, blankEmoji, kindEmoji, diffBadgeEmoji, rankIcon, comboIcon, syncIcon, dxStarIcon } from "./emoji";
import { padColumn } from "./ggsans";
import { color as BRAND, toInt } from "@team-carol/design-system";
import { getScoreRank, MAI_KIND_COLOR } from "../../games";
import { dxStars } from "../../sRating";
import { renderProfileCard } from "./profileCard";
import { circleOf } from "./circle";
import { versionName } from "../../maishift/catalog";
import { getRatingRank, formatTopPercent, type RatingRank } from "../../maishift/stats";
import { maishiftDays, maishiftSeries } from "../../ratingHistory";
import { koreaPlayDayKey } from "../../achievements";
import { buildMarkMap, buildKindResolver, chartKey } from "../../scraper";
import type { PlayRecord, ChartMarks, MaimaiServer, MapArea } from "../../scraper";
import { msg } from "../../messages";
import { NO_PING } from "./targetLine";
import { versionPositionText } from "./versionPosition";
import { activityEntriesShown, activityLink } from "../../activity";
import { songCharts, songChartId, mainotesPageUrl } from "../../simai/songChart";
import { CONFIG } from "../../config";

// 곡 자켓 버퍼: DB 캐시 → maimai net(musicId) → 카탈로그 재킷(title) 순으로 확보하고 캐시
export async function jacketBuffer(r: PlayRecord): Promise<Buffer | null> {
  const m = r.jacketUrl?.match(/\/img\/Music\/([^.]+)\.png/);
  const musicId = m ? m[1] : null;
  if (musicId) {
    const cached = await getSongJacket(musicId);
    if (cached) return cached;
    try {
      for (const origin of [getMaimaiBaseUrl("intl"), getMaimaiBaseUrl("jp")]) {
        const res = await fetch(`${origin}/maimai-mobile/img/Music/${musicId}.png`);
        if (!res.ok) continue;
        const b = Buffer.from(await res.arrayBuffer());
        await saveSongJacket(musicId, b);
        return b;
      }
    } catch {
      /* ignore */
    }
  }
  const file = getJacketFile(r.title);
  if (file) {
    const key = file.replace(/\.png$/, "");
    const cached = await getSongJacket(key);
    if (cached) return cached;
    try {
      const res = await fetch(jacketFileUrl(file));
      if (res.ok) {
        const b = Buffer.from(await res.arrayBuffer());
        await saveSongJacket(key, b);
        return b;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

export function sep(label: string, totalW = 36): string {
  if (!label) return "─".repeat(totalW);
  const frame = Math.max(0, totalW - label.length - 2);
  const left = "─".repeat(Math.floor(frame / 2));
  const right = "─".repeat(Math.ceil(frame / 2));
  return left + " " + label + " " + right;
}

function isFullWidth(ch: string): boolean {
  const code = ch.codePointAt(0) || 0;
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa000 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x2fffd) ||
    (code >= 0x30000 && code <= 0x3fffd)
  );
}

function visualWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += isFullWidth(ch) ? 2 : 1;
  return w;
}

function truncateVisual(s: string, maxWidth: number): string {
  if (visualWidth(s) <= maxWidth) return s;
  let w = 0;
  let result = "";
  for (const ch of s) {
    const chW = isFullWidth(ch) ? 2 : 1;
    if (w + chW + 1 > maxWidth) break;
    result += ch;
    w += chW;
  }
  return result + "…";
}

// 곡별 레이팅 점수 (상수 → 정수 상수, 없으면 레벨 근사)
// fc: AP 보너스 판정용 마크. 미지정 시 레코드 자체의 r.fc 사용.
function songRating(r: PlayRecord, fc?: string, server: MaimaiServer = "intl"): number {
  const constant = getConstant(r.title, r.musicKind, r.diff, server);
  const lvNum = constant !== null ? constant : levelToNumber(r.level);
  return calcSongRating(r.achievementVal, lvNum, fc ?? r.fc);
}

// maishift 프로필의 아이콘(DX NET 공개 이미지) 메모리 캐시. 아이콘 주소는 아이콘이 바뀌면 같이 바뀐다.
const remoteAvatarCache = new Map<string, Buffer>();
async function fetchRemoteAvatar(url: string): Promise<Buffer | null> {
  const hit = remoteAvatarCache.get(url);
  if (hit) return hit;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    remoteAvatarCache.set(url, buf);
    if (remoteAvatarCache.size > 300) remoteAvatarCache.delete(remoteAvatarCache.keys().next().value!);
    return buf;
  } catch {
    return null;
  }
}

/** 프로필 아바타. maishift 데이터면 maishift 가 알려 준 아이콘, 아니면(또는 못 받으면) 북마클릿이 저장한 이미지. */
export async function loadAvatar(userId: string, profile: Pick<CachedProfile, "server" | "source" | "avatar">): Promise<Buffer | null> {
  if (profile.source === "maishift" && profile.avatar) {
    const remote = await fetchRemoteAvatar(profile.avatar);
    if (remote) return remote;
  }
  return getAvatarBlob(userId, profile.server);
}

export async function buildAvatarAttachment(
  userId: string,
  profile: Pick<CachedProfile, "server" | "source" | "avatar">,
): Promise<AttachmentBuilder | null> {
  const buf = await loadAvatar(userId, profile);
  if (!buf) return null;
  return new AttachmentBuilder(buf, { name: "avatar.png" });
}

export function profileEmb(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
  hasAvatar: boolean,
  circleName: string | null = null,
  rank: RatingRank | null = null,
) {
  const stars = p.stars && p.stars !== "0" ? " ✦ ★×" + p.stars : "";
  const serverLabel = p.server === "jp" ? "JP" : "INTERNATIONAL";
  const emb = new EmbedBuilder()
    .setColor(ratingColor(p.rating))
    .setTitle(p.trophy || msg("embed.noTrophy"))
    .setDescription(
      msg("embed.profileBody", {
        name: p.playerName || msg("embed.noName"),
        rating: p.rating || 0,
        play: p.playCount || 0,
        total: p.totalPlayCount || 0,
        stars,
      }),
    )
    .setFooter({
      text: msg("embed.profileFooter", { server: serverLabel, synced: new Date(p.lastSyncedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) })
        + (p.source === "maishift" ? `  ✦  ${msg("maishift.credit")}` : ""),
    });
  if (hasAvatar) emb.setThumbnail("attachment://avatar.png");
  const next = nextPlateStep(p.rating || 0);
  if (next) emb.addFields({ name: msg("embed.nextTierField"), value: msg("embed.nextTierValue", { tier: next.label, left: next.left.toLocaleString("ko-KR") }), inline: true });
  if (rank) emb.addFields({ name: msg("embed.rankField"), value: msg("embed.rankValue", { percent: formatTopPercent(rank.percent), players: rank.activePlayers.toLocaleString("ko-KR"), days: rank.activeDays }), inline: true });
  const friendCode = publicFriendCode(p) ?? undefined;
  if (friendCode) emb.addFields({ name: msg("embed.friendCodeField"), value: `\`${friendCode}\``, inline: true });
  // 서클 이름은 /설정 의 서클 공개(기본 공개)가 켜져 있을 때만.
  if (circleName) emb.addFields({ name: msg("embed.circleField"), value: escapeMarkdown(circleName), inline: true });
  return emb;
}

export function getSongList(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
): PlayRecord[] {
  const raw = JSON.parse(p.recentJson || "{}");
  return Array.isArray(raw) ? raw : raw.recent || [];
}

export function getTopList(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
): PlayRecord[] {
  const raw = JSON.parse(p.topJson || "[]");
  return Array.isArray(raw) ? raw : [];
}

export function getClearList(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
): PlayRecord[] {
  const raw = JSON.parse(p.clearJson || "[]");
  return Array.isArray(raw) ? raw : [];
}

function isMapArea(value: unknown): value is MapArea {
  if (!value || typeof value !== "object") return false;
  const area = value as Partial<MapArea>;
  return (area.kind === "normal" || area.kind === "event")
    && typeof area.name === "string"
    && typeof area.progressText === "string"
    && (typeof area.progressPercent === "number" || area.progressPercent === null)
    && typeof area.distanceText === "string"
    && typeof area.rewardText === "string"
    && typeof area.imageUrl === "string"
    && typeof area.rawText === "string";
}

export function getMapAreaList(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
): MapArea[] {
  const raw = JSON.parse(p.mapJson || "[]");
  return Array.isArray(raw) ? raw.filter(isMapArea) : [];
}

export function groupByGame(records: PlayRecord[]): PlayRecord[][] {
  const games: PlayRecord[][] = [];
  let current: PlayRecord[] = [];
  for (const r of records) {
    current.push(r);
    if (r.track <= 1 && current.length > 0) {
      games.push(current);
      current = [];
    }
  }
  if (current.length > 0) games.push(current);
  for (const game of games) game.sort((a, b) => b.track - a.track);
  return games;
}

export async function recentEmbeds(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
  userId: string,
  gameIdx: number,
): Promise<{
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
  files: AttachmentBuilder[];
}> {
  const records = getSongList(p);
  const games = groupByGame(records);
  const total = games.length;
  const translate = await getTranslateTitles(userId);

  if (total === 0) {
    return {
      embeds: [
        new EmbedBuilder().setColor(0x2b2d31).setDescription(msg("recent.empty")),
      ],
      components: [],
      files: [],
    };
  }

  const idx = Math.max(0, Math.min(gameIdx, total - 1));
  const game = games[idx];
  const files: AttachmentBuilder[] = [];

  const embeds = await Promise.all(
    game.map(async (r, i) => {
      const kind = r.musicKind ? ` [${r.musicKind}]` : "";
      const rankStr = [r.fc, r.sync].filter(Boolean).join(" ✦ ");
      const constant = getConstant(r.title, r.musicKind, r.diff, p.server);
      const lv = constant !== null ? constant.toFixed(1) : r.level;
      const desc =
        `\`${r.diff} ${lv}\`` + (rankStr ? `  ✦  \`${rankStr}\`` : "");
      const emb = new EmbedBuilder()
        .setColor(0x2b2d31)
        .setTitle(truncateVisual(displayTitle(r.title, translate), 26) + kind)
        .setDescription(desc)
        .setAuthor(
          r.track > 0
            ? { name: `Track ${String(r.track).padStart(2, "0")}` }
            : null,
        )
        .addFields(
          { name: msg("recent.achievementField"), value: r.achievement, inline: true },
          { name: msg("recent.dateField"), value: r.date || "-", inline: true },
        );
      const buf = await jacketBuffer(r);
      if (buf) {
        const name = `jacket${i}.png`;
        files.push(new AttachmentBuilder(buf, { name }));
        emb.setThumbnail(`attachment://${name}`);
      }
      return emb;
    }),
  );

  const prevBtn = new ButtonBuilder()
    .setCustomId(`page:${userId}:${idx - 1}`)
    .setLabel(msg("embed.prev"))
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(idx === 0);
  const countBtn = new ButtonBuilder()
    .setCustomId("page_noop")
    .setLabel(`${idx + 1} / ${total}`)
    .setStyle(ButtonStyle.Primary)
    .setDisabled(true);
  const nextBtn = new ButtonBuilder()
    .setCustomId(`page:${userId}:${idx + 1}`)
    .setLabel(msg("embed.next"))
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(idx === total - 1);

  const navRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    prevBtn,
    countBtn,
    nextBtn,
  );

  const shareRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    game.map((_, si) =>
      new ButtonBuilder()
        .setCustomId(`share:${userId}:${idx}:${si}`)
        .setLabel(msg("embed.share", { index: si + 1 }))
        .setStyle(ButtonStyle.Success),
    ),
  );

  return { embeds, components: [navRow, shareRow], files };
}

function areaKindLabel(kind: MapArea["kind"]): string {
  return kind === "event" ? msg("map.eventArea") : msg("map.normalArea");
}

export const MAP_PAGE_SIZE = 5;

function progressBar(percent: number | null): string {
  if (percent === null) return "";
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.round(clamped / 10);
  return "█".repeat(filled) + "░".repeat(10 - filled) + ` ${clamped.toFixed(1)}%`;
}

function mapAreaDescription(area: MapArea): string {
  const lines = [
    progressBar(area.progressPercent),
    area.progressText ? msg("map.progress", { value: area.progressText }) : "",
    area.distanceText ? msg("map.distance", { value: area.distanceText }) : "",
    area.rewardText ? msg("map.reward", { value: area.rewardText }) : "",
  ].filter((line) => line.length > 0);
  if (lines.length > 0) return lines.join("\n");
  return truncateVisual(area.rawText, 180);
}

function buildMapAreaCard(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
  area: MapArea,
  absoluteIdx: number,
  totalAreas: number,
  imageRef: string,
  translate: boolean,
): EmbedBuilder {
  const emb = new EmbedBuilder()
    .setColor(area.kind === "event" ? toInt(BRAND.accent) : 0x2b2d31)
    .setTitle(truncateVisual(areaDisplayName(area.name, translate) || msg("map.unnamedArea"), 32))
    .setAuthor({ name: areaKindLabel(area.kind) })
    .setDescription(mapAreaDescription(area))
    .setFooter({
      text: msg("map.footer", { server: p.server === "jp" ? "JP" : "INTERNATIONAL", index: absoluteIdx + 1, total: totalAreas, synced: new Date(extrasSyncedAt(p)).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) }),
    });
  if (imageRef) emb.setThumbnail(imageRef);
  return emb;
}

export async function mapAreaEmbed(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
  userId: string,
  pageIdx: number,
): Promise<{ embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[]; files: AttachmentBuilder[] }> {
  const areas = getMapAreaList(p);
  if (areas.length === 0) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(0x2b2d31)
          .setDescription(msg("map.empty")),
      ],
      components: [],
      files: [],
    };
  }

  const totalPages = Math.max(1, Math.ceil(areas.length / MAP_PAGE_SIZE));
  const idx = Math.max(0, Math.min(pageIdx, totalPages - 1));
  const start = idx * MAP_PAGE_SIZE;
  const pageAreas = areas.slice(start, start + MAP_PAGE_SIZE);
  const translate = await getTranslateTitles(userId);
  const files: AttachmentBuilder[] = [];
  const embeds = await Promise.all(pageAreas.map(async (area, offset) => {
    const buf = area.imageUrl ? await getMapImage(area.imageUrl) : null;
    const fileName = buf ? `map${start + offset}.png` : "";
    if (buf) files.push(new AttachmentBuilder(buf, { name: fileName }));
    const imageRef = buf ? `attachment://${fileName}` : "";
    return buildMapAreaCard(p, area, start + offset, areas.length, imageRef, translate);
  }));

  const prevBtn = new ButtonBuilder()
    .setCustomId(`map:${userId}:${idx - 1}`)
    .setLabel(msg("embed.prev"))
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(idx === 0);
  const countBtn = new ButtonBuilder()
    .setCustomId("map_noop")
    .setLabel(`${idx + 1} / ${totalPages}`)
    .setStyle(ButtonStyle.Primary)
    .setDisabled(true);
  const nextBtn = new ButtonBuilder()
    .setCustomId(`map:${userId}:${idx + 1}`)
    .setLabel(msg("embed.next"))
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(idx === totalPages - 1);
  const shareButtons = pageAreas.map((area, offset) =>
    new ButtonBuilder()
      .setCustomId(`mapshare:${userId}:${start + offset}`)
      .setLabel(msg("map.shareButton", { area: truncateVisual(areaDisplayName(area.name, translate) || msg("map.areaFallback"), 10) }))
      .setStyle(ButtonStyle.Success),
  );

  return {
    embeds,
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(prevBtn, countBtn, nextBtn),
      ...(shareButtons.length > 0 ? [new ActionRowBuilder<ButtonBuilder>().addComponents(...shareButtons)] : []),
    ],
    files,
  };
}

// 검색 페이징 컨텍스트: 버튼 customId는 100자 제한이 있어 (일본어/한글 곡명은
// encodeURIComponent 시 글자당 9자) 쿼리를 직접 담을 수 없다. 짧은 토큰만 담고
// 실제 쿼리/필터는 메모리에 보관한다.
export interface SearchCtx {
  userId: string;
  query: string;
  typeFilter: string;
  /** 검색 결과 곡(채보 종류별) 순서. 상세 버튼이 몇 번째 곡인지로 찾는다. */
  groups?: { title: string; musicKind: string }[];
}
const searchCtx = new Map<string, SearchCtx>();
const SEARCH_CTX_MAX = 1000;
function putSearchCtx(ctx: SearchCtx): string {
  const token = Math.random().toString(36).slice(2, 10);
  if (searchCtx.size >= SEARCH_CTX_MAX) {
    const oldest = searchCtx.keys().next().value;
    if (oldest !== undefined) searchCtx.delete(oldest);
  }
  searchCtx.set(token, ctx);
  return token;
}
export function getSearchCtx(token: string): SearchCtx | undefined {
  return searchCtx.get(token);
}

// 점수표 숫자 칸은 gg sans 폭으로 맞추고(padColumn), 잴 수 없는 글자("13+" 등)가 섞이면 자릿수로 맞춘다(padDigits).
// 긴 쪽 값은 늘 1 로 시작하므로(상수 10~15, 달성률 100~101%) 모자란 첫 자리는 "1" 폭에 가까운 공백으로 채운다.
const PAD_ONE = "\u2004"; // 1/3em
const PAD_ONE_BOLD = "\u2005\u2006"; // 1/4em + 1/6em
// 배지 모양 상수 칸과 "채보 보기" 링크 사이(2em). 링크 끝이 아래 달성률·마크 줄 끝 언저리에 온다.
const LINK_GAP = "\u2003\u2003";
// 배지 모양 점수표에서 난이도 사이에 넣는 보이지 않는 작은 글씨 한 줄(컴포넌트를 늘리지 않는다).
const ROW_SEP = "\n-# \u2800\n";

/** 점수표 숫자 칸 맞춤: 정수부가 width 자리보다 짧으면 앞을 채운다(첫 자리는 one, 나머지는 숫자 폭 공백 U+2007). 숫자로 시작하지 않으면 그대로. */
function padDigits(text: string, width: number, one: string): string {
  const n = /^\d*/.exec(text)![0].length;
  return n > 0 && n < width ? one + "\u2007".repeat(width - n - 1) + text : text;
}

/**
 * /검색 결과 보기:
 * - "full"    = 곡마다 카드(재킷·점수표·버튼) 2곡씩. 처음 결과.
 * - "compact" = 간단히 보기. 곡마다 작은 카드(번호·제목·ST/DX·아티스트, 재킷)와 아래 "자세히 보기" 버튼.
 * - "one"     = 간단히 보기에서 고른 곡 하나의 카드. 이전·다음은 한 곡씩.
 */
export type SearchView = "full" | "compact" | "one";
/**
 * 보기별 한 페이지 곡 수. 간단히 보기는 곡마다 컴포넌트 6개(컨테이너·섹션·글·재킷·버튼 줄·버튼)라 4곡 + 머리말 + 버튼 줄(4) = 29개로
 * 메시지 한도 40개 안에 든다(5곡이면 35개). 자세히 보기(2곡)의 배수라 보기를 오가도 같은 곡들이 한 페이지에 있다.
 */
export const SEARCH_PAGE_SIZE: Record<SearchView, number> = { full: 2, compact: 4, one: 1 };
/** 검색 결과 카드 띠 색: DX 주황·ST 파랑, 모르면 흐린 색. */
const kindAccent = (kind: string): number => toInt(kind === "DX" ? MAI_KIND_COLOR.DX : kind === "ST" ? MAI_KIND_COLOR.ST : BRAND.dim);
const SEARCH_VIEW_SUFFIX: Record<SearchView, string> = { full: "", compact: ":c", one: ":o" };

/**
 * 페이지·보기 버튼 customId: `search:<토큰>:<페이지>` (자세히), `…:c` (간단히), `…:o` (곡 하나, 페이지 = 전체 결과 안 순서).
 * 자세히 보기는 예전 형식 그대로라 이미 올라간 메시지의 페이지 버튼도 같은 뜻으로 읽힌다.
 */
export function searchButtonId(token: string, page: number, view: SearchView): string {
  return `search:${token}:${page}${SEARCH_VIEW_SUFFIX[view]}`;
}

export function parseSearchButtonId(customId: string): { token: string; page: number; view: SearchView } | null {
  const [prefix, token, page, view] = customId.split(":");
  if (prefix !== "search" || !token) return null;
  return { token, page: parseInt(page ?? "0") || 0, view: view === "c" ? "compact" : view === "o" ? "one" : "full" };
}

/** 보기를 바꿀 때 갈 페이지: 지금 페이지의 첫 곡이 들어 있는 다른 보기의 페이지. */
export function searchViewPage(page: number, from: SearchView, to: SearchView): number {
  return Math.floor((page * SEARCH_PAGE_SIZE[from]) / SEARCH_PAGE_SIZE[to]);
}

/**
 * 결과 맨 아래 버튼 줄: 이전 · 페이지 수 · 다음 (+ 간단히 보기).
 * 이전·다음은 지금 보기를 그대로 넘겨 페이지를 넘겨도 보기가 유지된다. "간단히 보기"는 자세히 보기가 2페이지 이상일 때
 * (결과가 3곡 이상)만 두고, 간단히 보기 안에서는 곡마다 "자세히 보기" 버튼이 있어 두지 않는다.
 * 보기가 다르면 끝(:c·:o)이 달라 customId 가 겹치지 않는다. 페이지 버튼처럼 누구나 누를 수 있고 그 메시지를 고친다.
 */
export function searchNavRow(token: string, idx: number, view: SearchView, total: number): ActionRowBuilder<ButtonBuilder> {
  const totalPages = Math.max(1, Math.ceil(total / SEARCH_PAGE_SIZE[view]));
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(searchButtonId(token, idx - 1, view))
      .setLabel(msg("embed.prev"))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(idx === 0),
    new ButtonBuilder()
      .setCustomId("search_noop")
      .setLabel(`${idx + 1} / ${totalPages}`)
      .setStyle(ButtonStyle.Primary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(searchButtonId(token, idx + 1, view))
      .setLabel(msg("embed.next"))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(idx >= totalPages - 1),
  );
  if (view !== "compact" && total > SEARCH_PAGE_SIZE.full) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(searchButtonId(token, searchViewPage(idx, view, "compact"), "compact"))
        .setLabel(msg("searchResult.compactButton"))
        .setStyle(ButtonStyle.Secondary),
    );
  }
  return row;
}

/**
 * 간단히 보기 곡 카드 글: "**번호. 제목** ST/DX 배지" 한 줄과 작은 글씨 아티스트 한 줄(모르면 뺀다). 곡마다 하나.
 * 번호는 전체 결과 안 순서(start 부터). 배지 이모지 코드가 길어 모두 합쳐 limit 을 넘으면 배지를 "[DX]" 글자로 바꾼다.
 */
export function compactSearchTexts(
  items: { title: string; artist: string | null; kind: string }[],
  start: number,
  limit: number,
  badge: (kind: string) => string = kindEmoji,
): string[] {
  const build = (b: (kind: string) => string) =>
    items.map((x, i) =>
      msg("searchResult.compactRow", { index: start + i + 1, title: escapeMarkdown(x.title), kind: x.kind ? ` ${b(x.kind)}` : "" })
      + (x.artist ? "\n" + msg("searchResult.artist", { artist: escapeMarkdown(x.artist) }) : ""),
    );
  const texts = build(badge);
  if (texts.reduce((n, t) => n + t.length, 0) <= limit) return texts;
  const each = Math.floor(limit / Math.max(1, items.length));
  return build((k) => `[${k}]`).map((t) => t.slice(0, each));
}

/** 검색 결과 곡 재킷(첨부용). 기록이 있으면 그 기록의 재킷 주소로, 없으면 곡명·종류로 카탈로그에서 찾는다(jacketBuffer). */
function searchJacket(title: string, musicKind: string, records: PlayRecord[]): Promise<Buffer | null> {
  return jacketBuffer(
    records[0] ??
      ({ title, diff: "BASIC", level: "?", date: "", jacketUrl: "", musicKind, achievementVal: 0, track: 0, fc: "", sync: "" } as PlayRecord),
  );
}

export async function searchResultEmbeds(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
  userId: string,
  query: string,
  pageIdx: number,
  typeFilter = "",
  token?: string,
  view: SearchView = "full",
): Promise<{
  components: (ContainerBuilder | TextDisplayBuilder | ActionRowBuilder<ButtonBuilder>)[];
  files: AttachmentBuilder[];
  flags: MessageFlags.IsComponentsV2;
  allowedMentions?: typeof NO_PING.allowedMentions;
}> {
  // Components V2: 머리말 한 줄("검색어" 에 대한 검색 결과 (@대상)) → 곡마다 컨테이너(제목·재킷·지역/장르/버전, 점수표, 상세·외부 출력 버튼) → 페이지 버튼.
  // 간단히 보기(view "compact")는 머리말 → 곡마다 작은 컨테이너(번호·제목·ST/DX·아티스트 + 자세히 보기 버튼) → 페이지 버튼.
  // 곡 하나(view "one")는 자세히 보기와 같은 카드를 한 곡만.
  const records = getClearList(p);
  // 자동완성 목록에서 고른 곡이면 그 곡·종류만, 아니면 검색어로 찾는다(예전과 같이).
  const picked = resolveSongPick(query);
  const [translate, translateArtist] = await Promise.all([getTranslateTitles(userId), getTranslateArtists(userId)]);
  const shownQuery = picked ? displayTitle(picked.title, translate) : query;
  let q = normalizeQuery(picked ? picked.title : query);
  // 같은 곡명이라도 ST/DX 채보는 별도 결과로 분리 (musicKind 포함 키로 그룹핑).
  // 검색 대상은 클리어기록 스냅샷이 아니라 otoge-db 카탈로그 → 동기화하지 않았어도,
  // 국제판 프로필이라도 JP 전용곡까지 잡힌다. 기록이 있으면 점수/FC/SYNC 를 덧댄다.
  // byArtist: 곡명·별명이 아니라 아티스트(이름·아티스트 별명)로만 맞은 곡. 곡명으로 맞은 곡 뒤에 둔다.
  type SearchGroup = { title: string; musicKind: string; records: PlayRecord[]; byArtist: boolean };
  const collect = (q: string): Map<string, SearchGroup> => {
    const byChart = new Map<string, SearchGroup>();
    // 0 = 안 맞음, 1 = 곡명·별명, 2 = 아티스트로만
    const match = (t: string, kind: string): 0 | 1 | 2 => {
      if (picked) return t === picked.title && kind === picked.musicKind ? 1 : 0;
      if (normalizeQuery(t).includes(q) || aliasMatches(t, q)) return 1;
      const artist = getSongArtist(t);
      return artist && artistMatches(artist, q) ? 2 : 0;
    };
    const ensureGroup = (title: string, musicKind: string, how: 1 | 2): SearchGroup => {
      const key = `${musicKind}|${title}`;
      let g = byChart.get(key);
      if (!g) {
        g = { title, musicKind, records: [], byArtist: how === 2 };
        byChart.set(key, g);
      }
      return g;
    };
    // 1) 카탈로그(미플레이 곡 포함). ST/DX 타입 필터도 여기서 적용.
    for (const c of listCatalogSongKinds()) {
      if (typeFilter && c.musicKind !== typeFilter) continue;
      const how = match(c.title, c.musicKind);
      if (how) ensureGroup(c.title, c.musicKind, how);
    }
    // 2) 내 클리어 기록을 덧댄다(카탈로그에 없는 곡이라도 기록이 있으면 노출).
    for (const r of records) {
      const kind = r.musicKind || "";
      if (typeFilter && kind !== typeFilter) continue;
      const how = match(r.title, kind);
      if (how) ensureGroup(r.title, kind, how).records.push(r);
    }
    return byChart;
  };
  let byChart = collect(q);
  // 이스터에그: 맨 앞 "근"은 그대로 맞는 곡이 없으면 떼고 다시 찾는다("근나리 해저담" → "나리 해저담").
  // 검색어 줄에는 입력한 그대로 보여 준다. 페이지 버튼도 같은 검색어로 다시 불러 같은 결과가 나온다.
  const geunless = picked ? null : withoutGeunPrefix(query);
  if (byChart.size === 0 && geunless) {
    q = normalizeQuery(geunless);
    byChart = collect(q);
  }
  const keys = Array.from(byChart.entries())
    .sort(([, a], [, b]) => {
      // 곡명이 검색어와 완전 일치하는 곡을 최상단으로
      const exactA = normalizeQuery(a.title) === q ? 1 : 0;
      const exactB = normalizeQuery(b.title) === q ? 1 : 0;
      if (exactA !== exactB) return exactB - exactA;
      // 곡명·별명으로 맞은 곡을 아티스트로만 맞은 곡보다 앞에
      if (a.byArtist !== b.byArtist) return a.byArtist ? 1 : -1;
      // 그다음 내 최고 달성률 순(미플레이 곡은 0으로 뒤로).
      const bestA = a.records.reduce((m, r) => Math.max(m, r.achievementVal), 0);
      const bestB = b.records.reduce((m, r) => Math.max(m, r.achievementVal), 0);
      return bestB - bestA;
    })
    .map(([k]) => k);

  const typeLabel = typeFilter ? ` [${typeFilter}]` : "";

  if (keys.length === 0) {
    return {
      components: [new TextDisplayBuilder().setContent(msg("searchResult.empty", { query: shownQuery, type: typeLabel }))],
      files: [],
      flags: MessageFlags.IsComponentsV2,
    };
  }
  // 쿼리/필터는 토큰으로 대체 (customId 100자 제한 회피)
  const ctxToken = token ?? putSearchCtx({ userId, query, typeFilter });
  const ctx = getSearchCtx(ctxToken);
  if (ctx) ctx.groups = keys.map((k) => { const g = byChart.get(k)!; return { title: g.title, musicKind: g.musicKind }; });

  const PAGE_SIZE = SEARCH_PAGE_SIZE[view];
  // 컴포넌트 메시지 글자 수 한도(4000)에서 버튼 이름 등을 위한 여유를 뺀 값.
  const TEXT_LIMIT = 3800;
  // 점수표 난이도 배지 칸 수(가장 넓은 ADVANCED·Re:MASTER 배지).
  const BADGE_WIDTH = 4;
  const totalPages = Math.max(1, Math.ceil(keys.length / PAGE_SIZE));
  const idx = Math.max(0, Math.min(pageIdx, totalPages - 1));
  const pageKeys = keys.slice(idx * PAGE_SIZE, (idx + 1) * PAGE_SIZE);
  const files: AttachmentBuilder[] = [];

  const DIFF_ORDER = ["BASIC", "ADVANCED", "EXPERT", "MASTER", "Re:MASTER"];
  // 머리말: 카드 위 한 줄에 검색어와 기록 대상을 같이("검색어" 에 대한 검색 결과 (@대상)).
  const author = msg("searchResult.author", { query: shownQuery, type: typeLabel, user: `<@${userId}>` });

  // 간단히 보기: 기록 없이 곡마다 작은 카드(띠 색은 자세히 보기와 같은 ST/DX 색). 섹션 옆자리는 하나라 재킷을 오른쪽에 두고
  // "자세히 보기"(그 곡 하나의 카드로)는 바로 아래 버튼 줄에 둔다.
  if (view === "compact") {
    const pageGroups = pageKeys.map((k) => byChart.get(k)!);
    const texts = compactSearchTexts(
      pageGroups.map((g) => {
        const artistRaw = getSongArtist(g.title);
        return { title: displayTitle(g.title, translate), artist: artistRaw ? displayArtist(artistRaw, translateArtist) : null, kind: g.musicKind };
      }),
      idx * PAGE_SIZE,
      TEXT_LIMIT - author.length,
    );
    const jackets = await Promise.all(pageGroups.map((g) => searchJacket(g.title, g.musicKind, g.records)));
    const cards = pageGroups.map((g, i) => {
      const card = new ContainerBuilder().setAccentColor(kindAccent(g.musicKind));
      const buf = jackets[i];
      if (buf) {
        const name = `sjacket${i}.png`;
        files.push(new AttachmentBuilder(buf, { name }));
        card.addSectionComponents(
          new SectionBuilder()
            .addTextDisplayComponents((t) => t.setContent(texts[i]))
            .setThumbnailAccessory((t) => t.setURL(`attachment://${name}`)),
        );
      } else {
        card.addTextDisplayComponents((t) => t.setContent(texts[i]));
      }
      return card.addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(searchButtonId(ctxToken, idx * PAGE_SIZE + i, "one"))
            .setLabel(msg("searchResult.openButton"))
            .setStyle(ButtonStyle.Secondary),
        ),
      );
    });
    return {
      components: [new TextDisplayBuilder().setContent(author), ...cards, searchNavRow(ctxToken, idx, view, keys.length)],
      files,
      flags: MessageFlags.IsComponentsV2,
      ...NO_PING,
    };
  }

  const built = await Promise.all(
    pageKeys.map(async (key, i) => {
      const group = byChart.get(key)!;
      const all = group.records;
      const title = group.title;
      const musicKind = group.musicKind;
      const kind = musicKind ? ` ${kindEmoji(musicKind)}` : "";
      const rows = DIFF_ORDER.flatMap((d): { d: string; lv: string; achievement?: string; marks: string; icons: string }[] => {
        const r = all.find((x) => x.diff === d);
        // 검색은 이미 ST/DX로 분리돼 있으므로 exact(상호 폴백 없음)로 조회.
        // (예: ST에만 Re:MASTER가 있는 곡의 DX 카드에 Re:MASTER가 뜨는 문제 방지)
        const constant = getConstant(title, musicKind, d, p.server, true);
        if (d === "Re:MASTER" && constant === null && !r) return [];
        const lv = constant !== null ? constant.toFixed(1) : (r?.level ?? "?");
        if (!r || r.achievementVal <= 0) return [{ d, lv, marks: "", icons: "" }];
        const stars = r.dxScoreMax ? dxStars(((r.dxScore ?? 0) / r.dxScoreMax) * 100) : 0;
        // 없는 마크 자리는 빈칸 이모지로 채워 뒤의 마크가 줄마다 같은 자리에 오게 한다(끝의 빈칸은 뺀다).
        const marks = [rankEmoji(getScoreRank(r.achievementVal)), comboEmoji(r.fc), syncEmoji(r.sync), dxStarEmoji(stars)];
        while (marks.length && !marks[marks.length - 1]) marks.pop();
        // 배지 모양에는 DX NET 기록 아이콘(랭크 세 칸, 나머지 한 칸). 없는 자리는 같은 방식으로 투명 빈칸.
        const icons = [rankIcon(getScoreRank(r.achievementVal)), comboIcon(r.fc), syncIcon(r.sync), dxStarIcon(stars)];
        while (icons.length && !icons[icons.length - 1]) icons.pop();
        return [{ d, lv, achievement: `${r.achievementVal.toFixed(4)}%`, marks: marks.map((m) => m || blankEmoji()).filter(Boolean).join(" "), icons: icons.map((m) => m || blankEmoji()).filter(Boolean).join(" ") }];
      });
      // 상수 칸과 달성률(굵게) 칸을 따로 맞춘다. ✦ 은 줄마다 하나라 그 사이에서 폭이 상쇄된다.
      const lvs = padColumn(rows.map((x) => x.lv)) ?? rows.map((x) => padDigits(x.lv, 2, PAD_ONE));
      const played = rows.flatMap((x) => (x.achievement !== undefined ? [x.achievement] : []));
      const achs = padColumn(played, 700) ?? played.map((a) => padDigits(a, 3, PAD_ONE_BOLD));
      // "채보 보기": 그 난이도의 채보(mai-notes·운영자 등록분)가 있으면 상수 줄 끝에 링크를 단다. 미리보기 카드는 <> 로 끈다(메시지 문구).
      // Activity 를 보여 줄 수 있으면 디스코드 Activity 링크(custom_id 로 Activity 페이지가 곡·난이도를 안다, src/simai/songChart.ts),
      // 아니면(디스코드가 한국에서 Activity 실행을 막아 지금은 이쪽, src/activity.ts SHOW_ACTIVITY_ENTRIES) mai-notes 보면 페이지.
      // 운영자 등록분만 있는 난이도는 mai-notes 에 없으므로 Activity 일 때만 링크가 붙는다.
      const charts = musicKind === "ST" || musicKind === "DX" ? songCharts(title, musicKind) : null;
      const viaActivity = activityEntriesShown();
      const links = rows.map((x) => {
        const n = DIFF_ORDER.indexOf(x.d) + 1;
        const hit = charts?.get(n);
        const url = !hit ? null : viaActivity ? activityLink(CONFIG.clientId, songChartId(title, musicKind, n)) : mainotesPageUrl(hit);
        return url ? msg("searchResult.chartLink", { url }) : "";
      });
      // 배지 모양: 상수는 굵게 왼쪽 정렬(배지가 4칸으로 같아 한 열에서 시작한다), 달성률은 굵게 왼쪽 정렬하고 뒤를 채워
      // 마크가 줄마다 같은 자리에 오게 한다.
      const bold = (c: string) => `**${c}**`;
      // 링크가 있으면 상수 칸 뒤를 채워 링크가 줄마다 같은 자리(달성률 줄 끝 언저리)에 오게 한다.
      const badgeLvs = (links.some(Boolean) ? padColumn(rows.map((x) => x.lv), 700, { align: "left", wrap: bold }) : null) ?? rows.map((x) => bold(x.lv));
      const badgeAchs = padColumn(played, 700, { align: "left", wrap: bold }) ?? played.map(bold);
      let k = 0;
      // 난이도·랭크·FC/AP·FS/FDX·DX ✦ 는 이모지로. 모바일에서 한 줄에 들어가게 코드 블록·인라인 코드는 쓰지 않는다.
      // 난이도는 DX NET 난이도 그림 배지(여러 칸)와 상수를 한 줄에 두고 달성률·마크를 다음 줄에 쓴다(배지 뒤에 다 이으면
      // 모바일에서 기록이 줄바꿈된다). 배지는 모두 4칸으로 맞춰(모자라면 투명 빈칸) 상수가 한 열에 온다. 메시지 글자 수
      // 한도를 넘을 페이지는 아래에서 한 칸 약자 이모지(한 줄)로, 그래도 넘치면 링크 없이 돌아간다.
      const badgeLines: string[] = [];
      const shortLines: string[] = [];
      const plainLines: string[] = [];
      rows.forEach((x, i) => {
        const badge = diffBadgeEmoji(x.d, BADGE_WIDTH);
        const badgeLink = links[i] ? LINK_GAP + links[i] : "";
        const shortLink = links[i] ? " " + links[i] : "";
        if (x.achievement === undefined) {
          badgeLines.push(msg("searchResult.badgeRowNotPlayed", { diff: badge, constant: badgeLvs[i], link: badgeLink }));
          shortLines.push(msg("searchResult.rowNotPlayed", { diff: diffEmoji(x.d), constant: lvs[i], link: shortLink }));
          plainLines.push(msg("searchResult.rowNotPlayed", { diff: diffEmoji(x.d), constant: lvs[i], link: "" }));
        } else {
          badgeLines.push(msg("searchResult.badgeRow", { diff: badge, constant: badgeLvs[i], achievement: badgeAchs[k], marks: x.icons, link: badgeLink }));
          shortLines.push(msg("searchResult.row", { diff: diffEmoji(x.d), constant: lvs[i], achievement: achs[k], marks: x.marks, link: shortLink }));
          plainLines.push(msg("searchResult.row", { diff: diffEmoji(x.d), constant: lvs[i], achievement: achs[k], marks: x.marks, link: "" }));
          k++;
        }
      });
      const buf = await searchJacket(title, musicKind, all);
      const ytQuery = encodeURIComponent(
        `maimai ${title} ${musicKind || ""} 外部出力`
          .replace(/\s+/g, " ")
          .trim(),
      );
      const ytUrl = `https://www.youtube.com/results?search_query=${ytQuery}`;
      // 지역 라벨: 한 서버 전용 곡이면 곡의 실제 지역을, 양쪽 수록이면 현재 보는 서버를 표기.
      // (국제판 프로필에서도 JP 전용곡이 검색되므로 프로필 서버가 아니라 곡 기준으로 판정한다.)
      // 제목이 아닌 점수표 위 한 줄에 둔다.
      const exclusive = getRegionExclusive(title, musicKind);
      const verLabel = p.server === "jp" ? "japan ver." : "intl ver.";
      // 장르·수록 버전은 있을 때만 붙인다. 버전은 지역과 같은 줄, 장르는 다음 줄(아티스트 줄까지 넣어도 글 높이가 재킷과 맞게).
      const genre = getSongGenre(title);
      const versionName = getSongVersionName(title, p.server, musicKind);
      const versionBase = versionName ? versionName + (isSongPlus(title, p.server, musicKind) ? " PLUS" : "") : null;
      // 버전 정렬로 곡을 찾을 때의 위치(예: 43/79)
      const position = versionBase ? await versionPositionText(title, musicKind, p.server) : null;
      const versionLabel = versionBase && position ? msg("searchResult.versionPosition", { version: versionBase, position }) : versionBase;
      const regionLine =
        (exclusive ? msg("searchResult.regionExclusive", { version: exclusive === "jp" ? "japan ver." : "intl ver." }) : verLabel)
        + (versionLabel ? msg("searchResult.versionSuffix", { version: versionLabel }) : "")
        + (genre ? msg("searchResult.genreSuffix", { genre }) : "")
        + "\n";
      const artistRaw = getSongArtist(title);
      const artist = artistRaw ? displayArtist(artistRaw, translateArtist) : null;
      const heading = msg("searchResult.title", { title: escapeMarkdown(displayTitle(title, translate)), kind })
        + (artist ? "\n" + msg("searchResult.artist", { artist: escapeMarkdown(artist) }) : "")
        + "\n" + regionLine.trimEnd();
      const container = new ContainerBuilder().setAccentColor(kindAccent(musicKind));
      if (buf) {
        const name = `sjacket${i}.png`;
        files.push(new AttachmentBuilder(buf, { name }));
        container.addSectionComponents(
          new SectionBuilder()
            .addTextDisplayComponents((t) => t.setContent(heading))
            .setThumbnailAccessory((t) => t.setURL(`attachment://${name}`)),
        );
      } else {
        container.addTextDisplayComponents((t) => t.setContent(heading));
      }
      // 곡 정보 / 플레이 정보 / 버튼을 구분선으로 나눈다. 플레이 정보와 버튼은 페이지 전체 글자 수를 본 뒤에 붙인다.
      const actions = new ActionRowBuilder<ButtonBuilder>().addComponents(
        // maishift 곡 창과 같은 정보의 이미지(trk:<토큰>:<전체 결과 안 순서>).
        new ButtonBuilder()
          .setCustomId(`trk:${ctxToken}:${idx * PAGE_SIZE + i}`)
          .setLabel(msg("searchResult.detailButton"))
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setURL(ytUrl)
          .setLabel(msg("searchResult.externalButton"))
          .setStyle(ButtonStyle.Link),
      );
      return { container, actions, headingLength: heading.length, badge: badgeLines.join(ROW_SEP), short: shortLines.join("\n"), plain: plainLines.join("\n") };
    }),
  );
  // 컴포넌트 메시지는 글이 모두 합쳐 4000자까지다(이모지는 코드 30자 남짓, 채보 보기 링크는 90자 남짓).
  // 난이도 배지로 넘칠 것 같으면 이 페이지는 한 칸 약자로, 그래도 넘치면 링크를 뺀다.
  const pageLength = (pick: (b: (typeof built)[number]) => string) => author.length + built.reduce((n, b) => n + b.headingLength + pick(b).length, 0);
  const layout: "badge" | "short" | "plain" = pageLength((b) => b.badge) <= TEXT_LIMIT ? "badge" : pageLength((b) => b.short) <= TEXT_LIMIT ? "short" : "plain";
  for (const b of built) {
    b.container
      .addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents((t) => t.setContent(b[layout]))
      .addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small))
      .addActionRowComponents(b.actions);
  }
  const containers = built.map((b) => b.container);

  return {
    components: [
      new TextDisplayBuilder().setContent(author),
      ...containers,
      searchNavRow(ctxToken, idx, view, keys.length),
    ],
    files,
    flags: MessageFlags.IsComponentsV2,
    ...NO_PING,
  };
}

const DIFF_ABBR: Record<string, string> = {
  BASIC: "BAS",
  ADVANCED: "ADV",
  EXPERT: "EXP",
  MASTER: "MAS",
  "Re:MASTER": "ReM",
};

// RS를 곡명 앞에 둠: 곡명(가변 폭, CJK 포함)을 마지막에 두어야 정렬이 깨지지 않음
const RT_HEADER = " # Dif Kd Lv      Score   RS  Title";

function formatRtRow(
  r: PlayRecord,
  rank: number,
  markMap?: Map<string, ChartMarks>,
  server: MaimaiServer = "intl",
  translate = false,
): string {
  const rankStr = String(rank).padStart(2);
  const diff = DIFF_ABBR[r.diff] ?? "???";
  const kind = (r.musicKind || "  ").padEnd(2);
  const constant = getConstant(r.title, r.musicKind, r.diff, server);
  const lv = (constant !== null ? constant.toFixed(1) : r.level).padEnd(4);
  const ach = (
    r.achievementVal > 0 ? r.achievementVal.toFixed(4) + "%" : r.achievement
  ).padStart(9);
  const rs = String(songRating(r, markMap?.get(chartKey(r))?.fc, server)).padStart(3);
  const title = truncateVisual(displayTitle(r.title, translate), 26);
  return `${rankStr} ${diff} ${kind} ${lv} ${ach}  ${rs}  ${title}`;
}

export function rtTableEmbed(
  p: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
  translate = false,
): { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] } {
  const records = getTopList(p);

  if (records.length === 0) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(0x2b2d31)
          .setDescription(
            msg("ratingTarget.empty"),
          ),
      ],
      components: [],
    };
  }

  // 국제판: maimai net 레이팅 대상 페이지에서 파싱한 순서(신곡 15 + 구곡 35)를 그대로 신뢰.
  // JP: 유료 페이지라 전체 기록에서 직접 산출하며, 대상곡이 15/35 미만이면 위치 기반이
  //     오분류되므로 버전(isNewSong)으로 분류.
  const newRecords =
    p.server === "jp"
      ? records.filter((r) => isNewSong(r.title, "jp", undefined, r.musicKind)).slice(0, 15)
      : records.slice(0, 15);
  const otherRecords =
    p.server === "jp"
      ? records.filter((r) => !isNewSong(r.title, "jp", undefined, r.musicKind)).slice(0, 35)
      : records.slice(15, 50);

  // 레이팅 대상 페이지엔 FC/AP 마크가 없고 ST/DX도 부정확할 수 있어 clear 기록으로 보정
  const clearList = getClearList(p);
  const markMap = buildMarkMap(clearList);
  const resolveKind = buildKindResolver(clearList);
  const fix = (r: PlayRecord): PlayRecord => ({ ...r, musicKind: resolveKind(r) });
  const newRows = newRecords.map((r, i) => formatRtRow(fix(r), i + 1, markMap, p.server, translate));
  const otherRows = otherRecords.map((r, i) => formatRtRow(fix(r), i + 1, markMap, p.server, translate));

  // 구분선 길이를 가장 긴 행(보통 ASCII 곡명)에 맞춰 표 너비와 일치시킴
  const maxW = Math.max(
    visualWidth(RT_HEADER),
    ...newRows.map(visualWidth),
    ...otherRows.map(visualWidth),
  );
  const divider = "─".repeat(maxW);
  const withSeps = (rows: string[]) =>
    rows.flatMap((row, i) => (i > 0 && i % 5 === 0 ? [divider, row] : [row]));

  const newBlock =
    "```\n" + RT_HEADER + "\n" + withSeps(newRows).join("\n") + "\n```";
  const otherBlock =
    "```\n" + RT_HEADER + "\n" + withSeps(otherRows).join("\n") + "\n```";

  const desc =
    msg("ratingTarget.body", { newCount: newRecords.length, newBlock, otherCount: otherRecords.length, otherBlock });

  return {
    embeds: [
      new EmbedBuilder()
        .setColor(0x2b2d31)
        .setDescription(desc)
        .setFooter({
          text: msg("ratingTarget.footer", { total: newRecords.length + otherRecords.length }),
        }),
    ],
    components: [],
  };
}

// 프로필 카드 히스토리: maishift 히스토리(업로드마다의 실제 레이팅·플레이 횟수) 전체 기간. 없으면 그래프를 그리지 않는다.
function loadRatingHistory(cached: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>) {
  if (!cached.maishiftHistory?.length) return undefined;
  const days = maishiftDays(cached.maishiftHistory, koreaPlayDayKey(new Date()));
  const { points, plays, updates } = maishiftSeries(cached.maishiftHistory, days, versionName);
  return { points, days, updates, plays };
}

/** 친구 코드는 maishift 에서 공개한 사용자만(maishift 가 공개한 값이 있을 때) 보인다. */
function publicFriendCode(p: { maishiftFriendCode?: string }): string | null {
  return (p.maishiftFriendCode ?? "").match(/\d{13}/)?.[0] ?? null;
}

export async function buildProfileReply(
  cached: NonNullable<Awaited<ReturnType<typeof getCachedProfile>>>,
  userId: string,
  format: "image" | "embed" = "embed",
  viewerId?: string,
) {
  // 레이팅 순위(maishift 레이팅 분포)는 모두에게 같은 통계라 하루 반나절 기억한다. 못 받으면 순위 없이 보여 준다.
  const [avatar, circlePublic, rank] = await Promise.all([
    buildAvatarAttachment(userId, cached),
    getCirclePublic(userId),
    getRatingRank(cached.server, cached.rating || 0).catch(() => null),
  ]);
  // 서클·최근 플레이·지방은 캐롤봇 추가 북마클릿 데이터라, 그 북마클릿을 실행한 사용자에게만 보인다.
  const synced = hasCarolSync(cached);
  const circleName = synced && circlePublic ? circleOf(cached)?.name ?? null : null;
  const recentBtn = new ButtonBuilder()
    .setCustomId(`recent:${userId}`)
    .setLabel(msg("profileButton.recent"))
    .setStyle(ButtonStyle.Secondary);
  const topBtn = new ButtonBuilder()
    .setCustomId(`rt:${userId}`)
    .setLabel(msg("profileButton.ratingTarget"))
    .setStyle(ButtonStyle.Primary);
  const mapBtn = new ButtonBuilder()
    .setCustomId(`mapopen:${userId}`)
    .setLabel(msg("profileButton.map"))
    .setStyle(ButtonStyle.Secondary);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    // 최근 플레이 버튼은 북마클릿 없이 maishift 만 갱신했으면 뺀다(목록이 예전 것이라). 지방 버튼은 그대로.
    ...(showsRecentPlays(cached) ? [recentBtn] : []), topBtn, ...(synced ? [mapBtn] : []),
  );
  if (format === "image") {
    const [avatarBuf, translate] = await Promise.all([loadAvatar(userId, cached), getTranslateTitles(viewerId ?? userId)]);
    const friendCode = publicFriendCode(cached);
    const ratingHistory = loadRatingHistory(cached);
    const png = await renderProfileCard(cached, avatarBuf, { translate, friendCode, circleName, ratingHistory, ratingRank: rank });
    return { embeds: [], files: [new AttachmentBuilder(png, { name: "profile.png" })], components: [row] };
  }
  return {
    embeds: [profileEmb(cached, !!avatar, circleName, rank)],
    files: avatar ? [avatar] : [],
    components: [row],
  };
}
