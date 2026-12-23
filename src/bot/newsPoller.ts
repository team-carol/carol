// 공식 사이트 공지 폴링 → 서버별로 지정된 채널에 게시.
// 내수판은 공지 목록(캐시 없음)을 10분에 한 번 보고, 새 공지가 있을 때만 글 페이지에서 본문을 받는다.
// 목록을 못 받으면 예전처럼 RSS 를 본다. 국제판 배너와 RSS 는 조건부 요청이라 변경이 없으면 비용이 사실상 0이다.
import { Client, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, type ButtonInteraction } from "discord.js";
import {
  fetchNews, fetchArticleImage, fetchJpList, fetchArticle, jpItemId, NEWS_SOURCES,
  type NewsItem, type NewsSource, type SiteSource,
} from "../news";
import { isConfigured as xConfigured, readNewPosts, fixupUrl } from "../xNews";
import { newsExcerpt } from "../newsBody";
import { newsDetailMessages } from "./utils/newsView";
import {
  listNewsChannels, getSeenNewsIds, markNewsSeen, getNewsFeedState, setNewsFeedState,
  saveNewsArticle, getNewsArticle, getUntranslatedNewsArticles, pruneNewsArticles,
} from "../storage";
import { msg } from "../messages";
import { isConfigured as canTranslate, claudeEnabled, isQuotaCoolingDown, translateNewsItem } from "../translate";
import { isNewsSource } from "../news";
import { CONFIG } from "../config";

// 국제판 배너와 RSS 는 CloudFront 뒤에 있고 ETag/Last-Modified 를 주므로, 변경이 없으면
// 304(본문 0바이트)로 끝난다. 엣지 캐시가 갱신되는 순간을 빨리 잡으려고 짧게 잡았다.
export const NEWS_POLL_INTERVAL_MS = 5 * 60 * 1000;
// 내수판 공지 목록은 캐시도 조건부 요청도 없어 부를 때마다 SEGA 원본 서버가 약 200KB 를 새로 만든다.
// 틱(5분)마다 부르지 않고 이 간격이 지난 틱에서만 부른다 — 9분이면 두 틱에 한 번, 곧 10~11분 간격이다.
// 더 줄이지 말 것(부하를 최소로).
export const JP_LIST_MIN_INTERVAL_MS = 9 * 60 * 1000;
let lastJpListAt = 0;
// 목록으로 처음 본 적이 있는지의 표시(news_feed_state 의 source 값). RSS 에서 넘어오는 첫 회를 가린다.
const JP_LIST_STATE = "jp:list";
// 목록 앞쪽(최신) 이만큼에서만 새 공지를 찾는다. RSS 가 주던 10건보다 넉넉하게.
const JP_LIST_WINDOW = 30;
// 새 공지의 글 페이지를 못 받으면 다음 목록 조회 때 다시 받는다. 이만큼 실패하면 본문 없이 올린다.
const ARTICLE_MAX_ATTEMPTS = 3;
const articleAttempts = new Map<string, number>();
// 매번 정확히 같은 시각에 몰리지 않도록 흔든다.
const POLL_JITTER_MS = 45 * 1000;
// 다운타임 뒤 한꺼번에 쏟아지는 것을 막는다. 초과분은 게시 없이 '본 것'으로만 기록.
const MAX_POST_PER_POLL = 5;

const SOURCE_COLOR: Record<SiteSource, number> = { jp: 0xe4007f, intl: 0x00a0e9 };
// 본문 보관 기간. 지난 뒤엔 버튼이 "기간 지남" 안내로 응답한다.
export const ARTICLE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const ARTICLE_PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

// jp 의 guid 는 "https://info-maimai.sega.jp/?p=9577" 형태다. customId 100자 제한
// 안에 들어가도록 글 번호만 싣고, 조회할 때 원래 형태로 되돌린다.
export function postKeyOf(itemId: string): string {
  return itemId.match(/[?&]p=(\d+)/)?.[1] ?? itemId.slice(-40);
}
function itemIdOfPostKey(key: string): string {
  return /^\d+$/.test(key) ? jpItemId(key) : key;
}

