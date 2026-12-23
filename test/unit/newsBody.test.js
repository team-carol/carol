// 공지 본문 형식(src/newsBody.ts), 목록·글 페이지 파서(src/news.ts), 새 공지 고르기(newsPoller.ts),
// 본문 보기 카드(newsView.ts), 번역 엔진 순서(src/translate.ts). 네트워크 없이 검증한다.
process.env.DATABASE_URL ||= "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder";

const test = require("node:test");
const assert = require("node:assert/strict");
const b = require("../../dist/newsBody");
const n = require("../../dist/news");
const view = require("../../dist/bot/utils/newsView");
const tr = require("../../dist/translate");

const UP = "https://info-maimai.sega.jp/wp-content/uploads";
// 공식 사이트 본문의 짜임(maiMd, jacketBox, hrLine, snsBottom)을 본뜬 가짜 글.
const ARTICLE_BODY = `
<div class="maiMd">
<p><span style="font-family: verdana;">2026年1月1日(木)より、</span></p>
<p><span>「テスト」に新曲</span><br>
<span>「Song A」が追加！</span></p>
<p>&nbsp;</p>
<h1><span>新曲追加！！</span></h1>
<h2>POPS</h2>
<div class="jacketArea2">
<div class="jacketBox">
<div class="blockImage"><span class="img"> <img width="400" height="400" src="${UP}/a.jpg" alt="" class="alignnone size-full wp-image-1"></span></div>
<div class="artist"><span>Song A<br>
Artist A<br>
</span></div>
</div>
<div class="jacketBox">
<div class="blockImage"><span class="img"><img src="${UP}/b.jpg" class="alignnone size-full wp-image-2"></span></div>
<div class="artist">テスト曲<br>Artist B</div>
</div>
</div>
<div class="jacketArea1"><div class="jacketBox"><div class="blockImage"><span class="img"><img width="1024" src="${UP}/banner.png" class="wp-image-3">&nbsp;</span></div></div></div>
<p>※注意1<br>
※注意2</p>
<div class="hrLine"></div>
<p>詳しくは<a href="https://maimai.sega.jp/special/">コチラ</a>！</p>
<ul><li>項目1</li><li>項目2</li></ul>
<p>© Someone<span class="img"><img decoding="async" src="${UP}/logo.png" alt=""> </span></p>
<div></div>
</div>
<div class="snsBottom"><div class="snsBox"><a href="https://x.com/intent/post?text=x">twitterでシェア</a></div></div>`;

const EXPECTED_BODY = [
  "2026年1月1日(木)より、",
  "「テスト」に新曲\n「Song A」が追加！",
  "# 新曲追加！！",
  "## POPS",
  `![](${UP}/a.jpg)\nSong A\nArtist A`,
  `![](${UP}/b.jpg)\nテスト曲\nArtist B`,
  `![](${UP}/banner.png)`,
  "※注意1\n※注意2",
  "---",
  "詳しくはコチラ <https://maimai.sega.jp/special/>！",
  "- 項目1\n- 項目2",
  "© Someone",
].join("\n\n");

test("htmlToNewsBody: 소제목·곡 재킷과 설명·그림·구분선·목록·링크를 줄 단위 형식으로 남긴다", () => {
  assert.equal(b.htmlToNewsBody(ARTICLE_BODY), EXPECTED_BODY);
});

test("htmlToNewsBody: 글에 섞인 장식 그림과 공유 버튼은 뺀다", () => {
  const body = b.htmlToNewsBody(ARTICLE_BODY);
  assert.ok(!body.includes("logo.png"));
  assert.ok(!body.includes("twitter"));
});

test("parseNewsBody: 저장 형식을 덩어리로 읽고, 다시 쓰면 같은 글이 된다", () => {
  const blocks = b.parseNewsBody(EXPECTED_BODY);
  assert.deepEqual(blocks.map((x) => x.kind), [
    "text", "text", "heading", "heading", "image", "image", "image", "text", "rule", "text", "text", "text",
  ]);
  assert.deepEqual(blocks[2], { kind: "heading", level: 1, text: "新曲追加！！" });
  assert.deepEqual(blocks[3], { kind: "heading", level: 2, text: "POPS" });
  assert.deepEqual(blocks[4], { kind: "image", url: `${UP}/a.jpg`, caption: "Song A\nArtist A" });
  assert.deepEqual(blocks[6], { kind: "image", url: `${UP}/banner.png` });
  assert.equal(b.serializeNewsBlocks(blocks), EXPECTED_BODY);
});

