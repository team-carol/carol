/**
 * 2.9.2 까지의 성과 매칭으로 어긋나게 남은 성과를 바로잡는다(버그 설명: src/maishift/sync.ts playOfDiff).
 * 추가 북마클릿을 실행한 적이 있는 사용자(친구 코드 키)가 그 뒤 maishift 만 갱신했을 때 생겼다.
 * - 다른 판의 날짜로 남은 성과(isMisdated): 성과에 붙은 판(record_json)이 그 기록 변화를 만들 수 없는 판이다.
 *   그 성과를 반영한 maishift 업로드 시각으로 옮긴다.
 * - 통째로 빠진 성과(unexplainedRises): 비교 기준(chart_clears)의 달성률이 그 보면의 maishift 성과 중 가장 높은 달성률보다
 *   높다(기록이 오를 때마다 성과가 남으므로 둘은 같아야 한다). maishift 이전 기록을 최근 업로드부터 거슬러 올라가며
 *   그 달성률이 생긴 업로드를 찾아 그 시각의 성과로 남긴다.
 * /성과 를 볼 때 그 사용자 것만 본다. DB 로 어긋난 것을 찾았을 때만 maishift 를 부르고(업로드 목록 2단위, 이전 기록 하나에
 * 10단위), 거슬러 올라가는 업로드는 MAX_WALK 개까지다 — 늘리지 말 것(maishift 부하 최소). 한 번 거슬러 올라가 본 보면은
 * 적어 두고 다시 보지 않는다. 마크(FC/AP·싱크)만 생긴 성과가 빠진 것은 DB 로 알 수 없어 다루지 않는다.
 */
import { chartKey, type PlayRecord } from "./scraper";
import { fcRank, syncRank } from "./marks";
import { ratingGains } from "./ratingGain";
import { isNewSong } from "./constants";
import {
  achievementProfileKeys, getAchievementPlayEventLog, getChartClears, moveAchievementEventToUpload,
  saveAchievementPlayEventLogBatch, getKvCache, saveKvCache, type MaishiftLink,
} from "./storage";
import type { AchievementPlayEventLogInput } from "./storage/types";
import { getMaishiftUploads, getMaishiftSnapshot } from "./maishift";
import { estimatedBudget } from "./maishift/api";
import { uploadEventId } from "./maishift/sync";

const EPS = 0.00005;
/** 한 사람에 거슬러 올라가 견주는 업로드 수. 이전 기록을 이보다 하나 더 받는다(하나에 10단위). */
export const MAX_WALK = 6;
/** 남은 한도가 이보다 적으면 이전 기록을 받지 않는다(사용자 요청이 먼저). */
const MIN_BUDGET = 40;
/** 업로드 시각(maishift 서버)과 반영 시각(캐롤봇)의 시계 차이 여유. */
const CLOCK_SLACK_MS = 60_000;
const MAISHIFT_KIND = "maishift";

/** 성과 로그 한 줄에서 여기서 쓰는 값. */
export interface LoggedAchievement {
  eventKey: string;
  profileKey: string;
  sourcePlayId?: string;
  chartKey: string;
  capturedAt: number;
  sourceKind?: string;
  achievementVal: number;
  achievementBefore: number;
  fc: string;
  sync: string;
  recordJson: string;
}

/**
 * 다른 판의 날짜로 남은 성과인지. 최근 플레이 기록의 판으로 남긴 maishift 성과인데, 그 판이 이 기록 변화를 만들 수 없다:
 * 달성률이 오른 성과면 판의 달성률이 새 기록과 다르고, 마크만 생긴 성과면 판에 그 마크가 없다.
 */
export function isMisdated(e: LoggedAchievement): boolean {
  if (e.sourceKind !== MAISHIFT_KIND || !e.sourcePlayId || e.sourcePlayId.startsWith("clear:")) return false;
  let play: Partial<PlayRecord> | null;
  try { play = JSON.parse(e.recordJson); } catch { return false; }
  if (!play || typeof play.achievementVal !== "number") return false;
  if (e.achievementVal > e.achievementBefore + EPS) return Math.abs(play.achievementVal - e.achievementVal) >= EPS;
  if (!e.fc && !e.sync) return false;
  return !((!!e.fc && fcRank(play.fc) === fcRank(e.fc)) || (!!e.sync && syncRank(play.sync) === syncRank(e.sync)));
}

/**
 * 성과 없이 오른 보면 → 그 보면의 maishift 성과 중 가장 높은 달성률. maishift 성과가 하나도 없는 보면은 비교를 시작하기
 * 전의 기록이라 넣지 않는다.
 */
