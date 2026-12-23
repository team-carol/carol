// 공식 X 계정 새 글 읽기(src/xNews.ts)와 게시 글 모양. 네트워크 없이 가짜 fetch 로 검증한다.
process.env.DATABASE_URL ||= "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder";

const test = require("node:test");
const assert = require("node:assert/strict");
const x = require("../../dist/xNews");
const n = require("../../dist/news");

/** 주소별 응답을 돌려주는 가짜 fetch. 부른 주소와 헤더를 calls 에 남긴다. */
function fakeFetch(reply) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const r = reply(url);
    if (r instanceof Error) throw r;
    const status = r.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => (r.headers ?? {})[name.toLowerCase()] ?? null },
      json: async () => r.body ?? {},
      text: async () => JSON.stringify(r.body ?? {}),
    };
  };
  return { fetch, calls };
}
const use = (t, reply) => {
  const f = fakeFetch(reply);
  x.setXForTest({ token: "test-token", fetch: f.fetch });
  t.after(() => x.setXForTest(null));
  return f;
};
const posts = (...ids) => ({ body: { data: ids.map((id) => ({ id, text: "…" })), meta: { result_count: ids.length } } });

test("fixupUrl: fixupx 주소 끝에 언어 코드를 붙인다(한국어 자동 번역 임베드)", () => {
  assert.equal(x.fixupUrl("1234567890123456789"), "https://fixupx.com/maimai_official/status/1234567890123456789/ko");
});

test("readNewPosts: 처음에는 계정 번호를 조회하고 최신 5개만 읽어 기준선을 잡는다", async (t) => {
  const f = use(t, (url) => (url.includes("/users/by/username/") ? { body: { data: { id: "1001107099", username: "maimai_official" } } } : posts("300", "100", "200")));
  const r = await x.readNewPosts({});
  assert.deepEqual(r, { userId: "1001107099", postIds: ["100", "200", "300"], newestId: "300" });
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].url, "https://api.x.com/2/users/by/username/maimai_official");
  const timeline = new URL(f.calls[1].url);
  assert.equal(timeline.pathname, "/2/users/1001107099/tweets");
  assert.equal(timeline.searchParams.get("max_results"), "5");
  assert.equal(timeline.searchParams.get("exclude"), "retweets,replies");
  assert.equal(timeline.searchParams.get("since_id"), null);
  assert.equal(f.calls[1].headers.authorization, "Bearer test-token");
});

test("readNewPosts: 그 뒤로는 계정 조회 없이 since_id 로 새 글만 받는다", async (t) => {
  const f = use(t, () => posts("1900000000000000002", "1900000000000000010"));
  const r = await x.readNewPosts({ userId: "1001107099", sinceId: "1900000000000000001" });
  assert.equal(f.calls.length, 1, "계정 조회는 건너뛴다(조회도 과금)");
  const u = new URL(f.calls[0].url);
  assert.equal(u.searchParams.get("since_id"), "1900000000000000001");
  assert.equal(u.searchParams.get("max_results"), "10");
  // 19자리 번호도 크기대로 줄 세운다(문자열 비교가 아니라 수로)
  assert.deepEqual(r.postIds, ["1900000000000000002", "1900000000000000010"]);
  assert.equal(r.newestId, "1900000000000000010");
});

test("readNewPosts: 새 글이 없으면 빈 목록이고 since_id 는 그대로", async (t) => {
  use(t, () => ({ body: { meta: { result_count: 0 } } }));
  const r = await x.readNewPosts({ userId: "1001107099", sinceId: "500" });
  assert.deepEqual(r, { userId: "1001107099", postIds: [], newestId: "500" });
});

test("readNewPosts: 토큰이 없으면 부르지 않는다", async (t) => {
  const f = fakeFetch(() => posts("1"));
  x.setXForTest({ token: "", fetch: f.fetch });
  t.after(() => x.setXForTest(null));
  assert.equal(x.isConfigured(), false);
  assert.equal(await x.readNewPosts({ userId: "1", sinceId: "1" }), null);
  assert.equal(f.calls.length, 0);
});

test("readNewPosts: 토큰·크레딧 오류(4xx)가 나면 쉬면서 다시 부르지 않는다", async (t) => {
  const f = use(t, () => ({ status: 401, body: { title: "Unauthorized" } }));
  assert.equal(await x.readNewPosts({ userId: "1", sinceId: "1" }), null);
  assert.equal(await x.readNewPosts({ userId: "1", sinceId: "1" }), null);
  assert.equal(f.calls.length, 1);
});

test("readNewPosts: 429 면 한도가 풀릴 때까지 쉰다", async (t) => {
  const reset = String(Math.floor(Date.now() / 1000) + 600);
  const f = use(t, () => ({ status: 429, headers: { "x-rate-limit-reset": reset } }));
  assert.equal(await x.readNewPosts({ userId: "1", sinceId: "1" }), null);
  assert.equal(await x.readNewPosts({ userId: "1", sinceId: "1" }), null);
  assert.equal(f.calls.length, 1);
});

test("readNewPosts: 서버 오류나 연결 실패는 쉬지 않고 다음에 다시 부른다", async (t) => {
  let n = 0;
  const f = use(t, () => (++n === 1 ? { status: 503 } : n === 2 ? new Error("연결 끊김") : posts("7")));
  assert.equal(await x.readNewPosts({ userId: "1", sinceId: "1" }), null);
  assert.equal(await x.readNewPosts({ userId: "1", sinceId: "1" }), null);
  assert.deepEqual((await x.readNewPosts({ userId: "1", sinceId: "1" })).postIds, ["7"]);
  assert.equal(f.calls.length, 3);
});

test("readNewPosts: 하루에 읽은 글이 상한에 닿으면 더 읽지 않는다(과금 보호)", async (t) => {
  let next = 1000;
  const f = use(t, () => posts(...Array.from({ length: 10 }, () => String(next++))));
  const rounds = Math.ceil(x.X_DAILY_READ_LIMIT / 10);
  for (let i = 0; i < rounds; i++) assert.ok(await x.readNewPosts({ userId: "1", sinceId: "1" }));
  assert.equal(await x.readNewPosts({ userId: "1", sinceId: "1" }), null);
  assert.equal(f.calls.length, rounds);
});

test("X 는 채널을 지정해 받는 출처이고, 게시 글은 fixupx 링크 하나다", () => {
  assert.equal(n.isNewsSource("x"), true);
  const { buildPost } = require("../../dist/bot/newsPoller");
  const post = buildPost("x", { id: "123", url: x.fixupUrl("123") });
  assert.deepEqual(post, { content: "https://fixupx.com/maimai_official/status/123/ko" });
});