test("parseNewsBody: 예전에 저장된 구조 없는 글은 전부 글 덩어리", () => {
  const blocks = b.parseNewsBody("첫 문단\n둘째 줄\n\n다음 문단");
  assert.deepEqual(blocks, [{ kind: "text", text: "첫 문단\n둘째 줄" }, { kind: "text", text: "다음 문단" }]);
});

test("newsExcerpt: 첫 소제목 전까지의 글을 한 줄로, 길면 자른다", () => {
  assert.equal(b.newsExcerpt(EXPECTED_BODY), "2026年1月1日(木)より、 「テスト」に新曲 「Song A」が追加！");
  const long = b.newsExcerpt("가".repeat(500), 50);
  assert.equal(long.length, 50);
  assert.ok(long.endsWith("…"));
  assert.equal(b.newsExcerpt(""), "");
});

test("protectImages / restoreImages: 그림 줄을 자리표로 바꿨다 되돌린다", () => {
  const { text, urls } = b.protectImages(EXPECTED_BODY);
  assert.equal(urls.length, 3);
  assert.ok(!text.includes("https://info-maimai"));
  assert.ok(text.includes("[[IMG:1]]\nSong A"));
  assert.equal(b.restoreImages(text, urls), EXPECTED_BODY);
});

test("restoreImages: 자리표가 빠지거나 겹치거나 줄 안에 섞이면 null", () => {
  const { text, urls } = b.protectImages(EXPECTED_BODY);
  assert.equal(b.restoreImages(text.replace("[[IMG:2]]\n", ""), urls), null, "빠짐");
  assert.equal(b.restoreImages(text.replace("[[IMG:2]]", "[[IMG:1]]"), urls), null, "겹침");
  assert.equal(b.restoreImages(text.replace("[[IMG:3]]", "그림 [[IMG:3]]"), urls), null, "줄 안에 섞임");
  assert.equal(b.restoreImages(text + "\n\n[[IMG:9]]", urls), null, "모르는 번호");
});

// ── 목록·글 페이지 ───────────────────────────────────────────────────────────
test("parseJpList: 글 번호로 RSS guid 와 같은 id 를 만들고 최신순 그대로 둔다", () => {
  const items = n.parseJpList(JSON.stringify([
    { date: "2026年12月22日", title: "새 공지", desc: "새 공지", permalink: "https://info-maimai.sega.jp/9844/", thumbnail: `${UP}/t.png` },
    { date: "2026年12月11日", title: "옛 공지", permalink: "https://info-maimai.sega.jp/10303/", thumbnail: "" },
    { title: "주소가 이상함", permalink: "https://example.com/1/" },
    null,
  ]));
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], { id: "https://info-maimai.sega.jp/?p=9844", title: "새 공지", url: "https://info-maimai.sega.jp/9844/", imageUrl: `${UP}/t.png` });
  assert.equal(items[1].id, "https://info-maimai.sega.jp/?p=10303");
  assert.equal(items[1].imageUrl, undefined);
  assert.equal(items[0].body, undefined, "본문은 글 페이지에서 받는다");
});

test("parseJpList: 배열이 아니면 던진다(폴러가 RSS 로 넘어간다)", () => {
  assert.throws(() => n.parseJpList(JSON.stringify({ code: "rest_cannot_access" })));
});

test("parseArticlePage: 본문 영역과 대표 이미지를 꺼낸다", () => {
  const html = `<html><head><meta property="og:image" content="${UP}/og.png"></head><body>
    <article class="newsArea"><h1 class="articleTitle">제목</h1><div class="newsArea-body">${ARTICLE_BODY}</div></article></body></html>`;
  const art = n.parseArticlePage(html);
  assert.equal(art.imageUrl, `${UP}/og.png`);
  assert.equal(art.body, EXPECTED_BODY);
});

test("parseJpFeed: 본문도 같은 형식으로 뽑는다", () => {
  const feed = `<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item>
    <title>t</title><link>https://info-maimai.sega.jp/1/</link><guid>https://info-maimai.sega.jp/?p=1</guid>
    <description><![CDATA[요약]]></description>
    <content:encoded><![CDATA[<h1>소제목</h1><p>본문<br>둘째 줄</p>]]></content:encoded></item></channel></rss>`;
  assert.equal(n.parseJpFeed(feed)[0].body, "# 소제목\n\n본문\n둘째 줄");
});