function detailButtons(itemId: string, hasTranslation: boolean): ActionRowBuilder<ButtonBuilder> {
  const key = postKeyOf(itemId);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`news:src:${key}`).setLabel(msg("news.viewOriginal")).setStyle(ButtonStyle.Secondary),
  );
  if (hasTranslation) {
    row.addComponents(
      new ButtonBuilder().setCustomId(`news:ko:${key}`).setLabel(msg("news.viewTranslated")).setStyle(ButtonStyle.Primary),
    );
  }
  return row;
}

export function buildPost(
  source: NewsSource,
  item: NewsItem,
  titleKo?: string,
  hasBody = false,
  /** 본문 첫머리(번역이 있으면 번역본). 없으면 RSS 요약을 쓴다. */
  excerpt?: string,
): { content?: string; embeds?: EmbedBuilder[]; components?: ActionRowBuilder<ButtonBuilder>[] } {
  // 국제판은 배너 이미지 한 장이 공지 전체다. URL 만 보내면 디스코드가 크게 렌더한다.
  if (source === "intl") return { content: item.imageUrl };
  // X 는 fixupx 링크만 보낸다. 디스코드가 그 주소로 임베드(한국어 자동 번역 포함)를 그린다.
  if (source === "x") return { content: item.url };
  const embed = new EmbedBuilder()
    .setColor(SOURCE_COLOR.jp)
    .setTitle(item.title?.slice(0, 256) || msg("news.untitled"))
    .setAuthor({ name: msg("news.sourceJp") });
  if (item.url) embed.setURL(item.url);
  // 번역 제목을 본문 자리에 한 줄로 얹어 클릭 없이도 내용을 알 수 있게 한다.
  const lines = [titleKo ? msg("news.titleKo", { title: titleKo }) : "", excerpt || item.summary || ""].filter(Boolean);
  if (lines.length) embed.setDescription(lines.join("\n\n"));
  if (item.imageUrl) embed.setImage(item.imageUrl);
  if (item.publishedAt) embed.setTimestamp(new Date(item.publishedAt));
  return {
    embeds: [embed],
    // 번역 버튼은 게시 시점 번역 성공 여부와 무관하게 항상 붙인다. 게시 때 번역이
    // 실패해도(과부하/타임아웃) 백필로 나중에 채워지고, 버튼 핸들러는 DB 를 라이브로
    // 읽으므로 그 순간 번역이 있으면 보여준다.
    components: hasBody ? [detailButtons(item.id, true)] : [],
  };
}

async function postToChannels(
  client: Client,
  source: NewsSource,
  targets: readonly { guildId: string; channelId: string }[],
  items: readonly NewsItem[],
  titleKo: ReadonlyMap<string, string>,
  excerpts: ReadonlyMap<string, string>,
): Promise<void> {
  for (const target of targets) {
    let channel;
    try {
      channel = await client.channels.fetch(target.channelId);
    } catch (e) {
      console.warn(`[news] 채널 조회 실패 guild=${target.guildId} channel=${target.channelId}:`, e instanceof Error ? e.message : e);
      continue;
    }
    // PartialGroupDMChannel 등 send 가 없는 텍스트 채널 타입을 제외한다.
    if (!channel || !channel.isTextBased() || !("send" in channel)) continue;
    for (const item of items) {
      try {
        await channel.send(buildPost(source, item, titleKo.get(item.id), !!item.body, excerpts.get(item.id)));
      } catch (e) {
        // 권한 부족 등. 한 채널이 막혀도 나머지 채널·항목은 계속 진행한다.
        console.warn(`[news] 게시 실패 guild=${target.guildId} channel=${target.channelId} item=${item.id}:`, e instanceof Error ? e.message : e);
        break;
      }
    }
  }
}

