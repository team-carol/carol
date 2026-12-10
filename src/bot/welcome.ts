/**
 * 서버 입장 인사. 캐롤봇이 서버에 새로 들어오면(GuildCreate) 인사 메시지를 올리고, 그 채널을 캐롤봇 공식 공지 채널
 * (config `carolAnnounceChannelId`, 디스코드 공지 채널)의 팔로워로 등록한다(POST /channels/{공지}/followers — 공지가 그 채널에 웹후크로 온다).
 * - 인사 채널: 서버의 시스템 채널(디스코드가 "…님이 앱을 추가했어요"를 올리는 곳) → 없거나 글을 못 쓰면 봇이 글을 쓸 수 있는 첫 텍스트 채널.
 * - 인사는 서버마다 한 번(guild_welcomes). 나갔다가 다시 들어와도 다시 인사하지 않고, 공지 연결도 새로 만들지 않는다.
 *   공지 연결은 서버 웹후크 목록에서 그 공지 채널을 팔로우하는 웹후크를 찾아 보고 있으면 만들지 않는다.
 * - 버튼(서버 관리 권한이 있는 사람만): "공지 채널 옮기기·끄기"(`welcome:move` → 본인에게만 채널 고르기 `welcome:pick`·끄기 `welcome:off`),
 *   "캐롤봇 채널 만들기"(`welcome:create` — 읽기 전용 채널을 만들어 공지를 그쪽으로 옮긴다. 다시 누르면 만든 채널을 다시 쓴다).
 * - 권한(웹후크 관리·채널 관리)이 모자라면 오류 대신 어떤 권한이 필요한지 안내한다.
 * - 공지 채널 설정이 비어 있으면 인사만 하고 공지 칸·버튼은 없다.
 * 봇이 꺼져 있을 때 들어온 서버는 시작할 때 들어온 지 얼마 안 된 서버만 골라 인사한다(welcomeMissedGuilds).
 */
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, ContainerBuilder, DiscordAPIError,
  MessageFlags, PermissionFlagsBits, RESTJSONErrorCodes, Routes, SectionBuilder, SeparatorSpacingSize, WebhookType,
  type ButtonInteraction, type ChannelSelectMenuInteraction, type Client, type Guild, type GuildMember, type NewsChannel,
  type TextChannel,
} from "discord.js";
import { color as BRAND, toInt } from "@team-carol/design-system";
import { CONFIG } from "../config";
import { msg } from "../messages";
import { claimGuildWelcome, getGuildWelcome, updateGuildWelcome } from "../storage";
import { commandMention } from "./utils/commandMention";

/** 봇이 꺼져 있던 사이 들어온 서버로 보는 범위(시작할 때 이보다 최근에 들어온 서버만 인사). 배포로 잠깐 꺼지는 정도를 덮는다. */
export const WELCOME_CATCH_UP_MS = 60 * 60 * 1000;

type PostChannel = TextChannel | NewsChannel;
/** 인사 메시지의 공지 칸. */
export type AnnounceStatus =
  | { kind: "disabled" }                          // 공지 채널 설정이 없다: 공지 칸·버튼 없음
  | { kind: "followed"; channelId: string }       // 그 채널로 공지가 온다
  | { kind: "needPermission"; channelId: string } // 그 채널에 웹후크 관리 권한이 없어 연결하지 못했다
  | { kind: "failed" }                            // 그 밖의 이유로 연결하지 못했다
  | { kind: "off" };                              // 공지를 받는 채널이 없다(관리자가 껐다)

/** 설정된 캐롤봇 공지 채널 ID. 비었거나 모양이 틀리면 null(공지 연결 꺼짐). */
export function announceSourceId(): string | null {
  const id = CONFIG.carolAnnounceChannelId?.trim() ?? "";
  return /^\d{17,20}$/.test(id) ? id : null;
}

// ─── 인사 메시지 ──────────────────────────────────────────────────────────

