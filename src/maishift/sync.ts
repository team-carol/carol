/**
 * maishift 전체 기록을 새로 받았을 때(업로드 시각이 바뀌었거나 처음 받았을 때) 캐롤봇 쪽 파생 데이터를 갱신한다.
 * - 성과: chart_clears(직전 기록)와 비교해 오른 보면만 이벤트로 남긴다. 비교 기준이 없으면(첫 비교) 기준만 채운다.
 *   플레이 시각은 캐롤봇 북마클릿이 모은 최근 플레이 기록에서 그 기록을 만든 판을 찾아 붙인다(playOfDiff, 없으면 업로드 시각).
 *   레이팅 상승분(+N)은 전체 기록으로 계산한다(src/ratingGain.ts) — 플레이 시각 순서대로 나눈다.
 * - 목표 진행률.
 * chart_clears 비교는 DB 기준이라 같은 기록을 다시 받아도 이벤트가 두 번 생기지 않는다.
 */
import { chartKey, type PlayRecord } from "../scraper";
import { ratingGains } from "../ratingGain";
import { saveRepeatApEvents } from "../apRepeat";
import { isNewSong } from "../constants";
import {
  getMaishiftUsers, getStoredProfile, hasChartClears, copyChartClears, upsertChartClears, saveAchievementPlayEventLogBatch,
  listGoals, updateGoalProgress, maishiftProfileKey, achievementProfileKeys, noteMaishiftUpload, type MaishiftLink,
} from "../storage";
import { hasValidRecordDate, recordPlayedAt, koreaPlayDayKey } from "../achievements";
import { evaluateGoal, GOAL_KINDS, type GoalKind } from "../goals";
import { noteFortuneClears, clearEventsOf } from "../fortuneClears";
import { fcRank, syncRank } from "../marks";
import type { ChartClearDiff } from "../storage/types";

export interface MaishiftUpdate {
  link: MaishiftLink;
  /** 플레이한 모든 보면 */
  records: PlayRecord[];
  /** 레이팅 대상(신곡 15 → 구곡 35) */
  top: PlayRecord[];
  rating: number;
  /** maishift 업로드 시각 */
  uploadedAt: number;
  /** 그때의 누적 플레이 횟수(프로필에 없으면 null) */
  playTotal: number | null;
}

/** 플레이를 찾지 못해 maishift 업로드 시각으로 남기는 성과의 ID. "clear:" 로 시작하면 /성과 가 업로드 시각으로 적는다. */
export function uploadEventId(chartKey: string, achievementVal: number, uploadedAt: number): string {
  return `clear:${chartKey}:${achievementVal.toFixed(4)}:${uploadedAt}`;
}

/** 캐롤봇 북마클릿이 저장한 최근 플레이 기록(플레이 시각·상세 포함). recent_json = { recent, history }. */
function playHistoryOf(recentJson: string | undefined): PlayRecord[] {
  try {
    const x = JSON.parse(recentJson || "[]");
    return Array.isArray(x?.history) ? x.history : [];
  } catch {
    return [];
  }
}

const EPS = 0.00005;

/**
 * 이 기록 변화를 만든 판을 캐롤봇 최근 플레이 기록(그 보면의 판들)에서 찾는다. 없으면 undefined — 성과는 maishift 업로드 시각으로 남는다.
 * 최근 플레이 기록은 추가 북마클릿을 마지막으로 실행했을 때의 50판이다. 그 뒤 maishift 만 갱신했으면 예전 판들뿐이라,
 * 그 변화를 실제로 만들 수 있는 판만 고른다:
 * - 달성률이 올랐으면 달성률이 새 기록과 같은 판.
 * - 달성률은 그대로고 FC/AP·싱크 마크만 생겼으면 그 마크가 붙은 판(maishift 는 달성률과 마크를 따로 가장 좋은 값으로 둔다).
 * 같은 보면의 다른 판으로 대신하지 않는다. 2.9.2 까지는 못 찾으면 그 보면에서 달성률이 가장 높은 판을 골랐는데, 예전 판이면
 * 성과가 그 판의 날짜로 남고, 그 판으로 이미 남긴 성과가 있으면 플레이 ID 가 겹쳐 새 성과가 통째로 빠졌다.
 * /성과 도 그날의 성과에 플레이 시각을 붙일 때 이 함수를 쓴다(src/dailyAchievements.ts).
 */
