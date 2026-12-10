import { Client, Events, GatewayIntentBits, ActivityType, ChatInputCommandInteraction, AutocompleteInteraction, ButtonInteraction, REST, Routes, MessageFlags, AttachmentBuilder, EmbedBuilder } from "discord.js";
import { initEncryption } from "../crypto";
import { startWebServer, setBaseUrl, setGuildCountProvider, setGatewayPingProvider, getBaseUrl } from "../web";
import { closeStorage, initializeStorage, loadUserSession, getCachedProfile, clearRatingCardCacheForInactive, getTranslateTitles, getPolicyAck, setPolicyAck, getUnseenPatchNotes, setPatchAck, pruneSimaiCharts, getSimaiChart, getOrphanChartVideos, deleteChartVideo, backfillSharedCircles } from "../storage";
import { CONFIG, PORT } from "../config";
import { parseMaidata } from "../simai/parse";
import { requestVideo, getReadyVideo, queueDepth } from "./utils/chartVideoQueue";
import type { Chart } from "../simai/types";
import * as fsp from "fs";
import { POLICY_VERSION, policyNoticeText } from "../policy";
import { PATCH_NOTE_WINDOW_MS, PATCH_NOTE_SHOW_MAX } from "../patchNotes";
import { recentEmbeds, rtTableEmbed, searchResultEmbeds, getSearchCtx, parseSearchButtonId, mapAreaEmbed } from "./utils/embeds";

import { loadConstants } from "../constants";
import { loadAliases, loadArtistAliases } from "../aliases";
import { loadNameTranslations, backfillAreaNames } from "../nameTranslations";
import { loadFortuneTexts } from "../fortuneTexts";
import { loadRegistryIndex } from "../simai/registryIndex";
import { loadMainotesIndex, syncMainotes } from "../mainotes";
import { mainotesSource } from "../mainotes/source";
import { registerChartSource } from "../simai/source";
import { loadAppEmojis } from "./utils/emoji";
import { loadMessages, msg, onMessagesReloaded } from "../messages";
import { showsRecentPlays } from "./utils/syncExtras";
import { withTarget } from "./utils/targetLine";
import { color as BRAND, toInt } from "@team-carol/design-system";
import { appVersion } from "../version";
import { loadFonts } from "../fonts";

import * as profile      from "./commands/profile";
import * as bookmarklet  from "./commands/bookmarklet";
import * as ratingimage  from "./commands/ratingimage";
import * as achievement  from "./commands/achievement";
import * as fortune      from "./commands/fortune";
import * as settings     from "./commands/settings";
import * as gameOptions  from "./commands/gameOptions";
import * as circle       from "./commands/circle";
import * as newsSettings from "./commands/newsSettings";
import { startNewsPoller, handleNewsButton } from "./newsPoller";
import * as search       from "./commands/search";
import * as status       from "./commands/status";
import * as songrec      from "./commands/songrec";
import * as random       from "./commands/random";
import * as areaMap      from "./commands/map";
import * as report       from "./commands/report";
import * as admin        from "./commands/admin";
import * as goal         from "./commands/goal";
import * as chart        from "./commands/chart";
import * as ratingcalc   from "./commands/ratingcalc";
import * as maishift     from "./commands/maishift";
import * as history      from "./commands/history";
import * as stamp        from "./commands/stamp";
import { PENDING_FEATURES } from "../maishift/features";
import * as photo        from "./commands/photo";
import * as plate        from "./commands/plate";
import * as playlist     from "./commands/playlist";
import * as help         from "./commands/help";
import { welcomeGuild, welcomeMissedGuilds, welcomeUser, type AuthorizedEvent } from "./welcome";
import { setDiscordEventHandler } from "../web/discordEvents";
import { setLiveCommands } from "./utils/commandMention";
import { initMaishift } from "../maishift";
import { guardSlowAck } from "./utils/slowAck";
import { handleTrackButton } from "./utils/trackDetail";
import { loadRankImages } from "../rankImages";
import { loadCommandOverrides, getCommandOverride, applyOverride, setCommandDefinitions, setLiveCommandNames, keyForName, canonicalOptionNames, type CommandJson } from "../commandOverrides";
import { setActivityAvailable, entryPointCommands, APPLICATION_FLAG_EMBEDDED, ENTRY_POINT_APP_HANDLER } from "../activity";
import { localizeCommand, localizeMessageCommand } from "../commandLocalizations";

type Command = { data: { toJSON(): object; name: string }; execute: (i: ChatInputCommandInteraction) => Promise<void>; autocomplete?: (i: AutocompleteInteraction) => Promise<void> };

// 스탬프는 maishift 공식 API 엔드포인트가 나올 때까지 등록하지 않는다(src/maishift/features.ts).
const COMMANDS: Command[] = [profile, circle, bookmarklet, ratingimage, achievement, fortune, settings, gameOptions, newsSettings, search, status, songrec, random, areaMap, report, admin, goal, chart, ratingcalc, maishift, history, ...(PENDING_FEATURES.stamps ? [stamp] : []), photo, plate, playlist, help];
const EPHEMERAL_REPLY = { flags: MessageFlags.Ephemeral } as const;

