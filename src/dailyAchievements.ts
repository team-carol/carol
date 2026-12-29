/**
 * 그날의 성과 = 그날이 시작하기 전 마지막 maishift 업로드와 그날의 마지막 업로드를 견준 것(2026-12-29 사용자 제안).
 *
 * 2.9.3 까지는 캐롤봇이 업로드를 볼 때마다 DB 의 직전 기록(chart_clears)과 견줘 성과를 쌓아 두고(src/maishift/sync.ts)
 * /성과 가 그것을 읽었다. 그래서 봇이 며칠 동안 그 사용자의 업로드를 보지 못하면(꺼져 있었거나 명령을 쓰지 않았거나)
 * 그 사이에 오른 기록이 다음에 본 업로드 하루로 몰렸다. 여기서는 maishift 이전 기록 두 개만 보므로 봇이 언제 봤는지와
 * 상관없이 그날 오른 것만 나온다.
 * - maishift 에서 이전 기록을 공개한 사용자만 된다. 비공개면 /성과 가 공개해 달라고 안내한다(다른 방식으로 대신하지 않는다 — 사용자 결정).
 * - 그날 업로드가 없으면 성과가 없다. 업로드하지 않은 날에 친 것은 다음에 올린 날의 성과가 된다.
 * - 다시 한 AP(기록을 갱신하지 않은 AP)는 기록이 바뀌지 않아 나오지 않는다(사용자: 안 보여 줘도 된다).
 * - 그날 안에서 언제 쳤는지는 모른다. 캐롤봇 추가 북마클릿의 최근 플레이에 그 기록을 낸 판이 있으면 그 시각을, 없으면
 *   업로드 시각을 적는다.
 * maishift 요청: 오늘은 전날 것 하나(10단위 — 오늘 기록은 프로필을 볼 때 받아 둔 것을 쓴다), 지난 날짜는 둘(20단위).
 * 지난 업로드는 바뀌지 않아 받은 것은 메모리에 남는다(src/maishift getMaishiftSnapshot 의 LRU).
 */
import { chartKey, type PlayRecord } from "./scraper";
import { fcRank, syncRank } from "./marks";
import { ratingGains } from "./ratingGain";
import { isNewSong } from "./constants";
import { isShownAchievement, shownMarks, hasValidRecordDate, recordPlayedAt } from "./achievements";
import { playOfDiff } from "./maishift/sync";
import { getMaishiftUploads, getMaishiftSnapshot } from "./maishift";
import type { MaishiftLink } from "./storage";
import type { CachedProfile, ChartClearDiff, MaimaiServer } from "./storage/types";

const EPS = 0.00005;

export interface DayChange { record: PlayRecord; diff: ChartClearDiff }

/**
 * 두 업로드 사이에 바뀐 보면. sync.ts 의 기록 비교와 같은 기준이다: 달성률이 올랐거나, FC/AP 가 올랐거나,
 * 싱크가 FS 이상으로 올랐을 때(순수 SYNC 는 같이 치기만 해도 붙는다). older 에 없는 보면은 처음 친 것(전 달성률 0).
 */
export function dayChanges(older: readonly PlayRecord[], newer: readonly PlayRecord[]): DayChange[] {
  const before = new Map(older.map((r) => [chartKey(r), r]));
  const out: DayChange[] = [];
  for (const record of newer) {
    if (!(record.achievementVal > 0)) continue;
    const key = chartKey(record);
    const old = before.get(key);
    const achievementBefore = old?.achievementVal ?? 0;
    const fcImproved = fcRank(record.fc) > fcRank(old?.fc);
    const syncImproved = syncRank(record.sync) >= 2 && syncRank(record.sync) > syncRank(old?.sync);
    if (record.achievementVal - achievementBefore < EPS && !fcImproved && !syncImproved) continue;
    out.push({ record, diff: { chartKey: key, achievementVal: record.achievementVal, fc: record.fc, sync: record.sync, achievementBefore, fcBefore: old?.fc ?? "", fcImproved, syncImproved } });
  }
  return out;
}

/** /성과 한 줄. fc·sync 는 그날 새로 얻은 것 가운데 /성과 에 적는 마크(AP·AP+·FDX·FDX+)만. */
export interface DayAchievement {
  record: PlayRecord;
  achievementBefore: number;
  achievementAfter: number;
  fc: string;
  sync: string;
  /** 레이팅 상승분(src/ratingGain.ts). 그날 오른 보면 전체를 놓고 나눈 값이라 합이 그날 레이팅 변화와 같다. */
  ratingGain: number;
  /** 최근 플레이에서 찾은 그 판의 시각. 못 찾았으면 없다(업로드 시각으로 적는다). */
  playedAt?: number;
}

/**
 * 두 업로드의 기록으로 그날의 성과를 만든다. minimum: 사용자가 정한 최소 달성률(마크 없이 달성률만 오른 성과에 적용).
 * plays: 캐롤봇 추가 북마클릿의 최근 플레이(그날 안에 친 판만 시각을 붙이는 데 쓴다).
 */
