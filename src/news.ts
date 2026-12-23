// maimai 공식 사이트 공지 폴링.
//   jp   : info-maimai.sega.jp 의 공지 목록(공식 사이트가 쓰는 JSON, 캐시 없음) + 글 페이지(본문).
//          목록을 못 받으면 WordPress RSS(제목·링크·요약·본문)로 대신한다 — RSS 는 CDN 이 길게 캐시해
//          새 공지가 몇 시간씩 늦게 보인다(2026-12-23 실측: 두 사본이 17.7시간·11.9시간 전 것).
//   intl : maimai.sega.com 의 배너 캐러셀 JSON (이미지만)
// RSS 와 intl 은 ETag/Last-Modified 를 주므로 조건부 요청으로 변경 없을 땐 0바이트로 끝난다.
import * as cheerio from "cheerio";
import { htmlToNewsBody } from "./newsBody";

// 서버가 채널을 지정해 받아 볼 수 있는 출처. x 는 공식 X 계정(src/xNews.ts)이고 나머지는 공식 사이트다.
export const NEWS_SOURCES = ["jp", "intl", "x"] as const;
export type NewsSource = (typeof NEWS_SOURCES)[number];
/** 이 파일이 직접 읽는 공식 사이트 출처. */
export type SiteSource = Exclude<NewsSource, "x">;
export function isNewsSource(v: string): v is NewsSource {
  return (NEWS_SOURCES as readonly string[]).includes(v);
}

export interface NewsItem {
  /** 중복 게시 판정 키. jp=guid, intl=배너 image 경로 */
  id: string;
  title?: string;
  url?: string;
  summary?: string;
  /** 공지 본문 전문. jp 만. 구조를 남긴 줄 단위 글(src/newsBody.ts 형식). */
  body?: string;
  imageUrl?: string;
  publishedAt?: number;
}

export interface NewsFetchResult {
  notModified: boolean;
  items: NewsItem[];
  etag: string;
  lastModified: string;
}

export const SOURCE_URL: Record<SiteSource, string> = {
  jp: "https://info-maimai.sega.jp/feed/",
  intl: "https://maimai.sega.com/assets/data/banners.json",
};

// 배너 이미지 URL 조립 규칙은 사이트의 top.js 와 동일하다:
//   "/assets/img/download/pop" + banners.json 의 image + ".jpg"
// (image 자체가 "/download/2026-09-04-2/pop" 형태라 경로가 겹쳐 보이지만 이게 맞다)
const INTL_IMAGE_PREFIX = "https://maimai.sega.com/assets/img/download/pop";
const INTL_IMAGE_SUFFIX = ".jpg";

const FETCH_TIMEOUT_MS = 15000;
const USER_AGENT = "carolbot/1.0 (+https://github.com/team-carol/carol)";

function textOf(html: string, limit: number): string {
  const text = cheerio.load(html).root().text().replace(/\s+/g, " ").trim();
  return text.length > limit ? text.slice(0, limit - 1) + "…" : text;
}

export function parseJpFeed(xml: string): NewsItem[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const items: NewsItem[] = [];
  $("item").each((_, el) => {
    const item = $(el);
    const id = item.find("guid").first().text().trim() || item.find("link").first().text().trim();
    if (!id) return;
    const published = Date.parse(item.find("pubDate").first().text().trim());
    items.push({
      id,
      title: item.find("title").first().text().trim(),
      url: item.find("link").first().text().trim(),
      summary: textOf(item.find("description").first().text(), 300),
      body: htmlToNewsBody(item.find("content\\:encoded").first().text() || item.find("description").first().text()),
      publishedAt: Number.isFinite(published) ? published : undefined,
    });
  });
  return items;
}