// mai-notes 메타데이터 동기화. 운영자 조건이 "대량 통신 금지" 라서 manifest.json 한 개를
// 하루 1회 ETag 조건부로만 받는다. 실제 하한은 syncMainotes 안에 있고, 여기 간격은 그 창이 열렸는지 보는 주기다.
const MAINOTES_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
async function runMainotesSync(): Promise<void> {
  try {
    const r = await syncMainotes();
    if (r.skipped) return;
    if (r.changed) console.log(`[mainotes] manifest 갱신: 곡 ${r.songs}개, 채보 ${r.charts}개`);
    else console.log("[mainotes] manifest 변경 없음 (304)");
  } catch (e) {
    console.error("[mainotes] 동기화 실패:", e);
  }
}

const RATING_CARD_GC_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;
const RATING_CARD_GC_INTERVAL_MS = 24 * 60 * 60 * 1000;

async function runRatingCardGC(): Promise<void> {
  try {
    const cleared = await clearRatingCardCacheForInactive(RATING_CARD_GC_THRESHOLD_MS) as number;
    if (cleared > 0) console.log(`[gc] rating_card_blob cleared for ${cleared} inactive profile(s)`);
  } catch (e) {
    console.error("[gc] rating_card_blob cleanup failed:", e);
  }
}

// discord.js Client는 EventEmitter다: error/shardError에 리스너가 하나도 없으면
// Node가 그 이벤트를 uncaughtException으로 취급해 프로세스 전체가 죽는다.
// 게이트웨이 재연결 실패 같은 일시적 네트워크 문제로도 봇이 통째로 내려가는 걸 막기 위한 필수 리스너.
process.on("unhandledRejection", (reason) => console.error("[process] unhandled rejection:", reason));
process.on("uncaughtException", (error) => console.error("[process] uncaught exception:", error));

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
client.on(Events.Error, (error) => console.error("[discord] client error:", error));
client.on(Events.ShardError, (error) => console.error("[discord] shard error:", error));

/** 명령의 기본 정의: 코드 값(한국어) + 영어·일본어 현지화(src/commandLocalizations.ts). /관리 덮어쓰기는 이 위에 한국어 값만 바꾼다. */
function commandJson(cmd: Command): CommandJson {
  return localizeCommand(cmd.data.toJSON() as CommandJson);
}

/**
 * 슬래시 명령을 디스코드에 등록한다. /관리 → 명령어 탭에서 바꾼 이름·설명·옵션 순서를 입혀 올리고(src/commandOverrides.ts),
 * 올린 이름 → 명령 키 표를 라우팅에 쓴다. 관리 페이지의 "디스코드에 반영" 도 이 함수를 부른다.
 * 영어·일본어 클라이언트에는 현지화한 이름이 보이지만, 디스코드는 상호작용에 기본 이름을 보내므로 라우팅은 그대로다.
 * 개발자 포털에서 Activity 를 켰는지도 여기서 본다(켜져 있으면 /보면 에 "디스코드에서 보기" 버튼, src/activity.ts).
 */
async function syncCommands(): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(CONFIG.token);
  try {
    const app = (await rest.get(Routes.currentApplication())) as { flags?: number; verify_key?: string };
    setActivityAvailable(((app.flags ?? 0) & APPLICATION_FLAG_EMBEDDED) !== 0);
    // 디스코드 이벤트 웹후크(/discord/events): 앱을 내 계정에 추가하면 시작 안내 DM(src/bot/welcome.ts). 서명은 앱 공개 키로 확인한다.
    setDiscordEventHandler(app.verify_key ?? "", (data) => {
      welcomeUser(client, data as AuthorizedEvent).catch((e) => console.error("[welcome] 앱 추가 DM", e));
    });
  } catch (e) {
    console.warn("[activity] 애플리케이션 정보 조회 실패:", (e as Error).message);
  }
  const route = CONFIG.guildId
    ? Routes.applicationGuildCommands(CONFIG.clientId, CONFIG.guildId)
    : Routes.applicationCommands(CONFIG.clientId);
  const body = COMMANDS.map((cmd) => applyOverride(commandJson(cmd), getCommandOverride(cmd.data.name)));
  // 전역 덮어쓰기는 모든 종류의 명령을 덮어쓴다. Activity 를 켜면 디스코드가 만드는 Entry Point(Launch) 명령을 같이 올린다(길드 명령은 Entry Point 가 없다).
  // Entry Point 는 봇이 처리하게 바꿔 올린다(채널에 "게임 초대" 메시지가 남지 않게, src/activity.ts ENTRY_POINT_APP_HANDLER).
  const globalCommands = (await rest.get(Routes.applicationCommands(CONFIG.clientId))) as Record<string, unknown>[];
  const keep = CONFIG.guildId ? [] : entryPointCommands(globalCommands);
  const registered = (await rest.put(route, { body: [...body, localizeMessageCommand(report.contextData.toJSON()), ...keep] })) as { id: string; name: string; type?: number }[];
  setLiveCommandNames(new Map(body.map((b, k) => [b.name, COMMANDS[k].data.name])));
  // /도움말·서버 입장 인사의 명령 멘션(</이름:ID>)에 쓴다. 슬래시 명령(type 1)만.
  const idByName = new Map(registered.filter((r) => (r.type ?? 1) === 1).map((r) => [r.name, r.id]));
  setLiveCommands(new Map(body.flatMap((b, k) => (idByName.has(b.name) ? [[COMMANDS[k].data.name, { id: idByName.get(b.name)!, name: b.name }] as const] : []))), CONFIG.guildId || null);
  // 길드 명령으로 올리면(개발 봇) 전역 Entry Point 를 덮어쓰지 않으므로 처리 방식만 고친다.
  if (CONFIG.guildId) {
    for (const c of globalCommands) {
      if (c.type !== 4 || c.handler === ENTRY_POINT_APP_HANDLER) continue;
      try {
        await rest.patch(Routes.applicationCommand(CONFIG.clientId, String(c.id)), { body: { handler: ENTRY_POINT_APP_HANDLER } });
      } catch (e) {
        console.warn("[activity] Entry Point 처리 방식 변경 실패:", (e as Error).message);
      }
    }
  }
}