async function pollSource(client: Client, source: SiteSource): Promise<void> {
  const state = await getNewsFeedState(source) as { etag: string; lastModified: string } | null;
  const res = await fetchNews(source, state);
  if (res.notModified) return;

  const seen = await getSeenNewsIds(source) as Set<string>;
  const fresh = res.items.filter((i) => !seen.has(i.id));

  // 첫 폴링은 기준선만 잡는다. 이걸 빼면 최초 가동 때 과거 공지가 통째로 올라간다.
  if (seen.size === 0) {
    await markNewsSeen(source, res.items.map((i) => i.id));
    await saveState(source, state, res.etag, res.lastModified);
    console.log(`[news] ${source} 기준선 설정: ${res.items.length}건 (게시하지 않음)`);
    return;
  }

  if (fresh.length) await publish(client, source, fresh);
  await saveState(source, state, res.etag, res.lastModified);
}

/**
 * 새 공지(오래된 것부터)를 채널에 올리고 '본 것'으로 적는다. 내수판은 대표 이미지·본문·번역을 붙인다.
 * 목록에서 온 공지(body 가 아직 없음)는 글 페이지에서 본문을 받는데, 못 받은 것은 이번에 올리지 않고
 * 다음 조회로 미룬다(ARTICLE_MAX_ATTEMPTS 번 실패하면 본문 없이 올린다).
 */
async function publish(client: Client, source: NewsSource, fresh: readonly NewsItem[]): Promise<void> {
  const recent = fresh.slice(-MAX_POST_PER_POLL);
  const skipped = fresh.length - recent.length;
  const targets = await listNewsChannels(source) as { guildId: string; channelId: string }[];
  const titleKo = new Map<string, string>();
  const excerpts = new Map<string, string>();
  const deferred = new Set<string>();
  if (source === "jp" && targets.length) {
    // 실제로 게시할 항목에만 받으므로 추가 요청은 새 공지 수만큼이다.
    await Promise.all(recent.map(async (item) => {
      if (!item.url) return;
      try {
        if (item.body === undefined) {
          const article = await fetchArticle(item.url);
          item.body = article.body;
          item.imageUrl = article.imageUrl ?? item.imageUrl;
          articleAttempts.delete(item.id);
        } else {
          // RSS 에서 온 공지는 본문이 이미 있다. 목록에 보이는 대표 이미지(글 페이지의 og:image)만 받는다.
          item.imageUrl = await fetchArticleImage(item.url);
        }
      } catch (e) {
        const reason = e instanceof Error ? e.message : e;
        if (item.body !== undefined) { console.warn(`[news] 대표 이미지 조회 실패 ${item.url}:`, reason); return; }
        const tries = (articleAttempts.get(item.id) ?? 0) + 1;
        if (tries < ARTICLE_MAX_ATTEMPTS) {
          articleAttempts.set(item.id, tries);
          deferred.add(item.id);
          console.warn(`[news] 글 페이지 조회 실패 ${item.url} (${tries}/${ARTICLE_MAX_ATTEMPTS}) → 다음 조회 때 다시:`, reason);
        } else {
          articleAttempts.delete(item.id);
          console.warn(`[news] 글 페이지 조회 실패 ${item.url} → 본문 없이 게시:`, reason);
        }
      }
    }));
  }
  const toPost = recent.filter((i) => !deferred.has(i.id));
  if (source === "jp" && targets.length) {
    // 번역은 게시 시점에 한 번만 한다(새 공지 수만큼). 버튼 응답은 DB 조회로 끝난다.
    // 실패해도 원문 게시는 그대로 진행한다.
    for (const item of toPost) {
      // 제목·본문을 한 번에 번역해 같은 고유명사가 다르게 표기되는 것을 막는다.
      const ko = canTranslate()
        ? await translateNewsItem(item.title ?? "", item.body ?? "")
        : {};
      if (ko.title) titleKo.set(item.id, ko.title);
      // 게시 글에는 본문 첫머리를 얹는다: 번역본이 있으면 번역본, 없으면 RSS 요약이나 원문.
      const excerpt = newsExcerpt(ko.body ?? "") || item.summary || newsExcerpt(item.body ?? "");
      if (excerpt) excerpts.set(item.id, excerpt);
      try {
        await saveNewsArticle({
          source, itemId: item.id, title: item.title ?? "", titleKo: ko.title ?? "",
          url: item.url ?? "", body: item.body ?? "", bodyKo: ko.body ?? "",
        });
      } catch (e) {
        console.error(`[news] 본문 저장 실패 ${item.id}:`, e instanceof Error ? e.message : e);
      }
    }
  }
  if (targets.length) await postToChannels(client, source, targets, toPost, titleKo, excerpts);
  await markNewsSeen(source, fresh.filter((i) => !deferred.has(i.id)).map((i) => i.id));
  console.log(`[news] ${source} 새 공지 ${fresh.length - deferred.size}건 → ${targets.length}개 채널 게시${skipped ? ` (오래된 ${skipped}건은 건너뜀)` : ""}${deferred.size ? ` (본문을 못 받은 ${deferred.size}건은 다음에)` : ""}`);
}