// ── 새 공지 고르기 ───────────────────────────────────────────────────────────
const { pickListItems, buildPost } = require("../../dist/bot/newsPoller");
const item = (no) => ({ id: `https://info-maimai.sega.jp/?p=${no}`, title: `공지 ${no}`, url: `https://info-maimai.sega.jp/${no}/` });
const ids = (items) => items.map((i) => Number(i.id.split("=")[1]));

test("pickListItems: 아는 공지가 하나도 없으면 기준선만 잡고 올리지 않는다", () => {
  const list = [item(5), item(4), item(3)];
  const r = pickListItems(list, new Set(), true);
  assert.deepEqual(ids(r.fresh), []);
  assert.deepEqual(ids(r.markOnly), [5, 4, 3]);
  // 본 것이 있어도 목록과 하나도 안 겹치면 마찬가지(과거 공지가 쏟아지지 않게)
  assert.deepEqual(ids(pickListItems(list, new Set([item(99).id]), false).fresh), []);
});

test("pickListItems: RSS 에서 넘어온 첫 회는 이미 본 것보다 새 공지만 올리고 나머지 낯선 것은 본 것으로", () => {
  const list = [item(7), item(6), item(5), item(4), item(3)];
  const seen = new Set([item(5).id, item(4).id]);
  const r = pickListItems(list, seen, true);
  assert.deepEqual(ids(r.fresh), [6, 7], "오래된 것부터");
  assert.deepEqual(ids(r.markOnly), [3], "RSS 가 안 보여 준 옛 공지는 조용히 기록");
});

test("pickListItems: 평소에는 창 안의 못 본 공지가 모두 새 공지", () => {
  const list = [item(7), item(6), item(5), item(4)];
  const seen = new Set([item(7).id, item(5).id, item(4).id]);
  const r = pickListItems(list, seen, false);
  assert.deepEqual(ids(r.fresh), [6], "날짜가 뒤로 박혀 끼어든 글도 잡는다");
  assert.deepEqual(r.markOnly, []);
});

test("pickListItems: 창 밖(오래된 쪽)의 못 본 공지는 새 공지로 보지 않는다", () => {
  const list = Array.from({ length: 40 }, (_, i) => item(100 - i));
  const seen = new Set(list.slice(0, 35).map((i) => i.id));
  assert.deepEqual(ids(pickListItems(list, seen, false).fresh), []);
});

test("buildPost: 번역 제목 아래에 본문 첫머리를 얹고, 없으면 RSS 요약을 쓴다", () => {
  const post = buildPost("jp", { ...item(1), summary: "RSS 요약" }, "번역 제목", true, "번역 첫머리");
  assert.equal(post.embeds[0].toJSON().description, "번역 제목\n\n번역 첫머리");
  assert.equal(post.components.length, 1);
  const noExcerpt = buildPost("jp", { ...item(1), summary: "RSS 요약" }, undefined, false);
  assert.equal(noExcerpt.embeds[0].toJSON().description, "RSS 요약");
  assert.equal(noExcerpt.components.length, 0);
});

// ── 본문 보기 카드 ───────────────────────────────────────────────────────────
function measure(message) {
  let components = 0, chars = 0;
  const types = [];
  const walk = (c) => {
    components++;
    types.push(c.type);
    if (c.type === 10) chars += c.content.length;
    for (const k of c.components ?? []) walk(k);
    if (c.accessory) walk(c.accessory);
  };
  for (const c of message.components) walk(c.toJSON());
  return { components, chars, types };
}
const texts = (message) => {
  const out = [];
  const walk = (c) => { if (c.type === 10) out.push(c.content); for (const k of c.components ?? []) walk(k); };
  for (const c of message.components) walk(c.toJSON());
  return out;
};
const detail = (body, extra = {}) => view.newsDetailMessages({ title: "공지 제목", url: "https://info-maimai.sega.jp/1/", body, translated: true, accent: 0xe4007f, ...extra });

