import { color as BRAND } from "@team-carol/design-system";
import { renderInWorker } from "./renderPool";
import type { CachedProfile } from "../../storage/types";
import type { PlayRecord } from "../../scraper";
import { getConstant, getJacketFile } from "../../constants";
import { fetchJacketDataUrl } from "./ratingCard";
import { musicKindIcons, KIND_ICON_RATIO } from "./dxnetAssets";
import { alignLeftMargin } from "./textMetrics";
import { displayTitle } from "../../aliases";
import { getScoreRank, MAI_CM_COLOR, MAI_DIFF_COLOR, MAI_MARK_COLOR } from "../../games";
import { msg, cardTextSignature } from "../../messages";
import { achievementTier, playDayStartHour, shownMarks } from "../../achievements";
import { createHash } from "crypto";

// /성과 이미지. 2026-12-29 사용자와 시안을 주고받아 정한 모양이다:
//   머리(아바타·이름) → 제목 + 그날 레이팅 변화(전 → 후) → 요약 한 줄(성과 n개, 사용한 코인 n개, 마크별 개수)
//   → 하이라이트 카드 3개(가로 3칸) → 나머지는 두 칸짜리 작은 줄. 순서는 난이도가 높은 것부터다(arrangeAchievements).
// 지킬 것(사용자가 고른 것):
// - 간격은 4의 배수만: 바깥 24, 블록 사이 20, 카드 안 16, 카드 사이 8.
// - 그 성과의 소식을 크게: 새로 얻은 마크가 있으면 마크, 없으면 랭크. 성과에 오는 마크는 그날 새로 얻은 것뿐이다
//   (다시 한 AP 는 그 판의 AP). AP·AP+ 는 랭크가 늘 SSS+ 라 랭크를 따로 키우지 않는다. "다시 AP" 같은 이름표는 붙이지 않는다.
// - 적는 마크는 AP·AP+·FDX·FDX+ 뿐이다. FC·FC+·FS·FS+ 는 적지 않고, 그 마크만 생긴 성과는 /성과 에 올라오지 않는다.
// - 달성률이 그대로면 "(+0.0000%)" 를 적지 않는다. rating 은 오른 성과에만 적는다("rating +0" 은 없다).
// - 글자 사이를 벌린 영문 이름표, 색색의 알약 칩, 번지는 빛은 쓰지 않는다. 작은 줄은 테두리 없이 면으로만 나누고
//   AP 줄에만 얇은 테두리를 둔다. 작은 줄의 마크는 rating 이 있으면 그 위, 없으면 가운데다.
// - ST/DX 배지: 하이라이트는 난이도 칩 옆, 작은 줄은 곡 제목 바로 오른쪽.
// 색은 랜딩과 같은 @team-carol/design-system 팔레트. 난이도·랭크·마크 색은 게임 고유 색(games.ts)이다.
const ACCENT = BRAND.accent;
const SURFACE = BRAND.surface;
const BORDER = BRAND.border;
const TEXT = BRAND.inkSoft;
const MUTED = BRAND.dim;
const CANVAS = BRAND.canvas;
const INK = BRAND.ink;
const INK2 = BRAND.ink2;
// 달성률 증가분 글자. 날짜·이름표(dim)보다 한 단계 밝은 색으로 굵게 쓴다(2026-12-29 사용자: 연하게 보인다).
const GAIN = BRAND.muted;
const AP_RGB = "217,70,239";

const WIDTH = 920;
const PAD = 24;
const GAP = 8;
const HEADER_HEIGHT = 60;
const HERO_HEIGHT = 168;
const ROW_HEIGHT = 56;
const HERO_WIDTH = (WIDTH - PAD * 2 - GAP * 2) / 3;
const ROW_WIDTH = (WIDTH - PAD * 2 - GAP) / 2;
const EMPTY_HEIGHT = 170;

/** 한 장에 담는 수: 첫 장은 하이라이트 3 + 작은 줄 18, 그다음 장부터는 작은 줄만 26. */
const HERO_COUNT = 3;
const FIRST_PAGE_ROWS = 18;
const NEXT_PAGE_ROWS = 26;

