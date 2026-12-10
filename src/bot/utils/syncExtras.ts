import type { CachedProfile } from "../../storage/types";

/**
 * 캐롤봇 추가 북마클릿(DX NET 에서 실행)이 모은 데이터 — 서클·최근 플레이·지방·게임 설정.
 * 프로필은 maishift 에서 오므로, 이 데이터를 쓰는 부분(최근 플레이 패널·버튼, 지방 버튼, 서클 이름)은
 * 캐롤봇 추가 북마클릿을 실행한 적이 있는 사용자에게만 보인다(최근 플레이는 더 좁게 — showsRecentPlays). 실행한 적이 없으면 프로필 키가 "ms:" 로 시작한다
 * (storage 의 프로필 키 규칙). 이 데이터만 쓰는 명령(/서클, /지방, /게임설정)은 데이터가 없으면 등록을 안내한다.
 */
export function hasCarolSync(profile: Pick<CachedProfile, "profileKey">): boolean {
  return !profile.profileKey.startsWith("ms:");
}

/**
 * 이 데이터(서클·최근 플레이·지방)를 동기화한 시각. 프로필의 lastSyncedAt 은 maishift 업로드 시각이라
 * 북마클릿만 다시 실행하면 바뀌지 않는다 — 이 데이터를 그린 카드의 캐시 키와 "마지막 동기화" 표시는 이것을 쓴다.
 */
export function extrasSyncedAt(profile: Pick<CachedProfile, "lastSyncedAt" | "extrasSyncedAt">): number {
  return profile.extrasSyncedAt || profile.lastSyncedAt;
}

/**
 * 추가 북마클릿 동기화와 maishift 업로드를 "같이 한 것"으로 보는 시간. 추가 북마클릿은 maishift 북마클릿을 함께 돌리지만
 * 그 업로드를 기다리지 않아, maishift 업로드 시각이 북마클릿 동기화보다 몇 분 늦게 찍힌다.
 */
export const RECENT_SYNC_WINDOW_MS = 10 * 60_000;

/**
 * 최근 플레이(패널·버튼·공유)를 보여 줄지. 추가 북마클릿을 실행한 적이 있어도, 그 뒤 북마클릿 없이 maishift 만 갱신했으면
 * 최근 플레이 목록은 마지막 북마클릿 실행 때 그대로라 새 플레이가 빠져 있다 — 그때는 보여 주지 않는다.
 * maishift 업로드가 북마클릿 동기화보다 RECENT_SYNC_WINDOW_MS 넘게 늦으면 maishift 만 갱신한 것으로 본다.
 */
export function showsRecentPlays(profile: Pick<CachedProfile, "profileKey" | "lastSyncedAt" | "extrasSyncedAt" | "source">): boolean {
  if (!hasCarolSync(profile)) return false;
  if (profile.source !== "maishift" || !profile.extrasSyncedAt) return true;
  return profile.lastSyncedAt <= profile.extrasSyncedAt + RECENT_SYNC_WINDOW_MS;
}
