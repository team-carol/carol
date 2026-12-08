/**
 * /운세: 날마다 레이팅 구간 6개의 등수(fortuneRanking)와 구간마다 운세(한마디·럭키 아이템·조심할 것, fortuneLuck)와 그 구간 레벨대의 "행운의 곡" 하나를 정한다.
 * 처음엔 곡을 권하는 모양("오늘 한 번 해 보는 건 어때요?")이었는데 2026-12-08 사용자가 "운세를 원하는데 오늘의 과제곡처럼
 * 느껴진다"고 해 운을 앞에 두고, 곡은 행운의 곡으로 부르며 특징 한 줄만 붙인다(너무 복잡하게 보이지 않게).
 *
 * - 구간·레벨대: 2026-12-07 사용자가 9구간(동 미만 ~12 · 동 12~12+ · 은 12+~13 · 금·백금 13~13+ · 무지개 1~2성 13~14.2 ·
 *   무지개 3~4성 13~14.5 · 무지개(극) 1~2성 13~14+ · 무지개(극) 3~4성 13~15)으로 정했다가, 2026-12-08 무지개·무지개(극)을 하나씩으로
 *   합치고 동 미만을 동에 넣어 6구간이 됐다: 동(0~) 11.0~12.9 · 은 12.6~13.5 · 금·백금 13.0~13.9 · 무지개 13.0~14.5 · 무지개(극) 13.0~15.0.
 *   무지개·무지개(극)은 합치기 전 레벨대를 모두 덮게 잡았고, 동은 사용자가 11~12+ 로 정했다.
 * - 같은 날 같은 구간은 모두에게 같다(날짜 시드). 날짜는 /성과 와 같이 KST 04:00 에 바뀐다(achievements.ts koreaPlayDayKey).
 * - 같은 날 구간끼리 같은 곡(ST/DX 를 가리지 않고 제목)은 나오지 않고, 전날 나온 보면은 되도록 피한다.
 * - 운세는 같은 날 같은 구간이면 모두 같다(오하아사의 별자리처럼, 날짜·구간 시드). 곡 배정과 따로 계산하므로 저장하지 않는다.
 *   조심할 것은 행운의 곡의 특징이다(chartCaution — 2026-12-08 사용자 요청). 곡이 구간마다 같으니 이것도 같다.
 * - 곡 한마디는 운영자가 /관리 → 운세 해설에서 쓰고(fortune_comments), 없으면 특징 한 줄(chartTrait — 태그 또는 노트 수)만.
 * - 그 구간 사람이 그날 그 곡에서 성과를 내면 fortune_clears 에 남긴다(fortuneClears.ts) — /운세·/성과 에 보인다.
 *
 * 이 파일은 계산만 한다(DB·디스코드 없음). 저장은 fortuneDaily.ts·fortuneClears.ts, 화면은 bot/commands/fortune.ts.
 */
import { msg, type MessageKey } from "./messages";
import type { Chart, ChartStats } from "./simai/types";
import { TAG_GROUP_RECOMMEND, TAG_GROUP_TREND } from "./mainotes/tagNames";
import { DEFAULT_FORTUNE_TEXTS, type FortuneTextKind, type FortuneTextPools } from "./fortuneTextDefaults";

/** 운세 후보 전체 상수 범위(모든 구간의 레벨대를 합친 것). */
export const FORTUNE_MIN_CONSTANT = 11.0;
export const FORTUNE_MAX_CONSTANT = 15.0;
const EPS = 1e-9;
export function inFortuneRange(constant: number): boolean {
  return constant >= FORTUNE_MIN_CONSTANT - EPS && constant <= FORTUNE_MAX_CONSTANT + EPS;
}

export type FortuneTierId = "hyper" | "rainbow" | "platinum" | "gold" | "silver" | "bronze";
export interface FortuneTier {
  id: FortuneTierId;
  /** 이 구간의 가장 낮은 레이팅 */
  min: number;
  /** 카드 띠 색을 고를 레이팅(없으면 min). 동은 0 부터라 동 색이 나오는 12000 으로 */
  colorAt?: number;
  /** 다음(위) 구간의 시작. 맨 위 구간은 null */
  next: number | null;
  name: MessageKey;
  /** 고를 보면의 상수 범위(양 끝 포함) */
  low: number;
  high: number;
}

