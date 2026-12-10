/**
 * /운세 — 날마다 레이팅 구간 6개마다 운세(별점·한마디·럭키 아이템·조심할 것)와 행운의 곡 하나를 정한다(src/fortune.ts).
 * 같은 날 같은 구간이면 모두 같다(오하아사의 별자리처럼). 2026-12-08 사용자가 "오늘의 과제곡처럼 느껴진다"고 해 곡을 권하던
 * 해설을 빼고 운을 앞에 두었다 — 너무 복잡하게 보이지 않게 줄을 늘리지 않는다.
 *
 * 화면(Components V2, 카드 하나 — 오하아사 봇 카드를 참고해 덩어리마다 빈 줄로 나누고 이름표는 인용 막대·굵게, 2026-12-08 사용자):
 * "오늘의 운세"·날짜, 구간(인용)·레이팅 범위 / 종합운 별·한마디 / 행운의 버튼·색·조심할 것(인용, 한 줄에 하나) ─ "행운의 곡" 곡·재킷,
 * BPM·노트 수·길이, 오늘 해냈으면 그 기록·누적/연속 / 미리보기 GIF ─ 운영자 한마디 또는 특징 한 줄 / 외부 출력.
 * 다른 구간의 운세는 카드에 넣지 않는다(2026-12-07 사용자 요청).
 * "구간별 운세" 버튼(`fortune:tiers:<YYYYMMDD>`, 누른 사람에게만 한 카드 목록)은 만들어 두었지만 꺼 두었다(SHOW_TIERS_BUTTON).
 * 내 구간은 maishift 연동 레이팅으로 정하고, 연동하지 않았거나 못 불러오면 다른 명령과 같은 안내를 본인에게만(구간별 운세 버튼과 함께).
 * "오늘 해냈어요"·누적/연속은 fortune_clears(src/fortuneClears.ts — 성과가 생길 때 남긴다)를 읽는다.
 *
 * 미리보기 GIF·해설 재료는 보여 주는 보면 하나만 받는다(mai-notes 본문을 한꺼번에 받지 않는다). 하루에 6개뿐이라
 * 같은 보면은 메모리에 두고 같이 쓴다(assetCache).
 */
import {
  SlashCommandBuilder, ChatInputCommandInteraction, ButtonInteraction, AttachmentBuilder, ContainerBuilder, MessageFlags,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SeparatorSpacingSize, escapeMarkdown, StringSelectMenuBuilder,
  type StringSelectMenuInteraction,
} from "discord.js";
import { toInt, color } from "@team-carol/design-system";
import {
  getTranslateTitles, getUserFriendCode, getCachedProfile, getFortuneComment, getMaishiftLink, getFortuneClear, listFortuneClearDays,
} from "../../storage";
import type { FortuneClearRow } from "../../storage/types";
import { settleMaishiftRecords } from "../../maishift";
import { normalizeQuery, displayTitle } from "../../aliases";
import { padColumn } from "../utils/ggsans";
import { notRegisteredNotice } from "../utils/notRegistered";
import { songContainer, jacketAttachment } from "../utils/songCard";
import { searchResultEmbeds } from "../utils/embeds";
import { songPickValue } from "../../constants";
import { searchAllCharts } from "../../simai/chartSearch";
import { resolveChart, ChartUnavailableError } from "../../simai/source";
import { parseMaidata } from "../../simai/parse";
import type { Chart } from "../../simai/types";
import { renderPreviewGif } from "../utils/chartGif";
import { ratingColor } from "../utils/roles";
import { msg } from "../../messages";
import { fortuneOfDay } from "../../fortuneDaily";
import {
  fortuneTier, fortuneTierOf, fortuneEntry, tierName, chartTrait, chartCaution, chartFacts,
  fortuneChartKey, fortuneDay, fortuneDateText, clearStreak, clipTitle, fortuneLuck, fillText, fortuneRanking, tierRangeText,
  FORTUNE_TIERS,
  type DailyFortune, type FortuneEntry, type FortuneChart, type FortuneChartFacts, type FortuneTierId, type FortuneTag,
} from "../../fortune";
import { chartTags } from "../../mainotes";
import { fortuneTextPools, type FortuneTextPools } from "../../fortuneTexts";
import { tagDisplayName } from "../../nameTranslations";

