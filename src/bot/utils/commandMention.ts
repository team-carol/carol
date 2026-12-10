/**
 * 명령어 멘션(`</이름 하위:ID>` — 누르면 그 명령이 입력창에 들어간다). /도움말·서버 입장 인사(src/bot/welcome.ts)가 쓴다.
 * 이름은 /관리에서 바꿀 수 있어(src/commandOverrides.ts) 등록할 때(index.ts syncCommands) 디스코드가 돌려준 ID·이름을 기억해 둔다.
 */
import { getCommandOverride } from "../../commandOverrides";

/** 명령 키(코드의 원래 이름) → 지금 디스코드에 올라가 있는 ID·이름. */
let live = new Map<string, { id: string; name: string }>();
/** 길드 명령으로 올렸으면(개발 봇) 그 서버 id. 다른 서버에서는 멘션이 눌리지 않는다. */
let scopedGuildId: string | null = null;

export function setLiveCommands(map: Map<string, { id: string; name: string }>, guildId: string | null): void {
  live = map;
  scopedGuildId = guildId;
}

/**
 * 명령 멘션. sub 는 하위 명령의 원래 이름(바꾼 이름이 있으면 그 이름으로 쓴다).
 * ID 를 모르거나 그 서버에 없는 명령(개발 봇의 길드 명령)이면 눌리지 않는 `/이름 하위` 글자로.
 */
export function commandMention(key: string, sub?: string, guildId?: string | null): string {
  const c = live.get(key);
  const subName = sub ? getCommandOverride(key)?.optionNames?.[sub] ?? sub : "";
  const name = (c?.name ?? key) + (subName ? ` ${subName}` : "");
  if (!c || (scopedGuildId && guildId !== scopedGuildId)) return `\`/${name}\``;
  return `</${name}:${c.id}>`;
}
