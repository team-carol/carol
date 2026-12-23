// 공지 본문 형식. 공식 사이트 본문(HTML)을 구조만 남긴 줄 단위 글로 바꿔 저장하고(news_articles.body),
// 번역도 같은 형식을 유지시킨 뒤(body_ko), 보여 줄 때 다시 덩어리로 읽어 디스코드 화면을 짠다.
//
//   # 큰 제목            ## 작은 제목          --- 구분선          - 목록 한 줄
//   ![](이미지 주소)     ← 혼자 있으면 그림, 바로 아래에 빈 줄 없이 글이 붙으면 그 글이 그림 설명
//                          (곡 재킷 + 곡명/아티스트)
//
// 글은 마크다운이 아니라 그냥 글이다(굵게·링크 표시 없음, 링크는 "글 <주소>"). 꾸밈은 보여 줄 때 입힌다.
// 예전에 저장된 본문(구조 없는 글)도 그대로 읽힌다 — 전부 글 덩어리가 된다.
import * as cheerio from "cheerio";
import type { AnyNode, Element } from "domhandler";

export type NewsBlock =
  | { kind: "heading"; level: 1 | 2; text: string }
  | { kind: "text"; text: string }
  | { kind: "image"; url: string; caption?: string }
  | { kind: "rule" };

const IMAGE_LINE = /^!\[\]\((\S+)\)$/;
const BLOCK_TAGS = new Set([
  "p", "div", "section", "article", "figure", "figcaption", "blockquote", "ul", "ol", "li",
  "table", "thead", "tbody", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "dl", "dt", "dd",
]);
// 글과 한 문단에 섞인 그림은 대개 장식(저작권 로고 등)이다. 이만큼 넓거나 본문 그림 표시가 있을 때만 살린다.
const INLINE_IMAGE_MIN_WIDTH = 200;

function clean(text: string): string {
  return text
    .replace(/[ \t\u00a0\u3000]+/g, " ")
    .split("\n").map((l) => l.trim()).join("\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function isElement(n: AnyNode): n is Element {
  return n.type === "tag";
}

function imageUrl(el: Element): string | null {
  const src = (el.attribs.src ?? "").trim();
  return /^https?:\/\//i.test(src) ? src : null;
}

function isContentImage(el: Element): boolean {
  const width = Number(el.attribs.width);
  return /\bwp-image-\d+\b/.test(el.attribs.class ?? "") || (Number.isFinite(width) && width >= INLINE_IMAGE_MIN_WIDTH);
}

/** 인라인 글. <br> 은 줄바꿈, 링크는 "글 <주소>", 그림은 뺀다. */
function inlineText($: cheerio.CheerioAPI, node: AnyNode): string {
  if (node.type === "text") return node.data.replace(/\s+/g, " ");
  if (!isElement(node)) return "";
  if (node.name === "br") return "\n";
  if (node.name === "img" || node.name === "script" || node.name === "style") return "";
  const inner = node.children.map((c) => inlineText($, c)).join("");
  if (node.name === "a") {
    const href = (node.attribs.href ?? "").trim();
    const label = clean(inner);
    if (/^https?:\/\//i.test(href)) {
      if (!label || label === href) return `<${href}>`;
      return `${label} <${href}>`;
    }
  }
  // 표 칸은 한 줄에 " | " 로 잇는다.
  if (node.name === "td" || node.name === "th") return inner + " | ";
  return inner;
}

function hasBlockChild(el: Element): boolean {
  return el.children.some((c) => isElement(c) && BLOCK_TAGS.has(c.name));
}

function walk($: cheerio.CheerioAPI, el: Element, out: NewsBlock[]): void {
  const name = el.name;
  if (name === "script" || name === "style") return;
  const cls = el.attribs.class ?? "";
  if (name === "hr" || /\bhrLine\b/.test(cls)) { out.push({ kind: "rule" }); return; }
  if (/\bsns(Bottom|Box)\b/.test(cls)) return;

  // 재킷 칸: 그림 + 곡명/아티스트. 글이 있으면 첫 그림의 설명으로 붙인다.
  if (/\bjacketBox\b/.test(cls)) {
    const urls = $(el).find("img").toArray().map(imageUrl).filter((u): u is string => !!u);
    const caption = clean(el.children.map((c) => inlineText($, c)).join("\n"));
    urls.forEach((url, i) => out.push(i === 0 && caption ? { kind: "image", url, caption } : { kind: "image", url }));
    if (!urls.length && caption) out.push({ kind: "text", text: caption });
    return;
  }

  if (/^h[1-6]$/.test(name)) {
    const text = clean(inlineText($, el)).replace(/\n/g, " ");
    if (text) out.push({ kind: "heading", level: name === "h1" ? 1 : 2, text });
    return;
  }

  if (name === "img") {
    const url = imageUrl(el);
    if (url) out.push({ kind: "image", url });
    return;
  }

  if (name === "tr") {
    const text = clean(inlineText($, el)).replace(/\s*\|\s*$/gm, "");
    if (text) out.push({ kind: "text", text: text.replace(/\n/g, " ") });
    return;
  }

  if (!hasBlockChild(el)) {
    // 문단: 글 + (있으면) 그림.
    const text = clean(inlineText($, el));
    const images = $(el).find("img").toArray();
    for (const img of images) {
      const url = imageUrl(img);
      if (url && (!text || isContentImage(img))) out.push({ kind: "image", url });
    }
    if (text) out.push({ kind: "text", text: name === "li" ? text.split("\n").map((l, i) => (i ? "  " : "- ") + l).join("\n") : text });
    return;
  }

  // 덩어리를 품은 상자: 사이에 낀 맨 글도 문단으로 친다.
  let loose = "";
  const flush = (): void => {
    const text = clean(loose);
    if (text) out.push({ kind: "text", text });
    loose = "";
  };
  for (const child of el.children) {
    if (isElement(child) && (BLOCK_TAGS.has(child.name) || child.name === "img")) { flush(); walk($, child, out); }
    else loose += inlineText($, child);
  }
  flush();
}

/** 이어진 목록 줄은 한 덩어리로, 이어진 구분선은 하나로 합친다. */
function tidy(blocks: NewsBlock[]): NewsBlock[] {
  const out: NewsBlock[] = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (b.kind === "rule" && (!prev || prev.kind === "rule")) continue;
    if (b.kind === "text" && prev?.kind === "text" && b.text.startsWith("- ") && prev.text.startsWith("- ")) {
      prev.text += "\n" + b.text;
      continue;
    }
    out.push(b);
  }
  while (out.length && out[out.length - 1].kind === "rule") out.pop();
  return out;
}

