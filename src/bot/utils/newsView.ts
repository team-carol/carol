// 공지 본문 보기(원문 / 번역). 저장된 본문(src/newsBody.ts 형식)을 Components V2 카드로 짠다:
// 제목 → 소제목·문단(주석 ※ 은 작은 글씨) → 곡은 재킷 썸네일 옆에 곡명·아티스트 → 그림은 갤러리 → 구분선.
// 메시지 하나는 글 4000자·컴포넌트 40개까지라 넘치면 다음 메시지로 잇고, 그래도 넘치면 원문 링크로 끝낸다.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryItemBuilder, MessageFlags, SectionBuilder,
  SeparatorSpacingSize, escapeMarkdown, type MessageMentionOptions,
} from "discord.js";
import { msg } from "../../messages";
import { parseNewsBody, type NewsBlock } from "../../newsBody";

// 한도(4000자·40개)보다 낮게 잡는다: 제목·꼬리말·버튼 몫과, 이스케이프로 늘어나는 글자를 남긴다.
const TEXT_BUDGET = 3400;
const COMPONENT_BUDGET = 34;
const MAX_MESSAGES = 3;
const GALLERY_MAX = 10;
// 글 하나(TextDisplay)가 너무 길면 한 덩어리가 통째로 다음 메시지로 밀리므로 이 길이에서 자른다.
const TEXT_CHUNK = 1500;

export interface NewsDetail {
  title: string;
  url: string;
  body: string;
  /** 번역본이면 꼬리말에 기계 번역 표시를 단다. */
  translated: boolean;
  accent: number;
}
export interface NewsDetailMessage {
  components: ContainerBuilder[];
  flags: MessageFlags.IsComponentsV2;
  allowedMentions: MessageMentionOptions;
}

function esc(text: string): string {
  return escapeMarkdown(text, { heading: true, numberedList: true, maskedLink: true });
}

/** 글 덩어리 → 디스코드 글. 주석(※ …, 바로 이어지는 괄호 줄)과 저작권 표시(©)는 작은 글씨, 목록 표시는 그대로. */
function textOf(block: Extract<NewsBlock, { kind: "text" | "heading" }>): string {
  if (block.kind === "heading") return block.level === 1 ? `### ${esc(block.text)}` : `**${esc(block.text)}**`;
  let inNote = false;
  return block.text.split("\n").map((line) => {
    const t = line.trim();
    if (!t) return "";
    const note = /^[※＊©]/.test(t) || /^[(（]※/.test(t) || (inNote && /^[(（]/.test(t));
    inNote = note;
    if (note) return `-# ${esc(t)}`;
    if (t.startsWith("- ")) return `- ${esc(t.slice(2))}`;
    return esc(t);
  }).filter(Boolean).join("\n");
}

/** 그림 설명(곡명·아티스트): 첫 줄을 굵게. */
function captionOf(caption: string): string {
  const [first, ...rest] = caption.split("\n").map((l) => l.trim()).filter(Boolean);
  return [`**${esc(first ?? "")}**`, ...rest.map(esc)].join("\n");
}

function splitLong(text: string): string[] {
  if (text.length <= TEXT_CHUNK) return [text];
  const out: string[] = [];
  let cur = "";
  for (const line of text.split("\n")) {
    // 한 줄이 통째로 긴 경우는 글자 수로 자른다.
    const pieces = line.length > TEXT_CHUNK ? line.match(new RegExp(`[\\s\\S]{1,${TEXT_CHUNK}}`, "g")) ?? [line] : [line];
    for (const piece of pieces) {
      if (cur && cur.length + 1 + piece.length > TEXT_CHUNK) { out.push(cur); cur = piece; }
      else cur = cur ? cur + "\n" + piece : piece;
    }
  }
  if (cur) out.push(cur);
  return out;
}

// 화면 조각: 글 / 썸네일 붙은 글 / 그림 묶음 / 구분선. cost 는 컴포넌트 수, chars 는 글자 수.
type Piece =
  | { kind: "text"; text: string }
  | { kind: "section"; text: string; url: string }
  | { kind: "gallery"; urls: string[] }
  | { kind: "rule" };

function piecesOf(blocks: readonly NewsBlock[]): Piece[] {
  const out: Piece[] = [];
  let text = "";
  let afterHeading = false;
  const flush = (): void => {
    if (!text) return;
    for (const part of splitLong(text)) out.push({ kind: "text", text: part });
    text = "";
    afterHeading = false;
  };
  for (const b of blocks) {
    if (b.kind === "heading" || b.kind === "text") {
      const t = textOf(b);
      if (!t) continue;
      // 소제목 위와 문단 사이는 한 줄 띄우고, 소제목과 바로 아래 글은 붙인다.
      text += (!text ? "" : b.kind === "text" && afterHeading ? "\n" : "\n\n") + t;
      afterHeading = b.kind === "heading";
      continue;
    }
    flush();
    if (b.kind === "rule") { if (out.length && out[out.length - 1].kind !== "rule") out.push({ kind: "rule" }); continue; }
    if (b.caption) { out.push({ kind: "section", text: captionOf(b.caption), url: b.url }); continue; }
    const prev = out[out.length - 1];
    if (prev?.kind === "gallery" && prev.urls.length < GALLERY_MAX) prev.urls.push(b.url);
    else out.push({ kind: "gallery", urls: [b.url] });
  }
  flush();
  while (out.length && out[out.length - 1].kind === "rule") out.pop();
  return out;
}

function costOf(p: Piece): { components: number; chars: number } {
  if (p.kind === "text") return { components: 1, chars: p.text.length };
  if (p.kind === "section") return { components: 3, chars: p.text.length };
  return { components: 1, chars: 0 };
}

function addPiece(container: ContainerBuilder, p: Piece): void {
  if (p.kind === "text") container.addTextDisplayComponents((t) => t.setContent(p.text));
  else if (p.kind === "section") {
    container.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents((t) => t.setContent(p.text)).setThumbnailAccessory((t) => t.setURL(p.url)),
    );
  } else if (p.kind === "gallery") container.addMediaGalleryComponents((g) => g.addItems(...p.urls.map((url) => new MediaGalleryItemBuilder().setURL(url))));
  else container.addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small));
}