test("newsDetailMessages: 곡은 재킷 썸네일 옆에, 그림은 갤러리로, 주석은 작은 글씨로", () => {
  const [m, ...rest] = detail(EXPECTED_BODY);
  assert.equal(rest.length, 0);
  const all = texts(m);
  assert.equal(all[0], "## 공지 제목");
  assert.ok(all.some((t) => t.includes("### 新曲追加！！") && t.includes("**POPS**")), "소제목");
  assert.ok(all.includes("**Song A**\nArtist A"), "곡명은 굵게, 아티스트는 아래 줄");
  assert.ok(all.some((t) => t === "-# ※注意1\n-# ※注意2"), "주석은 작은 글씨");
  assert.ok(all.some((t) => t.includes("- 項目1\n- 項目2")), "목록");
  assert.ok(all.some((t) => t.includes("-# 기계 번역된 내용입니다.")), "번역 표시");
  const { types } = measure(m);
  assert.equal(types.filter((t) => t === 9).length, 2, "설명 붙은 그림 2개 = 섹션 2개");
  assert.equal(types.filter((t) => t === 12).length, 1, "혼자 있는 그림 = 갤러리");
  assert.equal(types.filter((t) => t === 2).length, 1, "공식 사이트 링크 버튼");
  assert.deepEqual(m.allowedMentions, { parse: [] });
});

test("newsDetailMessages: 원문 보기에는 번역 표시가 없다", () => {
  const [m] = detail("본문", { translated: false });
  assert.ok(!texts(m).some((t) => t.includes("기계 번역")));
});

test("newsDetailMessages: 글 속 마크다운 기호는 그대로 보이게 막는다", () => {
  const [m] = detail("*별표* 와 _밑줄_\n# 제목처럼 보이는 줄");
  const body = texts(m)[1];
  assert.ok(body.includes("\\*별표\\*"));
  assert.ok(body.includes("\\# 제목처럼 보이는 줄"));
});

test("newsDetailMessages: 길면 메시지를 나누고, 메시지마다 디스코드 한도 안에 든다", () => {
  const songs = Array.from({ length: 30 }, (_, i) => `![](${UP}/s${i}.jpg)\n곡 ${i}\n아티스트 ${i}`).join("\n\n");
  const long = Array.from({ length: 12 }, (_, i) => `# 소제목 ${i}\n\n` + "가나다라마바사 ".repeat(60)).join("\n\n");
  for (const body of [songs, long, songs + "\n\n" + long]) {
    const messages = detail(body);
    assert.ok(messages.length >= 2 && messages.length <= 3, `메시지 ${messages.length}개`);
    for (const m of messages) {
      const { components, chars } = measure(m);
      assert.ok(components <= 40, `컴포넌트 ${components}`);
      assert.ok(chars <= 4000, `글자 ${chars}`);
    }
    // 제목은 첫 메시지에만, 사이트 버튼은 마지막에만
    assert.equal(texts(messages[0])[0], "## 공지 제목");
    assert.equal(measure(messages[0]).types.filter((t) => t === 2).length, 0);
    assert.equal(measure(messages[messages.length - 1]).types.filter((t) => t === 2).length, 1);
  }
});

test("newsDetailMessages: 세 메시지에도 안 들어가면 잘렸다고 알린다", () => {
  const huge = Array.from({ length: 60 }, (_, i) => `![](${UP}/s${i}.jpg)\n곡 ${i}\n아티스트 ${i}`).join("\n\n");
  const messages = detail(huge);
  assert.equal(messages.length, 3);
  assert.ok(texts(messages[2]).some((t) => t.includes("내용이 길어")));
});

// ── 번역 엔진 순서 ───────────────────────────────────────────────────────────
function fakeClaude(reply) {
  const calls = [];
  return {
    calls,
    beta: { messages: { create: async (params) => {
      calls.push(params);
      const r = typeof reply === "function" ? reply(params) : reply;
      if (r instanceof Error) throw r;
      return r;
    } } },
  };
}
const claudeSays = (obj) => ({
  stop_reason: "end_turn",
  content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(obj) }],
  usage: { input_tokens: 10, output_tokens: 20 },
});
const SRC = `첫 문단\n\n![](${UP}/a.jpg)\nSong A\nArtist A\n\n끝 문단`;
const KO = "첫 문단(번역)\n\n[[IMG:1]]\nSong A\nArtist A\n\n끝 문단(번역)";

