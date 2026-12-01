// /검색 결과의 페이지 버튼·간단히 보기·곡 하나 보기 customId 와 간단히 보기 곡 카드 글.
const test = require("node:test");
const assert = require("node:assert/strict");
const e = require("../../dist/bot/utils/embeds.js");
const { msg } = require("../../dist/messages.js");

test("search customId: 자세히는 예전 형식 그대로, 간단히는 :c, 곡 하나는 :o", () => {
  assert.equal(e.searchButtonId("abc12345", 3, "full"), "search:abc12345:3");
  assert.equal(e.searchButtonId("abc12345", 0, "compact"), "search:abc12345:0:c");
  assert.equal(e.searchButtonId("abc12345", 7, "one"), "search:abc12345:7:o");
  for (const view of ["full", "compact", "one"]) {
    assert.deepEqual(e.parseSearchButtonId(e.searchButtonId("abc12345", 4, view)), { token: "abc12345", page: 4, view });
  }
  // 이미 올라가 있는 예전 메시지의 페이지 버튼은 자세히 보기로 읽힌다
  assert.deepEqual(e.parseSearchButtonId("search:abc12345:2"), { token: "abc12345", page: 2, view: "full" });
  assert.deepEqual(e.parseSearchButtonId("search:abc12345:x"), { token: "abc12345", page: 0, view: "full" });
  assert.equal(e.parseSearchButtonId("search_noop"), null);
  assert.equal(e.parseSearchButtonId("trk:abc12345:1"), null);
});

test("보기를 바꾸면 지금 페이지의 첫 곡이 들어 있는 페이지로 간다", () => {
  const views = ["full", "compact", "one"];
  for (const from of views) {
    for (const to of views) {
      for (let page = 0; page < 30; page++) {
        const first = page * e.SEARCH_PAGE_SIZE[from];
        const p = e.searchViewPage(page, from, to);
        const size = e.SEARCH_PAGE_SIZE[to];
        assert.ok(first >= p * size && first < (p + 1) * size, `${from} ${page} → ${to} ${p}`);
      }
    }
  }
  // 간단히 보기 한 페이지는 자세히 보기 페이지 경계와 맞아 오가도 같은 곡들이 같이 있다
  assert.equal(e.SEARCH_PAGE_SIZE.compact % e.SEARCH_PAGE_SIZE.full, 0);
});

test("버튼 줄: 이전·다음은 보기를 유지하고, 간단히 보기는 결과가 2페이지 이상인 자세히·곡 하나 보기에만", () => {
  for (const view of ["full", "compact", "one"]) {
    for (const total of [1, 2, 3, 13]) {
      const pages = Math.ceil(total / e.SEARCH_PAGE_SIZE[view]);
      for (const idx of [0, pages - 1]) {
        const buttons = e.searchNavRow("tok", idx, view, total).toJSON().components;
        const ids = buttons.map((b) => b.custom_id);
        assert.equal(new Set(ids).size, ids.length, ids.join(" "));
        const [prev, count, next, toggle] = buttons;
        assert.deepEqual(e.parseSearchButtonId(prev.custom_id), { token: "tok", page: idx - 1, view });
        assert.deepEqual(e.parseSearchButtonId(next.custom_id), { token: "tok", page: idx + 1, view });
        assert.equal(prev.disabled, idx === 0);
        assert.equal(next.disabled, idx === pages - 1);
        assert.equal(count.label, `${idx + 1} / ${pages}`);
        const wantToggle = view !== "compact" && total > e.SEARCH_PAGE_SIZE.full;
        assert.equal(buttons.length, wantToggle ? 4 : 3, `${view} total=${total}`);
        if (wantToggle) {
          assert.deepEqual(e.parseSearchButtonId(toggle.custom_id), { token: "tok", page: e.searchViewPage(idx, view, "compact"), view: "compact" });
          assert.equal(toggle.label, msg("searchResult.compactButton"));
        }
        for (const id of ids) assert.ok(id.length <= 100);
      }
    }
  }
});

test("간단히 보기 곡 카드 글: 번호·제목·ST/DX, 아래 작은 글씨 아티스트(모르면 빠짐)", () => {
  const badge = (k) => `<${k}>`;
  const items = [
    { title: "PANDORA PARADOXXX", artist: "削除", kind: "DX" },
    { title: "*ハロー、プラネット。", artist: null, kind: "ST" },
  ];
  assert.deepEqual(e.compactSearchTexts(items, 10, 3800, badge), [
    "**11. PANDORA PARADOXXX** <DX>\n-# 削除",
    "**12. \\*ハロー、プラネット。** <ST>",
  ]);
  // 배지 이모지 코드가 길어 한도를 넘으면 [DX] 글자로
  const long = e.compactSearchTexts(items, 0, 120, () => "x".repeat(60));
  assert.match(long[0], /PANDORA PARADOXXX\*\* \[DX\]/);
  assert.ok(long.join("").length <= 120);
});
