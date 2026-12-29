const test = require("node:test");
const assert = require("node:assert/strict");
const { playOfDiff, uploadEventId } = require("../../dist/maishift/sync.js");
const { isMisdated, unexplainedRises, risesBetween, findDroppedRises } = require("../../dist/achievementRepair.js");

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

// ── 어긋나게 남은 성과 찾기 ─────────────────────────────────────────────────

const logged = (over) => ({
  eventKey: "k", profileKey: "intl:1", sourcePlayId: "p1", chartKey: key("ヒバリ"), capturedAt: 1, sourceKind: "maishift",
  achievementVal: 101, achievementBefore: 100.9778, fc: "AP+", sync: "", recordJson: JSON.stringify(play("ヒバリ", 101, "AP+", "", "2026/12/28 20:10", "p1")), ...over,
});

test("isMisdated: 성과에 붙은 판이 그 기록을 낸 판이 아니면 다른 판의 날짜로 남은 것", () => {
  assert.equal(isMisdated(logged({})), false);
  assert.equal(isMisdated(logged({ recordJson: JSON.stringify(play("ヒバリ", 100.9778, "FC+", "", "2026/12/20 19:00", "p1")) })), true);
  // 업로드 시각으로 남긴 성과, 재AP, 예전 방식 성과는 대상이 아니다.
  assert.equal(isMisdated(logged({ sourcePlayId: uploadEventId(key("ヒバリ"), 101, 5), recordJson: JSON.stringify(play("ヒバリ", 100.5, "", "", "", "")) })), false);
  assert.equal(isMisdated(logged({ sourceKind: "ap_repeat", achievementVal: 100.6, achievementBefore: 100.6, recordJson: JSON.stringify(play("ヒバリ", 100.6, "AP", "", "2026/12/20 19:00", "p1")) })), false);
  assert.equal(isMisdated(logged({ sourceKind: "clear_diff", recordJson: JSON.stringify(play("ヒバリ", 100.5, "", "", "2026/12/20 19:00", "p1")) })), false);
  assert.equal(isMisdated(logged({ recordJson: "{" })), false);
});

test("isMisdated: 마크만 생긴 성과는 판에 그 마크가 있어야 한다", () => {
  const markOnly = { achievementVal: 100.8986, achievementBefore: 100.8986, fc: "", sync: "FS+" };
  assert.equal(isMisdated(logged({ ...markOnly, recordJson: JSON.stringify(play("A", 100.2, "", "FS+", "2026/12/28 20:00", "p1")) })), false);
  assert.equal(isMisdated(logged({ ...markOnly, recordJson: JSON.stringify(play("A", 100.8986, "", "", "2026/12/10 20:00", "p1")) })), true);
  assert.equal(isMisdated(logged({ ...markOnly, fc: "FC+", recordJson: JSON.stringify(play("A", 100.2, "FC+", "", "2026/12/28 20:00", "p1")) })), false);
});

test("unexplainedRises: maishift 성과로 남은 것보다 비교 기준이 높은 보면만", () => {
  const clears = [
    { chartKey: key("ヒバリ"), achievementVal: 101 },
    { chartKey: key("같음"), achievementVal: 100.5 },
    { chartKey: key("성과 없음"), achievementVal: 100.9 },
    { chartKey: key("재AP만"), achievementVal: 100.9 },
  ];
  const events = [
    { chartKey: key("ヒバリ"), achievementVal: 100.61, sourceKind: "maishift" },
    { chartKey: key("ヒバリ"), achievementVal: 100.9778, sourceKind: "maishift" },
    { chartKey: key("같음"), achievementVal: 100.5, sourceKind: "maishift" },
    { chartKey: key("재AP만"), achievementVal: 100.6, sourceKind: "ap_repeat" },
  ];
  assert.deepEqual([...unexplainedRises(clears, events)], [[key("ヒバリ"), 100.9778]]);
});

// ── 빠진 성과가 생긴 업로드 찾기 ────────────────────────────────────────────