/**
 * 높은 구간부터. 순서를 바꾸면 tierOf 가 틀린다.
 * 2026-12-08 사용자가 9구간을 6구간으로 줄였다: 무지개 1~2/3~4★ 를 무지개로, 무지개(극) 1~2/3~4★ 를 무지개(극)으로 합치고
 * 동 미만은 동에 넣었다. 합친 구간의 레벨대는 합치기 전 레벨대를 모두 덮고, 동은 11.0~12.9(11~12+, 사용자가 정함).
 */
export const FORTUNE_TIERS: readonly FortuneTier[] = [
  { id: "hyper", min: 16000, next: null, name: "fortune.tier.hyper", low: 13.0, high: 15.0 },
  { id: "rainbow", min: 15000, next: 16000, name: "fortune.tier.rainbow", low: 13.0, high: 14.5 },
  { id: "platinum", min: 14500, next: 15000, name: "fortune.tier.platinum", low: 13.0, high: 13.9 },
  { id: "gold", min: 14000, next: 14500, name: "fortune.tier.gold", low: 13.0, high: 13.9 },
  { id: "silver", min: 13000, next: 14000, name: "fortune.tier.silver", low: 12.6, high: 13.5 },
  { id: "bronze", min: 0, colorAt: 12000, next: 13000, name: "fortune.tier.bronze", low: 11.0, high: 12.9 },
];

export function fortuneTierOf(rating: number): FortuneTier {
  return FORTUNE_TIERS.find((t) => rating >= t.min) ?? FORTUNE_TIERS[FORTUNE_TIERS.length - 1];
}

export function fortuneTier(id: string): FortuneTier | null {
  return FORTUNE_TIERS.find((t) => t.id === id) ?? null;
}

/** 레이팅이 low 에서 high 로 오르는 동안 지난 구간들(높은 구간부터). */
export function tiersBetween(low: number, high: number): FortuneTier[] {
  const a = Math.min(low, high), b = Math.max(low, high);
  return FORTUNE_TIERS.filter((t) => b >= t.min && (t.next === null || a < t.next));
}

/** 구간 이름("금", "무지개 1~2★" — 별 수는 ★ 로, 2026-12-08 사용자 요청). */
export function tierName(id: FortuneTierId): string {
  return msg(fortuneTier(id)!.name);
}

/** 구간의 레이팅 범위("레이팅 14000 ~ 14499" 등). */
export function tierRangeText(id: FortuneTierId): string {
  const t = fortuneTier(id)!;
  if (t.next === null) return msg("fortune.range.above", { min: t.min });
  if (t.min === 0) return msg("fortune.range.below", { max: t.next });
  return msg("fortune.range.between", { min: t.min, max: t.next - 1 });
}

/** 구간의 레벨대("상수 13.0 ~ 13.9"). */
export function tierLevelText(id: FortuneTierId): string {
  const t = fortuneTier(id)!;
  return msg("fortune.levels", { low: t.low.toFixed(1), high: t.high.toFixed(1) });
}

export function inTierLevels(t: FortuneTier, constant: number): boolean {
  return constant >= t.low - EPS && constant <= t.high + EPS;
}

export interface FortuneChart {
  title: string;
  kind: "ST" | "DX";
  diff: string;
  constant: number;
}

/** scraper.ts chartKey 와 같은 모양("제목|ST|MASTER") — 성과 기록과 바로 견줄 수 있다. */
export function fortuneChartKey(c: Pick<FortuneChart, "title" | "kind" | "diff">): string {
  return `${c.title}|${c.kind}|${c.diff}`;
}

export interface FortuneEntry {
  tier: FortuneTierId;
  chart: FortuneChart;
}

/** 하루치 운세. entries 는 FORTUNE_TIERS 순서(높은 구간부터). */
export interface DailyFortune {
  /** 저장 형식 버전. 예전 형식(순위가 있던 것)은 읽지 않는다. */
  v: 2;
  day: string;
  entries: FortuneEntry[];
}

/**
 * 운세 날짜 "YYYY-MM-DD". /성과 의 하루(achievements.ts koreaPlayDayKey)와 같게 KST 04:00 에 바뀐다
 * — "행운의 곡에서 오늘 낸 성과"를 견줄 때 두 날짜가 어긋나지 않게.
 */
