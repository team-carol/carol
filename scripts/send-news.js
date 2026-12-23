#!/usr/bin/env node
/**
 * 개발용: 내수판 공지 하나를 지금 코드의 모양 그대로 한 채널에 보내 본다 —
 * 게시 글(임베드 + 버튼), 원문 보기 카드, 번역 보기 카드 순서로.
 * 새 공지가 올라오길 기다리지 않고 공지 화면(src/bot/newsPoller.ts buildPost, utils/newsView.ts)을 시험할 때 쓴다.
 * - 게이트웨이에 붙지 않고 REST 만 쓴다(돌고 있는 봇과 겹치지 않게). news_seen 은 건드리지 않는다.
 * - 빌드된 dist 를 쓰므로 코드를 고쳤으면 먼저 npm run build.
 * - 공식 사이트에 목록 1번 + 글 페이지 1번을 요청한다. 번역은 config.json 에 키가 있을 때만 실제로 부른다(Claude 는 유료).
 *
 * 사용: (DATABASE_URL 을 셸에 넣고)
 *   node scripts/send-news.js --channel <id>                 가장 새 공지
 *   node scripts/send-news.js --channel <id> --post 9844     그 글 번호의 공지
 *   ... --ko-file <path>     번역을 부르지 않고 이 파일({"title": "...", "body": "..."})을 번역본으로 쓴다
 *   ... --no-translate       번역 없이 원문만
 *   ... --save               news_articles 에 저장한다(돌고 있는 봇이 게시 글의 버튼에 답하게)
 */
const fs = require("fs");
const path = require("path");
const dist = (p) => require(path.join(__dirname, "..", "dist", p));

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name) => process.argv.includes(name);

async function main() {
  const channelId = arg("--channel");
  if (!channelId) throw new Error("--channel <채널 ID> 가 필요합니다");

  const { CONFIG } = dist("config");
  const { REST, Routes } = require("discord.js");
  const storage = dist("storage");
  const { loadMessages } = dist("messages");
  const news = dist("news");
  const { newsExcerpt, protectImages, restoreImages } = dist("newsBody");
  const { buildPost } = dist("bot/newsPoller");
  const { newsDetailMessages } = dist("bot/utils/newsView");
  const translate = dist("translate");

  const rest = new REST({ version: "10" }).setToken(CONFIG.token);
  await storage.initializeStorage();
  await loadMessages();

  const list = await news.fetchJpList();
  const postNo = arg("--post");
  const item = postNo ? list.find((i) => i.id === news.jpItemId(postNo)) : list[0];
  if (!item) throw new Error(`목록에 글 번호 ${postNo} 가 없습니다`);
  const article = await news.fetchArticle(item.url);
  item.body = article.body;
  item.imageUrl = article.imageUrl ?? item.imageUrl;
  console.log(`공지 ${item.id} "${item.title}" 본문 ${item.body.length}자`);

  let ko = {};
  const koFile = arg("--ko-file");
  if (koFile) {
    // 번역본 파일의 본문은 그림 자리표([[IMG:n]])로 써도 되고 그림 줄 그대로 써도 된다.
    const raw = JSON.parse(fs.readFileSync(koFile, "utf8"));
    const restored = restoreImages(raw.body ?? "", protectImages(item.body).urls);
    ko = { title: raw.title, body: restored ?? raw.body };
  } else if (!flag("--no-translate") && translate.isConfigured()) {
    ko = await translate.translateNewsItem(item.title ?? "", item.body);
    console.log(`번역: 제목 ${ko.title ? "있음" : "없음"}, 본문 ${ko.body ? ko.body.length + "자" : "없음"}`);
  } else {
    console.log("번역 없이 보냅니다(번역 키가 없거나 --no-translate)");
  }

  if (flag("--save")) {
    await storage.saveNewsArticle({
      source: "jp", itemId: item.id, title: item.title ?? "", titleKo: ko.title ?? "",
      url: item.url ?? "", body: item.body, bodyKo: ko.body ?? "",
    });
    console.log("news_articles 에 저장");
  }

  const send = (body) => rest.post(Routes.channelMessages(channelId), { body });
  const excerpt = newsExcerpt(ko.body ?? "") || newsExcerpt(item.body);
  const post = buildPost("jp", item, ko.title, !!item.body, excerpt);
  const sent = [await send({
    embeds: post.embeds.map((e) => e.toJSON()),
    components: (post.components ?? []).map((c) => c.toJSON()),
    allowed_mentions: { parse: [] },
  })];

  const views = [{ title: item.title ?? "", body: item.body, translated: false }];
  if (ko.body) views.push({ title: ko.title || item.title || "", body: ko.body, translated: true });
  for (const v of views) {
    for (const m of newsDetailMessages({ ...v, url: item.url ?? "", accent: 0xe4007f })) {
      sent.push(await send({ components: m.components.map((c) => c.toJSON()), flags: m.flags, allowed_mentions: { parse: [] } }));
    }
  }
  console.log(`보냄 ${sent.length}개: ${sent.map((m) => `${channelId}/${m.id}`).join(" ")}`);
}

main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
