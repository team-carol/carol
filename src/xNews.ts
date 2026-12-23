// maimai 공식 X 계정의 새 글 읽기(X API v2). 2026-12-23 사용자 요청.
// 글 내용은 쓰지 않는다 — 새 글의 번호만 알아내고, 채널에는 fixupx 링크를 올려 디스코드가 임베드를 그리게 한다
// (주소 끝의 /ko 가 한국어 자동 번역을 붙인다. 번역·임베드는 FxEmbed(fixupx.com)가 한다).
//
// X API 는 읽은 글 수만큼 돈이 든다(2026-12 기준 글 1개 $0.005, 같은 글은 UTC 하루 안에 한 번만, 빈 응답은 무료).
// 그래서: 구독한 서버가 없으면 부르지 않고(newsPoller), 늘 since_id 로 새 글만 받고, 처음에는 5개만 읽어
// 기준선을 잡고, 하루에 읽는 글 수에 상한을 둔다. 이 가드를 풀지 말 것.
// API 없이 긁어 오는 방식은 X 약관이 금지한다 — 쓰지 말 것.
import { CONFIG } from "./config";

export const X_ACCOUNT = "maimai_official";
const API = "https://api.x.com/2";
const TIMEOUT_MS = 15000;
// 기준선을 잡을 때 읽는 글 수(API 최솟값). 그 뒤로는 한 번에 이만큼까지만 받는다.
const BASELINE_READ = 5;
const MAX_PER_POLL = 10;
// 최근 24시간에 읽은 글 수 상한(공식 계정은 하루 열 개 안팎). 넘으면 창이 빌 때까지 쉰다.
export const X_DAILY_READ_LIMIT = 150;
const DAY_MS = 24 * 60 * 60 * 1000;
// 토큰이 틀렸거나 크레딧이 없을 때(4xx). 사람이 고칠 때까지 계속 실패하므로 길게 쉰다.
const ACCOUNT_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const RATE_COOLDOWN_MS = 15 * 60 * 1000;

let readTimes: number[] = [];
let cooldownUntil = 0;

type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  ok: boolean; status: number; headers: { get(name: string): string | null }; json(): Promise<unknown>; text(): Promise<string>;
}>;
let testDeps: { token: string; fetch: FetchLike } | null = null;
/** 테스트용: 토큰과 fetch 를 갈아 끼우고 가드 상태를 비운다. null 이면 되돌린다. */
export function setXForTest(deps: { token: string; fetch: FetchLike } | null): void {
  testDeps = deps;
  readTimes = [];
  cooldownUntil = 0;
}

function token(): string {
  return testDeps ? testDeps.token : CONFIG.xBearerToken?.trim() ?? "";
}

export function isConfigured(): boolean {
  return !!token();
}

/** 채널에 올리는 주소. fixupx 가 임베드를 만들고 끝의 언어 코드로 번역을 붙인다. */
export function fixupUrl(postId: string, lang = "ko"): string {
  return `https://fixupx.com/${X_ACCOUNT}/status/${postId}/${lang}`;
}

function readsToday(): number {
  const now = Date.now();
  readTimes = readTimes.filter((t) => now - t < DAY_MS);
  return readTimes.length;
}

/** 실패하면 null(쿨다운을 걸었거나 일시 오류). 호출부는 다음 틱에 다시 부르면 된다. */
async function get(path: string): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const doFetch: FetchLike = testDeps ? testDeps.fetch : (fetch as unknown as FetchLike);
    const res = await doFetch(API + path, {
      headers: { authorization: `Bearer ${token()}`, "user-agent": "carolbot/1.0 (+https://github.com/team-carol/carol)" },
      signal: controller.signal,
    });
    if (res.status === 429) {
      const reset = Number(res.headers.get("x-rate-limit-reset")) * 1000;
      cooldownUntil = Number.isFinite(reset) && reset > Date.now() ? Math.min(reset, Date.now() + DAY_MS) : Date.now() + RATE_COOLDOWN_MS;
      console.warn(`[x] 429 → ${Math.ceil((cooldownUntil - Date.now()) / 60000)}분 쉼`);
      return null;
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 200);
      if (res.status >= 400 && res.status < 500) {
        cooldownUntil = Date.now() + ACCOUNT_COOLDOWN_MS;
        console.warn(`[x] HTTP ${res.status}: ${detail} → ${Math.round(ACCOUNT_COOLDOWN_MS / 3600000)}시간 쉼`);
      } else {
        console.warn(`[x] HTTP ${res.status}: ${detail}`);
      }
      return null;
    }
    const body = await res.json();
    return body && typeof body === "object" ? body as Record<string, unknown> : null;
  } catch (e) {
    console.warn("[x] 요청 실패:", e instanceof Error ? e.message : e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isPostId(v: unknown): v is string {
  return typeof v === "string" && /^[0-9]{1,19}$/.test(v);
}

/** 계정 이름 → 계정 번호. 처음 한 번만 부른다(계정 조회는 1회 $0.01). */
async function lookupUserId(): Promise<string | null> {
  const body = await get(`/users/by/username/${X_ACCOUNT}`);
  const id = (body?.data as { id?: unknown } | undefined)?.id;
  return isPostId(id) ? id : null;
}

export interface XReadResult {
  /** 계정 번호(다음부터 조회를 건너뛰게 저장해 둔다) */
  userId: string;
  /** 새 글 번호, 오래된 것부터. 기준선을 잡는 첫 회에는 올리지 않을 글이다. */
  postIds: string[];
  /** 지금까지 본 가장 새 글 번호(다음 since_id). 글이 하나도 없으면 null. */
  newestId: string | null;
}

/**
 * 새 글을 읽는다. sinceId 가 없으면 기준선용으로 최신 5개만 읽는다(올리지 않을 글).
 * 리포스트와 답글은 뺀다(exclude). 다만 자기 글에 이어 쓴 글(타래)은 답글인데도 들어온다
 * (2026-12-23 실제 응답에서 확인) — 공지의 후속 안내가 이렇게 올라오므로 그대로 둔다. 쉬는 중이거나 실패하면 null.
 */
export async function readNewPosts(state: { userId?: string | null; sinceId?: string | null }): Promise<XReadResult | null> {
  if (!isConfigured() || Date.now() < cooldownUntil) return null;
  if (readsToday() >= X_DAILY_READ_LIMIT) {
    console.warn(`[x] 하루 읽기 상한(${X_DAILY_READ_LIMIT}개) 도달 → 건너뜀`);
    return null;
  }
  const userId = isPostId(state.userId) ? state.userId : await lookupUserId();
  if (!userId) return null;

  const sinceId = isPostId(state.sinceId) ? state.sinceId : null;
  const query = new URLSearchParams({ exclude: "retweets,replies", max_results: String(sinceId ? MAX_PER_POLL : BASELINE_READ) });
  if (sinceId) query.set("since_id", sinceId);
  const body = await get(`/users/${userId}/tweets?${query}`);
  if (!body) return null;

  const rows = Array.isArray(body.data) ? body.data as { id?: unknown }[] : [];
  const ids = rows.map((r) => r?.id).filter(isPostId);
  for (let i = 0; i < ids.length; i++) readTimes.push(Date.now());
  // 번호가 클수록 새 글이다(19자리까지라 BigInt 로 견준다).
  ids.sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0));
  return { userId, postIds: ids, newestId: ids.length ? ids[ids.length - 1] : sinceId };
}
