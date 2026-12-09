// src/mainotes/* — manifest 평탄화, 검색 인덱스, 채보 공급원 경계.
// 네트워크를 쓰지 않는다. fetch 는 테스트 안에서 갈아끼운다.
process.env.DATABASE_URL ||= "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder";

const test = require("node:test");
const assert = require("node:assert/strict");
const { flatten, fetchManifest } = require("../../dist/mainotes/client");
const { setMainotesIndex, searchCharts, getChartById, indexSize } = require("../../dist/mainotes");
const { mainotesSource } = require("../../dist/mainotes/source");
const { resolveChart, ChartUnavailableError, makeChartKey } = require("../../dist/simai/source");

function manifest(overrides = {}) {
  return {
    generated_at: "2026-09-15T22:02:18.304Z",
    songs: {
      s1: { id: "s1", title: "Alpha", artist: "A", bpm: "180", genre: "POPS", version: "PRiSM", type: "deluxe" },
      s2: { id: "s2", title: "Beta", artist: "B", bpm: "150", genre: "POPS", version: "PRiSM", type: "standard" },
    },
    charts: [
      { id: "c1", song_id: "s1", difficulty: "MASTER", level: "13+", internal_level: 13.9, notes_designer: "D", has_chart_data: true, notes: 815 },
      { id: "c2", song_id: "s1", difficulty: "BASIC", level: "4", internal_level: 4, notes_designer: null, has_chart_data: false, notes: 120 },
      { id: "c3", song_id: "s2", difficulty: "Re:MASTER", level: "14", internal_level: 14.2, notes_designer: null, has_chart_data: true, notes: 900 },
    ],
    ...overrides,
  };
}

test("flatten: 난이도 이름을 내부 번호로 옮긴다", () => {
  const { charts } = flatten(manifest());
  assert.equal(charts.find((c) => c.id === "c1").difficulty, 4);   // MASTER
  assert.equal(charts.find((c) => c.id === "c2").difficulty, 1);   // BASIC
  assert.equal(charts.find((c) => c.id === "c3").difficulty, 5);   // Re:MASTER
});

test("flatten: 모르는 난이도와 곡 없는 채보는 버린다", () => {
  const m = manifest();
  m.charts.push({ id: "x1", song_id: "s1", difficulty: "UTAGE", level: "?", internal_level: null, notes_designer: null, has_chart_data: true, notes: 0 });
  m.charts.push({ id: "x2", song_id: "없는곡", difficulty: "MASTER", level: "13", internal_level: 13, notes_designer: null, has_chart_data: true, notes: 500 });
  const { charts } = flatten(m);
  assert.equal(charts.length, 3, "원래 3개만 남아야 한다");
  assert.ok(!charts.some((c) => c.id === "x1" || c.id === "x2"));
});

test("flatten: null 필드를 빈 값으로 채운다", () => {
  const { charts } = flatten(manifest());
  const c2 = charts.find((c) => c.id === "c2");
  assert.equal(c2.designer, "");
  assert.equal(typeof c2.internalLevel, "number");
});

test("flatten: has_chart_data 가 true 인 것만 hasData 다", () => {
  const { charts } = flatten(manifest());
  assert.deepEqual(charts.filter((c) => c.hasData).map((c) => c.id).sort(), ["c1", "c3"]);
});

function seed() {
  const { songs, charts } = flatten(manifest());
  const byId = new Map(songs.map((s) => [s.id, s]));
  setMainotesIndex(charts.map((c) => ({
    ...c, title: byId.get(c.songId).title, artist: byId.get(c.songId).artist, type: byId.get(c.songId).type,
  })));
}

test("searchCharts: 제목으로 찾고, 데이터 있는 채보를 앞에 둔다", () => {
  seed();
  assert.equal(indexSize(), 3);
  const hits = searchCharts("alpha");
  assert.equal(hits.length, 2);
  assert.equal(hits[0].hasData, true, "데이터 있는 채보가 먼저 와야 한다");
});

test("searchCharts: 대소문자와 공백을 무시한다", () => {
  seed();
  assert.equal(searchCharts("  ALPHA ").length, 2);
});

test("searchCharts: 빈 질의는 목록을 그대로 준다", () => {
  seed();
  assert.equal(searchCharts("").length, 3);
});

test("searchCharts: limit 을 넘지 않는다", () => {
  seed();
  assert.equal(searchCharts("", 1).length, 1);
});

test("getChartById: 없는 id 는 null", () => {
  seed();
  assert.equal(getChartById("없음"), null);
  assert.equal(getChartById("c1").title, "Alpha");
});

// ── 공급원 경계 ────────────────────────────────────────────────────────────
// config.mainotesFetchCharts=false(급히 끄기)면 새 채보 본문을 받지 않는다.

test("mainotes 공급원: fetch 플래그를 끄면 no-permission", async () => {
  seed();
  const { CONFIG } = require("../../dist/config");
  CONFIG.mainotesFetchCharts = false;
  await assert.rejects(
    () => mainotesSource.load("c1"),
    (e) => e instanceof ChartUnavailableError && e.reason === "no-permission",
  );
});

