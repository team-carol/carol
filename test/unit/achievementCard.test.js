const test = require("node:test");
const assert = require("node:assert/strict");
const card = require("../../dist/bot/utils/achievementCard.js");

// /성과 명령이 카드에 넘기는 모양. before 가 undefined 면 다시 한 AP.
const rec = (title, before, after, fc, sync, ratingUp, constant = 13, diff = "MASTER") => ({
  title, musicKind: "DX", diff, level: "13", achievement: `${after.toFixed(4)}%`, achievementVal: after, track: 0, jacketUrl: "",
  fc, sync, date: "20:00", ratingUp, ratingGain: ratingUp, playedAt: 0, achievementBefore: before, achievementAfter: after, levelConstant: constant,
});
const titles = (list) => list.map((r) => r.title);

test("achievementPageCount: 첫 장은 하이라이트 3 + 18, 다음 장부터 26", () => {
  assert.deepEqual([0, 1, 3, 21, 22, 47, 48].map(card.achievementPageCount), [1, 1, 1, 1, 2, 2, 3]);
});

test("arrangeAchievements: 하이라이트는 AP+ → 레이팅이 많이 오른 순 → AP, 나머지는 레이팅 → AP → 그 밖", () => {
  const records = [
    rec("기록만", 100.1, 100.4, "", "", 0, 14.5),
    rec("레이팅 +1", 100.2, 100.6, "", "", 1),
    rec("레이팅 +4", 100.2, 100.6, "", "", 4),
    rec("AP+", 100.99, 101, "AP+", "", 0, 12),
    rec("다시 AP", undefined, 100.9, "AP", "", 0),
    rec("마크만", 100.7, 100.7, "", "FS+", 0, 14.9),
    rec("레이팅 +2", 100.2, 100.6, "FC+", "", 2),
  ];
  const { heroes, rest } = card.arrangeAchievements(records, (r) => r.levelConstant);
  assert.deepEqual(titles(heroes), ["AP+", "레이팅 +4", "레이팅 +2"]);
  assert.deepEqual(titles(rest), ["레이팅 +1", "다시 AP", "마크만", "기록만"]);
  // 3건 이하면 전부 하이라이트.
  const few = card.arrangeAchievements(records.slice(0, 2), (r) => r.levelConstant);
  assert.deepEqual([few.heroes.length, few.rest.length], [2, 0]);
});

test("arrangeAchievements: 난이도가 높은 것이 먼저다(MASTER 와 Re:MASTER 는 같은 급, 레벨·상수는 그다음)", () => {
  const records = [
    rec("BASIC 이론치", 0, 101, "AP+", "", 0, 3, "BASIC"),
    rec("EXPERT AP", 100.5, 100.9, "AP", "", 0, 12.5, "EXPERT"),
    rec("ADVANCED +9", 99, 100.5, "", "", 9, 8, "ADVANCED"),
    rec("MASTER 기록만", 100.1, 100.4, "", "", 0, 13),
    rec("Re:MASTER +2", 100.2, 100.6, "", "", 2, 12.9, "Re:MASTER"),
    rec("MASTER 낮은 상수 AP+", 100.99, 101, "AP+", "", 0, 11, "MASTER"),
    rec("EXPERT 높은 상수", 100.2, 100.6, "", "", 0, 13.5, "EXPERT"),
  ];
  const { heroes, rest } = card.arrangeAchievements(records, (r) => r.levelConstant);
  // BASIC 이론치보다 MASTER·Re:MASTER 가 먼저. 같은 급 안에서는 AP+ → 레이팅 → 상수.
  assert.deepEqual(titles(heroes), ["MASTER 낮은 상수 AP+", "Re:MASTER +2", "MASTER 기록만"]);
  // 나머지도 난이도 순(EXPERT 안에서는 AP 가 먼저).
  assert.deepEqual(titles(rest), ["EXPERT AP", "EXPERT 높은 상수", "ADVANCED +9", "BASIC 이론치"]);
});

test("achievementCardTitle: 오늘은 '오늘의 성과', 지난 날짜는 날짜를 쓴다", () => {
  assert.equal(card.achievementCardTitle("2026-12-30", true), "오늘의 성과");
  assert.equal(card.achievementCardTitle("2026-12-28", false), "12월 28일의 성과");
  assert.equal(card.achievementCardTitle("2027-01-05", false), "1월 5일의 성과");
});
