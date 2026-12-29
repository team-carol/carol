import { SlashCommandBuilder, ChatInputCommandInteraction, MessageFlags, AttachmentBuilder, type RepliableInteraction } from "discord.js";
import { getCachedProfile, getUserFriendCode, getTranslateTitles, getMaishiftLink, getFortuneClear, getMaishiftUploadEdges, getAchievementMinimum, maishiftProfileKey, type MaishiftLink } from "../../storage";
import { settleMaishiftRecords } from "../../maishift";
import { koreaPlayDayKey, koreaPlayDayRange } from "../../achievements";
import { loadDayAchievements } from "../../dailyAchievements";
import { renderAchievementCard, achievementPageCount, type AchievementDaySummary } from "../utils/achievementCard";
import { loadAvatar } from "../utils/embeds";
import { msg } from "../../messages";
import { withTarget } from "../utils/targetLine";
import { notRegisteredNotice, maishiftErrorText } from "../utils/notRegistered";

export const data = new SlashCommandBuilder()
  .setName("성과")
  .setDescription("01:00 KST 기준 일일 성과")
  .addUserOption((opt) =>
    opt.setName("유저").setDescription("조회할 유저").setRequired(false),
  )
  .addStringOption((opt) =>
    opt
      .setName("날짜")
      .setDescription("조회할 날짜 (YYYY-MM-DD)")
      .setRequired(false),
  );

/** 성과 카드에 적는 시각(한국 시간 HH:mm). */
function kstTime(ms: number): string {
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(11, 16);
}

function isPlayDayKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** 한 메시지에 붙이는 이미지 수(Discord 첨부 한도). */
const MAX_PAGES = 10;

/**
 * 사용한 코인: 그날 마지막 업로드와 그 전 업로드의 누적 플레이 횟수 차이. maishift 업로드 목록에는 플레이 횟수가 없어
 * 캐롤봇이 기록을 반영할 때 적어 둔 것(maishift_uploads, 2.10.0 부터)으로만 알 수 있다 — 그날 것과 그 전 것이 둘 다
 * 있어야 한다. 모르면 null(카드가 그 자리를 비운다).
 */
async function coinsUsed(link: MaishiftLink, from: number, to: number): Promise<number | null> {
  const edges = await getMaishiftUploadEdges(maishiftProfileKey(link), from, to).catch(() => null);
  const last = edges?.last && edges.last.at >= from ? edges.last : null;
  return last && edges?.before && last.playTotal !== null && edges.before.playTotal !== null ? Math.max(0, last.playTotal - edges.before.playTotal) : null;
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  await show(interaction, (interaction.options.getUser("유저") ?? interaction.user).id, interaction.options.getString("날짜") ?? "");
}