export function fortuneDay(date: Date = new Date()): string {
  return new Date(date.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** "2026년 12월 7일 월요일". */
export function fortuneDateText(day: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long",
  }).format(new Date(`${day}T12:00:00+09:00`));
}

/** days 일 뒤(음수면 앞) 날짜. 같은 "YYYY-MM-DD" 형식. */
export function shiftDay(day: string, days: number): string {
  const t = Date.parse(`${day}T00:00:00Z`);
  return new Date(t + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (const ch of input) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** 날짜 시드 난수(mulberry32). 같은 시드는 늘 같은 수열. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: readonly T[], rand: () => number): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function comparePool(a: FortuneChart, b: FortuneChart): number {
  return a.title < b.title ? -1 : a.title > b.title ? 1
    : a.kind < b.kind ? -1 : a.kind > b.kind ? 1
    : a.diff < b.diff ? -1 : a.diff > b.diff ? 1 : 0;
}

/**
 * 그날의 운세를 정한다. 같은 날짜·같은 후보·같은 avoid 면 늘 같은 결과다(후보 순서는 상관없다).
 * 구간마다 그 레벨대 보면 중 하나. 후보가 적은 구간부터 골라 넓은 구간이 좁은 구간의 곡을 먼저 가져가지 않게 한다.
 * avoid: 피할 보면 키(fortuneChartKey) — 보통 전날 나온 보면. 후보가 모자라면 그것도, 그래도 모자라면 같은 곡도 쓴다.
 * 그 레벨대 보면이 하나도 없는 구간은 빠진다. 모든 구간이 비면 null.
 */
export function makeDailyFortune(day: string, pool: readonly FortuneChart[], avoid: ReadonlySet<string> = new Set()): DailyFortune | null {
  const sorted = pool.filter((c) => inFortuneRange(c.constant)).slice().sort(comparePool);
  const rand = seededRandom(hashString(`fortune|${day}`));
  const perTier = FORTUNE_TIERS.map((t) => ({ tier: t, charts: shuffled(sorted.filter((c) => inTierLevels(t, c.constant)), rand) }));
  const usedTitles = new Set<string>();
  const picked = new Map<FortuneTierId, FortuneChart>();
  const order = perTier.slice().sort((a, b) => a.charts.length - b.charts.length);
  for (const { tier, charts } of order) {
    const pick =
      charts.find((c) => !avoid.has(fortuneChartKey(c)) && !usedTitles.has(c.title)) ??
      charts.find((c) => !usedTitles.has(c.title)) ??
      charts[0];
    if (!pick) continue;
    picked.set(tier.id, pick);
    usedTitles.add(pick.title);
  }
  const entries = FORTUNE_TIERS.filter((t) => picked.has(t.id)).map((t) => ({ tier: t.id, chart: picked.get(t.id)! }));
  return entries.length ? { v: 2, day, entries } : null;
}

/** 저장해 둔 운세 JSON 을 읽는다. 모양이 틀리거나 예전 형식이면 null. */
export function parseDailyFortune(json: string): DailyFortune | null {
  try {
    const d = JSON.parse(json) as DailyFortune;
    if (!d || d.v !== 2 || typeof d.day !== "string" || !Array.isArray(d.entries) || d.entries.length === 0) return null;
    for (const e of d.entries) {
      if (!fortuneTier(e.tier)) return null;
      const c = e.chart;
      if (!c || typeof c.title !== "string" || (c.kind !== "ST" && c.kind !== "DX") || typeof c.diff !== "string" || typeof c.constant !== "number") return null;
    }
    return d;
  } catch {
    return null;
  }
}

export function fortuneEntry(f: DailyFortune, tier: string): FortuneEntry | null {
  return f.entries.find((e) => e.tier === tier) ?? null;
}

// ── 운세(등수·한마디·럭키 아이템·조심할 것) ──────────────────────────────
/**
 * 등수별 한마디 묶음(1위가 가장 좋은 말). 2026-12-08 사용자가 종합운 별점 대신 등수를 매기자고 했다(오하아사처럼).
 * 구간 수(FORTUNE_TIERS)와 묶음 수가 같아야 한다 — 구간을 늘리거나 줄이면 묶음(fortuneTextDefaults.ts)도 맞출 것.
 */
const RANK_KINDS: readonly FortuneTextKind[] = ["rank1", "rank2", "rank3", "rank4", "rank5", "rank6"];

/** 그날 구간 등수(1위부터). 날짜 시드라 같은 날이면 모두에게 같다. */
export function fortuneRanking(day: string): FortuneTierId[] {
  return shuffled(FORTUNE_TIERS.map((t) => t.id), seededRandom(hashString(`rank|${day}`)));
}

/** 그날 그 구간의 등수(1~구간 수). */
export function fortuneRank(day: string, tier: FortuneTierId): number {
  return fortuneRanking(day).indexOf(tier) + 1;
}

export interface FortuneLuck {
  /** 그날 등수(1위가 가장 좋다) */
  rank: number;
  /** 한마디(등수에 맞는 말) */
  line: string;
  /** 행운의 버튼 1~8 */
  button: number;
  /** 행운의 색 이름 */
  color: string;
  /** 럭키 아이템·조심할 것을 말하는 문장 틀({button}·{color}·{caution} 자리 표시가 있다). 2026-12-08 사용자가 문장으로 보여 달라고 함 */
  buttonLine: string;
  colorLine: string;
  cautionLine: string;
}

/**
 * 그날 그 구간의 운세. 같은 날·같은 구간·같은 문장 목록이면 늘 같다(곡 배정과 따로, 후보 곡이 바뀌어도 그대로).
 * 문장은 관리 페이지 "운세 문장" 탭에서 고친 목록(src/fortuneTexts.ts) — 목록 길이 안에서 고르므로 문장 수가 바뀌면 고른 것도 바뀐다.
 * 조심할 것의 내용은 행운의 곡 특징이라(chartCaution) 여기서는 문장 틀만 고른다.
 */
export function fortuneLuck(day: string, tier: FortuneTierId, pools: FortuneTextPools = DEFAULT_FORTUNE_TEXTS): FortuneLuck {
  const rank = fortuneRank(day, tier);
  const rand = seededRandom(hashString(`luck|${day}|${tier}`));
  // 목록이 비어 있으면(그럴 일은 없지만) 기본 문장에서 고른다.
  const pick = (kind: FortuneTextKind): string => {
    const list = pools[kind]?.length ? pools[kind] : DEFAULT_FORTUNE_TEXTS[kind];
    return list[Math.floor(rand() * list.length)];
  };
  const line = pick(RANK_KINDS[Math.min(rank, RANK_KINDS.length) - 1]);
  const button = 1 + Math.floor(rand() * 8);
  return {
    rank, line, button,
    color: pick("colorName"),
    buttonLine: pick("button"),
    colorLine: pick("color"),
    cautionLine: pick("caution"),
  };
}

/** 문장 틀의 {이름} 을 채운다(모르는 이름은 그대로 둔다). */
export function fillText(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole));
}