/** 인사 메시지(Components V2). avatarUrl 이 있으면 제목 옆에 봇 아바타. */
export function welcomeMessage(status: AnnounceStatus, guildId: string | null, avatarUrl?: string | null) {
  const intro = [
    msg("welcome.title"),
    msg("welcome.body", { start: commandMention("마이시프트", "연동", guildId), help: commandMention("도움말", undefined, guildId) }),
  ].join("\n");
  const container = new ContainerBuilder().setAccentColor(toInt(BRAND.accent));
  if (avatarUrl) {
    container.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents((t) => t.setContent(intro)).setThumbnailAccessory((th) => th.setURL(avatarUrl)),
    );
  } else {
    container.addTextDisplayComponents((t) => t.setContent(intro));
  }
  if (status.kind !== "disabled") {
    const channel = "channelId" in status ? `<#${status.channelId}>` : "";
    container
      .addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents((t) => t.setContent(msg(`welcome.announce.${status.kind}`, { channel })))
      .addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("welcome:move").setStyle(ButtonStyle.Secondary)
            .setLabel(msg(status.kind === "followed" ? "welcome.moveButton" : "welcome.chooseButton")),
          new ButtonBuilder().setCustomId("welcome:create").setStyle(ButtonStyle.Primary).setLabel(msg("welcome.createButton")),
        ),
      )
      .addTextDisplayComponents((t) => t.setContent(msg("welcome.adminHint")));
  }
  return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [] } };
}

// ─── 채널·권한 ────────────────────────────────────────────────────────────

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

function canManageWebhooks(channel: PostChannel, me: GuildMember): boolean {
  return !!channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageWebhooks]);
}

function apiCode(e: unknown): number | null {
  return e instanceof DiscordAPIError && typeof e.code === "number" ? e.code : null;
}
function isPermissionError(e: unknown): boolean {
  const c = apiCode(e);
  return c === RESTJSONErrorCodes.MissingPermissions || c === RESTJSONErrorCodes.MissingAccess;
}

// ─── 공지 팔로우 ──────────────────────────────────────────────────────────

type Follow = { webhookId: string; channelId: string };

/**
 * 이 서버에서 캐롤봇 공지 채널을 팔로우하고 있는 웹후크들. 서버 웹후크 목록(웹후크 관리 권한)이 원본이고,
 * 그걸 못 읽으면 마지막으로 연결한 웹후크만 확인한다. 알 수 없으면 null.
 */
async function listFollows(guild: Guild, source: string): Promise<Follow[] | null> {
  const me = guild.members.me;
  if (me?.permissions.has(PermissionFlagsBits.ManageWebhooks)) {
    try {
      const hooks = await guild.fetchWebhooks();
      return [...hooks.values()]
        .filter((h) => h.type === WebhookType.ChannelFollower && h.sourceChannel?.id === source)
        .map((h) => ({ webhookId: h.id, channelId: h.channelId }));
    } catch (e) {
      if (!isPermissionError(e)) console.warn(`[welcome] 웹후크 목록 조회 실패 guild=${guild.id}:`, (e as Error).message);
    }
  }
  const row = await getGuildWelcome(guild.id);
  if (!row?.followWebhookId) return null;
  try {
    const h = await guild.client.fetchWebhook(row.followWebhookId);
    return [{ webhookId: h.id, channelId: h.channelId }];
  } catch (e) {
    return apiCode(e) === RESTJSONErrorCodes.UnknownWebhook ? [] : null;
  }
}

async function follow(client: Client, source: string, channelId: string): Promise<Follow> {
  const r = (await client.rest.post(Routes.channelFollowers(source), {
    body: { webhook_channel_id: channelId }, reason: msg("welcome.auditFollow"),
  })) as { channel_id: string; webhook_id: string };
  return { webhookId: r.webhook_id, channelId: r.channel_id };
}