test("translateNewsItem: Claude 로 번역하고 그림 줄을 되돌린다", async (t) => {
  t.after(() => tr.setEnginesForTest(null));
  const claude = fakeClaude(claudeSays({ title: "제목(번역)", body: KO }));
  tr.setEnginesForTest({ claude });
  assert.equal(tr.isConfigured(), true);
  const out = await tr.translateNewsItem("제목", SRC);
  assert.equal(out.title, "제목(번역)");
  assert.equal(out.body, `첫 문단(번역)\n\n![](${UP}/a.jpg)\nSong A\nArtist A\n\n끝 문단(번역)`);
  assert.equal(out.engine, "Claude");
  assert.equal(tr.claudeEnabled(), true);

  const req = claude.calls[0];
  assert.equal(claude.calls.length, 1);
  assert.match(req.model, /^claude-/);
  assert.equal(req.fallbacks, "default", "거절되면 권장 모델로 다시 돌린다");
  assert.deepEqual(req.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(req.output_config.format.type, "json_schema");
  assert.deepEqual(req.output_config.format.schema.required, ["title", "body"]);
  assert.equal(req.thinking, undefined, "요즘 Opus 는 thinking 을 끌 수 없다 — 보내지 않는다");
  assert.equal(req.temperature, undefined);
  const sent = req.messages[0].content;
  assert.ok(sent.includes("[[IMG:1]]") && !sent.includes(UP), "주소 대신 자리표를 보낸다");
});

test("translateNewsItem: Claude 가 그림 자리를 망가뜨리면 Gemini 결과를 쓴다", async (t) => {
  t.after(() => tr.setEnginesForTest(null));
  const claude = fakeClaude(claudeSays({ title: "C 제목", body: "그림 자리가 사라진 번역" }));
  const geminiCalls = [];
  tr.setEnginesForTest({ claude, gemini: async (title, body) => { geminiCalls.push(body); return { title: "G 제목", body: KO }; } });
  const out = await tr.translateNewsItem("제목", SRC);
  assert.equal(geminiCalls.length, 1);
  assert.ok(geminiCalls[0].includes("[[IMG:1]]"));
  assert.ok(out.body.includes(`![](${UP}/a.jpg)`));
  assert.equal(out.title, "G 제목");
  assert.equal(out.engine, "Gemini", "어느 엔진이 번역했는지 알려 준다");
});

test("translateNewsItem: 거절·잘림·원문 그대로는 실패로 치고 다음 엔진으로", async (t) => {
  t.after(() => tr.setEnginesForTest(null));
  const gemini = async () => ({ title: "G", body: KO });
  for (const reply of [
    { stop_reason: "refusal", content: [] },
    { stop_reason: "max_tokens", content: [{ type: "text", text: '{"title":"x","body":"잘' }] },
    claudeSays({ title: "제목", body: b.protectImages(SRC).text }),
    { stop_reason: "end_turn", content: [{ type: "text", text: "JSON 아님" }] },
    new Error("연결 끊김"),
  ]) {
    tr.setEnginesForTest({ claude: fakeClaude(reply), gemini });
    assert.equal((await tr.translateNewsItem("제목", SRC)).title, "G");
  }
});

test("translateNewsItem: 본문 번역이 끝내 안 되면 제목만 돌려준다(나중에 다시 시도)", async (t) => {
  t.after(() => tr.setEnginesForTest(null));
  tr.setEnginesForTest({ claude: fakeClaude(claudeSays({ title: "제목(번역)", body: "그림 자리 없음" })) });
  assert.deepEqual(await tr.translateNewsItem("제목", SRC), { title: "제목(번역)" });
});

test("translateNewsItem: 본문이 없으면 제목만 번역한다", async (t) => {
  t.after(() => tr.setEnginesForTest(null));
  tr.setEnginesForTest({ claude: fakeClaude(claudeSays({ title: "제목(번역)", body: "" })) });
  assert.deepEqual(await tr.translateNewsItem("제목", ""), { title: "제목(번역)" });
});

test("translateNewsItem: 엔진이 없으면 부르지 않는다", async (t) => {
  t.after(() => tr.setEnginesForTest(null));
  tr.setEnginesForTest({});
  assert.equal(tr.isConfigured(), false);
  assert.deepEqual(await tr.translateNewsItem("제목", SRC), {});
});

test("번역 호출이 짧은 시간에 몰리면 더 부르지 않고 쉰다(크레딧 보호)", async (t) => {
  t.after(() => tr.setEnginesForTest(null));
  const claude = fakeClaude(claudeSays({ title: "제목(번역)", body: KO }));
  tr.setEnginesForTest({ claude });
  for (let i = 0; i < 14; i++) await tr.translateNewsItem("제목", SRC);
  assert.equal(claude.calls.length, 10, "10분에 10번까지만");
  assert.equal(tr.isQuotaCoolingDown(), true);
});
