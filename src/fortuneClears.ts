/**
 * /운세 행운의 곡 달성 기록(fortune_clears). 성과가 생기는 곳에서 부른다:
 * maishift 기록 반영(maishift/sync.ts — 기록 갱신·재AP)과 캐롤봇 추가 북마클릿 동기화의 재AP(web/index.ts).
 *
 * 성과의 플레이 날짜(/성과 와 같은 하루 기준) 운세에서, 그 업로드로 레이팅이 지난 구간(ratingLow→ratingHigh)의 곡에 성과가 있으면
 * 그날 하나를 남긴다. 지난 날은 그날 정해 둔 배정만 본다(없으면 그날 아무도 /운세 를 열지 않은 것). 오늘은 없으면 정한다.
 */
import { saveFortuneClear } from "./storage";
import { fortuneOfDay } from "./fortuneDaily";
import { fortuneDay, matchFortuneClear, type FortuneClearInput } from "./fortune";

export interface FortuneClearEvent extends FortuneClearInput {
  playedAt: number;
}

export async function noteFortuneClears(discordUserId: string, events: readonly FortuneClearEvent[], ratingLow: number, ratingHigh: number): Promise<number> {
  if (!events.length || !(ratingHigh >= 0)) return 0;
  const today = fortuneDay();
  const byDay = new Map<string, FortuneClearEvent[]>();
  for (const e of events) {
    const day = fortuneDay(new Date(e.playedAt));
    const list = byDay.get(day);
    if (list) list.push(e); else byDay.set(day, [e]);
  }
  let saved = 0;
  for (const [day, list] of byDay) {
    const f = await fortuneOfDay(day, day === today);
    if (!f) continue;
    const hit = matchFortuneClear(f, list, ratingLow, ratingHigh);
    if (!hit) continue;
    const c = hit.entry.chart;
    await saveFortuneClear({
      discordUserId, day, tier: hit.entry.tier, title: c.title, kind: c.kind, diff: c.diff,
      before: hit.before, after: hit.after, fc: hit.fc, achievedAt: Math.max(...list.map((e) => e.playedAt)),
    });
    saved++;
  }
  return saved;
}

/** 성과 기록 입력(AchievementPlayEventLogInput 모양)에서 필요한 것만. */
export function clearEventsOf(events: readonly { chartKey: string; playedAt: number; achievementVal: number; achievementBefore: number; fc: string }[]): FortuneClearEvent[] {
  return events.map((e) => ({ chartKey: e.chartKey, playedAt: e.playedAt, achievementVal: e.achievementVal, achievementBefore: e.achievementBefore, fc: e.fc }));
}