/** 성과 수 → 이미지 장수. */
export function achievementPageCount(count: number): number {
  const rest = Math.max(0, count - HERO_COUNT - FIRST_PAGE_ROWS);
  return 1 + Math.ceil(rest / NEXT_PAGE_ROWS);
}

const DIFF_COLOR: Record<string, string> = MAI_DIFF_COLOR;
const DIFF_SHORT: Record<string, string> = { BASIC: "BAS", ADVANCED: "ADV", EXPERT: "EXP", MASTER: "MAS", "Re:MASTER": "ReM" };
const MARK_ORDER = ["AP+", "AP", "FDX+", "FDX"];

// 레이팅 전 → 후 사이의 화살표. 글꼴의 화살표는 숫자에 비해 가늘어 그림으로 둔다.
const ARROW = "data:image/svg+xml;base64," + Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24" viewBox="0 0 16 12"><path d="M2 6h11M9 2l4 4-4 4" fill="none" stroke="${MUTED}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
).toString("base64");

const jacketCache = new Map<string, string | null>();

// 렌더 결과 캐시. 같은 유저가 반복 호출하거나 다른 사람이 조회할 때마다 satori+resvg 전체를 다시 돌리지 않게
// (유저·날짜·마지막 동기화 시각·번역여부·페이지·요약·내용) 키로 PNG 를 재사용한다.
const ACH_CARD_VERSION = 18;
const ACH_CARD_CACHE_MAX = 48;
const achCardCache = new Map<string, Buffer>();

type El = {
  type: string;
  props: {
    style: Record<string, unknown>;
    children?: unknown;
    src?: string;
  };
};

function el(type: string, style: Record<string, unknown>, children?: unknown): El {
  return { type, props: { style, children } };
}

function image(src: string, style: Record<string, unknown>): El {
  return { type: "img", props: { src, style } };
}