// ── 구간별 목록 ───────────────────────────────────────────────────────────
/** 넓은 글자(한글·가나·한자·전각)는 2, 나머지는 1. 모바일 한 줄에 들어가는지 어림하는 데만 쓴다. */
function charUnits(ch: string): number {
  const c = ch.codePointAt(0) ?? 0;
  const wide =
    (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
    (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) ||
    (c >= 0x20000 && c <= 0x3fffd);
  return wide ? 2 : 1;
}

/**
 * 구간별 목록의 곡명이 모바일에서 줄바꿈되지 않게 줄인다(넓은 글자 2칸, 나머지 1칸으로 maxUnits 를 넘으면 "…").
 * 기본값은 "16500 14.4 " 와 " [DX]" 를 뺀 자리에 들어가게 잡았다(실측 아님 — 넘치면 줄인다).
 */
export function clipTitle(title: string, maxUnits = 24): string {
  const chars = [...title];
  let units = 0;
  for (let i = 0; i < chars.length; i++) {
    units += charUnits(chars[i]);
    if (units > maxUnits) {
      // "…"(1칸) 자리를 남긴다
      let cut = i, used = units - charUnits(chars[i]);
      while (cut > 0 && used + 1 > maxUnits) { cut--; used -= charUnits(chars[cut]); }
      return chars.slice(0, cut).join("").trimEnd() + "…";
    }
  }
  return title;
}

// ── 행운의 곡 달성 ────────────────────────────────────────────────────────
export interface FortuneClearInput {
  /** scraper.ts chartKey */
  chartKey: string;
  achievementBefore: number;
  achievementVal: number;
  fc: string;
}

/**
 * 그날 운세에서 이 사람이 해낸 것. 레이팅이 ratingLow→ratingHigh 로 오르는 동안 지난 구간의 곡에 성과가 있으면 그 구간과 성과.
 * 같은 곡 성과가 여럿이면 가장 높은 기록. 없으면 null.
 */
export function matchFortuneClear(f: DailyFortune, events: readonly FortuneClearInput[], ratingLow: number, ratingHigh: number): { entry: FortuneEntry; before: number; after: number; fc: string } | null {
  for (const t of tiersBetween(ratingLow, ratingHigh)) {
    const entry = fortuneEntry(f, t.id);
    if (!entry) continue;
    const key = fortuneChartKey(entry.chart);
    const hits = events.filter((e) => e.chartKey === key);
    if (!hits.length) continue;
    const best = hits.reduce((a, b) => (b.achievementVal > a.achievementVal ? b : a));
    return {
      entry,
      before: Math.min(...hits.map((h) => h.achievementBefore)),
      after: best.achievementVal,
      fc: hits.map((h) => h.fc).find(Boolean) ?? "",
    };
  }
  return null;
}

/** 달성한 날들(아무 순서)로 누적 횟수와 연속 일수. 오늘을 아직 못 했으면 어제까지 이어진 날을 센다. */
export function clearStreak(days: readonly string[], today: string): { total: number; streak: number } {
  const set = new Set(days);
  let cur = set.has(today) ? today : shiftDay(today, -1);
  let streak = 0;
  while (set.has(cur)) {
    streak++;
    cur = shiftDay(cur, -1);
  }
  return { total: set.size, streak };
}

// ── 행운의 곡 특징 ─────────────────────────────────────────────────────────
/** 보면에서 뽑은 특징 재료. 채보 본문이 있을 때만 있다. */
export interface FortuneChartFacts {
  bpmMin: number;
  bpmMax: number;
  durationMs: number;
  stats: ChartStats;
}

export function chartFacts(chart: Chart): FortuneChartFacts {
  const bpms = chart.bpmEvents.map((b) => b.bpm).filter((b) => b > 0);
  const bpmMin = bpms.length ? Math.min(...bpms) : chart.bpm;
  const bpmMax = bpms.length ? Math.max(...bpms) : chart.bpm;
  return { bpmMin, bpmMax, durationMs: chart.durationMs, stats: chart.stats };
}

function fmtBpm(b: number): string {
  return String(Math.round(b * 10) / 10);
}

function lengthText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60), s = total % 60;
  return m > 0 ? msg("fortune.auto.lengthMinSec", { min: m, sec: s }) : msg("fortune.auto.lengthSec", { sec: s });
}

