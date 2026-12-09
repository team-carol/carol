/**
 * /운세 하루치 배정을 DB(daily_fortunes)에 두고 읽는다. 계산은 src/fortune.ts makeDailyFortune.
 * 그날 처음 부를 때 정해 저장하므로, 하루 중에 카탈로그(상수)가 바뀌어도 그날 배정은 그대로다.
 * 전날 배정을 읽어 그 보면은 되도록 피한다. 30일 지난 배정은 지운다(지난 메시지의 구간 메뉴가 그때까지 읽힌다).
 */
import { getDailyFortune, saveDailyFortune } from "./storage";
import { getFortunePool } from "./constants";
import { makeDailyFortune, parseDailyFortune, shiftDay, fortuneChartKey, type DailyFortune } from "./fortune";

const KEEP_DAYS = 30;
const MEMO_DAYS = 3;
const memo = new Map<string, DailyFortune>();
const pending = new Map<string, Promise<DailyFortune | null>>();

function remember(f: DailyFortune): DailyFortune {
  memo.delete(f.day);
  memo.set(f.day, f);
  while (memo.size > MEMO_DAYS) memo.delete(memo.keys().next().value!);
  return f;
}

async function stored(day: string): Promise<DailyFortune | null> {
  const hit = memo.get(day);
  if (hit) return hit;
  const f = parseDailyFortune((await getDailyFortune(day)) ?? "");
  return f ? remember(f) : null;
}

async function load(day: string, create: boolean): Promise<DailyFortune | null> {
  const have = await stored(day);
  if (have || !create) return have;
  const prev = await stored(shiftDay(day, -1));
  const avoid = new Set(prev?.entries.map((e) => fortuneChartKey(e.chart)) ?? []);
  const made = makeDailyFortune(day, getFortunePool(), avoid);
  // 카탈로그를 아직 못 받았으면(후보 없음) 저장하지 않는다 — 받은 뒤에 다시 정한다.
  if (!made) return null;
  const saved = parseDailyFortune(await saveDailyFortune(day, JSON.stringify(made), shiftDay(day, -KEEP_DAYS))) ?? made;
  return remember(saved);
}

/**
 * 그날의 운세. 저장된 게 없으면 create 일 때만 정해 저장한다(오늘만 만들고, 지난 날은 읽기만 한다).
 * 후보 보면이 없거나(카탈로그 전) 지난 날 기록이 지워졌으면 null.
 */
export function fortuneOfDay(day: string, create: boolean): Promise<DailyFortune | null> {
  const hit = memo.get(day);
  if (hit) return Promise.resolve(hit);
  const key = `${day}|${create ? 1 : 0}`;
  const wait = pending.get(key);
  if (wait) return wait;
  const job = load(day, create).finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}