/**
 * 목록(최신순)에서 새 공지를 고른다. fresh 는 올릴 것(오래된 것부터), markOnly 는 올리지 않고 본 것으로만 적을 것.
 * - 아는 공지가 하나도 없으면(첫 가동이거나 목록이 통째로 낯섦) 기준선만 잡는다 — 과거 공지가 쏟아지지 않게.
 * - RSS 에서 넘어온 첫 회: 이미 본 공지보다 위(더 새것)만 새 공지로 치고, 나머지 낯선 것은 조용히 본 것으로 적는다
 *   (목록 전체를 적어 두어야 나중에 글이 지워져 옛 공지가 창 안으로 밀려 들어와도 새 공지로 보지 않는다).
 * - 평소: 창(JP_LIST_WINDOW) 안의 못 본 공지는 모두 새 공지다.
 */
export function pickListItems(
  list: readonly NewsItem[],
  seen: ReadonlySet<string>,
  firstRun: boolean,
): { fresh: NewsItem[]; markOnly: NewsItem[] } {
  const firstSeen = list.findIndex((i) => seen.has(i.id));
  if (firstSeen === -1) return { fresh: [], markOnly: [...list] };
  if (firstRun) {
    return {
      fresh: list.slice(0, firstSeen).reverse(),
      markOnly: list.slice(firstSeen).filter((i) => !seen.has(i.id)),
    };
  }
  return { fresh: list.slice(0, JP_LIST_WINDOW).filter((i) => !seen.has(i.id)).reverse(), markOnly: [] };
}

/**
 * 공식 X 계정의 새 글을 fixupx 링크로 올린다. X API 는 읽은 글 수만큼 돈이 들므로 토큰이 있고
 * X 를 받는 서버가 하나라도 있을 때만 부른다. news_feed_state 의 x 행에 다음 since_id(etag 칸)와
 * 계정 번호(last_modified 칸)를 둔다. 처음에는 기준선만 잡고 올리지 않는다.
 */
async function pollX(client: Client): Promise<void> {
  if (!xConfigured()) return;
  const targets = await listNewsChannels("x") as { guildId: string; channelId: string }[];
  if (!targets.length) return;
  const state = await getNewsFeedState("x") as { etag: string; lastModified: string } | null;
  const res = await readNewPosts({ userId: state?.lastModified, sinceId: state?.etag });
  if (!res) return;
  if (!state?.etag) {
    await markNewsSeen("x", res.postIds);
    await setNewsFeedState("x", res.newestId ?? "", res.userId);
    console.log(`[news] x 기준선 설정: ${res.postIds.length}건 (게시하지 않음)`);
    return;
  }
  const seen = await getSeenNewsIds("x") as Set<string>;
  const fresh: NewsItem[] = res.postIds.filter((id) => !seen.has(id)).map((id) => ({ id, url: fixupUrl(id) }));
  if (fresh.length) await publish(client, "x", fresh);
  if (res.newestId && res.newestId !== state.etag) await setNewsFeedState("x", res.newestId, res.userId);
}