// 운세 곡 난이도 문자열 → carol 내부 난이도 번호(등록 채보 매칭용).
const DIFF_NUM: Record<string, number> = {
  BASIC: 1, ADVANCED: 2, EXPERT: 3, MASTER: 4, "Re:MASTER": 5,
};

/** 카드 띠 색: 그 구간의 레이팅 색(프로필 임베드 색과 같다). */
function tierColor(id: FortuneTierId): number {
  const t = fortuneTier(id)!;
  return ratingColor(t.colorAt ?? t.min);
}

/**
 * 운세 보면과 같은 곡·같은 난이도의 채보(mai-notes 또는 등록 채보). 없으면 null.
 * ST/DX(스탠다드/디럭스)는 채보가 다르므로 kind 로 고른 뒤, 그 maidata 에서 정확한 난이도를 뽑는다.
 * mai-notes 는 보면 하나가 난이도 하나다.
 */
async function findChart(c: FortuneChart): Promise<{ chart: Chart; id: string; title: string; artist: string; designer: string; level: string; difficulty: number } | null> {
  const wantDiff = DIFF_NUM[c.diff];
  if (!wantDiff) return null;
  const wantType = c.kind === "DX" ? "deluxe" : "standard";
  const nt = normalizeQuery(c.title);
  const exact = searchAllCharts(c.title, 25).filter((h) => normalizeQuery(h.title) === nt && h.difficulty === wantDiff);
  if (exact.length === 0) return null;
  // 같은 타입(ST/DX) 우선, 타입 미상("")은 차선, 그다음 아무거나.
  const pick = exact.find((h) => h.type === wantType) ?? exact.find((h) => h.type === "") ?? exact[0];
  const resolved = await resolveChart(pick.key);
  const parsed = parseMaidata(resolved.maidata);
  // mai-notes 본문은 헤더가 없어 난이도 키가 0(미상)이다. 보면 하나가 난이도 하나라 그 하나를 쓴다.
  const chart = parsed.charts[wantDiff] ?? (pick.source === "mainotes" ? Object.values(parsed.charts)[0] : undefined);
  if (!chart || chart.notes.length === 0) return null;
  return {
    chart, id: resolved.storedId ?? pick.key, title: resolved.title, artist: resolved.artist,
    designer: resolved.designer, level: resolved.level, difficulty: wantDiff,
  };
}

/** mai-notes 가 이 보면에 붙인 태그(한국어 이름은 /관리 → 이름 번역 "보면 태그"). 메모리 인덱스만 본다. */
function fortuneTags(c: FortuneChart): FortuneTag[] {
  const diff = DIFF_NUM[c.diff];
  if (!diff) return [];
  return chartTags(c.title, c.kind, diff).map((t) => ({ name: tagDisplayName(t.name), jp: t.name, group: t.group }));
}

interface ChartAssets {
  gif: Buffer | null;
  facts: FortuneChartFacts | null;
  /** 채보를 찾다가 실패했으면(네트워크 등) false — 잠시 뒤 다시 찾는다 */
  ok: boolean;
}
const ASSET_CACHE_MAX = 10;
const ASSET_RETRY_MS = 10 * 60 * 1000;
const assetCache = new Map<string, { at: number; job: Promise<ChartAssets> }>();

