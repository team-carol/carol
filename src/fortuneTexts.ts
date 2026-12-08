/**
 * /운세 운세 문장(한마디·행운의 버튼·행운의 색·조심할 것). 2026-12-08 사용자가 관리 페이지에서 따로 탭으로 고치고 개수도 바꿀 수
 * 있게 해 달라고 했다 — /관리 → 운세 문장(src/web/fortuneTextsAdminPage.ts, fortune_texts 테이블).
 *
 * 묶음마다 문장 목록을 한 행(JSON 배열)으로 두고, 저장한 적 없는(또는 비워서 되돌린) 묶음은 기본 문장(src/fortuneTextDefaults.ts)을 쓴다.
 * 고르는 쪽(src/fortune.ts fortuneLuck)은 날짜·구간 시드로 목록 길이 안에서 고르므로, 문장을 더하거나 빼면 그날 운세도 바뀐다.
 * 카드에 넣을 때 앞에 아이콘·인용 막대를 붙이는 것은 봇 문구(fortune.luckLine.*)다. 가운뎃점(·)은 쓰지 않는다(사용자 요청).
 */
import { listFortuneTexts, setFortuneTexts } from "./storage";
import {
  DEFAULT_FORTUNE_TEXTS, FORTUNE_TEXT_KINDS, isFortuneTextKind, cleanFortuneTexts, validateFortuneTexts,
  type FortuneTextKind, type FortuneTextPools,
} from "./fortuneTextDefaults";

export * from "./fortuneTextDefaults";

const overrides = new Map<FortuneTextKind, string[]>();

/** 지금 쓰는 문장(관리 페이지에서 저장한 것, 없으면 기본 문장). */
export function fortuneTexts(kind: FortuneTextKind): readonly string[] {
  return overrides.get(kind) ?? DEFAULT_FORTUNE_TEXTS[kind];
}

export function fortuneTextPools(): FortuneTextPools {
  return Object.fromEntries(FORTUNE_TEXT_KINDS.map((k) => [k, fortuneTexts(k)])) as Record<FortuneTextKind, readonly string[]>;
}

/** 관리 페이지에서 저장했는지(기본 문장을 쓰고 있으면 false). */
export function isCustomFortuneText(kind: FortuneTextKind): boolean {
  return overrides.has(kind);
}

export async function loadFortuneTexts(): Promise<void> {
  const rows = await listFortuneTexts();
  overrides.clear();
  for (const r of rows) {
    if (!isFortuneTextKind(r.kind)) continue;
    try {
      const lines = cleanFortuneTexts(JSON.parse(r.lines) as string[]);
      if (lines.length && !validateFortuneTexts(r.kind, lines)) overrides.set(r.kind, lines);
    } catch {
      console.error("[운세] 운세 문장을 읽지 못했습니다:", r.kind);
    }
  }
  if (overrides.size) console.log(`[운세] 운세 문장 ${overrides.size}묶음을 관리 페이지 값으로 씀`);
}

/** 저장하고 바로 쓴다. 빈 목록이면 기본 문장으로 되돌린다. 저장 뒤 쓰는 문장을 돌려준다. */
export async function saveFortuneTexts(kind: FortuneTextKind, lines: readonly string[]): Promise<readonly string[]> {
  const clean = cleanFortuneTexts(lines);
  await setFortuneTexts(kind, clean.length ? JSON.stringify(clean) : null);
  if (clean.length) overrides.set(kind, clean);
  else overrides.delete(kind);
  return fortuneTexts(kind);
}