type Feature = "dense" | "long" | "slide" | "touch" | "break" | "hold" | "bpmChange" | "fast";
const FEATURE_KEYS: Record<Feature, MessageKey> = {
  dense: "fortune.trait.dense",
  long: "fortune.trait.long",
  slide: "fortune.trait.slide",
  touch: "fortune.trait.touch",
  break: "fortune.trait.break",
  hold: "fortune.trait.hold",
  bpmChange: "fortune.trait.bpmChange",
  fast: "fortune.trait.fast",
};

/** 특징 한 줄에 넣을 mai-notes 태그: 보여 줄 이름(한국어)과 일본어 이름·묶음(おすすめ·傾向·タップ…). */
export interface FortuneTag {
  name: string;
  jp: string;
  group: string;
}

/**
 * 주격 조사: 받침이 있으면 "이", 없으면 "가". 끝 글자가 한글이 아니면 "이(가)".
 * 끝의 괄호 덧말은 건너뛴다("같은 시작점 연속(8분 미만)" → "연속" 기준 "이").
 */
export function subjectParticle(word: string): string {
  const base = word.trim().replace(/\s*[(（][^()（）]*[)）]$/, "");
  const code = base.slice(-1).charCodeAt(0);
  if (!(code >= 0xac00 && code <= 0xd7a3)) return "이(가)";
  return (code - 0xac00) % 28 ? "이" : "가";
}