// Claude 번역을 켠 뒤 한 번: 이미 올라간 가장 최근 공지 1건의 본문을 새 형식으로 다시 받아 다시 번역해 둔다
// (2026-12-23 사용자 요청). 그 공지의 "원문 보기"·"번역 보기" 버튼이 새 카드와 새 번역을 보여 주게 된다 —
// 채널에 올라가 있는 게시 글 자체는 고치지 않는다(메시지 ID 를 저장하지 않는다).
// Claude 키가 있을 때만 하고, Claude 로 번역된 뒤에야 끝난 것으로 적는다(news_feed_state 의 이 source 행).
// 실패하면 다음 목록 조회 때 다시 하되 한 번 켜져 있는 동안 세 번까지만.
const REFRESH_STATE = "jp:refresh-latest";
const REFRESH_MAX_TRIES = 3;
let refreshDone = false;
let refreshTries = 0;

async function refreshLatestOnce(list: readonly NewsItem[], seen: ReadonlySet<string>): Promise<void> {
  if (refreshDone || refreshTries >= REFRESH_MAX_TRIES || !claudeEnabled()) return;
  if (await getNewsFeedState(REFRESH_STATE)) { refreshDone = true; return; }
  const finish = async (): Promise<void> => { refreshDone = true; await setNewsFeedState(REFRESH_STATE, "", ""); };
  // 이번 조회 전에 이미 본(= 예전 방식으로 올린) 공지 가운데 가장 새것.
  const target = list.find((i) => seen.has(i.id));
  const saved = target ? await getNewsArticle("jp", target.id) as { title: string } | null : null;
  // 이 봇이 올린 적 없는 공지면(채널이 없던 봇 등) 다시 번역할 것이 없다.
  if (!target?.url || !saved) { await finish(); return; }
  refreshTries++;
  try {
    const article = await fetchArticle(target.url);
    if (!article.body) throw new Error("본문이 비어 있음");
    const title = target.title || saved.title;
    const ko = await translateNewsItem(title, article.body);
    if (!ko.body) { console.warn(`[news] 최근 공지 재번역 실패 ${target.id} (${refreshTries}/${REFRESH_MAX_TRIES})`); return; }
    await saveNewsArticle({
      source: "jp", itemId: target.id, title, titleKo: ko.title ?? "", url: target.url, body: article.body, bodyKo: ko.body,
    });
    console.log(`[news] 최근 공지 재번역 ${target.id} (${ko.engine})`);
    if (ko.engine === "Claude") await finish();
  } catch (e) {
    console.warn(`[news] 최근 공지 재번역 실패 ${target.id} (${refreshTries}/${REFRESH_MAX_TRIES}):`, e instanceof Error ? e.message : e);
  }
}

async function pollJp(client: Client): Promise<void> {
  if (Date.now() - lastJpListAt < JP_LIST_MIN_INTERVAL_MS) return;
  lastJpListAt = Date.now();
  let list: NewsItem[];
  try {
    list = await fetchJpList();
  } catch (e) {
    // 주소가 막히거나 형식이 바뀌면 예전 방식(RSS, 늦지만 안정적)으로 계속 돈다.
    console.warn("[news] jp 목록 조회 실패 → RSS 로 대신:", e instanceof Error ? e.message : e);
    await pollSource(client, "jp");
    return;
  }
  const seen = await getSeenNewsIds("jp") as Set<string>;
  const firstRun = !(await getNewsFeedState(JP_LIST_STATE));
  const { fresh, markOnly } = pickListItems(list, seen, firstRun);
  if (markOnly.length) {
    await markNewsSeen("jp", markOnly.map((i) => i.id));
    console.log(`[news] jp 목록 기준선: ${markOnly.length}건을 본 것으로 기록 (게시하지 않음)`);
  }
  if (firstRun) await setNewsFeedState(JP_LIST_STATE, "", "");
  if (fresh.length) await publish(client, "jp", fresh);
  await refreshLatestOnce(list, seen);
}

