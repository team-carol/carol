const test = require("node:test");
const assert = require("node:assert/strict");
const { playOfDiff } = require("../../dist/maishift/sync.js");

const play = (title, achievementVal, fc, sync, date, detailIdx) =>
  ({ title, musicKind: "DX", diff: "MASTER", level: "13+", achievementVal, achievement: `${achievementVal.toFixed(4)}%`, fc, sync, date, jacketUrl: "", track: 1, detailIdx });
const key = (title) => `${title}|DX|MASTER`;
const diff = (title, before, after, marks = {}) =>
  ({ chartKey: key(title), achievementVal: after, achievementBefore: before, fc: "", sync: "", fcBefore: "", fcImproved: false, syncImproved: false, ...marks });

// ── 기록 변화를 만든 판 찾기 ────────────────────────────────────────────────

test("playOfDiff: 달성률이 올랐는데 최근 플레이 기록에 예전 판만 있으면 고르지 않는다", () => {
  // 추가 북마클릿을 실행한 뒤 maishift 만 갱신한 경우: 기록에는 예전에 친 판(100.9778%)뿐이다.
  const stale = [play("ヒバリ", 100.9778, "FC+", "SYNC", "2026/12/20 19:00", "old-best"), play("ヒバリ", 100.61, "", "", "2026/12/20 18:50", "old-low")];
  const d = diff("ヒバリ", 100.9778, 101, { fc: "AP+", fcBefore: "FC+", fcImproved: true });
  assert.equal(playOfDiff(d, stale), undefined);
  assert.equal(playOfDiff(d, []), undefined);
});

test("playOfDiff: 달성률이 오른 판을 고르고, 같은 달성률이 여럿이면 처음 낸 판", () => {
  const history = [
    play("ヒバリ", 101, "AP+", "", "2026/12/28 20:40", "again"),
    play("ヒバリ", 101, "AP+", "", "2026/12/28 20:10", "first"),
    play("ヒバリ", 100.9778, "FC+", "", "2026/12/20 19:00", "old"),
    play("ヒバリ", 101, "AP+", "", "", "no-date"),
  ];
  assert.equal(playOfDiff(diff("ヒバリ", 100.9778, 101, { fc: "AP+", fcImproved: true }), history).detailIdx, "first");
});

test("playOfDiff: 마크만 생겼으면 그 마크가 붙은 판(달성률이 같은 예전 판이 아니다)", () => {
  const history = [
    play("A", 100.2, "FC+", "FS+", "2026/12/28 20:00", "mark"),
    play("A", 100.8986, "", "", "2026/12/10 20:00", "old-best"),
  ];
  const d = diff("A", 100.8986, 100.8986, { fc: "FC+", sync: "FS+", fcImproved: true, syncImproved: true });
  assert.equal(playOfDiff(d, history).detailIdx, "mark");
  // 싱크만 생겼는데 그 마크가 붙은 판이 없다.
  assert.equal(playOfDiff(diff("A", 100.8986, 100.8986, { sync: "FDX", syncImproved: true }), history), undefined);
  // 예전 판에 붙어 있던 마크는 이번에 생긴 것이 아니다.
  assert.equal(playOfDiff(diff("A", 100.8986, 100.8986, { fc: "FC+", sync: "FDX", syncImproved: true }), history), undefined);
});
