import {
  SlashCommandBuilder, ChatInputCommandInteraction, EmbedBuilder,
  MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle,
} from "discord.js";
import { getStoredFriendCode, getUserSyncToken, getOptionSnapshots, listOptionPresets } from "../../storage";
import { getBaseUrl } from "../../web";
import { PORT } from "../../config";
import { msg } from "../../messages";
import { color as BRAND, toInt } from "@team-carol/design-system";
import { OPTION_PRESET_MAX } from "../../web/optionPreset";

// /게임설정: 웹 게임 설정 페이지(/options) 링크 안내. 적용은 웹/북마클릿에서 한다(봇은 DX NET 세션이 없다).
export const data = new SlashCommandBuilder()
  .setName("게임설정")
  .setDescription("게임 옵션을 프리셋으로 저장하고, maimai DX 넷에서 바로 적용할 수 있습니다.");

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const userId = interaction.user.id;
  // 게임 설정은 캐롤봇 북마클릿이 모은다. maishift 연동과 상관없이 북마클릿을 쓴 적이 있으면 연다.
  if (!await getStoredFriendCode(userId)) {
    await interaction.reply({ content: msg("common.noBookmarklet"), flags: MessageFlags.Ephemeral });
    return;
  }
  const url = `${getBaseUrl(PORT)}/options?code=${await getUserSyncToken(userId)}`;
  const [snapshots, presets] = await Promise.all([getOptionSnapshots(userId), listOptionPresets(userId)]);
  const current = snapshots.length
    ? snapshots.map((s) => msg("gameOptions.currentLine", { server: s.server === "jp" ? "JP" : "INTERNATIONAL", time: `<t:${Math.floor(s.syncedAt / 1000)}:R>` })).join("\n")
    : msg("gameOptions.currentNone");
  const embed = new EmbedBuilder()
    .setTitle(msg("gameOptions.title"))
    .setColor(toInt(BRAND.accent))
    .setDescription(msg("gameOptions.description"))
    .addFields(
      { name: msg("gameOptions.currentField"), value: current },
      { name: msg("gameOptions.presetField"), value: msg("gameOptions.presetValue", { count: presets.length, max: OPTION_PRESET_MAX }) },
    );
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setLabel(msg("gameOptions.openButton")).setStyle(ButtonStyle.Link).setURL(url).setEmoji("🎮"),
  );
  await interaction.reply({ embeds: [embed], components: [row], flags: MessageFlags.Ephemeral });
}