/** 본문 보기 메시지들(1~MAX_MESSAGES 개). 첫 메시지는 제목으로 시작하고 마지막은 꼬리말·사이트 버튼으로 끝난다. */
export function newsDetailMessages(d: NewsDetail): NewsDetailMessage[] {
  const pieces = piecesOf(parseNewsBody(d.body));
  // 조각을 메시지에 나눠 담는다.
  const pages: Piece[][] = [[]];
  let used = { components: 0, chars: 0 };
  let truncated = false;
  for (const p of pieces) {
    const c = costOf(p);
    if (pages[pages.length - 1].length && (used.components + c.components > COMPONENT_BUDGET || used.chars + c.chars > TEXT_BUDGET)) {
      if (pages.length === MAX_MESSAGES) { truncated = true; break; }
      pages.push([]);
      used = { components: 0, chars: 0 };
    }
    // 구분선으로 메시지를 시작하지 않는다.
    if (p.kind === "rule" && !pages[pages.length - 1].length) continue;
    pages[pages.length - 1].push(p);
    used = { components: used.components + c.components, chars: used.chars + c.chars };
  }

  return pages.map((page, i) => {
    const container = new ContainerBuilder().setAccentColor(d.accent);
    if (i === 0) {
      container.addTextDisplayComponents((t) => t.setContent(`## ${esc(d.title.slice(0, 200))}`));
      if (page.length && page[0].kind !== "rule") container.addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small));
    }
    while (page.length && page[page.length - 1].kind === "rule") page.pop();
    for (const p of page) addPiece(container, p);
    if (i === pages.length - 1) {
      const foot = [
        ...(truncated ? [msg("news.truncatedNote")] : []),
        ...(d.translated ? [msg("news.machineTranslated")] : []),
      ];
      if (foot.length) {
        container.addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small));
        container.addTextDisplayComponents((t) => t.setContent(foot.map((l) => `-# ${l}`).join("\n")));
      }
      if (/^https?:\/\//.test(d.url)) {
        container.addActionRowComponents(
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setURL(d.url).setLabel(msg("news.openSite")).setStyle(ButtonStyle.Link),
          ),
        );
      }
    }
    return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [] } };
  });
}
