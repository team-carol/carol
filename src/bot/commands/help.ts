/**
 * /도움말: 인사(봇 아바타·서비스 버전) → 묶음(`HELP_GROUPS`)마다 아이콘 + 제목과 인용 막대 안 "명령 멘션 - 설명" 한 줄씩 →
 * 초대 링크 버튼 → 작은 글. 2026-12-10 사용자가 다른 봇 두 개의 도움말을 보여 주며 "이렇게 다듬어지면 좋겠다"고 해서 이 모양이다.
 * 명령 이름·설명은 /관리 → 명령어에서 바꾼 값 그대로(src/commandOverrides.ts — 사용자가 배포봇에서 설명을 모두 다듬어 두었다). 본인에게만 보인다.
 */
import {
  SlashCommandBuilder, ChatInputCommandInteraction, ContainerBuilder, MessageFlags, SeparatorSpacingSize, SectionBuilder,
  ApplicationCommandOptionType, ActionRowBuilder, ButtonBuilder, ButtonStyle,
} from "discord.js";
import { color as BRAND, toInt } from "@team-carol/design-system";
import { msg } from "../../messages";
import { getCommandDefinitions, getCommandOverride, orderedOptions, type CommandJson } from "../../commandOverrides";
import { commandMention } from "../utils/commandMention";
import { isConfigured as issueConfigured } from "../issueApi";
import { getBaseUrl } from "../../web";
import { PORT } from "../../config";
import { appVersion } from "../../version";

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
export interface HelpOptions {
  /** /문의 설정이 없으면 숨긴다. */
  hideReport?: boolean;
  /** 제목 옆 봇 아바타. */
  avatarUrl?: string | null;
  /** 서비스 버전(기본: 지금 버전). */
  version?: string;
  /** 초대 링크 버튼 주소. 없으면 버튼 없음. */
  inviteUrl?: string | null;
}

/** 명령 하나의 줄. 하위 명령이 있으면(예: /마이시프트 연동·해제) 하위 명령마다 한 줄. 설명은 /관리에서 바꾼 값이 먼저. */
function rows(def: Def, guildId: string | null): string[] {
  const o = getCommandOverride(def.key);
  const subs = orderedOptions(def.json, o).filter((op) => op.type === ApplicationCommandOptionType.Subcommand);
  if (subs.length) {
    return subs.map((s) => msg("help.row", { command: commandMention(def.key, s.name, guildId), description: s.description }));
  }
  return [msg("help.row", { command: commandMention(def.key, undefined, guildId), description: o?.description || def.json.description })];
}

/** 도움말 카드. defs 는 등록한 명령 정의(기본값), guildId 는 멘션을 누를 수 있는지 가리는 데 쓴다. */
export function helpContainer(defs: readonly Def[], guildId: string | null, opts: HelpOptions = {}): ContainerBuilder {
  const byKey = new Map(defs.filter((d) => !HIDDEN.has(d.key) && !(opts.hideReport && d.key === "문의")).map((d) => [d.key, d]));
  const listed = new Set(HELP_GROUPS.flatMap((g) => g.keys));
  const intro = [msg("help.title"), msg("help.intro", { version: opts.version ?? appVersion() })].join("\n");
  const container = new ContainerBuilder().setAccentColor(toInt(BRAND.accent));
  if (opts.avatarUrl) {
    container.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents((t) => t.setContent(intro)).setThumbnailAccessory((th) => th.setURL(opts.avatarUrl!)),
    );
  } else {
    container.addTextDisplayComponents((t) => t.setContent(intro));
  }
  container.addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small));
  HELP_GROUPS.forEach((g, gi) => {
    const keys = [...g.keys];
    // 묶음에 넣지 않은 새 명령은 마지막 묶음 끝에(목록에서 빠지지 않게).
    if (gi === HELP_GROUPS.length - 1) keys.push(...[...byKey.keys()].filter((k) => !listed.has(k)));
    const lines = keys.flatMap((k) => (byKey.has(k) ? rows(byKey.get(k)!, guildId) : []));
    if (!lines.length) return;
    container.addTextDisplayComponents((t) => t.setContent([msg(`help.group.${g.id}`), ...lines].join("\n")));
  });
  container.addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small));
  if (opts.inviteUrl) {
    container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(opts.inviteUrl).setLabel(msg("help.invite")),
    ));
  }
  return container.addTextDisplayComponents((t) => t.setContent(msg("help.footer")));
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const base = getBaseUrl(PORT);
  const card = helpContainer(getCommandDefinitions(), interaction.guildId, {
    hideReport: !issueConfigured(),
    avatarUrl: interaction.client.user.displayAvatarURL(),
    inviteUrl: /^https?:\/\//.test(base) ? `${base}/invite` : null,
  });
  await interaction.reply({
    components: [card],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}
