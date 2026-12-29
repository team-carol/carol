// src/achievements.ts — 04:00 KST 기준 플레이 날짜 계산. 순수 함수.
const test = require("node:test");
const assert = require("node:assert/strict");
const a = require("../../dist/achievements");

test("koreaPlayDayKey: 04:00 KST 경계", () => {
  // 2026-01-02 03:59 KST == 2026-01-01 18:59 UTC → 아직 전날(01-01)
  assert.equal(a.koreaPlayDayKey(new Date("2026-01-01T18:59:00Z")), "2026-01-01");
  // 2026-01-02 04:00 KST == 2026-01-01 19:00 UTC → 새 날(01-02)
  assert.equal(a.koreaPlayDayKey(new Date("2026-01-01T19:00:00Z")), "2026-01-02");
  // 정오 KST
  assert.equal(a.koreaPlayDayKey(new Date("2026-03-15T03:00:00Z")), "2026-03-15");
});

test("koreaPlayDayRange: [04:00 KST, +24h)", () => {
  const { from, to } = a.koreaPlayDayRange("2026-01-02");
  assert.equal(new Date(from).toISOString(), "2026-01-01T19:00:00.000Z");
  assert.equal(to - from, 24 * 60 * 60 * 1000);
});

test("2026-12-30 부터의 하루는 01:00 KST 에 시작한다(그 전 날짜는 04:00 그대로)", () => {
  const key = (kst) => a.koreaPlayDayKey(new Date(kst + ":00+09:00"));
  // 바뀌기 전: 03:59 는 전날, 04:00 부터 그날.
  assert.equal(key("2026-12-29T03:59"), "2026-12-28");
  assert.equal(key("2026-12-29T04:00"), "2026-12-29");
  // 12-29 하루는 다음 날 01:00 에 끝난다.
  assert.equal(key("2026-12-30T00:59"), "2026-12-29");
  assert.equal(key("2026-12-30T01:00"), "2026-12-30");
  assert.equal(key("2026-12-30T03:30"), "2026-12-30");
  assert.equal(key("2026-12-31T00:59"), "2026-12-30");
  assert.equal(key("2027-01-01T01:00"), "2027-01-01");
  assert.deepEqual([a.playDayStartHour("2026-12-29"), a.playDayStartHour("2026-12-30")], [4, 1]);
  const kst = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 16);
  const range = (day) => { const r = a.koreaPlayDayRange(day); return [kst(r.from), kst(r.to)]; };
  assert.deepEqual(range("2026-12-28"), ["2026-12-28T04:00", "2026-12-29T04:00"]);
  assert.deepEqual(range("2026-12-29"), ["2026-12-29T04:00", "2026-12-30T01:00"]);
  assert.deepEqual(range("2026-12-30"), ["2026-12-30T01:00", "2026-12-31T01:00"]);
  // 어느 시각이든 자기 날의 범위 안에 든다.
  for (const t of ["2026-12-29T02:00", "2026-12-29T23:00", "2026-12-30T00:30", "2026-12-30T02:00", "2027-01-05T00:10"]) {
    const at = new Date(t + ":00+09:00").getTime();
    const r = a.koreaPlayDayRange(a.koreaPlayDayKey(new Date(at)));
    assert.ok(at >= r.from && at < r.to, t);
  }
});

test("shownMarks: /성과 에 적는 마크는 AP·AP+·FDX·FDX+ 뿐", () => {
  assert.deepEqual(a.shownMarks("AP+", "FDX+"), { fc: "AP+", sync: "FDX+" });
  assert.deepEqual(a.shownMarks("AP", "FDX"), { fc: "AP", sync: "FDX" });
  assert.deepEqual(a.shownMarks("FC+", "FS+"), { fc: "", sync: "" });
  assert.deepEqual(a.shownMarks("FC", "SYNC"), { fc: "", sync: "" });
  assert.deepEqual(a.shownMarks("", null), { fc: "", sync: "" });
});

test("isShownAchievement: 보이는 마크가 있거나, 달성률이 오르고 최소 달성률을 넘어야 올린다", () => {
  const e = (before, after, fc = "", sync = "") => ({ achievementBefore: before, achievementVal: after, fc, sync });
  assert.equal(a.isShownAchievement(e(100.2, 100.6), 95), true); // 달성률 상승
  assert.equal(a.isShownAchievement(e(90, 94), 95), false); // 올랐지만 최소 달성률 아래
  assert.equal(a.isShownAchievement(e(0, 96), 95), true); // 처음 친 보면
  // 마크만 생긴 성과: FC·FC+·FS·FS+ 는 올리지 않고, AP·AP+·FDX·FDX+ 는 올린다.
  assert.equal(a.isShownAchievement(e(100.5, 100.5, "FC+", "FS+"), 95), false);
  assert.equal(a.isShownAchievement(e(100.5, 100.5, "", "FS"), 95), false);
  assert.equal(a.isShownAchievement(e(100.5, 100.5, "AP"), 95), true);
  assert.equal(a.isShownAchievement(e(100.5, 100.5, "", "FDX"), 95), true);
  assert.equal(a.isShownAchievement(e(80, 80, "", "FDX+"), 95), true); // 보이는 마크는 최소 달성률과 무관
  // 다시 한 AP(전 달성률 = 그 판의 달성률)
  assert.equal(a.isShownAchievement(e(100.6, 100.6, "AP"), 95), true);
  // 달성률이 오르면서 FC+ 가 생긴 성과는 오르긴 하지만(상승), 최소 달성률 아래면 FC+ 로는 올라오지 않는다.
  assert.equal(a.isShownAchievement(e(92, 94, "FC+"), 95), false);
});

test("playDayKeyFromRecordDate", () => {
  assert.equal(a.playDayKeyFromRecordDate("2026/01/02 03:59", "fallback"), "2026-01-01");
  assert.equal(a.playDayKeyFromRecordDate("2026/01/02 04:00", "fallback"), "2026-01-02");
  assert.equal(a.playDayKeyFromRecordDate("not a date", "2020-01-01"), "2020-01-01");
});

test("hasValidRecordDate", () => {
  assert.equal(a.hasValidRecordDate("2026/01/02 12:00"), true);
  assert.equal(a.hasValidRecordDate("2026-01-02"), true);
  assert.equal(a.hasValidRecordDate("garbage"), false);
  assert.equal(a.hasValidRecordDate("2026/13/40 99:99"), false);
});

test("recordPlayedAt falls back to now on unparseable input", () => {
  const before = Date.now();
  const ts = a.recordPlayedAt("nonsense");
  assert.ok(ts >= before && ts <= Date.now() + 1000);
});
