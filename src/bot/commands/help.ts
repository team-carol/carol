/**
 * /도움말: 명령어를 묶음별로 한 줄씩(누르면 입력창에 들어가는 명령 멘션 + 설명). 서버 입장 인사(src/bot/welcome.ts)가 이 명령을 안내한다.
 * 이름·설명은 /관리 → 명령어에서 바꾼 값을 그대로 보여 준다(src/commandOverrides.ts). 본인에게만 보인다.
 */
import {
  SlashCommandBuilder, ChatInputCommandInteraction, ContainerBuilder, MessageFlags, SeparatorSpacingSize,
  ApplicationCommandOptionType,
} from "discord.js";
import { color as BRAND, toInt } from "@team-carol/design-system";
import { msg } from "../../messages";
import { getCommandDefinitions, getCommandOverride, orderedOptions, type CommandJson } from "../../commandOverrides";
import { commandMention } from "../utils/commandMention";
import { isConfigured as issueConfigured } from "../issueApi";

export const data = new SlashCommandBuilder()
  .setName("도움말")
  .setDescription("캐롤봇 명령어 안내");

/** 묶음(제목 `help.group.<id>`)과 그 안의 명령 키(코드의 원래 이름) 순서. 여기 없는 새 명령은 마지막 묶음 끝에 붙는다. */
export const HELP_GROUPS: readonly { id: "start" | "records" | "songs" | "server"; keys: readonly string[] }[] = [
  { id: "start", keys: ["마이시프트", "북마클릿", "설정", "게임설정"] },
  { id: "records", keys: ["프로필", "레이팅표", "성과", "히스토리", "검색", "플레이트", "플레이리스트", "목표", "서클", "지방", "스탬프", "사진관"] },
  { id: "songs", keys: ["곡추천", "랜덤", "운세", "보면", "레이팅계산기"] },
  { id: "server", keys: ["공지설정", "상태", "문의", "도움말"] },
];
/** 운영자 서버 전용(/관리)은 보여 주지 않는다. */
const HIDDEN = new Set(["관리"]);

type Def = { key: string; json: CommandJson };

/** 명령 하나의 줄. 하위 명령이 있으면(예: /마이시프트 연동·해제) 하위 명령마다 한 줄. */
function rows(def: Def, guildId: string | null): string[] {
  const o = getCommandOverride(def.key);
  const subs = orderedOptions(def.json, o).filter((op) => op.type === ApplicationCommandOptionType.Subcommand);
  if (subs.length) {
    return subs.map((s) => msg("help.row", { command: commandMention(def.key, s.name, guildId), description: s.description }));
  }
  return [msg("help.row", { command: commandMention(def.key, undefined, guildId), description: o?.description || def.json.description })];
}

/** 도움말 카드. defs 는 등록한 명령 정의(기본값), guildId 는 멘션을 누를 수 있는지 가리는 데 쓴다. */
export function helpContainer(defs: readonly Def[], guildId: string | null, opts: { hideReport?: boolean } = {}): ContainerBuilder {
  const byKey = new Map(defs.filter((d) => !HIDDEN.has(d.key) && !(opts.hideReport && d.key === "문의")).map((d) => [d.key, d]));
  const listed = new Set(HELP_GROUPS.flatMap((g) => g.keys));
  const container = new ContainerBuilder()
    .setAccentColor(toInt(BRAND.accent))
    .addTextDisplayComponents((t) => t.setContent(msg("help.title")))
    .addTextDisplayComponents((t) => t.setContent(msg("help.intro", { start: commandMention("마이시프트", "연동", guildId) })));
  HELP_GROUPS.forEach((g, gi) => {
    const keys = [...g.keys];
    // 묶음에 넣지 않은 새 명령은 마지막 묶음 끝에(목록에서 빠지지 않게).
    if (gi === HELP_GROUPS.length - 1) keys.push(...[...byKey.keys()].filter((k) => !listed.has(k)));
    const lines = keys.flatMap((k) => (byKey.has(k) ? rows(byKey.get(k)!, guildId) : []));
    if (!lines.length) return;
    container
      .addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents((t) => t.setContent([msg(`help.group.${g.id}`), ...lines].join("\n")));
  });
  return container;
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const card = helpContainer(getCommandDefinitions(), interaction.guildId, { hideReport: !issueConfigured() });
  await interaction.reply({
    components: [card],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}