export function dailyAchievements(
  older: readonly PlayRecord[],
  newer: readonly PlayRecord[],
  opts: { server: MaimaiServer; minimum: number; isNew: (r: PlayRecord) => boolean; plays?: readonly PlayRecord[]; from?: number; to?: number },
): DayAchievement[] {
  const changes = dayChanges(older, newer);
  // 상승분은 거르기 전의 모든 변화로 나눈다(거른 뒤에 나누면 보이지 않는 보면의 몫이 다른 보면에 붙는다).
  const gains = ratingGains(newer, changes.map((c) => c.diff), opts.server, opts.isNew);
  const playsByChart = new Map<string, PlayRecord[]>();
  for (const p of opts.plays ?? []) {
    if (!hasValidRecordDate(p.date)) continue;
    const at = recordPlayedAt(p.date);
    if ((opts.from !== undefined && at < opts.from) || (opts.to !== undefined && at >= opts.to)) continue;
    const key = chartKey(p);
    const list = playsByChart.get(key);
    if (list) list.push(p); else playsByChart.set(key, [p]);
  }
  const out: DayAchievement[] = [];
  for (const { record, diff } of changes) {
    const marks = shownMarks(diff.fcImproved ? diff.fc : "", diff.syncImproved ? diff.sync : "");
    const row = { achievementVal: diff.achievementVal, achievementBefore: diff.achievementBefore, ...marks };
    if (!isShownAchievement(row, opts.minimum)) continue;
    const play = playOfDiff(diff, playsByChart.get(diff.chartKey) ?? []);
    out.push({
      record, achievementBefore: diff.achievementBefore, achievementAfter: diff.achievementVal, ...marks,
      ratingGain: Math.max(0, gains.get(diff.chartKey) ?? 0),
      playedAt: play ? recordPlayedAt(play.date) : undefined,
    });
  }
  return out;
}

export type DayAchievementsResult =
  /** uploadedAt: 그날 마지막 업로드 시각. ratingBefore/After: 견준 두 업로드의 레이팅. */
  | { kind: "ok"; achievements: DayAchievement[]; uploadedAt: number; ratingBefore: number; ratingAfter: number }
  /** maishift 에서 이전 기록을 공개하지 않음 */
  | { kind: "private" }
  /** 그날 업로드가 없거나(noUpload), 견줄 그 전 업로드가 없다(첫 업로드) */
  | { kind: "none"; noUpload: boolean };

/** 최근 플레이 기록(recent_json = { recent, history })의 판들. */
function playsOf(recentJson: string | undefined): PlayRecord[] {
  try {
    const x = JSON.parse(recentJson || "[]");
    return Array.isArray(x?.history) ? x.history : [];
  } catch {
    return [];
  }
}

/**
 * [from, to) 하루의 성과를 maishift 이전 기록으로 구한다. cached: 그 사용자의 프로필(지금 기록·최근 플레이).
 * maishift 요청이 실패하면(한도 등) 그대로 던진다 — 호출부가 안내한다.
 */
export async function loadDayAchievements(link: MaishiftLink, cached: CachedProfile, from: number, to: number, minimum: number): Promise<DayAchievementsResult> {
  const uploads = await getMaishiftUploads(link);
  if (!uploads) return { kind: "private" };
  // 최근 순 목록에서: 그날의 마지막 업로드와, 그날이 시작하기 전 마지막 업로드.
  const newer = uploads.find((u) => u.at < to);
  if (!newer || newer.at < from) return { kind: "none", noUpload: true };
  const older = uploads.find((u) => u.at < from);
  if (!older) return { kind: "none", noUpload: false };

  const base = await getMaishiftSnapshot(link, from);
  if (base.kind === "private") return { kind: "private" };
  if (base.kind !== "ok" || base.snapshot.uploadedAt !== older.at) return { kind: "none", noUpload: false };
  // 그날 마지막 업로드가 지금 기록이면(가장 최근 업로드이고 프로필이 그 업로드까지 받았으면) 받아 둔 것을 쓴다.
  let newerRecords: PlayRecord[] | null = null;
  if (newer === uploads[0] && cached.lastSyncedAt === newer.at) {
    try { newerRecords = JSON.parse(cached.clearJson || "[]"); } catch { newerRecords = null; }
  }
  if (!newerRecords?.length) {
    const last = await getMaishiftSnapshot(link, to);
    if (last.kind === "private") return { kind: "private" };
    if (last.kind !== "ok" || last.snapshot.uploadedAt !== newer.at) return { kind: "none", noUpload: true };
    newerRecords = last.snapshot.sTop;
  }
  const server = link.server;
  const achievements = dailyAchievements(base.snapshot.sTop, newerRecords, {
    server, minimum, isNew: (r) => isNewSong(r.title, server, undefined, r.musicKind),
    plays: playsOf(cached.recentJson), from, to,
  });
  return { kind: "ok", achievements, uploadedAt: newer.at, ratingBefore: older.rating, ratingAfter: newer.rating };
}
