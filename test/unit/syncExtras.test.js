// src/bot/utils/syncExtras.ts — 최근 플레이는 추가 북마클릿 데이터라, 북마클릿 없이 maishift 만 갱신했으면 보여 주지 않는다.
const test = require("node:test");
const assert = require("node:assert/strict");
const { showsRecentPlays, hasCarolSync, RECENT_SYNC_WINDOW_MS } = require("../../dist/bot/utils/syncExtras.js");

const MIN = 60_000;
const T = Date.parse("2026-12-10T12:00:00+09:00");
const ms = (over = {}) => ({ profileKey: "intl:123456789", source: "maishift", lastSyncedAt: T, extrasSyncedAt: T, ...over });

test("showsRecentPlays: 추가 북마클릿을 실행한 적이 없으면(ms: 키) 보여 주지 않는다", () => {
  const p = ms({ profileKey: "ms:intl:roena", extrasSyncedAt: undefined });
  assert.equal(hasCarolSync(p), false);
  assert.equal(showsRecentPlays(p), false);
});

test("showsRecentPlays: 북마클릿과 maishift 를 같이 올렸으면 보여 준다", () => {
  assert.equal(showsRecentPlays(ms()), true);
  // maishift 업로드는 북마클릿 동기화를 기다리지 않아 몇 분 늦게 찍힌다.
  assert.equal(showsRecentPlays(ms({ lastSyncedAt: T + 3 * MIN })), true);
  assert.equal(showsRecentPlays(ms({ lastSyncedAt: T + RECENT_SYNC_WINDOW_MS })), true);
  // maishift 를 먼저 올리고 북마클릿을 나중에 실행해도 목록은 새것이다.
  assert.equal(showsRecentPlays(ms({ lastSyncedAt: T - 2 * 60 * MIN })), true);
});

test("showsRecentPlays: 북마클릿 없이 maishift 만 다시 갱신했으면 예전 목록이라 보여 주지 않는다", () => {
  assert.equal(showsRecentPlays(ms({ lastSyncedAt: T + RECENT_SYNC_WINDOW_MS + 1 })), false);
  assert.equal(showsRecentPlays(ms({ lastSyncedAt: T + 24 * 60 * MIN })), false);
  // 북마클릿을 다시 실행하면 돌아온다.
  assert.equal(showsRecentPlays(ms({ lastSyncedAt: T + 24 * 60 * MIN, extrasSyncedAt: T + 24 * 60 * MIN + 30_000 })), true);
});

test("showsRecentPlays: 동기화 시각을 모르거나 maishift 프로필이 아니면 예전처럼 보여 준다", () => {
  assert.equal(showsRecentPlays(ms({ extrasSyncedAt: undefined, lastSyncedAt: T + 24 * 60 * MIN })), true);
  assert.equal(showsRecentPlays(ms({ source: undefined, lastSyncedAt: T + 24 * 60 * MIN })), true);
});
