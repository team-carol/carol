import { SlashCommandBuilder, ChatInputCommandInteraction, MessageFlags, type RepliableInteraction } from "discord.js";
import { getCachedProfile, getUserFriendCode } from "../../storage";
import { buildProfileReply } from "../utils/embeds";
import { withTarget } from "../utils/targetLine";
import { msg } from "../../messages";
import { notRegisteredNotice } from "../utils/notRegistered";

export const data = new SlashCommandBuilder()
  .setName("프로필")
  .setDescription("자신의 maimai DX 프로필을 봅니다.")
  .addUserOption((opt) =>
    opt.setName("유저").setDescription("조회할 유저").setRequired(false),
  )
  .addStringOption((opt) =>
    opt.setName("형식").setDescription("이미지 / 임베드").setRequired(false)
      .addChoices({ name: "이미지", value: "image" }, { name: "임베드", value: "embed" }),
  );

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const target = interaction.options.getUser("유저") ?? interaction.user;
  const format = interaction.options.getString("형식") === "embed" ? "embed" : "image";
  const cached = await show(interaction, target.id, format);
}

/** /프로필 과 /사진관 버튼이 같이 쓴다. 보여 준 프로필을 돌려준다(역할 갱신용). */
export async function show(interaction: RepliableInteraction, userId: string, format: "image" | "embed") {
  const notRegistered = () => notRegisteredNotice(userId, userId === interaction.user.id);
  const friendCode = await getUserFriendCode(userId);
  if (!friendCode) {
    await interaction.reply({ content: await notRegistered(), flags: MessageFlags.Ephemeral });
    return null;
  }
  // buildProfileReply 는 재킷 이미지를 받아오므로 3초 ack 한계를 넘길 수 있다. 먼저 defer.
  await interaction.deferReply();
  const cached = await getCachedProfile(friendCode);
  if (!cached) {
    await interaction.editReply({ content: await notRegistered() });
    return null;
  }
  await interaction.editReply({ ...await buildProfileReply(cached, userId, format, interaction.user.id), ...withTarget(userId) });
  return cached;
}
