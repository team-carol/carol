/**
 * 처음 추가했을 때의 인사와 시작 안내(튜토리얼). 2026-12-10 사용자가 공지 연결은 빼고 "인사 및 간단한 튜토리얼"만 두기로 했다.
 * - 서버에 추가: 봇이 서버에 새로 들어오면(GuildCreate) 시스템 채널(디스코드가 "…님이 앱을 추가했어요"를 올리는 곳) →
 *   없거나 글을 못 쓰면 봇이 글을 쓸 수 있는 첫 텍스트 채널(디스코드 목록 순)에 인사 + 시작 순서를 한 메시지로 올린다.
 *   서버마다 한 번(guild_welcomes) — 나갔다가 다시 들어와도 다시 올리지 않는다. 봇이 꺼져 있던 사이 들어온 서버는
 *   시작할 때 들어온 지 얼마 안 된 서버만 골라 인사한다(welcomeMissedGuilds).
 * - 앱으로 추가(내 계정에 설치): 게이트웨이에는 아무것도 오지 않아 디스코드 이벤트 웹후크(APPLICATION_AUTHORIZED,
 *   src/web/discordEvents.ts)로 받아 그 사람에게 DM 으로 같은 시작 안내를 보낸다. 사람마다 한 번(user_welcomes).
 *   DM 을 막았거나 디스코드가 허락하지 않으면 보내지 못하고 로그만 남긴다.
 */
import {
  ChannelType, ContainerBuilder, DiscordAPIError, MessageFlags, PermissionFlagsBits, SectionBuilder,
  type Client, type Guild, type GuildMember, type NewsChannel, type TextChannel,
} from "discord.js";
import { color as BRAND, toInt } from "@team-carol/design-system";
import { msg } from "../messages";
import { claimGuildWelcome, updateGuildWelcome, claimUserWelcome, markUserWelcomeSent } from "../storage";
import { commandMention } from "./utils/commandMention";

/** 봇이 꺼져 있던 사이 들어온 서버로 보는 범위(시작할 때 이보다 최근에 들어온 서버만 인사). 배포로 잠깐 꺼지는 정도를 덮는다. */
export const WELCOME_CATCH_UP_MS = 60 * 60 * 1000;

type PostChannel = TextChannel | NewsChannel;

/**
 * 인사 + 시작 순서(Components V2, 버튼 없음). 서버 채널과 앱을 추가한 사람의 DM 에 같은 메시지를 보낸다(문구는 2026-12-10 사용자가 정함).
 * guildId 는 명령 멘션을 누를 수 있는지 가리는 데 쓴다(DM 이면 null). avatarUrl 이 있으면 제목 옆에 봇 아바타.
 */
export function welcomeMessage(guildId: string | null, avatarUrl?: string | null) {
  const m = (key: string, sub?: string) => commandMention(key, sub, guildId);
  const intro = [msg("welcome.title"), msg("welcome.body")].join("\n");
  const container = new ContainerBuilder().setAccentColor(toInt(BRAND.accent));
  if (avatarUrl) {
    container.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents((t) => t.setContent(intro)).setThumbnailAccessory((th) => th.setURL(avatarUrl)),
    );
  } else {
    container.addTextDisplayComponents((t) => t.setContent(intro));
  }
  container
    .addTextDisplayComponents((t) => t.setContent([
      msg("welcome.stepsTitle"),
      msg("welcome.steps", { link: m("마이시프트", "연동"), profile: m("프로필"), rating: m("레이팅표"), achievement: m("성과"), help: m("도움말") }),
    ].join("\n")))
    .addTextDisplayComponents((t) => t.setContent(msg("welcome.extra", { bookmarklet: m("북마클릿") })));
  return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [] } };
}

// ─── 서버에 추가 ──────────────────────────────────────────────────────────

/** 봇이 보고 글을 쓸 수 있는 텍스트·공지 채널인가. */
function canPost(channel: unknown, me: GuildMember): channel is PostChannel {
  const c = channel as PostChannel | null;
  if (!c || (c.type !== ChannelType.GuildText && c.type !== ChannelType.GuildAnnouncement)) return false;
  return !!c.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]);
}

/** 인사할 채널: 시스템 채널 → 봇이 글을 쓸 수 있는 첫 텍스트 채널(디스코드 목록 순: 분류 없는 채널, 분류 순, 분류 안 순). */
export function pickWelcomeChannel(guild: Guild, me: GuildMember): PostChannel | null {
  if (canPost(guild.systemChannel, me)) return guild.systemChannel;
  const list = [...guild.channels.cache.values()]
    .filter((c): c is TextChannel => c.type === ChannelType.GuildText && canPost(c, me))
    .sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition || a.id.localeCompare(b.id));
  return list[0] ?? null;
}

/** 서버에 처음 들어왔을 때 인사한다. 예전에 인사한 서버면 아무것도 하지 않는다. */
export async function welcomeGuild(guild: Guild): Promise<void> {
  if (!guild.available) return;
  if (!(await claimGuildWelcome(guild.id))) return;
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me) return;
  const channel = pickWelcomeChannel(guild, me);
  if (!channel) {
    console.log(`[welcome] 인사할 채널 없음 guild=${guild.id}`);
    return;
  }
  try {
    const sent = await channel.send(welcomeMessage(guild.id, guild.client.user.displayAvatarURL()));
    await updateGuildWelcome(guild.id, { channelId: channel.id, messageId: sent.id });
    console.log(`[welcome] 인사 guild=${guild.id} channel=${channel.id}`);
  } catch (e) {
    console.warn(`[welcome] 인사 실패 guild=${guild.id} channel=${channel.id}:`, (e as Error).message);
  }
}

/** 시작할 때: 꺼져 있던 사이 들어온 서버(들어온 지 WELCOME_CATCH_UP_MS 안)에 인사한다. 이미 인사한 서버는 건너뛴다. */
export async function welcomeMissedGuilds(client: Client): Promise<void> {
  const since = Date.now() - WELCOME_CATCH_UP_MS;
  for (const guild of client.guilds.cache.values()) {
    if ((guild.joinedTimestamp ?? 0) < since) continue;
    try { await welcomeGuild(guild); } catch (e) { console.error(`[welcome] guild=${guild.id}`, e); }
  }
}

// ─── 앱으로 추가 ──────────────────────────────────────────────────────────

/** 디스코드 이벤트 웹후크 APPLICATION_AUTHORIZED 의 data 중 쓰는 칸. integration_type 0 = 서버에 추가, 1 = 내 계정에 추가. */
export interface AuthorizedEvent { integration_type?: number; user?: { id?: string } }

/** 앱을 내 계정에 추가한 사람에게 DM 으로 시작 안내(사람마다 한 번). 서버에 추가한 경우는 GuildCreate 가 맡는다. */
export async function welcomeUser(client: Client, data: AuthorizedEvent): Promise<void> {
  const userId = data.user?.id ?? "";
  if (data.integration_type !== 1 || !/^\d{17,20}$/.test(userId)) return;
  if (!(await claimUserWelcome(userId))) return;
  try {
    await client.users.send(userId, welcomeMessage(null, client.user?.displayAvatarURL()));
    await markUserWelcomeSent(userId);
    console.log(`[welcome] 앱 추가 DM user=${userId}`);
  } catch (e) {
    // 50007: DM 을 막았거나 보낼 수 없는 사용자. 다시 시도하지 않는다.
    const code = e instanceof DiscordAPIError ? e.code : "?";
    console.warn(`[welcome] 앱 추가 DM 실패 user=${userId} code=${code}:`, (e as Error).message);
  }
}