export function unexplainedRises(
  clears: readonly { chartKey: string; achievementVal: number }[],
  events: readonly Pick<LoggedAchievement, "chartKey" | "achievementVal" | "sourceKind">[],
): Map<string, number> {
  const logged = new Map<string, number>();
  for (const e of events) {
    if (e.sourceKind !== MAISHIFT_KIND) continue;
    logged.set(e.chartKey, Math.max(logged.get(e.chartKey) ?? 0, e.achievementVal));
  }
  const out = new Map<string, number>();
  for (const c of clears) {
    const top = logged.get(c.chartKey);
    if (top !== undefined && c.achievementVal > top + EPS) out.set(c.chartKey, top);
  }
  return out;
}

export interface DroppedRise {
  chartKey: string;
  /** 오른 뒤(newer 업로드)의 기록 */
  record: PlayRecord;
  achievementBefore: number;
  fcBefore: string;
  /** 이 업로드에서 새로 생긴 마크만(sync.ts 와 같다) */
  fc: string;
  sync: string;
}

/**
 * 이어진 두 업로드(newer 가 바로 다음 업로드) 사이에 오른 것 중 성과가 없는 것.
 * pending: 찾고 있는 보면 → 성과로 남은 가장 높은 달성률. older 가 그 달성률까지 내려간 보면은 다 찾은 것이라 pending 에서 뺀다.
 */
export function risesBetween(newer: readonly PlayRecord[], older: readonly PlayRecord[], pending: Map<string, number>): DroppedRise[] {
  const olderBy = new Map(older.map((r) => [chartKey(r), r]));
  const seen = new Set<string>();
  const out: DroppedRise[] = [];
  for (const r of newer) {
    const key = chartKey(r);
    const logged = pending.get(key);
    if (logged === undefined) continue;
    seen.add(key);
    const o = olderBy.get(key);
    const before = o?.achievementVal ?? 0;
    if (r.achievementVal > before + EPS && r.achievementVal > logged + EPS) {
      out.push({
        chartKey: key, record: r, achievementBefore: before, fcBefore: o?.fc ?? "",
        fc: fcRank(r.fc) > fcRank(o?.fc) ? r.fc : "",
        sync: syncRank(r.sync) >= 2 && syncRank(r.sync) > syncRank(o?.sync) ? r.sync : "",
      });
    }
    if (before <= logged + EPS) pending.delete(key);
  }
  // 이 업로드에 기록이 없는 보면은 그 전 업로드에도 없다.
  for (const key of [...pending.keys()]) if (!seen.has(key)) pending.delete(key);
  return out;
}

export interface FoundRises { at: number; records: readonly PlayRecord[]; rises: DroppedRise[] }

/**
 * 최근 업로드부터 거슬러 올라가며 빠진 성과를 찾는다. uploads: 최근 순. recordsOf(i): i 번째 업로드의 전체 기록
 * (받지 못하면 null — 거기서 멈춘다). pending 에 남은 것은 maxWalk 안에서 찾지 못한 보면이다.
 */
export async function findDroppedRises(
  uploads: readonly { at: number }[],
  recordsOf: (index: number) => Promise<readonly PlayRecord[] | null>,
  pending: Map<string, number>,
  maxWalk = MAX_WALK,
): Promise<FoundRises[]> {
  const found: FoundRises[] = [];
  if (uploads.length < 2 || !pending.size) return found;
  let newer = await recordsOf(0);
  for (let i = 1; newer && pending.size && i < uploads.length && i <= maxWalk; i++) {
    const older = await recordsOf(i);
    if (!older) break;
    const rises = risesBetween(newer, older, pending);
    if (rises.length) found.push({ at: uploads[i - 1].at, records: newer, rises });
    newer = older;
  }
  return found;
}

// 거슬러 올라가 본 보면(그때의 달성률과 함께)은 적어 두고 다시 보지 않는다. 재시작해도 남게 constants_cache 에 둔다.
const memoKey = (discordUserId: string) => `achrepair:${discordUserId}`;
const memoOf = (key: string, achievementVal: number) => `${key}@${achievementVal.toFixed(4)}`;