// CloudFront 엣지마다 캐시 버전이 달라 가끔 더 오래된 응답이 온다. 그 응답의 검증자로
// 덮어쓰면 다음 요청이 불필요하게 200(전문)을 받게 되므로, 더 오래된 것은 무시한다.
async function saveState(
  source: NewsSource,
  prev: { etag: string; lastModified: string } | null,
  etag: string,
  lastModified: string,
): Promise<void> {
  const prevAt = prev?.lastModified ? Date.parse(prev.lastModified) : NaN;
  const nextAt = lastModified ? Date.parse(lastModified) : NaN;
  if (Number.isFinite(prevAt) && Number.isFinite(nextAt) && nextAt < prevAt) return;
  await setNewsFeedState(source, etag, lastModified);
}

// 게시 시 번역이 실패한(Gemini 과부하/타임아웃) jp 공지를 이후 폴링에서 조금씩 다시
// 번역해 DB 를 채운다. 버튼 핸들러는 DB 를 라이브로 읽으므로 채워지는 즉시 "번역 보기"가
// 진짜 번역을 보여준다. 오래된 것(WINDOW 초과)은 제외해 영구 실패 항목의 무한 재시도를 막고,
// 폴링당 소량만 처리해 과부하를 다시 유발하지 않는다.
const BACKFILL_WINDOW_MS = 48 * 60 * 60 * 1000;
const BACKFILL_PER_POLL = 2;
// 폴링(5분)마다 돌지 않고 최소 이 간격으로만 백필한다(호출량 절반). Gemini 무료
// 일일 한도가 낮아 폭주하면 금세 소진되므로 보수적으로 잡는다.
const BACKFILL_INTERVAL_MS = 10 * 60 * 1000;
let lastBackfillAt = 0;
// Claude 는 호출마다 돈이 든다. 끝내 번역이 안 되는 공지를 48시간 내내 10분마다 부르지 않도록,
// 공지마다 실패할 때마다 간격을 두 배로 벌린다(20분 → 40분 → 80분 …, 48시간에 여덟 번쯤). 재시작하면 처음부터.
const backfillBackoff = new Map<string, { failures: number; nextAt: number }>();
// 간격이 안 된 공지를 건너뛰고도 처리할 것이 남도록 넉넉히 읽는다.
const BACKFILL_SCAN = 10;

// 백필 사용 여부. config.newsBackfill 이 명시돼 있으면 그 값, 없으면 릴리스 빌드
// (RELEASE_VERSION 존재)에서만 켠다. dev(ts-node/비릴리스)는 공유 할당량을 아끼려고 끈다.
function backfillEnabled(): boolean {
  if (typeof CONFIG.newsBackfill === "boolean") return CONFIG.newsBackfill;
  return !!process.env.RELEASE_VERSION?.trim();
}

async function backfillTranslations(): Promise<void> {
  if (!canTranslate()) return;
  if (!backfillEnabled()) return;            // dev 등에서는 비활성
  // 번역 할당량 쿨다운 중이면 조용히 건너뛴다(매 폴링 헛호출·로그 스팸 방지).
  if (isQuotaCoolingDown()) return;
  if (Date.now() - lastBackfillAt < BACKFILL_INTERVAL_MS) return;  // 10분 주기
  lastBackfillAt = Date.now();
  let pending: { itemId: string; title: string; url: string; body: string }[];
  try {
    pending = (await getUntranslatedNewsArticles(
      "jp", Date.now() - BACKFILL_WINDOW_MS, BACKFILL_SCAN,
    ) as { itemId: string; title: string; url: string; body: string }[])
      .filter((a) => (backfillBackoff.get(a.itemId)?.nextAt ?? 0) <= Date.now())
      .slice(0, BACKFILL_PER_POLL);
  } catch (e) {
    console.warn("[news] 미번역 공지 조회 실패:", e instanceof Error ? e.message : e);
    return;
  }
  for (const a of pending) {
    const failures = (backfillBackoff.get(a.itemId)?.failures ?? 0) + 1;
    backfillBackoff.set(a.itemId, { failures, nextAt: Date.now() + BACKFILL_INTERVAL_MS * 2 ** failures });
    try {
      const ko = await translateNewsItem(a.title, a.body);
      // "번역 보기" 버튼은 본문(bodyKo)만 쓴다. 제목만 번역된 상태로 저장하면
      // 조회 조건(body_ko='')에 계속 걸려 매 폴링마다 "성공" 로그가 뜨는데도 버튼은
      // 영영 "준비 중"이 된다. 그래서 본문이 실제로 번역됐을 때만 완료로 친다.
      if (!ko.body) {
        console.warn(`[news] 번역 백필 본문 미완 ${a.itemId} (title=${!!ko.title}) → 다음 폴링 재시도`);
        continue;
      }
      await saveNewsArticle({
        source: "jp", itemId: a.itemId, title: a.title, titleKo: ko.title ?? "",
        url: a.url, body: a.body, bodyKo: ko.body,
      });
      backfillBackoff.delete(a.itemId);
      console.log(`[news] 번역 백필 성공 ${a.itemId}`);
    } catch (e) {
      console.warn(`[news] 번역 백필 실패 ${a.itemId}:`, e instanceof Error ? e.message : e);
    }
  }
}