/**
 * 행운의 곡 특징(짧은 말들, 숫자 줄 앞에 " / " 로 잇는다). 권하는 말은 넣지 않는다(과제곡처럼 보이지 않게, 2026-12-08).
 * - mai-notes 태그가 있으면: 추천 태그 하나("위험한 보면") + 특징 태그 셋까지("연타, 트릴이 특징인 보면").
 * - 태그가 없으면 노트 수로 본 특징 하나(문턱을 가장 많이 넘은 것, 13~15 보면 기준 — 보통 초당 6~9개, 슬라이드 5~15%, BREAK 1~5%).
 * - 채보도 태그도 없거나 두드러진 특징이 없으면 빈 배열.
 */
export function chartTrait(facts: FortuneChartFacts | null, tags: readonly FortuneTag[] = []): string[] {
  const recommend = tags.find((t) => t.group === TAG_GROUP_RECOMMEND);
  const traits = tags.filter((t) => t.group !== TAG_GROUP_RECOMMEND).slice(0, 3);
  const out: string[] = [];
  if (recommend) out.push(recommend.name);
  if (traits.length) {
    const names = traits.map((t) => t.name);
    out.push(msg("fortune.trait.tags", { tags: names.join(", "), ga: subjectParticle(names[names.length - 1]) }));
  }
  if (!out.length && facts) {
    const top = numericFeatures(facts)[0];
    if (top) out.push(msg(FEATURE_KEYS[top.id], top.vars));
  }
  return out;
}

const CAUTION_KEYS: Record<Feature, MessageKey> = {
  dense: "fortune.caution.dense",
  long: "fortune.caution.long",
  slide: "fortune.caution.slide",
  touch: "fortune.caution.touch",
  break: "fortune.caution.break",
  hold: "fortune.caution.hold",
  bpmChange: "fortune.caution.bpmChange",
  fast: "fortune.caution.fast",
};

/**
 * 조심할 것: 행운의 곡의 특징 하나(2026-12-08 사용자 요청). 패턴 태그(연타·트릴 등) → 경향 태그(국소난·변속 등) → 노트 수로 본
 * 가장 두드러진 특징 순. 추천 태그(위험한 보면 등)는 특징이 아니라 쓰지 않는다. 알 수 있는 특징이 없으면 null(조심할 것 줄을 뺀다).
 * fromTag 는 mai-notes 태그를 썼는지(출처를 적어야 한다).
 */
export function chartCaution(facts: FortuneChartFacts | null, tags: readonly FortuneTag[] = []): { text: string; fromTag: boolean } | null {
  const tag =
    tags.find((t) => t.group !== TAG_GROUP_RECOMMEND && t.group !== TAG_GROUP_TREND) ??
    tags.find((t) => t.group === TAG_GROUP_TREND);
  if (tag) return { text: tag.name, fromTag: true };
  const top = facts ? numericFeatures(facts)[0] : undefined;
  return top ? { text: msg(CAUTION_KEYS[top.id]), fromTag: false } : null;
}

/** 노트 수로 본 특징들(문턱을 넘은 것만, 많이 넘은 순). */
function numericFeatures(facts: FortuneChartFacts): { id: Feature; strength: number; vars: Record<string, string | number> }[] {
  const s = facts.stats;
  const total = Math.max(1, s.total);
  const sec = facts.durationMs / 1000;
  const nps = sec > 0 ? s.total / sec : 0;
  const pct = (n: number) => Math.round((n / total) * 100);
  const touches = s.touch + s.touchHold;
  const features: { id: Feature; strength: number; vars: Record<string, string | number> }[] = [
    { id: "dense", strength: nps / 8.5, vars: { nps: nps.toFixed(1) } },
    { id: "long", strength: sec / 180, vars: { length: lengthText(facts.durationMs) } },
    { id: "slide", strength: s.slide / total / 0.15, vars: { count: s.slide, pct: pct(s.slide) } },
    { id: "touch", strength: touches / total / 0.05, vars: { count: touches } },
    { id: "break", strength: s.break / total / 0.05, vars: { count: s.break } },
    { id: "hold", strength: s.hold / total / 0.12, vars: { count: s.hold } },
    { id: "bpmChange", strength: facts.bpmMin > 0 ? facts.bpmMax / facts.bpmMin / 1.2 : 0, vars: { min: fmtBpm(facts.bpmMin), max: fmtBpm(facts.bpmMax) } },
    { id: "fast", strength: facts.bpmMax / 220, vars: { bpm: fmtBpm(facts.bpmMax) } },
  ];
  return features.filter((f) => f.strength >= 1).sort((a, b) => b.strength - a.strength);
}