async function loadAssets(c: FortuneChart): Promise<ChartAssets> {
  let found: Awaited<ReturnType<typeof findChart>>;
  try {
    found = await findChart(c);
  } catch (e) {
    // 본문이 없거나 받지 않게 해 둔 보면은 "채보 없음"으로 본다. 그 밖(네트워크 등)은 잠시 뒤 다시 찾는다.
    if (e instanceof ChartUnavailableError) return { gif: null, facts: null, ok: true };
    console.error("[운세] 채보 찾기 실패:", c.title, (e as Error).message);
    return { gif: null, facts: null, ok: false };
  }
  if (!found) return { gif: null, facts: null, ok: true };
  // 미리보기는 부가 기능이라 실패해도 해설·메시지는 나간다.
  const gif = await renderPreviewGif(found).then((r) => r.gif).catch((e) => {
    console.error("[운세] 미리보기 생성 실패:", e);
    return null;
  });
  return { gif, facts: chartFacts(found.chart), ok: true };
}

/** 보면의 미리보기 GIF·해설 재료. 같은 보면은 같이 쓴다(동시에 와도 한 번만 만든다). */
async function chartAssets(c: FortuneChart): Promise<ChartAssets> {
  const key = fortuneChartKey(c);
  const hit = assetCache.get(key);
  if (hit) {
    const v = await hit.job;
    if (v.ok || Date.now() - hit.at < ASSET_RETRY_MS) return v;
  }
  const job = loadAssets(c);
  assetCache.delete(key);
  assetCache.set(key, { at: Date.now(), job });
  while (assetCache.size > ASSET_CACHE_MAX) assetCache.delete(assetCache.keys().next().value!);
  return job;
}

/**
 * 실행한 사람의 구간(maishift 레이팅). 못 불러오면 null.
 * 방금 maishift 에 올린 기록의 성과(행운의 곡 달성)가 반영될 때까지 잠깐 기다린다(/성과 와 같은 방식, 더 짧게).
 */
async function viewerTier(userId: string, profileKey: string): Promise<FortuneTierId | null> {
  try {
    const p = await getCachedProfile(profileKey);
    if (!p || !Number.isFinite(p.rating)) return null;
    const link = await getMaishiftLink(userId);
    if (link) await settleMaishiftRecords(link, 60_000, 4_000);
    return fortuneTierOf(p.rating).id;
  } catch (e) {
    console.error("[운세] 레이팅 조회 실패:", e);
    return null;
  }
}

function isClearOf(clear: FortuneClearRow | null, c: FortuneChart): boolean {
  return !!clear && fortuneChartKey({ title: clear.title, kind: clear.kind as FortuneChart["kind"], diff: clear.diff }) === fortuneChartKey(c);
}

/** 오늘 해냈으면 그 기록 한 줄(달성률이 올랐으면 전 → 후). */
function clearedLine(clear: FortuneClearRow): string {
  const vars = { before: clear.before.toFixed(4), after: clear.after.toFixed(4), fc: clear.fc };
  return msg(clear.after > clear.before + 0.00005 ? "fortune.cleared" : "fortune.clearedSame", vars).trimEnd();
}

/**
 * 카드 위 글: 그 구간의 운세(같은 날 같은 구간이면 모두 같다). 오하아사 봇 카드처럼 덩어리(제목·구간 / 종합운·한마디 /
 * 럭키 아이템)마다 빈 줄로 나누고, 이름표는 인용 막대·굵게로 구분한다(2026-12-08 사용자 — 한 줄에 몰아 쓰면 알아보기 힘들다고 함).
 * 날짜·레이팅 범위는 넣지 않고, 행운의 버튼·색·조심할 것은 문장으로 쓴다(같은 날 사용자 요청).
 * caution 은 행운의 곡의 특징(chartCaution, 보여 줄 이름). 없으면 조심할 것 줄을 뺀다.
 * 한마디·문장은 관리 페이지 "운세 문장" 탭에서 고친 목록(src/fortuneTexts.ts, pools)에서 고른다.
 */