// ── 내수판 공지 목록 ─────────────────────────────────────────────────────────
// 공식 사이트(maimai.sega.jp)가 공지 목록에 쓰는 주소. CDN 캐시를 타지 않아 올라온 즉시 보인다.
// 대신 2019년부터의 공지 전체(약 200KB)를 매번 통째로 주고 조건부 요청(ETag)도 크기 제한도 없다
// (per_page·count·limit 를 붙여도 같다, 2026-12-23 확인). 원본 서버가 매번 새로 만드는 응답이므로
// 자주 부르지 말 것 — 폴러가 10분에 한 번만 부른다(JP_LIST_MIN_INTERVAL_MS).
export const JP_LIST_URL = "https://info-maimai.sega.jp/wp-json/thistheme/v1/articlesRest";
const LIST_TIMEOUT_MS = 20000;

/** 글 번호 → RSS guid 와 같은 꼴의 id. 예전에 RSS 로 본 공지와 같은 id 가 되어 다시 올라가지 않는다. */
export function jpItemId(postNo: string): string {
  return `https://info-maimai.sega.jp/?p=${postNo}`;
}

/** 목록 JSON → 최신순 그대로의 공지 전체(본문은 없다). 글 번호를 못 읽는 항목은 건너뛴다. */
export function parseJpList(json: string): NewsItem[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error("목록이 배열이 아님");
  const items: NewsItem[] = [];
  for (const row of parsed) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const url = typeof r.permalink === "string" ? r.permalink.trim() : "";
    const postNo = /^https:\/\/info-maimai\.sega\.jp\/(\d+)\/?$/.exec(url)?.[1];
    if (!postNo) continue;
    const title = typeof r.title === "string" ? r.title.trim() : "";
    const thumbnail = typeof r.thumbnail === "string" && /^https?:\/\//.test(r.thumbnail) ? r.thumbnail : undefined;
    items.push({ id: jpItemId(postNo), title, url, imageUrl: thumbnail });
  }
  return items;
}

export async function fetchJpList(): Promise<NewsItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIST_TIMEOUT_MS);
  try {
    const res = await fetch(JP_LIST_URL, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const items = parseJpList(await res.text());
    // 빈 목록은 정상일 수 없다(수백 건이 온다). 형식이 바뀐 것으로 보고 RSS 로 넘긴다.
    if (!items.length) throw new Error("목록에서 공지를 읽지 못함");
    return items;
  } finally {
    clearTimeout(timer);
  }
}

/** 글 페이지 HTML → 본문(저장 형식)과 대표 이미지(og:image). */
export function parseArticlePage(html: string): { body: string; imageUrl?: string } {
  const $ = cheerio.load(html);
  const area = $(".newsArea-body .maiMd").first();
  const bodyHtml = (area.length ? area : $(".newsArea-body").first()).html() ?? "";
  const hit = OG_IMAGE.exec(html) ?? OG_IMAGE_REVERSED.exec(html);
  return { body: htmlToNewsBody(bodyHtml), imageUrl: hit?.[1] };
}

/** 새 공지의 글 페이지를 받아 본문과 대표 이미지를 꺼낸다. 새 글은 CDN 에 아직 없어 원본에서 바로 온다. */
export async function fetchArticle(url: string): Promise<{ body: string; imageUrl?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "text/html", "accept-encoding": "identity" },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseArticlePage(await res.text());
  } finally {
    clearTimeout(timer);
  }
}

export function parseIntlBanners(json: string): NewsItem[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  const items: NewsItem[] = [];
  for (const row of parsed) {
    if (!row || typeof row !== "object") continue;
    const image = "image" in row && typeof row.image === "string" ? row.image.trim() : "";
    if (!image) continue;
    items.push({ id: image, imageUrl: INTL_IMAGE_PREFIX + image + INTL_IMAGE_SUFFIX });
  }
  return items;
}

// CloudFront 는 Accept-Encoding 별로 캐시를 나눠 갖고 TTL 이 길다. 한쪽 변형만
// 수십 시간 낡은 채로 남는 일이 실제로 있다(실측: gzip 19.4h / identity 0.4h).
// Cache-Control: no-cache 도 쿼리스트링 캐시버스터도 무시되므로, 두 변형을 모두
// 물어보고 Last-Modified 가 더 최신인 응답을 쓴다.
// intl 은 항상 age=0 으로 내려와 변형을 나눌 필요가 없다.
const SOURCE_ENCODINGS: Record<SiteSource, readonly string[]> = {
  jp: ["identity", "gzip"],
  intl: [""],
};