/**
 * /관리에서 바꾼 옵션 이름(맨 위 옵션, 하위 명령이면 그 이름)을 코드의 원래 이름으로 되돌린다.
 * 명령 코드는 늘 원래 이름으로 값을 읽는다(options.getString("검색어") 등). discord.js 옵션 해석기의 내부 값을 고치므로
 * discord.js 를 올릴 때 _subcommand·_group 이름이 그대로인지 확인할 것.
 */
function restoreOptionNames(i: ChatInputCommandInteraction | AutocompleteInteraction, key: string): void {
  const map = canonicalOptionNames(key);
  if (!map?.size) return;
  const r = i.options as unknown as { data: readonly { name: string }[]; _subcommand: string | null; _group: string | null };
  // data 배열은 얼어 있지만 그 안의 옵션 객체는 해석기가 값을 찾는 것과 같은 객체라 이름만 바꾸면 된다.
  for (const o of r.data) o.name = map.get(o.name) ?? o.name;
  if (r._subcommand) r._subcommand = map.get(r._subcommand) ?? r._subcommand;
  if (r._group) r._group = map.get(r._group) ?? r._group;
}

/** 들어온 명령 이름(바꾼 이름일 수 있다) → 명령. */
function findCommand(name: string): Command | undefined {
  const key = keyForName(name);
  return COMMANDS.find((c) => c.data.name === key);
}

client.once(Events.ClientReady, async (c) => {
  console.log(`[maimai] ${c.user.tag}`);
  try {
    await loadCommandOverrides();
    setCommandDefinitions(COMMANDS.map((cmd) => ({ key: cmd.data.name, json: commandJson(cmd) })), syncCommands);
    await syncCommands();
  } catch (e) {
    console.error("[maimai] 명령어 등록 실패:", e);
  }
  await loadConstants();
  setInterval(() => { loadConstants().catch((e) => console.error("[constants] 주기 갱신 실패:", e)); }, 24 * 60 * 60 * 1000);
  try {
    await loadAliases();
  } catch (e) {
    console.error("[aliases] 로드 실패:", e);
  }
  try {
    await loadArtistAliases();
  } catch (e) {
    console.error("[aliases] 아티스트 별명 로드 실패:", e);
  }
  try {
    await loadNameTranslations();
    // 이름 번역 이전에 동기화한 지방 이름도 관리 화면에 보이게. 응답을 막지 않도록 기다리지 않는다.
    backfillAreaNames().catch((e) => console.error("[names] 지방 이름 수집 실패:", e));
  } catch (e) {
    console.error("[names] 로드 실패:", e);
  }
  try {
    await loadFortuneTexts();
  } catch (e) {
    console.error("[운세] 운세 문장 로드 실패(기본 문장을 씀):", e);
  }
  // 서클 공유 이전에 각자 받아 둔 서클로 공유 행을 채운다(이미 있는 행은 그대로). 기다리지 않는다.
  backfillSharedCircles()
    .then((n) => { if (n) console.log(`[circle] 공유 서클 ${n}개 채움`); })
    .catch((e) => console.error("[circle] 공유 서클 채우기 실패:", e));
  // maishift 연동(임시, 공식 API 전까지). 프로필 조회에 maishift 데이터를 덧씌운다.
  initMaishift();
  await loadRankImages();
  try {
    await loadMessages();
  } catch (e) {
    console.error("[messages] 로드 실패:", e);
  }
  try {
    await loadRegistryIndex();
  } catch (e) {
    console.error("[registry] 채보 인덱스 로드 실패:", e);
  }
  // mai-notes 채보(2026-10-25 운영자 허락). 검색 인덱스는 DB 사본을 올리고, manifest 는 하루 1회만 받는다.
  registerChartSource(mainotesSource);
  try {
    await loadMainotesIndex();
  } catch (e) {
    console.error("[mainotes] 인덱스 로드 실패:", e);
  }
  void runMainotesSync();
  setInterval(() => void runMainotesSync(), MAINOTES_SYNC_INTERVAL_MS);
  loadFonts().catch((e) => console.error("[fonts] 초기 로드 실패:", e));
  // 랭크·FC/AP·FS/FDX·DX ✦ 이모지(봇 애플리케이션 이모지). 못 불러와도 글자로 대신한다.
  loadAppEmojis(c).catch((e) => console.error("[emoji] 로드 실패:", e));
  void runRatingCardGC();
  setInterval(() => void runRatingCardGC(), RATING_CARD_GC_INTERVAL_MS);
  void runSimaiChartGC();
  setInterval(() => void runSimaiChartGC(), SIMAI_CHART_GC_INTERVAL_MS);
  startNewsPoller(c);
  // 꺼져 있던 사이(배포 등) 들어온 서버에도 인사한다. 이미 인사한 서버는 건너뛴다.
  welcomeMissedGuilds(c).catch((e) => console.error("[welcome] 시작 확인 실패:", e));
  updatePresence();
  setInterval(updatePresence, PRESENCE_INTERVAL_MS).unref();
  console.log("[maimai] 준비 완료");
});