async function unfollow(client: Client, f: Follow): Promise<boolean> {
  try {
    await client.rest.delete(Routes.webhook(f.webhookId), { reason: msg("welcome.auditUnfollow") });
    return true;
  } catch (e) {
    if (apiCode(e) === RESTJSONErrorCodes.UnknownWebhook) return true;
    console.warn(`[welcome] 공지 팔로우 해제 실패 webhook=${f.webhookId}:`, (e as Error).message);
    return false;
  }
}

type MoveResult =
  | { kind: "moved" | "already"; channelId: string }
  | { kind: "needPermission"; channelId: string }
  | { kind: "failed" };

/** 공지를 target 채널로 옮긴다(없으면 새로 연결하고, 다른 채널의 연결은 지운다). */
async function moveFollow(guild: Guild, me: GuildMember, source: string, target: PostChannel): Promise<MoveResult> {
  if (!canManageWebhooks(target, me)) return { kind: "needPermission", channelId: target.id };
  const existing = (await listFollows(guild, source)) ?? [];
  let kept = existing.find((f) => f.channelId === target.id) ?? null;
  const already = !!kept;
  if (!kept) {
    try {
      kept = await follow(guild.client, source, target.id);
    } catch (e) {
      if (isPermissionError(e)) return { kind: "needPermission", channelId: target.id };
      console.warn(`[welcome] 공지 팔로우 실패 guild=${guild.id} channel=${target.id}:`, (e as Error).message);
      return { kind: "failed" };
    }
  }
  for (const f of existing) if (f.webhookId !== kept.webhookId) await unfollow(guild.client, f);
  await updateGuildWelcome(guild.id, { followChannelId: kept.channelId, followWebhookId: kept.webhookId });
  return { kind: already ? "already" : "moved", channelId: target.id };
}

/** 지금 이 서버의 공지 칸 상태(인사 메시지를 고칠 때). */
async function currentStatus(guild: Guild): Promise<AnnounceStatus> {
  const source = announceSourceId();
  if (!source) return { kind: "disabled" };
  const follows = await listFollows(guild, source);
  if (follows === null) {
    const row = await getGuildWelcome(guild.id);
    return { kind: "needPermission", channelId: row?.channelId || guild.systemChannelId || "" };
  }
  return follows.length ? { kind: "followed", channelId: follows[0].channelId } : { kind: "off" };
}

/** 인사 메시지의 공지 칸을 지금 상태로 고친다(실패해도 조용히). */
async function refreshWelcome(guild: Guild): Promise<void> {
  try {
    const row = await getGuildWelcome(guild.id);
    if (!row?.channelId || !row.messageId) return;
    const channel = await guild.channels.fetch(row.channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return;
    await channel.messages.edit(row.messageId, welcomeMessage(await currentStatus(guild), guild.id, guild.client.user.displayAvatarURL()));
  } catch (e) {
    console.warn(`[welcome] 인사 메시지 고치기 실패 guild=${guild.id}:`, (e as Error).message);
  }
}

// ─── 서버 입장 ────────────────────────────────────────────────────────────

/** 서버에 처음 들어왔을 때: 인사하고 공지를 연결한다. 예전에 인사한 서버면 아무것도 하지 않는다. */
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
  const source = announceSourceId();
  let status: AnnounceStatus = { kind: "disabled" };
  if (source) {
    // 예전에 들어왔을 때(또는 사람이 직접) 연결해 둔 공지가 있으면 그대로 둔다.
    const existing = await listFollows(guild, source);
    if (existing?.length) {
      status = { kind: "followed", channelId: existing[0].channelId };
      await updateGuildWelcome(guild.id, { followChannelId: existing[0].channelId, followWebhookId: existing[0].webhookId });
    } else {
      const r = await moveFollow(guild, me, source, channel);
      if (r.kind === "needPermission" || r.kind === "failed") status = r;
      else status = { kind: "followed", channelId: r.channelId };
    }
  }
  try {
    const sent = await channel.send(welcomeMessage(status, guild.id, guild.client.user.displayAvatarURL()));
    await updateGuildWelcome(guild.id, { channelId: channel.id, messageId: sent.id });
    console.log(`[welcome] 인사 guild=${guild.id} channel=${channel.id} 공지=${status.kind}`);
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

// ─── 버튼 ─────────────────────────────────────────────────────────────────

/** 같은 서버에서 설정을 겹쳐 바꾸지 않게(빠르게 두 번 누르면 채널이 둘 생길 수 있다). */
const busy = new Set<string>();

function panel(text: string, withMenu: { followChannelId: string | null } | null) {
  const container = new ContainerBuilder().setAccentColor(toInt(BRAND.accent))
    .addTextDisplayComponents((t) => t.setContent(text));
  if (withMenu) {
    const select = new ChannelSelectMenuBuilder().setCustomId("welcome:pick")
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      .setPlaceholder(msg("welcome.pickPlaceholder"));
    if (withMenu.followChannelId) select.setDefaultChannels(withMenu.followChannelId);
    container.addActionRowComponents(new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(select));
    if (withMenu.followChannelId) {
      container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("welcome:off").setStyle(ButtonStyle.Danger).setLabel(msg("welcome.offButton")),
      ));
    }
  }
  return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [] } };
}

