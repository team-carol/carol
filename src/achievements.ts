import { fcRank, syncRank } from "./marks";

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

// 하루(플레이 날짜)는 게임의 정기 점검이 시작하는 시각에 바뀐다. 점검이 04:00~07:00 에서 01:00~02:00 로 바뀌어
// (2026-12-29 사용자), 2026-12-30 부터의 하루는 한국 시간 01:00 에 시작한다. 그 전 날짜는 04:00 그대로 둔다 — 이미 지난
// 날의 성과·운세가 다른 날로 넘어가지 않게. 그래서 2026-12-29 하루는 04:00 부터 다음 날 01:00 까지(21시간)다.
// /성과·/운세·/사진관·과거 레이팅표·히스토리가 모두 이 함수들로 하루를 나눈다.
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const KST_OFFSET_MS = 9 * HOUR_MS;
const EARLY_START_FROM = "2026-12-30";

/** 그 날짜의 하루가 시작하는 시(한국 시간). */
export function playDayStartHour(playDay: string): number {
  return playDay >= EARLY_START_FROM ? 1 : 4;
}

function calendarKey(utcMs: number): string {
  const d = new Date(utcMs);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** 그 날짜의 하루가 시작하는 시각(ms). */
function playDayStart(playDay: string): number {
  const [year, month, day] = playDay.split("-").map(Number);
  return Date.UTC(year, month - 1, day, playDayStartHour(playDay)) - KST_OFFSET_MS;
}

export function koreaPlayDayKey(date: Date = new Date()): string {
  // 한국 달력 날짜를 구하고, 그날의 시작 시각 전이면 전날이다.
  const today = calendarKey(date.getTime() + KST_OFFSET_MS);
  return date.getTime() >= playDayStart(today) ? today : calendarKey(date.getTime() + KST_OFFSET_MS - DAY_MS);
}

export function koreaPlayDayRange(playDay: string): { from: number; to: number } {
  const from = playDayStart(playDay);
  // 다음 날의 시작까지. 시작 시각이 바뀌는 날(2026-12-29)은 24시간이 아니다.
  return { from, to: playDayStart(calendarKey(from + KST_OFFSET_MS + DAY_MS)) };
}

function parseKoreaDateText(dateText: string): Date | null {
  const match = dateText.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] ? Number(match[4]) : 12;
  const minute = match[5] ? Number(match[5]) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const parsed = new Date(Date.UTC(year, month - 1, day, hour - 9, minute));
  const shifted = new Date(parsed.getTime() + 9 * 60 * 60 * 1000);
  return shifted.getUTCFullYear() === year && shifted.getUTCMonth() === month - 1 && shifted.getUTCDate() === day
    && shifted.getUTCHours() === hour && shifted.getUTCMinutes() === minute ? parsed : null;
}

export function playDayKeyFromRecordDate(dateText: string, fallback: string): string {
  const parsed = parseKoreaDateText(dateText);
  return parsed ? koreaPlayDayKey(parsed) : fallback;
}

export function recordPlayedAt(dateText: string): number {
  return parseKoreaDateText(dateText)?.getTime() ?? Date.now();
}

export function hasValidRecordDate(dateText: string): boolean {
  return parseKoreaDateText(dateText) !== null;
}

// /성과 에 적는 플레이 마크는 AP·AP+ 와 FDX·FDX+ 뿐이다(2026-12-29 사용자: 이것저것 다 보여 주니 복잡하다).
// FC·FC+·FS·FS+ 는 카드에 적지 않고, 그 마크만 생긴 성과(달성률은 그대로)는 /성과 에 올리지 않는다 — 올라온 이유를
// 적을 수 없어서다. 성과 기록(achievement_play_event_log)에는 전처럼 남기고, 보여 줄 때만 거른다.
const SHOWN_FC_RANK = 3; // AP
const SHOWN_SYNC_RANK = 4; // FDX

/** /성과 에 적는 마크만 남긴다(나머지는 ""). */
export function shownMarks(fc: string | null | undefined, sync: string | null | undefined): { fc: string; sync: string } {
  return { fc: fcRank(fc) >= SHOWN_FC_RANK ? fc ?? "" : "", sync: syncRank(sync) >= SHOWN_SYNC_RANK ? sync ?? "" : "" };
}

/**
 * /성과 에 올릴 성과인지. 보이는 마크(AP·AP+·FDX·FDX+)가 있으면 올린다(다시 한 AP 도 여기에 든다).
 * 없으면 달성률이 올랐고 그 달성률이 minimum(사용자가 정한 최소 달성률) 이상일 때만.
 */
export function isShownAchievement(e: { achievementVal: number; achievementBefore?: number | null; fc?: string | null; sync?: string | null }, minimum: number): boolean {
  const marks = shownMarks(e.fc, e.sync);
  if (marks.fc || marks.sync) return true;
  return Number(e.achievementVal) - Number(e.achievementBefore ?? 0) >= 0.00005 && Number(e.achievementVal) >= minimum;
}

/** /성과 정렬 묶음: 0 = 레이팅이 오른 성과, 1 = AP/AP+, 2 = 나머지. 묶음 안에서는 상수 순으로 둔다. */
export function achievementTier(ratingGain: number | null | undefined, fc: string): number {
  if (typeof ratingGain === "number" && ratingGain > 0) return 0;
  return fc === "AP" || fc === "AP+" ? 1 : 2;
}