test("mainotes 공급원: 상대도 데이터가 없으면 no-data", async () => {
  seed();
  await assert.rejects(
    () => mainotesSource.load("c2"),
    (e) => e instanceof ChartUnavailableError && e.reason === "no-data",
  );
});

test("mainotes 공급원: 모르는 id 는 not-found", async () => {
  seed();
  await assert.rejects(
    () => mainotesSource.load("없음"),
    (e) => e instanceof ChartUnavailableError && e.reason === "not-found",
  );
});

test("resolveChart: 등록되지 않은 공급원은 not-found", async () => {
  await assert.rejects(
    () => resolveChart("어딘가:abc"),
    (e) => e instanceof ChartUnavailableError && e.reason === "not-found",
  );
});

test("resolveChart: 구분자 없는 키는 not-found", async () => {
  await assert.rejects(() => resolveChart("구분자없음"), (e) => e.reason === "not-found");
});

test("makeChartKey 와 resolveChart 의 키 형식이 맞물린다", async () => {
  seed();
  const { registerChartSource } = require("../../dist/simai/source");
  registerChartSource(mainotesSource);
  await assert.rejects(
    () => resolveChart(makeChartKey("mainotes", "c1")),
    (e) => e.reason === "no-permission",
  );
});

// ── HTTP ──────────────────────────────────────────────────────────────────