// 봇 프로필 아래 상태 메시지("v2.0.0 ✦ /마이시프트 연동"). 문구는 /관리 봇 문구(status.presence)에서 바꾸면 바로 반영된다.
const PRESENCE_INTERVAL_MS = 30 * 60 * 1000;
let presenceTimer: NodeJS.Timeout | undefined;
function updatePresence(): void {
  if (!client.user) return;
  const state = msg("status.presence", { version: appVersion(), servers: client.guilds.cache.size.toLocaleString("ko-KR") });
  client.user.setPresence({ activities: [{ name: "status", type: ActivityType.Custom, state }], status: "online" });
}
// 서버 입장·퇴장이 몰려도 한 번만 바꾸도록 잠깐 모았다가 적용한다.
function schedulePresenceUpdate(): void {
  clearTimeout(presenceTimer);
  presenceTimer = setTimeout(updatePresence, 10_000);
}
onMessagesReloaded(updatePresence);
client.on(Events.GuildCreate, schedulePresenceUpdate);
client.on(Events.GuildDelete, schedulePresenceUpdate);
// 서버에 새로 들어오면 인사와 시작 안내를 올린다(src/bot/welcome.ts, 서버마다 한 번).
client.on(Events.GuildCreate, (guild) => {
  welcomeGuild(guild).catch((e) => console.error(`[welcome] guild=${guild.id}`, e));
});


// 업로드된 simai 채보는 링크를 아는 사람만 열 수 있는 임시 자료라 무한히 쌓아둘 이유가 없다.
// 운영자가 등록한 채보(source='registry')는 지우지 않는다.
const SIMAI_CHART_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SIMAI_CHART_GC_INTERVAL_MS = 24 * 60 * 60 * 1000;
async function runSimaiChartGC(): Promise<void> {
  try {
    const n = await pruneSimaiCharts(SIMAI_CHART_TTL_MS);
    if (n > 0) console.log(`[보면] 만료된 업로드 채보 ${n}건 정리`);
  } catch (e) {
    console.error("[보면] 정리 실패:", e);
  }
  // 원본 채보가 사라진 풀영상 파일·행도 함께 정리(재생성 가능한 캐시).
  try {
    const orphans = await getOrphanChartVideos() as Array<{ id: string; path: string }>;
    for (const o of orphans) {
      if (o.path) { try { fsp.unlinkSync(o.path); } catch { /* 이미 없음 */ } }
      await deleteChartVideo(o.id);
    }
    if (orphans.length > 0) console.log(`[보면] 고아 풀영상 ${orphans.length}건 정리`);
  } catch (e) {
    console.error("[보면] 풀영상 정리 실패:", e);
  }
}

// 풀영상 버튼(chartvid:<id>): 캐시가 있으면 즉시 링크, 없으면 렌더 후 링크. 같은
// 채보 동시 요청은 큐가 하나로 합쳐 렌더한다. 실행자에게만 보이는 응답.
// Discord 기본 업로드 한도(모든 유저 25MB) 안쪽이면 파일로 첨부, 넘으면 링크.
const VIDEO_ATTACH_LIMIT = 24 * 1024 * 1024;