function resultText(r: MoveResult): string {
  if (r.kind === "needPermission") return msg("welcome.needWebhookPerm", { channel: `<#${r.channelId}>` });
  if (r.kind === "failed") return msg("welcome.followFailed");
  return msg(r.kind === "moved" ? "welcome.moved" : "welcome.already", { channel: `<#${r.channelId}>` });
}

/**
 * 버튼·채널 고르기 공통 검사. 통과하면 [서버, 봇, 공지 채널 ID] 이고 그 서버를 busy 로 잡아 둔다(부른 쪽이 finally 에서 푼다).
 * 빠르게 두 번 누른 것을 막으려고 busy 는 await 전에 잡는다.
 */
async function guard(i: ButtonInteraction | ChannelSelectMenuInteraction): Promise<[Guild, GuildMember, string] | null> {
  const reply = (content: string) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }).then(() => null);
  if (!i.inCachedGuild()) return reply(msg("common.guildOnly"));
  if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return reply(msg("welcome.adminOnly"));
  const source = announceSourceId();
  if (!source) return reply(msg("welcome.disabled"));
  if (busy.has(i.guildId)) return reply(msg("welcome.busy"));
  busy.add(i.guildId);
  const me = i.guild.members.me ?? (await i.guild.members.fetchMe().catch(() => null));
  if (!me) {
    busy.delete(i.guildId);
    return reply(msg("welcome.followFailed"));
  }
  return [i.guild, me, source];
}

/** `welcome:move`·`welcome:create`·`welcome:off` 버튼. */
export async function handleWelcomeButton(i: ButtonInteraction): Promise<void> {
  const g = await guard(i);
  if (!g) return;
  const [guild, me, source] = g;
  const action = i.customId.slice("welcome:".length);
  try {
    if (action === "move") {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const follows = await listFollows(guild, source);
      const current = follows?.[0]?.channelId ?? null;
      const state = current ? msg("welcome.panelFollowed", { channel: `<#${current}>` })
        : follows === null ? msg("welcome.needWebhookPermGuild") : msg("welcome.panelNone");
      await i.editReply(panel([msg("welcome.panelTitle"), state].join("\n"), { followChannelId: current }));
      return;
    }
    if (action === "off") {
      await i.deferUpdate();
      const follows = await listFollows(guild, source);
      let text: string;
      if (follows === null) text = msg("welcome.needWebhookPermGuild");
      else if (!follows.length) text = msg("welcome.notFollowing");
      else {
        const ok = (await Promise.all(follows.map((f) => unfollow(guild.client, f)))).every(Boolean);
        if (ok) await updateGuildWelcome(guild.id, { followChannelId: "", followWebhookId: "" });
        text = ok ? msg("welcome.turnedOff") : msg("welcome.needWebhookPermGuild");
      }
      await i.editReply(panel(text, null));
      await refreshWelcome(guild);
      return;
    }
    if (action === "create") {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      // 인사 메시지가 있는 채널의 분류에 만든다(스레드 안이면 분류 없이).
      const parent = i.channel && "parent" in i.channel && i.channel.parent?.type === ChannelType.GuildCategory ? i.channel.parent.id : null;
      await i.editReply(panel(await createChannel(guild, me, source, parent), null));
      await refreshWelcome(guild);
    }
  } finally {
    busy.delete(guild.id);
  }
}