export function fortuneIntro(day: string, tier: FortuneTierId, caution: string | null, pools: FortuneTextPools = fortuneTextPools()): string {
  const luck = fortuneLuck(day, tier, pools);
  return [
    [msg("fortune.cardTitle"), msg("fortune.tierLine", { tier: tierName(tier) })],
    [msg("fortune.rank", { rank: luck.rank }), luck.line],
    [
      msg("fortune.luckLine.button", { text: fillText(luck.buttonLine, { button: luck.button }) }),
      msg("fortune.luckLine.color", { text: fillText(luck.colorLine, { color: luck.color }) }),
      ...(caution ? [msg("fortune.luckLine.caution", { text: fillText(luck.cautionLine, { caution: escapeMarkdown(caution) }) })] : []),
    ],
  ].map((block) => block.join("\n")).join("\n\n");
}

interface CardInput {
  /** 운세 날짜(운세는 날짜·구간으로 정해진다) */
  day: string;
  entry: FortuneEntry;
  translate: boolean;
  /** 보는 사람의 그날 행운의 곡 성과 */
  clear: FortuneClearRow | null;
  /** 누적·연속 */
  stats: { total: number; streak: number };
  /** 외부 출력 옆 버튼(행운의 곡, 구간별 운세) */
  buttons: ButtonBuilder[];
  /** 버튼 줄 위 "다른 구간 운세 보기" 드롭다운 */
  menu?: ActionRowBuilder<StringSelectMenuBuilder>;
}

async function fortuneCard(x: CardInput): Promise<{ card: ContainerBuilder; files: AttachmentBuilder[] }> {
  const c = x.entry.chart;
  const [jacket, assets, written] = await Promise.all([
    jacketAttachment(c.title, c.kind, "jacket.png"),
    chartAssets(c),
    getFortuneComment(c.title, c.kind, c.diff).catch((e) => {
      console.error("[운세] 해설 조회 실패:", e);
      return null;
    }),
  ]);
  // 재킷은 첨부 파일로(DX NET 주소는 디스코드가 못 불러온다). 보면이 있으면 /보면 과 같은 미리보기 GIF 를 곡 아래에.
  const files: AttachmentBuilder[] = [];
  if (jacket) files.push(jacket);
  if (assets.gif) files.push(new AttachmentBuilder(assets.gif, { name: "preview.gif" }));

  // 조심할 것은 행운의 곡의 특징(mai-notes 태그, 없으면 노트 수로 본 특징).
  const tags = fortuneTags(c);
  const caution = chartCaution(assets.facts, tags);
  const intro = fortuneIntro(x.day, x.entry.tier, caution?.text ?? null);
  // 곡 옆: 오늘 해냈으면 그 기록, 누적·연속. BPM / 노트 수 / 길이 줄은 2026-12-08 사용자 요청으로 뺐다(곡 정보는 "행운의 곡" 버튼의 /검색 에서).
  const lines = [
    ...(isClearOf(x.clear, c) ? [clearedLine(x.clear!)] : []),
    ...(x.stats.total > 0 ? [msg("fortune.clearStats", x.stats)] : []),
  ];
  // 미리보기 아래: 운영자가 쓴 한마디가 있으면 그것, 없으면 특징(mai-notes 태그면 끝에 출처, 없으면 노트 수로 본 특징 하나).
  const comment = written?.trim() ?? "";
  const trait = comment ? "" : chartTrait(assets.facts, tags).join(" / ");
  // 태그를 특징 줄이나 조심할 것에 썼으면 출처를 적는다.
  const usedTags = (!!trait && tags.length > 0) || !!caution?.fromTag;
  const traitText = trait ? (usedTags ? msg("fortune.traitCredit", { trait }) : trait) : usedTags ? msg("fortune.tagCredit") : "";
  const body = [comment, traitText ? msg("fortune.facts", { facts: traitText }) : ""].filter(Boolean).join("\n");
  const card = songContainer({
    title: c.title, kind: c.kind, diff: c.diff, constant: c.constant, translate: x.translate,
    accent: tierColor(x.entry.tier),
    intro,
    kicker: msg("fortune.luckySong"),
    lines,
    ...(body ? { body } : {}),
    buttons: x.buttons,
    ...(x.menu ? { menus: [x.menu] } : {}),
    ...(assets.gif ? { image: "preview.gif" } : {}),
  }, jacket);
  return { card, files };
}