export function playOfDiff(d: ChartClearDiff, candidates: readonly PlayRecord[]): PlayRecord | undefined {
  const scoreRose = d.achievementVal > d.achievementBefore + EPS;
  const made = (r: PlayRecord): boolean => scoreRose
    ? Math.abs(r.achievementVal - d.achievementVal) < EPS
    : (d.fcImproved && fcRank(r.fc) === fcRank(d.fc)) || (d.syncImproved && syncRank(r.sync) === syncRank(d.sync));
  // 같은 결과를 여러 번 냈으면 처음 낸 판.
  return candidates
    .filter((r) => hasValidRecordDate(r.date) && made(r))
    .reduce<PlayRecord | undefined>((first, r) => (!first || recordPlayedAt(r.date) < recordPlayedAt(first.date) ? r : first), undefined);
}

async function applyForUser(u: MaishiftUpdate, discordUserId: string, profileKey: string): Promise<void> {
  const now = Date.now();
  let had = await hasChartClears(profileKey);
  // 추가 북마클릿을 처음 실행하면 프로필 키가 maishift 키에서 친구 코드 키로 바뀐다. 그동안 쌓은 비교 기준을 옮겨
  // 이번 업로드의 성과를 놓치지 않게 한다.
  const msKey = maishiftProfileKey(u.link);
  if (!had && profileKey !== msKey && await hasChartClears(msKey)) {
    await copyChartClears(msKey, profileKey);
    had = true;
  }
  const diffs = await upsertChartClears(profileKey, u.records.map((r) => ({ chartKey: chartKey(r), achievementVal: r.achievementVal, fc: r.fc, sync: r.sync })));
  if (had && diffs.length) {
    const stored = profileKey.startsWith("ms:") ? null : await getStoredProfile(profileKey);
    const historyByChart = new Map<string, PlayRecord[]>();
    for (const r of playHistoryOf(stored?.recentJson)) {
      const k = chartKey(r);
      const list = historyByChart.get(k);
      if (list) list.push(r); else historyByChart.set(k, [r]);
    }
    const byChart = new Map(u.records.map((r) => [chartKey(r), r]));
    const matched = diffs.map((d, idx) => {
      const match = playOfDiff(d, historyByChart.get(d.chartKey) ?? []);
      // 최근 플레이에서 못 찾으면 maishift 업로드 시각을 플레이 시각으로 쓴다.
      const playedAt = match ? recordPlayedAt(match.date) : u.uploadedAt;
      return { d, idx, match, playedAt };
    });
    const server = u.link.server;
    const gains = ratingGains(
      u.records,
      [...matched].sort((a, b) => a.playedAt - b.playedAt || a.idx - b.idx).map(({ d }) => ({ chartKey: d.chartKey, achievementBefore: d.achievementBefore, fcBefore: d.fcBefore })),
      server,
      (r) => isNewSong(r.title, server, undefined, r.musicKind),
    );
    const events = matched.map(({ d, idx, match, playedAt }) => {
      const source = byChart.get(d.chartKey)!;
      return {
        profileKey,
        sourcePlayId: match?.detailIdx || uploadEventId(d.chartKey, d.achievementVal, u.uploadedAt),
        chartKey: d.chartKey, playedAt, sourceSequence: idx, capturedAt: now,
        recordJson: JSON.stringify(match ?? source), achievementVal: d.achievementVal, achievementBefore: d.achievementBefore,
        // 이번에 새로 얻은 마크만 기록한다. 달성률만 오른 날엔 예전 FC/FS 를 붙이지 않음.
        fc: d.fcImproved ? d.fc : "", sync: d.syncImproved ? d.sync : "", ratingUp: gains.get(d.chartKey),
        title: source.title, diff: source.diff, level: source.level, musicKind: source.musicKind,
        achievementText: match?.achievement ?? `${d.achievementVal.toFixed(4)}%`,
        sourceKind: "maishift",
      };
    });
    await saveAchievementPlayEventLogBatch(events, now);
    console.log(`[maishift] 성과 ${events.length}건 key=${profileKey}`);
    // /운세: 이 업로드로 레이팅이 지난 구간(오른 만큼 되돌린 값 → 지금 값)의 행운의 곡에서 낸 성과면 남긴다.
    const gained = [...gains.values()].reduce((s, g) => s + Math.max(0, g || 0), 0);
    await noteFortuneClears(discordUserId, clearEventsOf(events), u.rating - gained, u.rating)
      .catch((e) => console.error("[운세] 행운의 곡 달성 기록 실패:", e));
  }
  // 다시 한 AP: 이번 반영으로 막 AP 가 된 보면을 그 뒤 더 낮게 다시 AP 한 판처럼, 기록 비교로는 생기지 않는 성과
  // (src/apRepeat.ts). 판마다의 결과는 캐롤봇 최근 플레이 기록에만 있다. 첫 비교(기준만 채움)에서는 하지 않는다.
  if (had && !profileKey.startsWith("ms:")) {
    const stored = await getStoredProfile(profileKey);
    const best = new Map(u.records.map((r) => [chartKey(r), { achievementVal: r.achievementVal, fc: r.fc }]));
    const added = await saveRepeatApEvents(profileKey, playHistoryOf(stored?.recentJson), await achievementProfileKeys(discordUserId), best);
    if (added.length) {
      console.log(`[maishift] 재AP 성과 ${added.length}건 key=${profileKey}`);
      await noteFortuneClears(discordUserId, clearEventsOf(added), u.rating, u.rating)
        .catch((e) => console.error("[운세] 행운의 곡 달성 기록 실패:", e));
    }
  }

  const goals = await listGoals(discordUserId);
  for (const goal of goals) {
    try {
      const spec = JSON.parse(goal.specJson);
      if (!GOAL_KINDS.includes(spec?.kind as GoalKind)) continue;
      const evaluation = evaluateGoal(spec, { profile: { rating: u.rating, clearJson: "[]", server: u.link.server }, clearRecords: u.records });
      await updateGoalProgress(
        goal.id,
        evaluation.progress,
        JSON.stringify({ valueText: evaluation.valueText, targetText: evaluation.targetText, detail: evaluation.detail, at: now }),
        evaluation.done ? now : 0,
      );
    } catch (e) {
      console.warn(`[maishift] 목표 평가 실패 goalId=${goal.id}:`, (e as Error).message);
    }
  }
}

/** 이 maishift 아이디를 연동한 모든 사용자에게 반영한다. 실패해도 프로필 조회에는 영향이 없게 호출부에서 잡는다. */
export async function applyMaishiftUpdate(u: MaishiftUpdate): Promise<void> {
  // 업로드마다의 레이팅·누적 플레이 횟수(/성과 카드의 "사용한 코인"·그날 레이팅 변화용). maishift 업로드 목록에는 플레이 횟수가 없다.
  await noteMaishiftUpload(maishiftProfileKey(u.link), u.uploadedAt, u.rating, u.playTotal)
    .catch((e) => console.error(`[maishift] ${u.link.handle} 업로드 기록 실패:`, e));
  for (const user of await getMaishiftUsers(u.link.handle, u.link.server)) {
    try {
      await applyForUser(u, user.discordUserId, user.profileKey || maishiftProfileKey(u.link));
    } catch (e) {
      console.error(`[maishift] 기록 반영 실패 user=${user.discordUserId.slice(-6)}:`, e);
    }
  }
}