async function deliverChartVideo(i: ButtonInteraction, id: string, title: string, path: string, bytes: number): Promise<void> {
  const url = `${getBaseUrl(PORT)}/chart/video?id=${id}`;
  if (bytes <= VIDEO_ATTACH_LIMIT) {
    const safe = (title || "chart").replace(/[^\w.-]+/g, "_").slice(0, 40) || "chart";
    try {
      await i.editReply({ content: msg("chart.videoAttached", { title: title || "채보" }),
        files: [new AttachmentBuilder(path, { name: `${safe}.mp4` })] });
      return;
    } catch (e) {
      // 첨부가 한도 등으로 실패하면 링크로 폴백.
      console.error("[chartvid] 첨부 실패, 링크로 폴백:", e);
    }
  }
  await i.editReply({ content: msg("chart.videoTooBig", { url }) });
}

async function handleChartVideoButton(i: ButtonInteraction): Promise<void> {
  const id = i.customId.slice("chartvid:".length);
  // 모두가 보도록 공개로 응답한다(ephemeral 아님).
  await i.deferReply();

  const ready = await getReadyVideo(id);
  const row = await getSimaiChart(id) as any;
  const title = row?.title || "채보";
  if (ready) { await deliverChartVideo(i, id, title, ready.path, ready.bytes); return; }

  if (!row) { await i.editReply({ content: msg("chart.unavailable.not-found") }); return; }
  let chart: Chart | null = null;
  try {
    if (row.maidata) { const re = parseMaidata(row.maidata); chart = (re.charts[row.difficulty] ?? Object.values(re.charts)[0] ?? null) as Chart | null; }
    if (!chart) chart = JSON.parse(row.chartJson) as Chart;
  } catch { await i.editReply({ content: msg("chart.videoFailed") }); return; }

  const depth = queueDepth();
  await i.editReply({ content: depth > 0 ? msg("chart.videoQueued", { n: depth }) : msg("chart.videoRendering") });
  try {
    const out = await requestVideo({ id: row.id, title: row.title, artist: row.artist, designer: row.designer, level: row.level, difficulty: row.difficulty, chart });
    await deliverChartVideo(i, id, title, out.path, out.bytes);
  } catch (e) {
    console.error("[chartvid] 렌더 실패:", e);
    await i.editReply({ content: msg("chart.videoFailed") });
  }
}

// 개인정보처리방침이 바뀌면(POLICY_VERSION 상향) 등록 사용자에게 다음 명령 실행 시 1회 고지.
// 명령 응답 뒤 ephemeral 팔로업으로 붙이고, 성공하면 policy_ack 를 올려 다시 안 뜨게 한다.
// 세션 행이 없는(= carol 을 쓴 적 없는) 사용자는 대상 아님(getPolicyAck 이 null).
async function maybeSendPolicyNotice(i: ChatInputCommandInteraction): Promise<void> {
  try {
    if (!i.replied && !i.deferred) return;
    const ack = await getPolicyAck(i.user.id);
    if (ack === null || ack >= POLICY_VERSION) return;
    await i.followUp({ content: policyNoticeText(getBaseUrl(PORT)), flags: MessageFlags.Ephemeral });
    await setPolicyAck(i.user.id, POLICY_VERSION);
  } catch (e) {
    console.error("[policy-notice]", e);
  }
}

// 관리 페이지에서 게시한 패치노트를, 게시 뒤 처음 명령을 쓴 등록 사용자에게 1회 보여 준다.
// 방침 고지와 같은 방식(응답 뒤 ephemeral 팔로업). 보여 준 뒤 patch_ack 를 올린다.
async function maybeSendPatchNotes(i: ChatInputCommandInteraction): Promise<void> {
  try {
    if (!i.replied && !i.deferred) return;
    const now = Date.now();
    const notes = await getUnseenPatchNotes(i.user.id, now - PATCH_NOTE_WINDOW_MS, PATCH_NOTE_SHOW_MAX);
    if (!notes || !notes.length) return;
    // 임베드 전체 글자 수 한도(6000)를 넘지 않게 최신 노트부터 담는다. 첫 노트는 항상 담는다.
    const embeds: EmbedBuilder[] = [];
    let total = 0;
    for (const n of notes) {
      const title = n.title || (n.version ? msg("patchNotes.defaultTitle", { version: n.version }) : msg("patchNotes.defaultTitleNoVersion"));
      const size = title.length + n.body.length + 60;
      if (embeds.length && total + size > 5800) break;
      total += size;
      embeds.push(new EmbedBuilder().setColor(toInt(BRAND.accent)).setTitle(title.slice(0, 256)).setDescription(n.body.slice(0, 4096))
        .setFooter({ text: msg("patchNotes.footer") }).setTimestamp(n.publishedAt));
    }
    await i.followUp({ embeds, flags: MessageFlags.Ephemeral });
    // 보여 준 노트 중 가장 늦은 게시 시각까지 본 것으로 기록한다(게시 시각은 DB 시계라 앱 시각을 섞지 않는다).
    await setPatchAck(i.user.id, Math.max(...notes.map((n) => n.publishedAt)));
  } catch (e) {
    console.error("[patch-notes]", e);
  }
}