export async function runNewsPoll(client: Client): Promise<void> {
  for (const source of NEWS_SOURCES) {
    try {
      if (source === "jp") await pollJp(client);
      else if (source === "x") await pollX(client);
      else await pollSource(client, source);
    } catch (e) {
      console.error(`[news] ${source} 폴링 실패:`, e instanceof Error ? e.message : e);
    }
  }
  await backfillTranslations();
}

// 버튼: news:<src|ko>:<글번호>
export async function handleNewsButton(interaction: ButtonInteraction): Promise<void> {
  const [, mode, key] = interaction.customId.split(":");
  if (!key) return;
  // 원문/번역 보기는 모두가 볼 수 있게 공개로 응답한다(ephemeral 아님).
  await interaction.deferReply();
  const article = await getNewsArticle("jp", itemIdOfPostKey(key)) as
    { title: string; titleKo: string; url: string; body: string; bodyKo: string } | null;
  if (!article) {
    // 보관 기간이 지났거나 이 봇이 게시하지 않은 공지.
    await interaction.editReply({ content: msg("news.detailExpired") });
    return;
  }
  const translated = mode === "ko";
  const text = translated ? article.bodyKo : article.body;
  if (!text) {
    // 번역 보기인데 번역본이 아직 없으면(게시 시 실패 → 백필 대기/실패) 원문은 있으므로
    // "준비 중" 안내로 구분한다. 원문 자체가 없을 때만 "본문 없음".
    const pending = translated && !!article.body;
    await interaction.editReply({
      content: msg(pending ? "news.translationPending" : "news.detailEmpty", { url: article.url }),
    });
    return;
  }
  // 본문은 제목·소제목·곡 재킷·그림을 살린 카드로 보여 준다. 길면 메시지 여러 개로 잇는다.
  const [first, ...rest] = newsDetailMessages({
    title: (translated && article.titleKo) || article.title,
    url: article.url,
    body: text,
    translated,
    accent: SOURCE_COLOR.jp,
  });
  await interaction.editReply(first);
  for (const more of rest) await interaction.followUp(more);
}

async function pruneArticles(): Promise<void> {
  try {
    const removed = await pruneNewsArticles(ARTICLE_RETENTION_MS) as number;
    if (removed > 0) console.log(`[news] 보관 기간 지난 공지 본문 ${removed}건 정리`);
  } catch (e) {
    console.error("[news] 본문 정리 실패:", e instanceof Error ? e.message : e);
  }
}

export function startNewsPoller(client: Client): void {
  void runNewsPoll(client);
  void pruneArticles();
  setInterval(() => void pruneArticles(), ARTICLE_PRUNE_INTERVAL_MS);
  const tick = (): void => {
    void runNewsPoll(client);
    setTimeout(tick, NEWS_POLL_INTERVAL_MS + Math.floor(Math.random() * POLL_JITTER_MS));
  };
  setTimeout(tick, NEWS_POLL_INTERVAL_MS + Math.floor(Math.random() * POLL_JITTER_MS));
}