export const data = new SlashCommandBuilder()
  .setName("운세")
  .setDescription("오늘의 레이팅 구간별 운세를 확인합니다.");

/**
 * "구간별 운세" 버튼을 달지. 2026-12-07 사용자가 "일단 지금은 빼자"고 해 꺼 두었다 — true 로 바꾸면 카드와 안내에 버튼이
 * 다시 붙는다(목록·버튼 처리 `tiersContainer`·`handleButton`·라우터는 그대로 둔다).
 */
export const SHOW_TIERS_BUTTON = false;

/**
 * "다른 구간 운세 보기" 드롭다운(`fortune:tier:<YYYYMMDD>`, 2026-12-08 사용자 요청 — 오하아사 봇의 "다른 별자리 운세 보기"처럼).
 * 6구간을 높은 구간부터, 설명에 레이팅 범위와 그날 등수. 고르면 고른 사람에게만 그 구간 카드(handleSelect).
 */
export function otherTiersMenu(day: string): ActionRowBuilder<StringSelectMenuBuilder> {
  const ranking = fortuneRanking(day);
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`fortune:tier:${day.replace(/-/g, "")}`)
    .setPlaceholder(msg("fortune.otherTiers"))
    .addOptions(FORTUNE_TIERS.map((t) => ({
      label: tierName(t.id),
      value: t.id,
      description: msg("fortune.tierOption", { range: tierRangeText(t.id), rank: ranking.indexOf(t.id) + 1 }),
    })));
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

/**
 * "행운의 곡" 버튼(`fortune:song:<곡 고르기 해시 10자>`, 2026-12-08 사용자 요청 — /서클 의 "서클 챌린지" 버튼처럼).
 * 누른 사람의 기록으로 그 곡(같은 ST/DX)의 /검색 결과를 채널에 띄운다. 해시는 /검색 자동완성 값(constants.ts songPickValue)과 같다.
 */
export function luckySongButton(c: Pick<FortuneChart, "title" | "kind">): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(`fortune:song:${songPickValue(c.title, c.kind).slice(1)}`)
    .setLabel(msg("fortune.songButton"))
    .setStyle(ButtonStyle.Primary);
}

/** "구간별 운세" 버튼(`fortune:tiers:<YYYYMMDD>`). 누르면 그날 6구간의 곡 목록을 누른 사람에게만 보여 준다. 꺼 두었으면 없음. */
function tiersButtons(day: string): ButtonBuilder[] {
  if (!SHOW_TIERS_BUTTON) return [];
  return [new ButtonBuilder()
    .setCustomId(`fortune:tiers:${day.replace(/-/g, "")}`)
    .setLabel(msg("fortune.tiersButton"))
    .setStyle(ButtonStyle.Secondary)];
}
function tiersRows(day: string): ActionRowBuilder<ButtonBuilder>[] {
  const buttons = tiersButtons(day);
  return buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [];
}