async function gaveUp(discordUserId: string): Promise<Set<string>> {
  try {
    const list = JSON.parse((await getKvCache(memoKey(discordUserId)))?.data ?? "[]");
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

async function repair(discordUserId: string, link: MaishiftLink): Promise<{ fixed: number; done: boolean }> {
  const keys = await achievementProfileKeys(discordUserId);
  // 최근 플레이 기록이 있는(추가 북마클릿을 실행한) 사용자만 겪었다.
  const carol = keys.find((k) => !k.startsWith("ms:"));
  if (!carol) return { fixed: 0, done: true };
  const events = (await Promise.all(keys.map((k) => getAchievementPlayEventLog(k)))).flat() as LoggedAchievement[];
  const clears = await getChartClears(carol);
  const current = new Map(clears.map((c) => [c.chartKey, c.achievementVal]));
  const misdated = events.filter(isMisdated);
  const pending = unexplainedRises(clears, events);
  const skip = pending.size ? await gaveUp(discordUserId) : new Set<string>();
  for (const key of [...pending.keys()]) if (skip.has(memoOf(key, current.get(key) ?? 0))) pending.delete(key);
  if (!misdated.length && !pending.size) return { fixed: 0, done: true };

  // 최근 순 업로드 목록. 이전 기록을 공개하지 않았으면 null.
  const uploads = await getMaishiftUploads(link);
  let moved = 0;
  for (const e of misdated) {
    const at = uploads?.find((u) => u.at <= e.capturedAt + CLOCK_SLACK_MS)?.at ?? e.capturedAt;
    if (await moveAchievementEventToUpload(e.profileKey, e.eventKey, at, uploadEventId(e.chartKey, e.achievementVal, at), `${e.achievementVal.toFixed(4)}%`)) moved++;
  }

  let added = 0;
  let done = true;
  if (pending.size && uploads && uploads.length > 1) {
    const asked = [...pending.keys()];
    const recordsOf = async (i: number): Promise<readonly PlayRecord[] | null> => {
      const budget = estimatedBudget();
      if (budget !== null && budget < MIN_BUDGET) { done = false; return null; }
      const res = await getMaishiftSnapshot(link, uploads[i].at + 1);
      return res.kind === "ok" && res.snapshot.uploadedAt === uploads[i].at ? res.snapshot.sTop : null;
    };
    const found = await findDroppedRises(uploads, recordsOf, pending);
    const server = link.server;
    for (const f of found) {
      const gains = ratingGains(f.records, f.rises, server, (r) => isNewSong(r.title, server, undefined, r.musicKind));
      const now = Date.now();
      const batch: AchievementPlayEventLogInput[] = f.rises.map((x, idx) => ({
        profileKey: carol, sourcePlayId: uploadEventId(x.chartKey, x.record.achievementVal, f.at), chartKey: x.chartKey,
        playedAt: f.at, sourceSequence: idx, capturedAt: now, recordJson: JSON.stringify(x.record),
        achievementVal: x.record.achievementVal, achievementBefore: x.achievementBefore, fc: x.fc, sync: x.sync,
        ratingUp: gains.get(x.chartKey), title: x.record.title, diff: x.record.diff, level: x.record.level,
        musicKind: x.record.musicKind, achievementText: `${x.record.achievementVal.toFixed(4)}%`,
        levelConstant: x.record.constant, sourceKind: MAISHIFT_KIND,
      }));
      await saveAchievementPlayEventLogBatch(batch, now);
      added += batch.length;
    }
    // 끝까지 본 보면은 찾았든 못 찾았든 적어 두고 다시 거슬러 올라가지 않는다(한도가 모자라 멈췄으면 다음에 이어서 본다).
    if (done) {
      for (const key of asked) skip.add(memoOf(key, current.get(key) ?? 0));
      await saveKvCache(memoKey(discordUserId), JSON.stringify([...skip].slice(-500)));
    }
  }
  if (moved || added) console.log(`[성과] 바로잡음 user=${discordUserId.slice(-6)} 업로드 시각으로 옮김=${moved} 빠진 성과 추가=${added}`);
  return { fixed: moved + added, done };
}

/** 이 프로세스에서 확인을 끝낸 사용자. 고친 뒤에는 새로 어긋날 일이 없어 다시 보지 않는다. */
const checked = new Set<string>();
const running = new Map<string, Promise<number>>();

/** 어긋난 성과를 바로잡고, 옮기거나 새로 남긴 성과 수를 돌려준다. 같은 사용자의 일은 한 번에 하나만 돈다. */
export function repairAchievements(discordUserId: string, link: MaishiftLink): Promise<number> {
  if (checked.has(discordUserId)) return Promise.resolve(0);
  let job = running.get(discordUserId);
  if (!job) {
    job = repair(discordUserId, link)
      .then((r) => { if (r.done) checked.add(discordUserId); return r.fixed; })
      .finally(() => running.delete(discordUserId));
    running.set(discordUserId, job);
  }
  return job;
}

/** /성과 가 부르는 쪽. 오래 걸리면 기다리지 않는다(일은 뒤에서 끝나고, 다음에 볼 때 반영돼 있다). 실패해도 /성과 는 그대로 간다. */
export async function repairAchievementsWithin(discordUserId: string, link: MaishiftLink, budgetMs = 8_000): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    repairAchievements(discordUserId, link).then(() => undefined, (e) => { console.error("[성과] 바로잡기 실패:", e); }),
    new Promise<void>((r) => { timer = setTimeout(r, budgetMs); }),
  ]);
  clearTimeout(timer);
}

/** 테스트용: 확인을 끝낸 사용자 기억을 지운다. */
export function resetRepairStateForTest(): void {
  checked.clear();
  running.clear();
}