async function jacketDataUrl(jacketUrl: string): Promise<string | null> {
  const cached = jacketCache.get(jacketUrl);
  if (cached !== undefined) return cached;
  if (!jacketUrl) return null;
  if (jacketUrl.startsWith("data:")) {
    jacketCache.set(jacketUrl, jacketUrl);
    return jacketUrl;
  }
  try {
    const res = await fetch(jacketUrl);
    if (!res.ok) {
      jacketCache.set(jacketUrl, null);
      return null;
    }
    const data = `data:${res.headers.get("content-type") || "image/png"};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
    jacketCache.set(jacketUrl, data);
    return data;
  } catch {
    jacketCache.set(jacketUrl, null);
    return null;
  }
}

// 랜딩의 칩(rounded-3xl) 모양. 난이도와 행운의 곡에만 쓴다.
function pill(text: string, style: Record<string, unknown>): El {
  return el("span", { fontSize: 9, fontWeight: 700, borderRadius: 99, padding: "2px 8px", lineHeight: 1.2, flexShrink: 0, ...style }, text);
}

// Keep this renderer tolerant of summaries from older and newer backends.
type AchievementRecord = PlayRecord & {
  rating?: number;
  ratingGain?: number;
  levelConstant?: number;
  constant?: number;
  beforeAchievement?: number;
  afterAchievement?: number;
  achievementBefore?: number;
  achievementAfter?: number;
  /** 그날 /운세 내 구간의 곡에서 낸 성과(fortune_clears) */
  fortune?: boolean;
};

function details(record: PlayRecord): AchievementRecord {
  return record as AchievementRecord;
}

function chartConstant(record: PlayRecord, profile: CachedProfile): number | null {
  const supplied = details(record).levelConstant ?? details(record).constant;
  if (typeof supplied === "number" && Number.isFinite(supplied)) return supplied;
  const constant = getConstant(record.title, record.musicKind, record.diff, profile.server);
  if (constant !== null) return constant;
  const parsed = Number.parseFloat(record.level);
  return Number.isFinite(parsed) ? parsed : null;
}

// 레이팅 상승은 성과를 만들 때 넣은 값(maishift 전체 기록으로 계산한 상승분 src/ratingGain.ts, 또는 DX NET 상세의 (+N))만
// 쓴다. 카드에서 달성률로 어림하지 않는다 — 이전 기록이 없는 채보에서 곡 레이팅 전체(+300 등)가 상승분으로 잡히는 오류가
// 있었다. 값이 없으면(계산 이전에 만든 성과) null.
function ratingGain(record: PlayRecord): number | null {
  if (typeof record.ratingUp !== "number" || !Number.isFinite(record.ratingUp)) return null;
  const value = details(record).ratingGain;
  return typeof value === "number" && Number.isFinite(value) ? value : record.ratingUp;
}

/** 카드에 적는 상승분(정수, 오르지 않았으면 0). 마이마이 레이팅은 정수 단위다. */
function shownGain(record: PlayRecord): number {
  return Math.max(0, Math.round(ratingGain(record) ?? 0));
}

function achievementAfter(record: PlayRecord): number {
  const value = details(record).afterAchievement ?? details(record).achievementAfter;
  return typeof value === "number" && Number.isFinite(value) ? value : record.achievementVal;
}

/** 오르기 전 달성률. 0 이면 처음 친 보면, null 이면 다시 한 AP 처럼 견줄 값이 없는 성과. */
function achievementBefore(record: PlayRecord): number | null {
  const value = details(record).beforeAchievement ?? details(record).achievementBefore;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const pct = (value: number): string => `${value.toFixed(4)}%`;
// 적는 마크는 AP·AP+·FDX·FDX+ 뿐이다(achievements.ts shownMarks). /성과 가 이미 걸러서 넘기지만 여기서도 지킨다.
const marksOf = (record: PlayRecord): string[] => Object.values(shownMarks(record.fc, record.sync)).filter((mark) => mark.length > 0);
const isAllPerfect = (record: PlayRecord): boolean => record.fc === "AP" || record.fc === "AP+";
const markColor = (mark: string): string => MAI_MARK_COLOR[mark] ?? INK;

/** 달성률 옆 작은 글: 증가분, 처음 친 보면은 "첫 기록", 달성률이 그대로면 없음. */
function gainNote(record: PlayRecord): string {
  const before = achievementBefore(record);
  const after = achievementAfter(record);
  if (before === 0) return msg("achievementCard.firstRecord");
  return before !== null && after - before >= 0.00005 ? `+${pct(after - before)}` : "";
}

// 난이도 순서(레벨·상수가 아니라 난이도 이름). MASTER 와 Re:MASTER 는 같은 급이다(2026-12-29 사용자: BASIC 이론치가
// 하이라이트에 올라오는 것을 보고 — 높은 난이도가 위로 와야 한다).
const DIFF_RANK: Record<string, number> = { BASIC: 0, ADVANCED: 1, EXPERT: 2, MASTER: 3, "Re:MASTER": 3 };
const diffRank = (record: PlayRecord): number => DIFF_RANK[record.diff] ?? -1;

/**
 * 성과를 보여 줄 순서로 나눈다. 둘 다 난이도가 높은 것이 먼저다(MASTER = Re:MASTER > EXPERT > ADVANCED > BASIC).
 * 하이라이트: 같은 난이도 안에서 AP+ 가 먼저, 그다음 레이팅이 많이 오른 순, AP, 상수 순.
 * 나머지: 같은 난이도 안에서 레이팅이 오른 성과 → AP/AP+ → 그 밖, 묶음 안에서는 상수(같으면 달성률) 순.
 */
export function arrangeAchievements<T extends PlayRecord>(records: readonly T[], constantOf: (r: T) => number): { heroes: T[]; rest: T[] } {
  const weight = (r: T) => constantOf(r) + achievementAfter(r) / 100;
  const heroes = records.slice().sort((a, b) =>
    diffRank(b) - diffRank(a)
    || Number(b.fc === "AP+") - Number(a.fc === "AP+")
    || shownGain(b) - shownGain(a)
    || Number(isAllPerfect(b)) - Number(isAllPerfect(a))
    || weight(b) - weight(a)
    || (b.playedAt ?? 0) - (a.playedAt ?? 0),
  ).slice(0, HERO_COUNT);
  const taken = new Set<T>(heroes);
  const rest = records.filter((r) => !taken.has(r)).sort((a, b) =>
    diffRank(b) - diffRank(a)
    || achievementTier(ratingGain(a), a.fc) - achievementTier(ratingGain(b), b.fc)
    || weight(b) - weight(a)
    || (ratingGain(b) ?? 0) - (ratingGain(a) ?? 0)
    || (b.playedAt ?? 0) - (a.playedAt ?? 0),
  );
  return { heroes, rest };
}

type KindIcons = Partial<Record<"DX" | "ST", string>>;
interface RowContext { profile: CachedProfile; playDay: string; translate: boolean; kindIcons: KindIcons; jackets: Map<PlayRecord, string | null> }

// ST/DX 는 DX NET 과 같은 뱃지 이미지로. 못 받았으면 글자로 대신한다.
function kindMark(kind: string, icons: KindIcons, height: number): El {
  const src = kind === "DX" || kind === "ST" ? icons[kind] : undefined;
  return src
    ? image(src, { width: Math.round(height * KIND_ICON_RATIO), height, flexShrink: 0 })
    : el("span", { color: MUTED, fontSize: 10, flexShrink: 0 }, kind || "?");
}

function jacketImage(record: PlayRecord, ctx: RowContext, size: number, radius: number): El {
  const src = ctx.jackets.get(record) ?? null;
  return src
    ? image(src, { width: size, height: size, objectFit: "cover", borderRadius: radius, flexShrink: 0 })
    : el("div", { width: size, height: size, background: BRAND.canvasAlt, borderRadius: radius, flexShrink: 0 });
}

function diffPill(record: PlayRecord, ctx: RowContext, short: boolean): El {
  const constant = chartConstant(record, ctx.profile);
  const name = short ? DIFF_SHORT[record.diff] ?? record.diff : record.diff;
  return pill(`${name} ${constant !== null ? constant.toFixed(1) : record.level}`, { color: "#fff", background: DIFF_COLOR[record.diff] ?? MUTED });
}

function fortunePill(): El {
  return pill(msg("achievementCard.fortune"), { color: BRAND.accentSoft, background: "rgba(255,146,148,0.14)" });
}

function marksText(record: PlayRecord, size: number): El {
  return el("div", { display: "flex", gap: Math.round(size / 2.4) }, marksOf(record).map((mark) =>
    el("span", { color: markColor(mark), fontSize: size, fontWeight: 700, lineHeight: 1 }, mark),
  ));
}

function rankText(record: PlayRecord, size: number): El {
  const rank = getScoreRank(achievementAfter(record));
  return el("span", { color: MAI_CM_COLOR[rank] ?? INK, fontSize: size, fontWeight: 700, lineHeight: 1 }, rank);
}

/** 그 성과의 소식 하나: 새로 얻은 마크, 없으면 랭크. */
function newsText(record: PlayRecord, size: number): El {
  return marksOf(record).length > 0 ? marksText(record, size) : rankText(record, size);
}

const ELLIPSIS = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };

// 하이라이트 카드. 위: 재킷 | 곡 이름·난이도·시각. 아래는 2x2: 달성률 | 소식 / 증가분 | rating(없으면 랭크).
function heroCard(record: PlayRecord, ctx: RowContext): El {
  const gain = shownGain(record);
  return el("div", {
    display: "flex", flexDirection: "column", justifyContent: "space-between", width: HERO_WIDTH, height: HERO_HEIGHT,
    background: SURFACE, borderRadius: 16, padding: 16,
    // AP/AP+ 는 테두리 색과 옅은 물만 든다.
    ...(isAllPerfect(record)
      ? { border: `1px solid rgba(${AP_RGB},0.55)`, backgroundImage: `linear-gradient(180deg, rgba(${AP_RGB},0.10) 0%, rgba(${AP_RGB},0.03) 100%)` }
      : { border: `1px solid ${BORDER}` }),
  }, [
    el("div", { display: "flex", gap: 12, minWidth: 0 }, [
      jacketImage(record, ctx, 76, 10),
      el("div", { display: "flex", flexDirection: "column", flex: 1, minWidth: 0, justifyContent: "center", gap: 8 }, [
        el("span", { color: INK, fontSize: 15, fontWeight: 700, lineHeight: 1.15, ...ELLIPSIS }, displayTitle(record.title, ctx.translate)),
        el("div", { display: "flex", alignItems: "center", gap: 6 }, [diffPill(record, ctx, false), kindMark(record.musicKind, ctx.kindIcons, 14)]),
        el("div", { display: "flex", alignItems: "center", gap: 6, minWidth: 0, height: 14 }, [
          el("span", { color: MUTED, fontSize: 10, lineHeight: 1, ...ELLIPSIS }, record.date || ctx.playDay),
          ...(details(record).fortune ? [fortunePill()] : []),
        ]),
      ]),
    ]),
    el("div", { display: "flex", flexDirection: "column", gap: 8 }, [
      el("div", { display: "flex", justifyContent: "space-between", alignItems: "flex-end" }, [
        el("span", { color: INK, fontSize: 20, fontWeight: 700, lineHeight: 1 }, pct(achievementAfter(record))),
        newsText(record, 26),
      ]),
      el("div", { display: "flex", justifyContent: "space-between", alignItems: "center", height: 14 }, [
        el("span", { color: GAIN, fontSize: 11, fontWeight: 700, lineHeight: 1 }, gainNote(record)),
        gain > 0
          ? el("span", { color: BRAND.accentSoft, fontSize: 12, fontWeight: 700, lineHeight: 1 }, msg("achievementCard.ratingUp", { value: gain }))
          : marksOf(record).length > 0 ? rankText(record, 12) : el("span", { fontSize: 12, lineHeight: 1 }, ""),
      ]),
    ]),
  ]);
}

// 작은 줄. 하이라이트와 같은 짜임을 한 줄 높이로: 재킷 | 곡 이름(+ST/DX)·난이도·달성률 | 소식(+rating).
function listRow(record: PlayRecord, ctx: RowContext): El {
  const gain = shownGain(record);
  const note = gainNote(record);
  return el("div", {
    display: "flex", alignItems: "center", gap: 12, width: ROW_WIDTH, height: ROW_HEIGHT, background: SURFACE, borderRadius: 12, padding: "0 16px 0 8px",
    ...(isAllPerfect(record)
      ? { border: `1px solid rgba(${AP_RGB},0.4)`, backgroundImage: `linear-gradient(90deg, rgba(${AP_RGB},0.08) 0%, rgba(${AP_RGB},0.02) 100%)` }
      : { border: `1px solid ${SURFACE}` }),
  }, [
    // 줄 모서리(12)에서 8 들어간 자리라 재킷 모서리는 4 — 겹친 모서리가 같은 중심을 갖는다.
    jacketImage(record, ctx, 40, 4),
    el("div", { display: "flex", flexDirection: "column", flex: 1, minWidth: 0, gap: 6 }, [
      // 제목이 길면 제목만 줄어들고 배지는 남는다.
      el("div", { display: "flex", alignItems: "center", gap: 6, minWidth: 0 }, [
        el("span", { color: INK, fontSize: 13, fontWeight: 700, lineHeight: 1.15, flexShrink: 1, minWidth: 0, ...ELLIPSIS }, displayTitle(record.title, ctx.translate)),
        kindMark(record.musicKind, ctx.kindIcons, 12),
      ]),
      el("div", { display: "flex", alignItems: "center", gap: 6 }, [
        diffPill(record, ctx, true),
        el("span", { color: INK2, fontSize: 11, fontWeight: 700, lineHeight: 1 }, pct(achievementAfter(record))),
        ...(note ? [el("span", { color: GAIN, fontSize: 10, fontWeight: 700, lineHeight: 1 }, note)] : []),
        ...(details(record).fortune ? [fortunePill()] : []),
      ]),
    ]),
    el("div", { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, flexShrink: 0 }, [
      newsText(record, 16),
      ...(gain > 0 ? [el("span", { color: BRAND.accentSoft, fontSize: 10, fontWeight: 700, lineHeight: 1 }, msg("achievementCard.ratingUp", { value: gain }))] : []),
    ]),
  ]);
}

function emptyState(): El {
  return el(
    "div",
    {
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      height: EMPTY_HEIGHT,
      marginTop: 20,
      background: SURFACE,
      border: `1px solid ${BORDER}`,
      borderRadius: 16,
      color: TEXT,
      gap: 8,
    },
    [
      el("span", { color: INK, fontSize: 18, fontWeight: 800 }, msg("achievementCard.emptyTitle")),
      el("span", { color: MUTED, fontSize: 11 }, msg("achievementCard.emptyBody")),
    ],
  );
}

function wordmark(): El {
  return el("div", { display: "flex", alignItems: "baseline" }, [
    el("span", { fontSize: 13, fontWeight: 700, color: MUTED, marginRight: 6 }, msg("card.createdBy")),
    el("span", { fontSize: 13, fontWeight: 800, color: INK }, "carol"),
    el("span", { fontSize: 13, fontWeight: 800, color: ACCENT }, "bot"),
  ]);
}

/** 카드 머리의 요약에 쓰는 그날의 값. 모르는 것은 null — 그 자리를 비운다. */
export interface AchievementDaySummary {
  /** 그날이 끝났을 때의 레이팅(그날 마지막 업로드). 모르면 오른 만큼만 적는다. */
  ratingAfter: number | null;
  /** 그날이 시작하기 전의 레이팅(그 전 마지막 업로드). 모르면 성과의 상승분 합으로 거꾸로 센다. */
  ratingBefore?: number | null;
  /** 그날 오른 플레이 횟수("사용한 코인"). */
  coins: number | null;
  /** 오늘을 보고 있는지. 지난 날짜는 제목에 날짜를 쓴다. */
  today: boolean;
}

/** 제목: 오늘이면 "오늘의 성과", 지난 날짜면 "12월 28일의 성과". */
export function achievementCardTitle(playDay: string, today: boolean): string {
  const [, month, day] = playDay.split("-").map(Number);
  return today || !month || !day ? msg("achievementCard.title") : msg("achievementCard.titlePast", { month, day });
}

export async function renderAchievementCard(
  profile: CachedProfile,
  records: readonly PlayRecord[],
  playDay: string,
  avatarBuf: Buffer | null,
  translate = false,
  pageIndex = 0,
  summary: AchievementDaySummary = { ratingAfter: null, ratingBefore: null, coins: null, today: true },
): Promise<Buffer> {
  const { heroes, rest } = arrangeAchievements(records, (r) => chartConstant(r, profile) ?? 0);
  const totalPages = achievementPageCount(records.length);
  const page = Math.min(Math.max(0, pageIndex), totalPages - 1);
  const pageHeroes = page === 0 ? heroes : [];
  const pageRows = page === 0 ? rest.slice(0, FIRST_PAGE_ROWS) : rest.slice(FIRST_PAGE_ROWS + (page - 1) * NEXT_PAGE_ROWS, FIRST_PAGE_ROWS + page * NEXT_PAGE_ROWS);
  const shown = [...pageHeroes, ...pageRows];
  // 그날 오른 레이팅: 두 업로드의 레이팅을 알면 그 차이, 모르면 성과의 상승분 합.
  const totalGain = summary.ratingAfter !== null && summary.ratingBefore != null
    ? Math.max(0, summary.ratingAfter - summary.ratingBefore)
    : records.reduce((sum, record) => sum + shownGain(record), 0);

  const cacheKey = [
    profile.profileKey, playDay, profile.lastSyncedAt, translate ? 1 : 0, page, records.length, avatarBuf?.length ?? 0,
    summary.ratingAfter ?? "-", summary.ratingBefore ?? "-", summary.coins ?? "-", summary.today ? 1 : 0, ACH_CARD_VERSION, cardTextSignature(),
    // 개수가 같아도 내용(다시 한 AP·상승분·시각)이 바뀔 수 있다.
    createHash("sha1").update(records.map((r) => `${r.title}|${r.musicKind}|${r.diff}|${r.achievementVal}|${r.fc}|${r.sync}|${ratingGain(r)}|${details(r).fortune ? 1 : 0}|${achievementBefore(r)}|${r.date}`).join("\n")).digest("hex").slice(0, 16),
  ].join("|");
  const memo = achCardCache.get(cacheKey);
  if (memo) return memo;

  const avatarUrl = avatarBuf ? `data:image/png;base64,${avatarBuf.toString("base64")}` : "";
  // 재킷: 기록에 담긴 DX NET 재킷을 먼저 쓰고, 없거나 못 받으면 카탈로그 재킷(곡 제목 기준)으로.
  // 최근 플레이에서 못 찾은 성과는 maishift 기록에서 와서 DX NET 재킷 주소가 없다.
  const kindIcons = await musicKindIcons();
  const jackets = new Map<PlayRecord, string | null>();
  await Promise.all(
    shown.map(async (record) => {
      let url = record.jacketUrl ? await jacketDataUrl(record.jacketUrl) : null;
      if (!url) {
        const file = getJacketFile(record.title);
        if (file) url = await fetchJacketDataUrl(file);
      }
      jackets.set(record, url);
    }),
  );
  const ctx: RowContext = { profile, playDay, translate, kindIcons, jackets };

  const eyebrow = msg("achievementCard.eyebrow");
  const header = el("div", { display: "flex", alignItems: "center", height: HEADER_HEIGHT, paddingBottom: 16, borderBottom: `1px solid ${BORDER}` }, [
    avatarUrl
      ? image(avatarUrl, { width: 44, height: 44, objectFit: "cover", marginRight: 12, borderRadius: 12 })
      : el("div", { width: 44, height: 44, background: BRAND.surface2, marginRight: 12, borderRadius: 12 }),
    el("div", { display: "flex", flexDirection: "column", flex: 1 }, [
      el("span", { color: MUTED, fontSize: 10, fontWeight: 700 }, eyebrow),
      // 전각 영문 이름은 첫 글자 왼쪽 여백만큼 밀려 보이므로 위 줄과 잉크 시작을 맞춘다.
      el("span", { color: INK, fontSize: 18, fontWeight: 800, marginLeft: alignLeftMargin({ text: profile.playerName || "—", size: 18 }, { text: eyebrow, size: 10 }) }, profile.playerName || "—"),
    ]),
    wordmark(),
  ]);

  // 그날 레이팅: 전 → 후. 끝났을 때의 레이팅을 모르면 오른 만큼만, 오른 게 없으면 지금 값만.
  const after = summary.ratingAfter;
  const ratingLine: El[] = after !== null
    ? [
        ...(totalGain > 0 ? [
          el("span", { color: MUTED, fontSize: 14, fontWeight: 700, lineHeight: 1 }, String(after - totalGain)),
          image(ARROW, { width: 16, height: 12 }),
        ] : []),
        el("span", { color: INK, fontSize: 28, fontWeight: 700, lineHeight: 1 }, String(after)),
      ]
    : totalGain > 0 ? [el("span", { color: ACCENT, fontSize: 28, fontWeight: 700, lineHeight: 1 }, `+${totalGain}`)] : [];
  const ratingCaption: El[] = ratingLine.length === 0 ? [] : [
    el("span", { color: MUTED, fontSize: 11, fontWeight: 700, lineHeight: 1 }, msg("achievementCard.ratingLabel")),
    ...(after !== null && totalGain > 0 ? [el("span", { color: ACCENT, fontSize: 11, fontWeight: 700, lineHeight: 1 }, `+${totalGain}`)] : []),
  ];

  // 요약 한 줄: 성과 n개, 사용한 코인 n개 | 마크별 개수. 이름표만 색을 쓰고 숫자는 같은 색이다.
  const count = (label: string, value: string, color: string): El => el("div", { display: "flex", alignItems: "baseline", gap: 5 }, [
    el("span", { color, fontSize: 12, fontWeight: 700, lineHeight: 1 }, label),
    el("span", { color: INK2, fontSize: 12, fontWeight: 700, lineHeight: 1 }, value),
  ]);
  const markCounts = MARK_ORDER.map((mark) => [mark, records.filter((r) => marksOf(r).includes(mark)).length] as const).filter(([, n]) => n > 0);
  const counts: El[] = [
    count(msg("achievementCard.countAchievements"), msg("achievementCard.countUnit", { n: records.length }), MUTED),
    ...(summary.coins !== null && summary.coins > 0 ? [count(msg("achievementCard.countCoins"), msg("achievementCard.countUnit", { n: summary.coins }), MUTED)] : []),
    ...(markCounts.length ? [el("div", { width: 1, height: 10, background: BORDER })] : []),
    ...markCounts.map(([mark, n]) => count(mark, String(n), markColor(mark))),
  ];

  const subtitle = [
    msg("achievementCard.subtitle", { day: playDay, hour: playDayStartHour(playDay) }),
    ...(totalPages > 1 ? [msg("achievementCard.page", { page: page + 1, total: totalPages })] : []),
  ].join(" ✦ ");

  const root = el("div", { display: "flex", flexDirection: "column", width: WIDTH, background: CANVAS, padding: PAD, color: TEXT, fontFamily: "Noto Sans JP" }, [
    header,
    // 제목과 레이팅 숫자는 같은 줄(같은 크기), 날짜와 RATING 은 그 아래 줄.
    el("div", { display: "flex", justifyContent: "space-between", alignItems: "flex-end", height: 28, marginTop: 20 }, [
      el("span", { color: INK, fontSize: 28, fontWeight: 700, lineHeight: 1 }, achievementCardTitle(playDay, summary.today)),
      el("div", { display: "flex", alignItems: "baseline", gap: 8 }, ratingLine),
    ]),
    el("div", { display: "flex", justifyContent: "space-between", alignItems: "center", height: 12, marginTop: 8 }, [
      el("span", { color: MUTED, fontSize: 11, lineHeight: 1 }, subtitle),
      el("div", { display: "flex", alignItems: "baseline", gap: 6 }, ratingCaption),
    ]),
    el("div", { display: "flex", alignItems: "center", gap: 16, height: 12, marginTop: 16 }, counts),
    ...(shown.length === 0 ? [emptyState()] : []),
    ...(pageHeroes.length ? [el("div", { display: "flex", gap: GAP, marginTop: 20 }, pageHeroes.map((record) => heroCard(record, ctx)))] : []),
    ...(pageRows.length ? [el("div", { display: "flex", flexWrap: "wrap", gap: GAP, marginTop: pageHeroes.length ? 12 : 20 }, pageRows.map((record) => listRow(record, ctx)))] : []),
  ]);

  const rowLines = Math.ceil(pageRows.length / 2);
  const height = PAD + HEADER_HEIGHT + (20 + 28) + (8 + 12) + (16 + 12)
    + (shown.length === 0 ? 20 + EMPTY_HEIGHT : 0)
    + (pageHeroes.length ? 20 + HERO_HEIGHT : 0)
    + (rowLines ? (pageHeroes.length ? 12 : 20) + rowLines * ROW_HEIGHT + (rowLines - 1) * GAP : 0)
    + PAD;
  const png = await renderInWorker(root, WIDTH, height);
  if (achCardCache.size >= ACH_CARD_CACHE_MAX) {
    const oldest = achCardCache.keys().next().value;
    if (oldest !== undefined) achCardCache.delete(oldest);
  }
  achCardCache.set(cacheKey, png);
  return png;
}
