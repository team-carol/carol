// src/dailyAchievements.ts — 두 maishift 업로드의 기록을 견줘 그날의 성과를 만든다.
const test = require("node:test");
const assert = require("node:assert/strict");
const { dayChanges, dailyAchievements } = require("../../dist/dailyAchievements.js");
const { recordPlayedAt } = require("../../dist/achievements.js");

const rec = (title, achievementVal, fc = "", sync = "", constant = 13) =>
  ({ title, musicKind: "DX", diff: "MASTER", level: "13", achievement: `${achievementVal.toFixed(4)}%`, achievementVal, fc, sync, date: "", jacketUrl: "", track: 0, constant });
const play = (title, achievementVal, fc, sync, date, detailIdx) => ({ ...rec(title, achievementVal, fc, sync), date, detailIdx });
const key = (title) => `${title}|DX|MASTER`;
const opts = (extra = {}) => ({ server: "intl", minimum: 95, isNew: () => false, ...extra });
const titles = (list) => list.map((a) => a.record.title).sort();

test("dayChanges: 달성률이 올랐거나 FC/AP·FS 이상 싱크가 오른 보면만", () => {
  const older = [rec("오름", 100.2), rec("그대로", 100.5, "FC"), rec("AP 됨", 100.6, "FC+"), rec("FS+ 됨", 100.4), rec("SYNC 만", 100.4)];
  const newer = [rec("오름", 100.6), rec("그대로", 100.5, "FC"), rec("AP 됨", 100.6, "AP"), rec("FS+ 됨", 100.4, "", "FS+"), rec("SYNC 만", 100.4, "", "SYNC"), rec("처음", 99), rec("안 침", 0)];
  const changes = dayChanges(older, newer);
  assert.deepEqual(changes.map((c) => c.diff.chartKey).sort(), [key("AP 됨"), key("FS+ 됨"), key("오름"), key("처음")].sort());
  const by = new Map(changes.map((c) => [c.diff.chartKey, c.diff]));
  assert.deepEqual([by.get(key("오름")).achievementBefore, by.get(key("오름")).fcImproved], [100.2, false]);
  assert.deepEqual([by.get(key("AP 됨")).fcBefore, by.get(key("AP 됨")).fcImproved], ["FC+", true]);
  assert.equal(by.get(key("FS+ 됨")).syncImproved, true);
  assert.equal(by.get(key("처음")).achievementBefore, 0);
});

test("dailyAchievements: 올릴 성과만 남기고, 적는 마크는 AP·AP+·FDX·FDX+ 뿐", () => {
  const older = [rec("오름", 100.2), rec("FC+ 만", 100.5), rec("AP 만", 100.6, "FC+"), rec("FDX 만", 100.4, "", "FS+"), rec("오르며 FC+", 100.1), rec("낮게 오름", 90), rec("오르며 AP+", 100.99, "AP")];
  const newer = [rec("오름", 100.6), rec("FC+ 만", 100.5, "FC+"), rec("AP 만", 100.6, "AP"), rec("FDX 만", 100.4, "", "FDX"), rec("오르며 FC+", 100.7, "FC+", "FS"), rec("낮게 오름", 94), rec("오르며 AP+", 101, "AP+")];
  const list = dailyAchievements(older, newer, opts());
  // 달성률은 그대로고 FC+ 만 생긴 것, 최소 달성률(95) 아래에서만 오른 것은 올리지 않는다.
  assert.deepEqual(titles(list), ["AP 만", "FDX 만", "오르며 AP+", "오르며 FC+", "오름"].sort());
  const by = new Map(list.map((a) => [a.record.title, a]));
  assert.deepEqual([by.get("AP 만").fc, by.get("AP 만").achievementBefore, by.get("AP 만").achievementAfter], ["AP", 100.6, 100.6]);
  assert.deepEqual([by.get("FDX 만").fc, by.get("FDX 만").sync], ["", "FDX"]);
  assert.deepEqual([by.get("오르며 FC+").fc, by.get("오르며 FC+").sync], ["", ""]); // FC+·FS 는 적지 않는다
  assert.deepEqual([by.get("오르며 AP+").fc, by.get("오르며 AP+").achievementBefore], ["AP+", 100.99]);
  // 최소 달성률을 낮추면 낮게 오른 것도 올라온다.
  assert.ok(titles(dailyAchievements(older, newer, opts({ minimum: 90 }))).includes("낮게 오름"));
});

test("dailyAchievements: 이미 갖고 있던 마크는 그날의 성과가 아니다", () => {
  const list = dailyAchievements([rec("A", 100.6, "AP", "FDX")], [rec("A", 100.9, "AP", "FDX")], opts());
  assert.deepEqual([list.length, list[0].fc, list[0].sync], [1, "", ""]);
});

test("dailyAchievements: 레이팅 상승분의 합은 그날 오른 레이팅이고, 보이지 않는 보면의 몫을 다른 보면에 붙이지 않는다", () => {
  // 구곡 35칸이 다 차지 않아 오른 만큼 그대로 레이팅에 든다. "낮게" 는 최소 달성률 아래라 보이지 않는다.
  const older = [rec("크게", 97, "", "", 14), rec("낮게", 80, "", "", 14)];
  const newer = [rec("크게", 100.5, "", "", 14), rec("낮게", 90, "", "", 14)];
  const all = dailyAchievements(older, newer, opts({ minimum: 0 }));
  const shown = dailyAchievements(older, newer, opts());
  const gainOf = (list, title) => list.find((a) => a.record.title === title).ratingGain;
  assert.deepEqual(titles(shown), ["크게"]);
  assert.ok(gainOf(all, "크게") > 0 && gainOf(all, "낮게") > 0);
  assert.equal(gainOf(shown, "크게"), gainOf(all, "크게"));
});

test("dailyAchievements: 그날 친 판에서만 플레이 시각을 붙인다", () => {
  const older = [rec("A", 100.2), rec("B", 100.2)];
  const newer = [rec("A", 100.6), rec("B", 100.7)];
  const from = recordPlayedAt("2026/12/30 01:00"), to = recordPlayedAt("2026/12/31 01:00");
  const plays = [
    play("A", 100.6, "", "", "2026/12/30 20:10", "a1"), // 그날 그 기록을 낸 판
    play("B", 100.7, "", "", "2026/12/29 20:10", "b-old"), // 같은 달성률이지만 그날 친 판이 아니다
    play("B", 100.3, "", "", "2026/12/30 20:20", "b-low"), // 그날 쳤지만 그 기록을 낸 판이 아니다
  ];
  const by = new Map(dailyAchievements(older, newer, opts({ plays, from, to })).map((a) => [a.record.title, a]));
  assert.equal(by.get("A").playedAt, recordPlayedAt("2026/12/30 20:10"));
  assert.equal(by.get("B").playedAt, undefined);
});
