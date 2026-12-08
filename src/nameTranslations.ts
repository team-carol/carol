/**
 * 지방 이름·스탬프 카드 이름·mai-notes 보면 태그의 한국어 번역(/관리 → 이름 번역). 지방·스탬프는 곡명 번역과 같은 설정
 * (/설정 한국어 번역)을 따르고, 태그는 /운세 한국어 해설에 들어가므로 늘 번역을 쓴다.
 * 봇이 본 이름은 번역이 비어 있는 채로 DB 에 쌓아 두고, 운영자가 관리 화면에서 채운다(태그는 기본 번역을 넣어 둔다).
 */
import { listNameTranslations, noteNames, listStoredAreas } from "./storage";
import { DEFAULT_TAG_KO } from "./mainotes/tagNames";

export type NameKind = "area" | "stamp" | "tag";
export const NAME_KINDS: NameKind[] = ["area", "stamp", "tag"];

const translations = new Map<string, string>();
// 이미 DB 에 있는 이름. 같은 이름을 매번 INSERT 하지 않도록.
const known = new Set<string>();
const keyOf = (kind: NameKind, source: string) => `${kind}\u0000${source}`;

/**
 * 지방 이름은 "メトロポリスちほー7" 처럼 끝 번호만 다른 이름이 이어진다. 번역은 번호를 뗀 이름에 한 번만 달고,
 * 보여 줄 때 번호를 다시 붙인다.
 */
export function splitAreaName(name: string): { base: string; number: string } {
  const m = name.match(/^(.*?)\s*([0-9０-９]+)$/);
  return m && m[1] ? { base: m[1], number: m[2].replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) } : { base: name, number: "" };
}

export async function loadNameTranslations(): Promise<void> {
  const rows = await listNameTranslations();
  translations.clear();
  known.clear();
  for (const r of rows) {
    known.add(keyOf(r.kind as NameKind, r.source));
    if (r.ko) translations.set(keyOf(r.kind as NameKind, r.source), r.ko);
  }
  console.log(`[names] 이름 ${rows.length}개, 번역 ${translations.size}개 로드`);
}

/** 번역 기능 이전에 동기화한 사용자의 지방 이름까지 관리 화면에 보이도록, 저장된 지방 진행도에서 한 번 모은다. */
export async function backfillAreaNames(): Promise<void> {
  await noteAreaNames(await listStoredAreas());
}

async function note(kind: NameKind, items: { source: string; imageUrl: string; ko?: string }[]): Promise<void> {
  const fresh = new Map<string, { source: string; imageUrl: string; ko?: string }>();
  for (const it of items) if (it.source && !known.has(keyOf(kind, it.source)) && !fresh.has(it.source)) fresh.set(it.source, it);
  if (!fresh.size) return;
  await noteNames(kind, [...fresh.values()]);
  for (const s of fresh.keys()) known.add(keyOf(kind, s));
}

export function noteAreaNames(areas: { name: string; imageUrl: string }[]): Promise<void> {
  return note("area", areas.map((a) => ({ source: splitAreaName(a.name).base, imageUrl: a.imageUrl })));
}

/** 곡 스탬프 카드는 곡명 번역을 쓰므로 그 밖의 카드만 모은다. */
export function noteStampNames(cards: { displayName: string; imageUrl: string; type: string }[]): Promise<void> {
  return note("stamp", cards.filter((c) => c.type !== "SONG").map((c) => ({ source: c.displayName, imageUrl: c.imageUrl })));
}

/** mai-notes 태그 이름(일본어)을 기본 번역과 함께 쌓는다. 이미 있는 이름은 그대로(운영자가 고친 번역을 덮지 않는다). */
export function noteTagNames(names: string[]): Promise<void> {
  return note("tag", names.map((n) => ({ source: n, imageUrl: "", ko: DEFAULT_TAG_KO[n] ?? "" })));
}

/** 태그의 한국어 이름: 관리 화면 번역 → 기본 번역 → 일본어 이름. */
export function tagDisplayName(name: string): string {
  return translations.get(keyOf("tag", name)) || DEFAULT_TAG_KO[name] || name;
}

export function areaDisplayName(name: string, translate: boolean): string {
  if (!translate || !name) return name;
  const { base, number } = splitAreaName(name);
  const ko = translations.get(keyOf("area", base));
  return ko ? (number ? `${ko} ${number}` : ko) : name;
}

export function stampDisplayName(name: string, translate: boolean): string {
  return (translate && translations.get(keyOf("stamp", name))) || name;
}

export function setNameTranslationCache(kind: NameKind, source: string, ko: string): void {
  if (ko) translations.set(keyOf(kind, source), ko);
  else translations.delete(keyOf(kind, source));
}