export function htmlToNewsBlocks(html: string): NewsBlock[] {
  const $ = cheerio.load(`<div id="news-root">${html}</div>`);
  const root = $("#news-root").get(0);
  const out: NewsBlock[] = [];
  if (root) walk($, root, out);
  return tidy(out);
}

export function serializeNewsBlocks(blocks: readonly NewsBlock[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.kind === "heading") parts.push(`${b.level === 1 ? "#" : "##"} ${b.text}`);
    else if (b.kind === "rule") parts.push("---");
    else if (b.kind === "image") parts.push(`![](${b.url})` + (b.caption ? "\n" + b.caption : ""));
    // 그림 줄 바로 아래에 붙은 글은 설명으로 읽히므로, 글 덩어리 안에는 빈 줄을 두지 않는다.
    else parts.push(b.text.replace(/\n{2,}/g, "\n"));
  }
  return parts.join("\n\n");
}

/** 공식 사이트 본문 HTML → 저장 형식(위 설명). */
export function htmlToNewsBody(html: string): string {
  return serializeNewsBlocks(htmlToNewsBlocks(html));
}

/** 저장 형식 → 덩어리. 빈 줄로 나뉜 묶음 하나가 덩어리 하나(그림 줄은 묶음 안에서도 따로 선다). */
export function parseNewsBody(body: string): NewsBlock[] {
  const out: NewsBlock[] = [];
  for (const chunk of body.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    let lines = chunk.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
    while (lines.length) {
      const first = lines[0].trim();
      const img = IMAGE_LINE.exec(first);
      if (img) {
        // 다음 그림 줄 전까지가 이 그림의 설명.
        let end = 1;
        while (end < lines.length && !IMAGE_LINE.test(lines[end].trim())) end++;
        const caption = lines.slice(1, end).join("\n").trim();
        out.push(caption ? { kind: "image", url: img[1], caption } : { kind: "image", url: img[1] });
        lines = lines.slice(end);
        continue;
      }
      if (first === "---" && lines.length === 1) { out.push({ kind: "rule" }); break; }
      const head = /^(#{1,2}) +(.+)$/.exec(first);
      if (head && lines.length === 1) { out.push({ kind: "heading", level: head[1].length === 1 ? 1 : 2, text: head[2].trim() }); break; }
      // 글: 다음 그림 줄 전까지.
      let end = 1;
      while (end < lines.length && !IMAGE_LINE.test(lines[end].trim())) end++;
      out.push({ kind: "text", text: lines.slice(0, end).join("\n") });
      lines = lines.slice(end);
    }
  }
  return out;
}

/** 게시 글에 얹을 첫머리: 첫 글 덩어리들에서 limit 자까지. */
export function newsExcerpt(body: string, limit = 200): string {
  let text = "";
  for (const b of parseNewsBody(body)) {
    if (b.kind === "heading" || b.kind === "rule" || (b.kind === "image" && text)) { if (text) break; continue; }
    if (b.kind !== "text") continue;
    const piece = b.text.replace(/\s*\n\s*/g, " ").trim();
    text = text ? text + " " + piece : piece;
    if (text.length >= limit) break;
  }
  return text.length > limit ? text.slice(0, limit - 1).trimEnd() + "…" : text;
}

// ── 번역할 때 그림 줄 지키기 ──────────────────────────────────────────────────
// 주소를 그대로 보내면 길고, 번역기가 한 글자라도 바꾸면 그림이 깨진다. 짧은 자리표로 바꿔 보내고 되돌린다.
const PLACEHOLDER_LINE = /^\[\[IMG:(\d+)\]\]$/;

export function protectImages(body: string): { text: string; urls: string[] } {
  const urls: string[] = [];
  const text = body.split("\n").map((line) => {
    const m = IMAGE_LINE.exec(line.trim());
    if (!m) return line;
    urls.push(m[1]);
    return `[[IMG:${urls.length}]]`;
  }).join("\n");
  return { text, urls };
}

/** 자리표를 그림 줄로 되돌린다. 자리표가 빠졌거나 겹쳤거나 모르는 번호가 있으면 null(번역 실패로 친다). */
export function restoreImages(text: string, urls: readonly string[]): string | null {
  const used = new Set<number>();
  let bad = false;
  const out = text.split("\n").map((line) => {
    const m = PLACEHOLDER_LINE.exec(line.trim());
    if (!m) {
      if (/\[\[IMG:\d+\]\]/.test(line)) bad = true;   // 줄 안에 섞여 들어감
      return line;
    }
    const n = Number(m[1]);
    if (n < 1 || n > urls.length || used.has(n)) { bad = true; return line; }
    used.add(n);
    return `![](${urls[n - 1]})`;
  }).join("\n");
  return bad || used.size !== urls.length ? null : out;
}