/** 안내는 본인에게만: 공개 "생각 중" 메시지를 지우고 비공개로. 구간별 운세 버튼을 켜 두었으면 남긴다(내 구간을 몰라도 목록은 볼 수 있게). */
async function privateNotice(interaction: ChatInputCommandInteraction, content: string, day: string | null): Promise<void> {
  await interaction.deleteReply().catch(() => {});
  await interaction.followUp({ content, components: day ? tiersRows(day) : [], flags: MessageFlags.Ephemeral });
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const userId = interaction.user.id;
  const day = fortuneDay();
  // 내 구간의 곡만 보여 주므로 연동하지 않았으면 다른 명령처럼 본인에게만 안내한다(DB 만 보는 빠른 확인).
  const profileKey = await getUserFriendCode(userId).catch(() => null);
  if (!profileKey) {
    await interaction.reply({ content: await notRegisteredNotice(userId, true), components: tiersRows(day), flags: MessageFlags.Ephemeral });
    return;
  }
  // 미리보기 GIF 렌더·maishift 레이팅 조회가 수 초 걸릴 수 있으므로 먼저 defer.
  await interaction.deferReply();
  const [fortune, tier, translate] = await Promise.all([
    fortuneOfDay(day, true).catch((e) => {
      console.error("[운세] 오늘의 운세 만들기 실패:", e);
      return null;
    }),
    viewerTier(userId, profileKey),
    getTranslateTitles(userId),
  ]);
  if (!fortune) return privateNotice(interaction, msg("fortune.noSongs"), null);
  // 레이팅을 못 불러왔으면(비공개·지역 없음·이용 한도 등) 다른 명령과 같은 안내.
  if (!tier) return privateNotice(interaction, await notRegisteredNotice(userId, true), day);
  const entry = fortuneEntry(fortune, tier);
  if (!entry) return privateNotice(interaction, msg("fortune.noSongs"), day);
  // 성과 기록은 viewerTier 가 maishift 반영을 기다린 뒤에 읽는다.
  const [clear, days] = await Promise.all([getFortuneClear(userId, day), listFortuneClearDays(userId)]).catch((e) => {
    console.error("[운세] 달성 기록 조회 실패:", e);
    return [null, [] as string[]] as const;
  });
  const shown = await fortuneCard({
    day, entry, translate, clear, stats: clearStreak(days, day), buttons: [luckySongButton(entry.chart), ...tiersButtons(day)],
    menu: otherTiersMenu(day),
  });
  await interaction.editReply({
    components: [shown.card],
    files: shown.files,
    flags: MessageFlags.IsComponentsV2,
  });
}

/**
 * 구간별 행운의 곡 목록(한 카드, 한 구간 한 줄: 레이팅 / 난이도(상수) / 제목 [ST|DX]). 이모지는 넣지 않는다 — 길어져서
 * 모바일에서 줄바꿈되면 보기 싫다고 해서(2026-12-07 사용자 요청) 글자만 쓰고, 긴 제목은 줄인다(clipTitle).
 */