const walk = async (uploads, pending, maxWalk) => {
  const asked = [];
  const found = await findDroppedRises(uploads, async (i) => { asked.push(i); return uploads[i].records; }, pending, maxWalk);
  return { asked, found };
};

test("findDroppedRises: 그 달성률이 생긴 업로드를 찾으면 거기서 멈춘다", async () => {
  const uploads = [
    { at: 300, records: [play("ヒバリ", 101, "AP+", "SYNC", "", ""), play("다른 곡", 100.3, "", "", "", "")] },
    { at: 200, records: [play("ヒバリ", 100.9778, "FC+", "SYNC", "", ""), play("다른 곡", 99, "", "", "", "")] },
    { at: 100, records: [play("ヒバリ", 100.9778, "FC+", "SYNC", "", "")] },
  ];
  const pending = new Map([[key("ヒバリ"), 100.9778]]);
  const { asked, found } = await walk(uploads, pending);
  assert.deepEqual(asked, [0, 1]);
  assert.equal(pending.size, 0);
  assert.equal(found.length, 1);
  assert.equal(found[0].at, 300);
  // 찾고 있지 않은 보면(다른 곡)은 건드리지 않는다. 마크는 이 업로드에서 새로 생긴 것만.
  assert.deepEqual(found[0].rises.map((r) => [r.chartKey, r.achievementBefore, r.record.achievementVal, r.fcBefore, r.fc, r.sync]), [[key("ヒバリ"), 100.9778, 101, "FC+", "AP+", ""]]);
});

test("findDroppedRises: 여러 업로드에 걸쳐 빠진 것을 하나씩 찾고, 이미 성과로 남은 구간은 넣지 않는다", async () => {
  const uploads = [
    { at: 400, records: [play("A", 101, "AP+", "FS+", "", "")] },
    { at: 300, records: [play("A", 100.99, "AP", "FS+", "", "")] },
    { at: 200, records: [play("A", 100.95, "AP", "", "", "")] },
    { at: 100, records: [play("A", 100.2, "", "", "", "")] },
  ];
  const pending = new Map([[key("A"), 100.95]]);
  const { asked, found } = await walk(uploads, pending);
  assert.deepEqual(asked, [0, 1, 2]);
  assert.deepEqual(found.map((f) => [f.at, f.rises[0].achievementBefore, f.rises[0].record.achievementVal, f.rises[0].fc, f.rises[0].sync]), [[400, 100.99, 101, "AP+", ""], [300, 100.95, 100.99, "", "FS+"]]);
  assert.equal(pending.size, 0);
});

test("findDroppedRises: 정해 둔 수만큼만 거슬러 올라가고, 못 찾은 보면은 pending 에 남는다", async () => {
  const uploads = [300, 250, 200, 150, 100].map((at) => ({ at, records: [play("A", at === 100 ? 100.2 : 101, "", "", "", "")] }));
  const pending = new Map([[key("A"), 100.2]]);
  const { asked, found } = await walk(uploads, pending, 2);
  assert.deepEqual(asked, [0, 1, 2]);
  assert.deepEqual(found, []);
  assert.deepEqual([...pending.keys()], [key("A")]);
});

test("findDroppedRises: 이전 기록을 받지 못하면 멈추고, 업로드가 하나뿐이면 받지 않는다", async () => {
  const pending = new Map([[key("A"), 100.2]]);
  const asked = [];
  const uploads = [{ at: 300 }, { at: 200 }, { at: 100 }];
  const found = await findDroppedRises(uploads, async (i) => { asked.push(i); return i === 0 ? [play("A", 101, "", "", "", "")] : null; }, pending);
  assert.deepEqual([asked, found, pending.size], [[0, 1], [], 1]);
  assert.deepEqual((await walk([{ at: 300, records: [] }], new Map(pending))).asked, []);
});

test("risesBetween: 그 업로드에 기록이 없는 보면은 더 찾지 않는다", () => {
  const pending = new Map([[key("A"), 100.2], [key("없는 곡"), 99]]);
  const rises = risesBetween([play("A", 100.2, "", "", "", "")], [], pending);
  assert.deepEqual([rises, pending.size], [[], 0]);
});