/** /성과 와 /사진관 버튼이 같이 쓴다. requestedDay 가 비면 오늘. */
export async function show(interaction: RepliableInteraction, targetId: string, requestedDay: string): Promise<void> {
  const target = { id: targetId };
  const userId = target.id;
  const self = target.id === interaction.user.id;
  const targetScope = self ? "self" : "other";
  let replyDeferred = false;
  console.log(`[성과] 시작 scope=${targetScope} userSuffix=${userId.slice(-6)} requestedDay=${requestedDay || "today"}`);
  const friendCode = await getUserFriendCode(userId);
  let cached = friendCode ? await getCachedProfile(friendCode) : null;
  const link = cached ? await getMaishiftLink(userId) : null;
  if (!cached || !link) {
    console.log(`[성과] 프로필 없음 scope=${targetScope}`);
    const notice = await notRegisteredNotice(target.id, self);
    await interaction.reply({ content: notice, flags: MessageFlags.Ephemeral });
    return;
  }
  // 성과는 maishift 이전 기록 두 개(그날이 시작하기 전 마지막 업로드, 그날의 마지막 업로드)를 견줘 만든다
  // (src/dailyAchievements.ts). 이전 기록을 공개하지 않았으면 본인 것도 볼 수 없어, 공개해 달라고 안내한다.
  const pastPrivate = (): string => self ? msg("achievement.pastPrivateSelf") : msg("achievement.pastPrivate", { user: `<@${target.id}>` });
  if (cached.maishiftPastPublic === false) {
    await interaction.reply({ content: pastPrivate(), flags: MessageFlags.Ephemeral });
    return;
  }

  try {
    // Discord 는 첫 응답까지 3초를 준다. maishift 이전 기록을 받는 데 그보다 오래 걸릴 수 있어 먼저 defer 한다.
    await interaction.deferReply();
    replyDeferred = true;
    // 방금 올린 기록까지 보이게, 프로필을 확인한 지 오래됐으면 업로드 시각부터 다시 확인한다.
    await settleMaishiftRecords(link);
    cached = (await getCachedProfile(friendCode!)) ?? cached;
    const today = koreaPlayDayKey(new Date());
    const playDay = requestedDay && isPlayDayKey(requestedDay) ? requestedDay : today;
    const { from, to } = koreaPlayDayRange(playDay);
    let failure: string | null = null;
    const result = await loadDayAchievements(link, cached, from, to, await getAchievementMinimum(userId)).catch((e) => {
      failure = maishiftErrorText(e);
      if (!failure) console.error("[성과] maishift 이전 기록:", e);
      return null;
    });
    if (!result) {
      await interaction.editReply({ content: failure ?? msg("achievement.loadFailed") });
      return;
    }
    if (result.kind === "private") {
      await interaction.editReply({ content: pastPrivate() });
      return;
    }
    if (result.kind !== "ok" || result.achievements.length === 0) {
      console.log(`[성과] 표시할 성과 없음 playDay=${playDay} kind=${result.kind}`);
      await interaction.editReply({ content: requestedDay ? msg("achievement.noneOn", { day: playDay }) : msg("achievement.noneToday") });
      return;
    }
    // /운세: 그날 내 구간의 행운의 곡에서 낸 성과에 표시를 붙인다(/성과 와 같은 하루 기준, src/fortuneClears.ts).
    const fortuneClear = await getFortuneClear(userId, playDay).catch(() => null);
    const fortuneKey = fortuneClear ? `${fortuneClear.title}|${fortuneClear.kind}|${fortuneClear.diff}` : null;
    const uploadedLabel = msg("achievement.uploadedAt", { time: kstTime(result.uploadedAt) });
    const records = result.achievements.map((a) => ({
      title: a.record.title, achievement: `${a.achievementAfter.toFixed(4)}%`, diff: a.record.diff, level: a.record.level,
      // 추가 북마클릿의 최근 플레이에서 그 판을 찾았으면 플레이 시각, 아니면 그날 마지막 업로드 시각.
      date: a.playedAt ? kstTime(a.playedAt) : uploadedLabel,
      jacketUrl: a.record.jacketUrl, musicKind: a.record.musicKind, achievementVal: a.achievementAfter, track: 0,
      fc: a.fc, sync: a.sync, ratingUp: a.ratingGain, ratingGain: a.ratingGain, playedAt: a.playedAt ?? result.uploadedAt,
      achievementBefore: a.achievementBefore, achievementAfter: a.achievementAfter, levelConstant: a.record.constant,
      fortune: fortuneKey === `${a.record.title}|${a.record.musicKind}|${a.record.diff}`,
    }));
    const summary: AchievementDaySummary = {
      ratingAfter: result.ratingAfter, ratingBefore: result.ratingBefore, coins: await coinsUsed(link, from, to), today: playDay === today,
    };
    console.log(`[성과] 데이터 records=${records.length}`);
    const avatar = await loadAvatar(userId, cached);
    const translate = await getTranslateTitles(interaction.user.id);
    const renderStartedAt = Date.now();
    // 한 장에 다 못 담으면 여러 장으로 나눠 한 메시지에 같이 첨부한다(첫 장: 하이라이트 3 + 18, 다음 장부터 26).
    const totalPages = Math.min(MAX_PAGES, achievementPageCount(records.length));
    console.log(`[성과] 렌더 시작 records=${records.length} pages=${totalPages} avatarBytes=${avatar?.length ?? 0}`);
    const pngs = await Promise.all(
      Array.from({ length: totalPages }, (_, pageIndex) =>
        renderAchievementCard(cached!, records, playDay, avatar, translate, pageIndex, summary),
      ),
    );
    console.log(`[성과] 렌더 완료 pages=${pngs.length} elapsedMs=${Date.now() - renderStartedAt}`);
    await interaction.editReply({
      ...withTarget(userId),
      files: pngs.map((png, i) => new AttachmentBuilder(png, { name: `achievement-${playDay}-${i + 1}.png` })),
    });
    console.log(`[성과] 응답 완료 playDay=${playDay}`);
  } catch (e) {
    const errorMessage = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`[성과] 실패 scope=${targetScope} userSuffix=${userId.slice(-6)} message=${errorMessage}`, e);
    try {
      if (replyDeferred) {
        await interaction.editReply({ content: msg("achievement.renderFailed") });
      } else {
        await interaction.reply({ content: msg("achievement.loadFailed"), flags: MessageFlags.Ephemeral });
      }
    } catch (replyError) {
      const replyMessage = replyError instanceof Error ? `${replyError.name}: ${replyError.message}` : String(replyError);
      console.error(`[성과] 실패 안내 응답도 실패 message=${replyMessage}`, replyError);
    }
  }
}