interface VariantResult {
  notModified: boolean;
  body: string;
  etag: string;
  lastModified: string;
}

async function requestVariant(
  source: SiteSource,
  encoding: string,
  prev?: { etag?: string; lastModified?: string } | null,
  useEtag = true,
): Promise<VariantResult> {
  const headers: Record<string, string> = { "user-agent": USER_AGENT, accept: "*/*" };
  if (encoding) headers["accept-encoding"] = encoding;
  // 변형마다 ETag 가 달라, 여러 변형을 볼 땐 날짜 기반 검증자만 쓴다.
  if (useEtag && prev?.etag) headers["if-none-match"] = prev.etag;
  if (prev?.lastModified) headers["if-modified-since"] = prev.lastModified;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(SOURCE_URL[source], { headers, signal: controller.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
  const etag = res.headers.get("etag") ?? "";
  const lastModified = res.headers.get("last-modified") ?? "";
  if (res.status === 304) return { notModified: true, body: "", etag, lastModified };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { notModified: false, body: await res.text(), etag, lastModified };
}

// 내수판 목록에 보이는 대표 이미지는 WordPress 의 featured image 라 RSS 에 없다
// (content:encoded 의 첫 이미지는 본문 삽화라 다른 그림이다). 글 페이지의 og:image 를 쓴다.
// 새로 게시할 항목에 대해서만 부르므로 폴링 비용에는 영향이 없다.
const OG_IMAGE = /<meta[^>]+(?:property|name)=["']og:image["'][^>]*content=["']([^"']+)["']/i;
const OG_IMAGE_REVERSED = /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']og:image["']/i;

export async function fetchArticleImage(url: string): Promise<string | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "text/html", "accept-encoding": "identity" },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!res.ok) return undefined;
    const html = await res.text();
    const hit = OG_IMAGE.exec(html) ?? OG_IMAGE_REVERSED.exec(html);
    return hit?.[1];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 조건부 요청으로 출처를 읽는다. 변경이 없으면 notModified=true 로 즉시 반환.
 * items 는 오래된 것부터(게시 순서대로) 정렬해 돌려준다.
 */
export async function fetchNews(
  source: SiteSource,
  prev?: { etag?: string; lastModified?: string } | null,
): Promise<NewsFetchResult> {
  const encodings = SOURCE_ENCODINGS[source];
  const settled = await Promise.allSettled(
    encodings.map((enc) => requestVariant(source, enc, prev, encodings.length === 1)),
  );
  const fresh = settled
    .filter((r): r is PromiseFulfilledResult<VariantResult> => r.status === "fulfilled")
    .map((r) => r.value)
    .filter((r) => !r.notModified);

  // 전부 304 거나 전부 실패. 하나라도 성공했으면(=304) 변경 없음으로 본다.
  if (!fresh.length) {
    if (settled.every((r) => r.status === "rejected")) {
      throw settled[0].status === "rejected" ? settled[0].reason : new Error("fetch failed");
    }
    return { notModified: true, items: [], etag: prev?.etag ?? "", lastModified: prev?.lastModified ?? "" };
  }

  // 낡은 엣지가 준 오래된 복사본을 쓰지 않도록 Last-Modified 최신순으로 고른다.
  fresh.sort((a, b) => (Date.parse(b.lastModified) || 0) - (Date.parse(a.lastModified) || 0));
  const best = fresh[0];
  const items = source === "jp" ? parseJpFeed(best.body) : parseIntlBanners(best.body);
  // 두 출처 모두 최신순으로 내려주므로 뒤집어 오래된 것부터 게시되게 한다.
  return { notModified: false, items: items.reverse(), etag: best.etag, lastModified: best.lastModified };
}