/** `welcome:pick`: 고른 채널로 공지를 옮긴다(본인에게만 보이는 패널을 결과로 고친다). */
export async function handleWelcomeSelect(i: ChannelSelectMenuInteraction): Promise<void> {
  const g = await guard(i);
  if (!g) return;
  const [guild, me, source] = g;
  try {
    await i.deferUpdate();
    const picked = guild.channels.cache.get(i.values[0] ?? "") ?? (await guild.channels.fetch(i.values[0] ?? "").catch(() => null));
    if (!picked || (picked.type !== ChannelType.GuildText && picked.type !== ChannelType.GuildAnnouncement)) {
      await i.editReply(panel(msg("welcome.badChannel"), null));
      return;
    }
    await i.editReply(panel(resultText(await moveFollow(guild, me, source, picked)), null));
    await refreshWelcome(guild);
  } finally {
    busy.delete(guild.id);
  }
}

/** "캐롤봇 채널 만들기": 읽기 전용 채널을 만들고(만들어 둔 채널이 남아 있으면 그걸 쓰고) 공지를 그쪽으로 옮긴다. 결과 문구. */
async function createChannel(guild: Guild, me: GuildMember, source: string, parentId: string | null): Promise<string> {
  if (!me.permissions.has(PermissionFlagsBits.ManageChannels)) return msg("welcome.needChannelPerm");
  if (!me.permissions.has(PermissionFlagsBits.ManageWebhooks)) return msg("welcome.needWebhookPermGuild");
  const row = await getGuildWelcome(guild.id);
  const old = row?.createdChannelId ? await guild.channels.fetch(row.createdChannelId).catch(() => null) : null;
  let channel: PostChannel | null = old && (old.type === ChannelType.GuildText || old.type === ChannelType.GuildAnnouncement) ? old : null;
  const reused = !!channel;
  if (!channel) {
    const base = { name: msg("welcome.channelName"), type: ChannelType.GuildText as const, topic: msg("welcome.channelTopic"), reason: msg("welcome.auditCreate") };
    // 모두가 보되 글은 못 쓰게(공지만 올라오는 채널). 권한을 못 거는 서버면 그냥 만든다.
    const readOnly = {
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.CreatePrivateThreads] },
        { id: me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageWebhooks] },
      ],
    };
    try {
      channel = await guild.channels.create({ ...base, ...readOnly, ...(parentId ? { parent: parentId } : {}) });
    } catch (e) {
      try {
        channel = await guild.channels.create(base);
      } catch (e2) {
        console.warn(`[welcome] 채널 만들기 실패 guild=${guild.id}:`, (e as Error).message, "/", (e2 as Error).message);
        return isPermissionError(e2) ? msg("welcome.needChannelPerm") : msg("welcome.createFailed");
      }
    }
    await updateGuildWelcome(guild.id, { createdChannelId: channel.id });
  }
  const r = await moveFollow(guild, me, source, channel);
  if (r.kind === "moved" || r.kind === "already") {
    return msg(reused ? "welcome.reused" : "welcome.created", { channel: `<#${channel.id}>` });
  }
  return resultText(r);
}