test("fetchManifest: etag 를 주면 If-None-Match 로 보낸다", async () => {
  const real = global.fetch;
  let seen = null;
  global.fetch = async (_url, init) => { seen = init.headers; return { status: 304, ok: false }; };
  try {
    const r = await fetchManifest('"abc"');
    assert.equal(r.changed, false);
    assert.equal(seen["If-None-Match"], '"abc"');
    assert.match(seen["User-Agent"], /^Carolbot\//, "누가 부르는지 밝혀야 한다");
  } finally { global.fetch = real; }
});

test("fetchManifest: etag 가 없으면 조건부 헤더를 붙이지 않는다", async () => {
  const real = global.fetch;
  let seen = null;
  global.fetch = async (_url, init) => {
    seen = init.headers;
    return { status: 200, ok: true, headers: new Map([["etag", '"z"']]), text: async () => JSON.stringify(manifest()) };
  };
  try {
    const r = await fetchManifest();
    assert.ok(!("If-None-Match" in seen));
    assert.equal(r.changed, true);
    assert.equal(r.manifest.charts.length, 3);
  } finally { global.fetch = real; }
});

test("fetchManifest: 형태가 다르면 거부한다", async () => {
  const real = global.fetch;
  global.fetch = async () => ({
    status: 200, ok: true, headers: new Map(), text: async () => JSON.stringify({ nope: true }),
  });
  try {
    await assert.rejects(() => fetchManifest(), /shape unexpected/);
  } finally { global.fetch = real; }
});

test("fetchManifest: HTTP 오류를 삼키지 않는다", async () => {
  const real = global.fetch;
  global.fetch = async () => ({ status: 500, ok: false });
  try {
    await assert.rejects(() => fetchManifest(), /HTTP 500/);
  } finally { global.fetch = real; }
});

// ── 플레이어 페이지에서 본문 꺼내기 ────────────────────────────────────────────
const { extractPlayerChart } = require("../../dist/mainotes/client");

test("extractPlayerChart: textarea#simaiInput 의 본문을 꺼내고 HTML 엔티티를 푼다", () => {
  const html = '<html><body><textarea id="simaiInput" placeholder="simai形式の譜面データを入力してください...">(200){4},,,\n1-5[8:1]&amp;,1&lt;5,\nE\n</textarea></body></html>';
  assert.equal(extractPlayerChart(html), "(200){4},,,\n1-5[8:1]&,1<5,\nE");
});

test("extractPlayerChart: textarea 가 없거나 비어 있으면 null", () => {
  assert.equal(extractPlayerChart("<!DOCTYPE html><title>maiノーツ</title>"), null);
  assert.equal(extractPlayerChart('<textarea id="simaiInput">  </textarea>'), null);
});

// ── /보면 검색: mai-notes + 등록 채보 ──────────────────────────────────────────
const { searchAllCharts } = require("../../dist/simai/chartSearch");
const { setRegistryIndex } = require("../../dist/simai/registryIndex");

test("searchAllCharts: 같은 곡·종류·난이도는 mai-notes 를 쓰고, mai-notes 에 없는 보면은 등록 채보로 채운다", () => {
  seed(); // c1 Alpha DX MASTER(데이터 있음), c2 Alpha DX BASIC(없음), c3 Beta ST Re:MASTER(있음)
  setRegistryIndex([
    { id: "r1", title: "Alpha", artist: "A", designer: "", difficulty: 4, level: "13+", type: "deluxe" },  // c1 과 겹침
    { id: "r2", title: "Alpha", artist: "A", designer: "", difficulty: 1, level: "4", type: "deluxe" },    // mai-notes 는 본문 없음
    { id: "r3", title: "Beta", artist: "B", designer: "", difficulty: 5, level: "14", type: "" },          // 종류 모름 → 겹친 것으로 봄
    { id: "r4", title: "Alpha", artist: "A", designer: "", difficulty: 4, level: "13", type: "standard" }, // 다른 종류
  ]);
  const keys = searchAllCharts("", 25).map((h) => h.key).sort();
  assert.deepEqual(keys, ["mainotes:c1", "mainotes:c3", "registry:r2", "registry:r4"]);
  setRegistryIndex([]);
});

// ── /검색 "채보 보기": 곡·난이도 → 채보, Activity 링크의 custom_id ─────────────────────
const { songCharts, songChartId, resolveSongChartId, mainotesPageUrl } = require("../../dist/simai/songChart");

test("songCharts: 같은 곡(이름이 같은 것만)·같은 종류의 난이도별 채보, 종류를 모르는 등록분도 쓴다", () => {
  seed(); // c1 Alpha DX MASTER(데이터 있음), c2 Alpha DX BASIC(없음), c3 Beta ST Re:MASTER(있음)
  setRegistryIndex([
    { id: "r2", title: "Alpha", artist: "A", designer: "", difficulty: 1, level: "4", type: "deluxe" },
    { id: "r4", title: "Alpha", artist: "A", designer: "", difficulty: 3, level: "10", type: "standard" },
    { id: "r5", title: "alpha", artist: "A", designer: "", difficulty: 2, level: "7", type: "" },
    { id: "r6", title: "Alpha Prime", artist: "A", designer: "", difficulty: 2, level: "7", type: "deluxe" },
  ]);
  const keys = (m) => [...m.entries()].map(([d, h]) => [d, h.key]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(keys(songCharts("Alpha", "DX")), [[1, "registry:r2"], [2, "registry:r5"], [4, "mainotes:c1"]]);
  assert.deepEqual(keys(songCharts("Alpha", "ST")), [[2, "registry:r5"], [3, "registry:r4"]]);
  assert.equal(songCharts("Gamma", "DX").size, 0);
  // Activity 를 못 쓸 때의 "채보 보기": mai-notes 채보만 그 보면 페이지로, 등록분은 링크 없음
  const dx = songCharts("Alpha", "DX");
  assert.equal(mainotesPageUrl(dx.get(4)), "https://mai-notes.com/player/c1");
  assert.equal(mainotesPageUrl(dx.get(1)), null);
  setRegistryIndex([]);
});

test("songChartId: s + 곡 해시 10자 + 난이도. 모양이 다르면 풀지 않는다", () => {
  const id = songChartId("Alpha", "DX", 4);
  assert.match(id, /^s[0-9a-f]{10}4$/);
  assert.notEqual(id, songChartId("Alpha", "ST", 4));
  for (const bad of ["", "x", id.slice(0, -1) + "6", "S" + id.slice(1), id + "1", id.slice(0, -1) + "0"]) {
    assert.equal(resolveSongChartId(bad), null, bad);
  }
});

test("flatten: 태그 정의와 보면별 태그 번호(정의 없는 번호·중복은 버린다)", () => {
  const m = manifest({
    tags: [
      { id: 3, name: "トリル", tag_group: "タップ", sort_index: 3050 },
      { id: 2, name: "縦連", tag_group: "タップ", sort_index: 3020 },
      { id: 60, name: "練習におすすめ", tag_group: "おすすめ", sort_index: 1020 },
    ],
  });
  m.charts[0].tags = [3, 2, 99, 3];
  m.charts[2].tags = [60];
  const { charts, tags } = flatten(m);
  assert.deepEqual(tags.map((t) => [t.id, t.name, t.group, t.sort]), [[3, "トリル", "タップ", 3050], [2, "縦連", "タップ", 3020], [60, "練習におすすめ", "おすすめ", 1020]]);
  assert.deepEqual(charts.find((c) => c.id === "c1").tags, [3, 2]);
  assert.deepEqual(charts.find((c) => c.id === "c2").tags, [], "태그 없는 보면은 빈 목록");
  // 예전 manifest(태그 없음)도 읽는다
  assert.deepEqual(flatten(manifest()).tags, []);
});

test("chartTags: 곡·종류·난이도로 태그를 정의 순서대로 찾는다", () => {
  const { chartTags } = require("../../dist/mainotes");
  const m = manifest({
    tags: [
      { id: 3, name: "トリル", tag_group: "タップ", sort_index: 3050 },
      { id: 2, name: "縦連", tag_group: "タップ", sort_index: 3020 },
    ],
  });
  m.charts[0].tags = [3, 2];
  const { songs, charts, tags } = flatten(m);
  const byId = new Map(songs.map((s) => [s.id, s]));
  setMainotesIndex(charts.map((c) => ({ ...c, title: byId.get(c.songId).title, artist: "", type: byId.get(c.songId).type })), tags);
  assert.deepEqual(chartTags("alpha", "DX", 4).map((t) => t.name), ["縦連", "トリル"], "정의 순서(sort_index)");
  assert.deepEqual(chartTags("Alpha", "ST", 4), [], "종류가 다르면 없음");
  assert.deepEqual(chartTags("Alpha", "DX", 1), [], "난이도가 다르면 없음");
  assert.deepEqual(chartTags("Gamma", "DX", 4), []);
});