client.on(Events.InteractionCreate, async (i) => {
  // 자동완성은 3초 안에 답해야 하고 deferReply 가 없다. 제일 먼저 처리한다.
  if (i.isAutocomplete()) {
    const cmd = findCommand(i.commandName);
    if (!cmd?.autocomplete) { try { await i.respond([]); } catch { /* 이미 만료 */ } return; }
    restoreOptionNames(i, cmd.data.name);
    try { await cmd.autocomplete(i); } catch (e) { console.error(`[autocomplete:${i.commandName}]`, e); }
    return;
  }
  // Activity 실행(앱 실행 메뉴, /검색 "채보 보기" 같은 Activity 링크). Entry Point 를 봇이 처리하게 해 두었다(src/activity.ts).
  // 어떤 보면인지는 Activity 페이지가 링크의 custom_id·인스턴스로 정한다.
  if (i.isPrimaryEntryPointCommand()) {
    try {
      await i.launchActivity();
    } catch (e) {
      console.error("[activity] Activity 실행 실패:", e);
      if (!i.replied && !i.deferred) await i.reply({ content: msg("chart.activityFailed"), flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    return;
  }
  if (i.isChatInputCommand()) {
    const cmd = findCommand(i.commandName);
    if (!cmd) return;
    restoreOptionNames(i, cmd.data.name);
    // maishift 프로필을 처음 받을 때처럼 늦어지면 3초 한도 전에 대신 defer 한다. /문의 는 모달을 띄워야 해서 제외.
    if (cmd !== report) guardSlowAck(i);
    try {
      await cmd.execute(i);
    } catch (e) {
      console.error(`[cmd:${i.commandName}]`, e);
    }
    await maybeSendPolicyNotice(i);
    await maybeSendPatchNotes(i);
    return;
  }
  if (i.isMessageContextMenuCommand()) {
    if (i.commandName === report.contextData.name) {
      try { await report.executeMessage(i); } catch (e) { console.error("[ctxmenu:이슈로 등록]", e); }
    }
    return;
  }
  if (i.isModalSubmit()) {
    if (i.customId.startsWith("photo:")) {
      try { await photo.handleModal(i); } catch (e) { console.error("[photo-modal]", e); }
      return;
    }
    // /랜덤 조건 창의 상수·플레이리스트 입력, /목표 추가 입력 창
    if (i.customId.startsWith("rnd:")) {
      try { await random.handleModal(i); } catch (e) { console.error("[random-modal]", e); }
      return;
    }
    if (i.customId.startsWith("goal:am:")) {
      try { await goal.handleModal(i); } catch (e) { console.error("[goal-modal]", e); }
      return;
    }
    if (i.customId.startsWith("report:modal:")) {
      try { await report.handleModal(i); } catch (e) { console.error("[report-modal]", e); }
    }
    return;
  }
  // /사진관 사진 종류·이용자 선택(핸들러가 바로 defer 한다)
  if ((i.isStringSelectMenu() || i.isUserSelectMenu()) && i.customId.startsWith("photo:")) {
    try { await photo.handleComponent(i); } catch (e) { console.error("[photo-select]", e); }
    return;
  }
  // /곡추천·/랜덤 조건 메뉴, /목표 추가·삭제 메뉴, /플레이트 버전 전환, /운세 다른 구간(핸들러가 바로 응답한다)
  if (i.isStringSelectMenu() || i.isUserSelectMenu()) {
    try {
      if (i.customId.startsWith("rec:")) await songrec.handleComponent(i);
      else if (i.customId.startsWith("rnd:")) await random.handleComponent(i);
      else if (i.isStringSelectMenu() && i.customId.startsWith("goal:")) await goal.handleSelect(i);
      else if (i.isStringSelectMenu() && i.customId.startsWith("plate:")) await plate.handleComponent(i);
      else if (i.isStringSelectMenu() && i.customId.startsWith("fortune:")) await fortune.handleSelect(i);
    } catch (e) {
      console.error("[select]", i.customId.split(":")[0], e);
    }
    return;
  }
  if (i.isButton()) {
    if (i.customId.startsWith("report:")) {
      try { await report.handleButton(i); } catch (e) { console.error("[report-btn]", e); }
      return;
    }
    // /보면 "디스코드에서 보기": 첫 응답이 Activity 띄우기여야 해서 대신 defer(guardSlowAck) 하기 전에 처리한다.
    if (i.customId.startsWith("chartact:")) {
      try { await chart.handleActivityButton(i); } catch (e) { console.error("[chart-activity-btn]", e); }
      return;
    }
    // 프로필을 읽는 버튼도 늦어지면 대신 defer 한다. 원래 메시지를 고치는 버튼은 deferUpdate.
    guardSlowAck(i, ["page:", "search:", "map:", "goal:", "trkd:"].some((p) => i.customId.startsWith(p)) ? "update" : "reply");
    if (i.customId.startsWith("news:")) {
      try { await handleNewsButton(i); } catch (e) { console.error("[news-btn]", e); }
      return;
    }
    if (i.customId.startsWith("chartvid:")) {
      try { await handleChartVideoButton(i); } catch (e) { console.error("[chartvid-btn]", e); }
      return;
    }
    if (i.customId.startsWith("photo:")) {
      try { await photo.handleComponent(i); } catch (e) { console.error("[photo-btn]", e); }
      return;
    }
    // /곡추천·/랜덤 다시 뽑기·조건 바꾸기·뽑기, /플레이트 종류·전체 보기, /보면 난이도
    if (i.customId.startsWith("rec:")) {
      try { await songrec.handleComponent(i); } catch (e) { console.error("[songrec-btn]", e); }
      return;
    }
    if (i.customId.startsWith("rnd:")) {
      try { await random.handleComponent(i); } catch (e) { console.error("[random-btn]", e); }
      return;
    }
    // /운세 "구간별 운세": 누른 사람에게만 그날 구간별 행운의 곡
    if (i.customId.startsWith("fortune:")) {
      try { await fortune.handleButton(i); } catch (e) { console.error("[fortune-btn]", e); }
      return;
    }
    if (i.customId.startsWith("plate:")) {
      try { await plate.handleComponent(i); } catch (e) { console.error("[plate-btn]", e); }
      return;
    }
    if (i.customId.startsWith("chartd:")) {
      try { await chart.handleDifficultyButton(i); } catch (e) { console.error("[chart-diff-btn]", e); }
      return;
    }
    if (i.customId.startsWith("circle:")) {
      try { await circle.handleButton(i); } catch (e) { console.error("[circle-btn]", e); }
      return;
    }
    if (i.customId.startsWith("goal:")) {
      try { await goal.handleButton(i); } catch (e) { console.error("[goal-btn]", e); }
      return;
    }
    if (i.customId.startsWith("recent:") || i.customId.startsWith("page:")) {
      try {
        const parts = i.customId.split(":");
        const userId = parts[1];
        const gameIdx = parseInt(parts[2] ?? "0") || 0;
        const stored = await loadUserSession(userId);
        if (!stored?.friendCode) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        const cached = await getCachedProfile(stored.friendCode);
        if (!cached) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        // 예전에 올린 프로필의 버튼이라도, 그 뒤 북마클릿 없이 maishift 만 갱신했으면 목록이 예전 것이라 보여 주지 않는다.
        if (!showsRecentPlays(cached)) { await (i as ButtonInteraction).reply({ content: msg("button.recentStale"), ...EPHEMERAL_REPLY }); return; }
        const result = await recentEmbeds(cached, userId, gameIdx);
        if (i.customId.startsWith("recent:")) {
          await (i as ButtonInteraction).reply({ ...result, ...EPHEMERAL_REPLY });
        } else {
          await (i as ButtonInteraction).update(result);
        }
      } catch (e) {
        console.error("[recent-btn]", e);
      }
      return;
    }
    if (i.customId.startsWith("share:")) {
      try {
        const parts = i.customId.split(":");
        const targetUserId = parts[1];
        const gameIdx = parseInt(parts[2]) || 0;
        const songIdx = parseInt(parts[3]) || 0;
        const stored = await loadUserSession(targetUserId);
        if (!stored?.friendCode) { await (i as ButtonInteraction).reply({ content: msg("button.profileNotFound"), ...EPHEMERAL_REPLY }); return; }
        const cached = await getCachedProfile(stored.friendCode);
        if (!cached) { await (i as ButtonInteraction).reply({ content: msg("button.profileNotFound"), ...EPHEMERAL_REPLY }); return; }
        if (!showsRecentPlays(cached)) { await (i as ButtonInteraction).reply({ content: msg("button.recentStale"), ...EPHEMERAL_REPLY }); return; }
        const result = await recentEmbeds(cached, targetUserId, gameIdx);
        const emb = result.embeds[songIdx];
        if (!emb) { await (i as ButtonInteraction).reply({ content: msg("button.songNotFound"), ...EPHEMERAL_REPLY }); return; }
        emb.setFooter({ text: msg("button.shareFooter", { name: cached.playerName, sharer: i.user.username }) });
        const file = result.files.find((f) => f.name === `jacket${songIdx}.png`);
        await (i as ButtonInteraction).reply({ ...withTarget(targetUserId), embeds: [emb], files: file ? [file] : [] });
      } catch (e) {
        console.error("[share-btn]", e);
      }
      return;
    }
    if (i.customId.startsWith("rt:")) {
      try {
        const parts = i.customId.split(":");
        const userId = parts[1];
        const stored = await loadUserSession(userId);
        if (!stored?.friendCode) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        const cached = await getCachedProfile(stored.friendCode);
        if (!cached) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        await (i as ButtonInteraction).reply({ ...rtTableEmbed(cached, await getTranslateTitles(userId)), ...EPHEMERAL_REPLY });
      } catch (e) {
        console.error("[rt-btn]", e);
      }
      return;
    }
    if (i.customId.startsWith("mapopen:")) {
      try {
        const parts = i.customId.split(":");
        const userId = parts[1];
        if (userId !== i.user.id) { await (i as ButtonInteraction).reply({ content: msg("button.ownMapOpenOnly"), ...EPHEMERAL_REPLY }); return; }
        const stored = await loadUserSession(userId);
        if (!stored?.friendCode) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        const cached = await getCachedProfile(stored.friendCode);
        if (!cached) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        await (i as ButtonInteraction).deferReply(EPHEMERAL_REPLY);
        await (i as ButtonInteraction).editReply(await mapAreaEmbed(cached, userId, 0));
      } catch (e) {
        console.error("[mapopen-btn]", e);
      }
      return;
    }
    if (i.customId.startsWith("map:")) {
      try {
        const parts = i.customId.split(":");
        const userId = parts[1];
        const pageIdx = parseInt(parts[2] ?? "0") || 0;
        if (userId !== i.user.id) { await (i as ButtonInteraction).reply({ content: msg("button.ownMapViewOnly"), ...EPHEMERAL_REPLY }); return; }
        const stored = await loadUserSession(userId);
        if (!stored?.friendCode) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        const cached = await getCachedProfile(stored.friendCode);
        if (!cached) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        await (i as ButtonInteraction).deferUpdate();
        await (i as ButtonInteraction).editReply(await mapAreaEmbed(cached, userId, pageIdx));
      } catch (e) {
        console.error("[map-btn]", e);
      }
      return;
    }
    if (i.customId.startsWith("mapshare:")) {
      try {
        const parts = i.customId.split(":");
        const userId = parts[1];
        const areaIdx = parseInt(parts[2] ?? "0") || 0;
        if (userId !== i.user.id) { await (i as ButtonInteraction).reply({ content: msg("button.ownMapShareOnly"), ...EPHEMERAL_REPLY }); return; }
        const stored = await loadUserSession(userId);
        if (!stored?.friendCode) { await (i as ButtonInteraction).reply({ content: msg("button.profileNotFound"), ...EPHEMERAL_REPLY }); return; }
        const cached = await getCachedProfile(stored.friendCode);
        if (!cached) { await (i as ButtonInteraction).reply({ content: msg("button.profileNotFound"), ...EPHEMERAL_REPLY }); return; }
        await (i as ButtonInteraction).deferReply();
        const result = await mapAreaEmbed(cached, userId, Math.floor(areaIdx / 5));
        const emb = result.embeds[areaIdx % 5];
        if (!emb) { await (i as ButtonInteraction).reply({ content: msg("button.mapNotFound"), ...EPHEMERAL_REPLY }); return; }
        emb.setFooter({ text: msg("button.mapShareFooter", { name: cached.playerName, sharer: i.user.username }) });
        const file = result.files.find((f) => f.name === `map${areaIdx}.png`);
        await (i as ButtonInteraction).editReply({ ...withTarget(userId), embeds: [emb], files: file ? [file] : [] });
      } catch (e) {
        console.error("[mapshare-btn]", e);
      }
      return;
    }
    // /검색 "N번 상세"·상세 카드의 난이도 바꾸기
    if (i.customId.startsWith("trk:") || i.customId.startsWith("trkd:")) {
      try { await handleTrackButton(i as ButtonInteraction); } catch (e) { console.error("[track-btn]", e); }
      return;
    }
    // /검색 페이지 버튼·보기 바꾸기(간단히 ↔ 자세히): search:<토큰>:<페이지>[:c]
    if (i.customId.startsWith("search:")) {
      try {
        const btn = parseSearchButtonId(i.customId);
        const ctx = btn && getSearchCtx(btn.token);
        if (!btn || !ctx) { await (i as ButtonInteraction).reply({ content: msg("searchResult.expired"), ...EPHEMERAL_REPLY }); return; }
        const stored = await loadUserSession(ctx.userId);
        if (!stored?.friendCode) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        const cached = await getCachedProfile(stored.friendCode);
        if (!cached) { await (i as ButtonInteraction).reply({ content: msg("button.needProfile"), ...EPHEMERAL_REPLY }); return; }
        const result = await searchResultEmbeds(cached, ctx.userId, ctx.query, btn.page, ctx.typeFilter, btn.token, btn.view);
        await (i as ButtonInteraction).update(result);
      } catch (e) {
        console.error("[search-btn]", e);
      }
      return;
    }
  }
});

async function main(): Promise<void> {
  await initializeStorage();
  initEncryption(CONFIG.encryptionKey);
  if (CONFIG.baseUrl) setBaseUrl(CONFIG.baseUrl);
  startWebServer(PORT);
  setGuildCountProvider(() => client.guilds.cache.size);
  setGatewayPingProvider(() => client.ws.ping);
  process.on("SIGINT", () => { void closeStorage().finally(() => process.exit(0)); });
  process.on("SIGTERM", () => { void closeStorage().finally(() => process.exit(0)); });
  await client.login(CONFIG.token);
}

void main().catch((e) => { console.error("[startup] storage initialization failed", e); process.exitCode = 1; });