export function tiersContainer(f: DailyFortune, translate: boolean): ContainerBuilder {
  // /검색 점수표처럼 픽셀 기준으로 열을 맞춘다(ggsans.ts): 숫자만 잴 수 있어 시작 레이팅(오른쪽 정렬)·상수(뒤를 채움)를
  // 맞춘다. 곡명은 기기마다 폭이 달라 맨 끝에 둔다.
  const ratingCells = f.entries.map((e) => String(fortuneTier(e.tier)!.min));
  const constCells = f.entries.map((e) => e.chart.constant.toFixed(1));
  const ratings = padColumn(ratingCells) ?? ratingCells;
  const constants = padColumn(constCells, 400, { align: "left" }) ?? constCells;
  const lines = f.entries.map((e, i) => msg("fortune.tiersRow", {
    rating: ratings[i], constant: constants[i],
    title: escapeMarkdown(clipTitle(displayTitle(e.chart.title, translate))), kind: e.chart.kind,
  }));
  return new ContainerBuilder()
    .setAccentColor(toInt(color.accent))
    .addTextDisplayComponents((t) => t.setContent(msg("fortune.tiersTitle", { date: fortuneDateText(f.day) })))
    .addSeparatorComponents((s) => s.setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents((t) => t.setContent(lines.join("\n")));
}

/** "구간별 운세" 버튼(`fortune:tiers:<YYYYMMDD>`): 누른 사람에게만 그날 목록. 지난 날은 저장된 배정만(30일). */
export async function handleButton(i: ButtonInteraction): Promise<void> {
  const song = /^fortune:song:([0-9a-f]{10})$/.exec(i.customId);
  if (song) return showLuckySong(i, `#${song[1]}`);
  const m = /^fortune:tiers:(\d{4})(\d{2})(\d{2})$/.exec(i.customId);
  if (!m) return;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const [fortune, translate] = await Promise.all([
    fortuneOfDay(day, day === fortuneDay()).catch((e) => {
      console.error("[운세] 배정 읽기 실패:", e);
      return null;
    }),
    getTranslateTitles(i.user.id),
  ]);
  if (!fortune) {
    await i.editReply({ content: msg("fortune.expired") });
    return;
  }
  await i.editReply({ components: [tiersContainer(fortune, translate)], flags: MessageFlags.IsComponentsV2 });
}

/**
 * "행운의 곡" 버튼: 누른 사람의 기록으로 그 곡의 /검색 결과(서클 챌린지 버튼과 같은 방식). 채널에 공개로 띄운다 — /운세 카드도 공개다.
 * 연동하지 않았으면 다른 명령과 같은 안내를 본인에게만.
 */
async function showLuckySong(i: ButtonInteraction, pick: string): Promise<void> {
  const friendCode = await getUserFriendCode(i.user.id).catch(() => null);
  const viewer = friendCode ? await getCachedProfile(friendCode).catch(() => null) : null;
  if (!viewer) {
    await i.reply({ content: await notRegisteredNotice(i.user.id, true), flags: MessageFlags.Ephemeral });
    return;
  }
  await i.deferReply();
  try {
    await i.editReply(await searchResultEmbeds(viewer, i.user.id, pick, 0));
  } catch (e) {
    console.error("[운세] 행운의 곡 검색 실패:", e);
    await i.editReply({ content: msg("search.failed") }).catch(() => {});
  }
}

/**
 * "다른 구간 운세 보기" 드롭다운(`fortune:tier:<YYYYMMDD>`): 고른 사람에게만 그 구간 카드(운세 + 행운의 곡, 같은 드롭다운 포함).
 * 공개 카드에서 고르면 새 비공개 답장, 그 비공개 카드에서 다시 고르면 그 카드를 바꾼다(메시지가 쌓이지 않게).
 * 누구나 고를 수 있다(연동하지 않아도 — 운세는 구간마다 같다). 누적·연속은 그 사람의 구간을 몰라 넣지 않고,
 * 그 곡을 해냈으면 그 기록만 붙인다. 지난 날은 저장된 배정만(30일).
 */
export async function handleSelect(i: StringSelectMenuInteraction): Promise<void> {
  const m = /^fortune:tier:(\d{4})(\d{2})(\d{2})$/.exec(i.customId);
  const tier = fortuneTier(i.values[0] ?? "");
  if (!m || !tier) return;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  const inPlace = i.message.flags.has(MessageFlags.Ephemeral);
  if (inPlace) await i.deferUpdate();
  else await i.deferReply({ flags: MessageFlags.Ephemeral });
  const [fortune, translate, clear] = await Promise.all([
    fortuneOfDay(day, day === fortuneDay()).catch((e) => {
      console.error("[운세] 배정 읽기 실패:", e);
      return null;
    }),
    getTranslateTitles(i.user.id),
    getFortuneClear(i.user.id, day).catch(() => null),
  ]);
  const entry = fortune ? fortuneEntry(fortune, tier.id) : null;
  if (!entry) {
    if (inPlace) await i.followUp({ content: msg("fortune.expired"), flags: MessageFlags.Ephemeral });
    else await i.editReply({ content: msg("fortune.expired") });
    return;
  }
  const shown = await fortuneCard({
    day, entry, translate, clear, stats: { total: 0, streak: 0 }, buttons: [luckySongButton(entry.chart)], menu: otherTiersMenu(day),
  });
  // 바꿀 때는 예전 첨부(재킷·미리보기)를 지우고 새로 붙인다.
  await i.editReply({ components: [shown.card], files: shown.files, attachments: [], flags: MessageFlags.IsComponentsV2 });
}
