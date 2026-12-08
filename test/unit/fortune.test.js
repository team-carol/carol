// /운세: 레이팅 구간·구간별 레벨대, 날짜로 정해지는 구간별 행운의 곡 배정과 운세(별점·한마디·럭키 아이템·조심할 것),
// 행운의 곡 달성(구간 맞추기·연속 일수), 행운의 곡 특징 한 줄, 곡 카드의 운세·특징 칸, 관리 페이지.
const test = require("node:test");
const assert = require("node:assert/strict");
const f = require("../../dist/fortune.js");

const DIFFS = ["EXPERT", "MASTER", "Re:MASTER"];
/** 상수 10.0~15.0 사이에 고르게 퍼진 보면 n곡(곡마다 난이도 하나) + 범위 밖 보면 몇 개. */
function pool(n, prefix = "song") {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ title: `${prefix}${i}`, kind: i % 2 ? "DX" : "ST", diff: DIFFS[i % 3], constant: Math.round((10 + (i % 51) / 10) * 10) / 10 });
  }
  out.push({ title: "easy", kind: "DX", diff: "MASTER", constant: 9.5 });
  out.push({ title: "hard", kind: "DX", diff: "MASTER", constant: 15.1 });
  return out;
}

test("구간: 동(동 미만 포함)·은·금·백금·무지개·무지개(극) 6구간, 경계값", () => {
  const cases = [
    [0, "bronze"], [11999, "bronze"], [12999, "bronze"], [13000, "silver"], [13999, "silver"],
    [14000, "gold"], [14499, "gold"], [14500, "platinum"], [14999, "platinum"],
    [15000, "rainbow"], [15999, "rainbow"], [16000, "hyper"], [17500, "hyper"],
  ];
  for (const [rating, id] of cases) assert.equal(f.fortuneTierOf(rating).id, id, `rating ${rating}`);
  assert.equal(f.FORTUNE_TIERS.length, 6, "무지개·무지개(극)은 별 단계를 합치고 동 미만은 동에(사용자 요청)");
  assert.deepEqual(f.FORTUNE_TIERS.map((t) => f.tierName(t.id)), ["무지개(극)", "무지개", "백금", "금", "은", "동"]);
  assert.equal(f.tierRangeText("gold"), "레이팅 14000 ~ 14499");
  // /운세 글에는 가운뎃점을 쓰지 않는다(사용자 요청)
  const { MESSAGES } = require("../../dist/messages.js");
  for (const [k, v] of Object.entries(MESSAGES)) if (k.startsWith("fortune.")) assert.ok(!v.includes("·"), k);
  assert.equal(f.tierRangeText("hyper"), "레이팅 16000 이상");
  assert.equal(f.tierRangeText("bronze"), "레이팅 13000 미만");
  assert.equal(f.fortuneTier("nope"), null);
  assert.equal(f.fortuneTier("under"), null, "예전 구간 이름은 없다");
});

test("구간별 레벨대(사용자가 정한 값)", () => {
  const want = {
    bronze: [11.0, 12.9], silver: [12.6, 13.5], gold: [13.0, 13.9], platinum: [13.0, 13.9], rainbow: [13.0, 14.5], hyper: [13.0, 15.0],
  };
  for (const t of f.FORTUNE_TIERS) assert.deepEqual([t.low, t.high], want[t.id], t.id);
  assert.equal(f.tierLevelText("silver"), "상수 12.6 ~ 13.5");
  const gold = f.fortuneTier("gold");
  assert.equal(f.inTierLevels(gold, 13.0), true);
  assert.equal(f.inTierLevels(gold, 13.9), true);
  assert.equal(f.inTierLevels(gold, 14.0), false);
  assert.equal(f.inFortuneRange(10.9), false, "동이 11~12+ 라 후보는 11.0 부터");
  assert.equal(f.inFortuneRange(11.0), true);
  assert.equal(f.inFortuneRange(15.0), true);
});

test("tiersBetween: 레이팅이 오르는 동안 지난 구간(높은 구간부터)", () => {
  assert.deepEqual(f.tiersBetween(14400, 14400).map((t) => t.id), ["gold"]);
  assert.deepEqual(f.tiersBetween(14400, 15100).map((t) => t.id), ["rainbow", "platinum", "gold"]);
  assert.deepEqual(f.tiersBetween(15100, 14400).map((t) => t.id), ["rainbow", "platinum", "gold"]);
  assert.deepEqual(f.tiersBetween(11000, 13100).map((t) => t.id), ["silver", "bronze"]);
});

test("날짜: /성과 와 같이 KST 04:00 에 바뀐다", () => {
  const { koreaPlayDayKey } = require("../../dist/achievements.js");
  for (const iso of ["2026-12-06T18:59:59Z", "2026-12-06T19:00:00Z", "2026-12-07T03:00:00Z", "2026-12-31T19:00:00Z"]) {
    assert.equal(f.fortuneDay(new Date(iso)), koreaPlayDayKey(new Date(iso)), iso);
  }
  assert.equal(f.fortuneDay(new Date("2026-12-06T18:59:59Z")), "2026-12-06"); // KST 12/7 03:59 는 아직 12/6
  assert.equal(f.fortuneDay(new Date("2026-12-06T19:00:00Z")), "2026-12-07");
  assert.equal(f.shiftDay("2026-03-01", -1), "2026-02-28");
  assert.equal(f.shiftDay("2026-12-31", 1), "2027-01-01");
  assert.match(f.fortuneDateText("2026-12-07"), /2026년 12월 7일 월요일/);
});

test("배정: 같은 날·같은 후보면 늘 같고(후보 순서 무관), 구간마다 그 레벨대의 곡 하나·구간끼리 다른 곡", () => {
  const p = pool(300);
  const a = f.makeDailyFortune("2026-12-07", p);
  const b = f.makeDailyFortune("2026-12-07", p.slice().reverse());
  assert.deepEqual(a, b);
  assert.equal(a.v, 2);
  assert.deepEqual(a.entries.map((e) => e.tier), f.FORTUNE_TIERS.map((t) => t.id), "높은 구간부터 6개");
  assert.equal(new Set(a.entries.map((e) => e.chart.title)).size, 6, "구간끼리 곡이 겹치지 않는다");
  for (const e of a.entries) assert.ok(f.inTierLevels(f.fortuneTier(e.tier), e.chart.constant), `${e.tier} ${e.chart.constant}`);
  const days = ["2026-12-08", "2026-12-09", "2026-12-10"].map((d) => f.makeDailyFortune(d, p));
  assert.ok(days.some((d) => JSON.stringify(d.entries) !== JSON.stringify(a.entries)), "날짜가 바뀌면 곡이 바뀐다");
  assert.equal(f.fortuneEntry(a, "gold").tier, "gold");
  assert.equal(f.fortuneEntry(a, "nope"), null);
});

test("배정: 전날 보면은 피하고, 후보가 모자라면 그래도 채우고, 레벨대가 빈 구간은 빠진다", () => {
  const p = pool(300);
  const yesterday = f.makeDailyFortune("2026-12-06", p);
  const avoid = new Set(yesterday.entries.map((e) => f.fortuneChartKey(e.chart)));
  const today = f.makeDailyFortune("2026-12-07", p, avoid);
  for (const e of today.entries) assert.ok(!avoid.has(f.fortuneChartKey(e.chart)));
  // 금·백금(13.0~13.9) 후보가 곡 하나뿐이면 둘이 같은 곡을 쓴다(빈 구간이 없게).
  const one = [{ title: "only", kind: "DX", diff: "MASTER", constant: 13.5 }];
  const shared = f.makeDailyFortune("2026-12-07", one);
  assert.ok(shared.entries.every((e) => e.chart.title === "only"));
  assert.deepEqual(shared.entries.map((e) => e.tier), ["hyper", "rainbow", "platinum", "gold", "silver"]);
  // 레벨대 보면이 하나도 없으면 null
  assert.equal(f.makeDailyFortune("2026-12-07", [{ title: "x", kind: "DX", diff: "MASTER", constant: 9.0 }]), null);
});

test("저장한 운세 JSON 을 다시 읽고, 모양이 틀리거나 예전 형식(순위 있던 것)이면 null", () => {
  const a = f.makeDailyFortune("2026-12-07", pool(300));
  assert.deepEqual(f.parseDailyFortune(JSON.stringify(a)), a);
  assert.equal(f.parseDailyFortune(""), null);
  assert.equal(f.parseDailyFortune("{}"), null);
  const old = { day: "2026-12-07", entries: [{ tier: "gold", rank: 1, word: 3, chart: a.entries[0].chart }] };
  assert.equal(f.parseDailyFortune(JSON.stringify(old)), null);
  const broken = JSON.parse(JSON.stringify(a));
  broken.entries[0].tier = "diamond";
  assert.equal(f.parseDailyFortune(JSON.stringify(broken)), null);
});

test("행운의 곡 달성: 업로드로 지난 구간의 곡에 성과가 있으면 그 구간·기록", () => {
  const fortune = f.makeDailyFortune("2026-12-07", pool(300));
  const gold = f.fortuneEntry(fortune, "gold");
  const plat = f.fortuneEntry(fortune, "platinum");
  const ev = (c, before, after, fc = "") => ({ chartKey: f.fortuneChartKey(c), achievementBefore: before, achievementVal: after, fc });
  // 금 구간 사람이 금 곡을 두 번 올렸다: 가장 낮은 전 기록 → 가장 높은 후 기록, 새로 얻은 마크
  const hit = f.matchFortuneClear(fortune, [ev(gold.chart, 98.1, 99.2), ev(gold.chart, 99.2, 100.1, "FC")], 14200, 14210);
  assert.equal(hit.entry.tier, "gold");
  assert.deepEqual([hit.before, hit.after, hit.fc], [98.1, 100.1, "FC"]);
  // 다른 구간의 곡은 세지 않는다
  assert.equal(f.matchFortuneClear(fortune, [ev(plat.chart, 98, 99)], 14200, 14210), null);
  // 그 업로드로 금 → 백금이 됐으면 백금 곡도(지난 구간)
  assert.equal(f.matchFortuneClear(fortune, [ev(plat.chart, 98, 99)], 14450, 14520).entry.tier, "platinum");
  assert.equal(f.matchFortuneClear(fortune, [ev(gold.chart, 98, 99)], 14450, 14520).entry.tier, "gold");
  assert.equal(f.matchFortuneClear(fortune, [], 14200, 14200), null);
});

test("누적·연속: 오늘 못 했으면 어제까지 이어진 날", () => {
  assert.deepEqual(f.clearStreak([], "2026-12-07"), { total: 0, streak: 0 });
  assert.deepEqual(f.clearStreak(["2026-12-07", "2026-12-06", "2026-12-05", "2026-12-01"], "2026-12-07"), { total: 4, streak: 3 });
  assert.deepEqual(f.clearStreak(["2026-12-06", "2026-12-05"], "2026-12-07"), { total: 2, streak: 2 });
  assert.deepEqual(f.clearStreak(["2026-12-05"], "2026-12-07"), { total: 1, streak: 0 });
  assert.deepEqual(f.clearStreak(["2026-03-01", "2026-02-28"], "2026-03-01"), { total: 2, streak: 2 });
});

function facts(stats, { bpmMin = 180, bpmMax = 180, sec = 120 } = {}) {
  return { bpmMin, bpmMax, durationMs: sec * 1000, stats: { tap: 0, hold: 0, slide: 0, touch: 0, touchHold: 0, break: 0, total: 0, ...stats } };
}

test("행운의 곡 특징: 태그가 있으면 추천 태그 하나 + 특징 태그 셋까지, 권하는 말은 없다", () => {
  const tag = (name, jp, group) => ({ name, jp, group });
  const renda = tag("연타", "縦連", "タップ"), trill = tag("트릴", "トリル", "タップ"), mass = tag("물량", "物量", "傾向");
  const practice = tag("연습 추천", "練習におすすめ", "おすすめ"), yabai = tag("위험한 보면", "やべー譜面", "おすすめ");
  const slides = facts({ tap: 500, slide: 250, total: 750 });
  assert.deepEqual(f.chartTrait(slides, [mass, renda, trill]), ["물량, 연타, 트릴이 특징인 보면"], "태그가 있으면 노트 수 특징은 붙이지 않는다");
  assert.deepEqual(f.chartTrait(null, [yabai, practice, trill]), ["위험한 보면", "트릴이 특징인 보면"], "추천 태그는 첫 하나만");
  assert.deepEqual(f.chartTrait(null, [yabai]), ["위험한 보면"]);
  assert.deepEqual(f.chartTrait(null, [mass, renda, trill, tag("난타", "乱打", "タップ")]), ["물량, 연타, 트릴이 특징인 보면"], "셋까지");
  for (const s of [...f.chartTrait(slides, [mass, renda, trill, yabai]), ...f.chartTrait(slides)]) assert.ok(!/어때요|해 보/.test(s), s);
});

test("행운의 곡 특징: 태그가 없으면 노트 수로 본 특징 하나(문턱을 가장 많이 넘은 것), 없으면 빈 배열", () => {
  assert.deepEqual(f.chartTrait(null), []);
  // 고르게 어려운 보면(문턱을 넘는 특징 없음)
  assert.deepEqual(f.chartTrait(facts({ tap: 800, hold: 50, slide: 60, break: 20, total: 930 })), []);
  assert.deepEqual(f.chartTrait(facts({ tap: 500, slide: 250, total: 750 })), ["슬라이드가 33%인 보면"]);
  // BREAK 10.5%(÷5% = 2.1) > 터치 8.5%(1.7) > BPM 변화 2배(÷1.2 = 1.67) > 길이 257초(÷180 = 1.43)
  const many = facts({ tap: 1485, hold: 127, slide: 103, touch: 134, touchHold: 46, break: 222, total: 2117 }, { bpmMin: 120, bpmMax: 240, sec: 257 });
  assert.deepEqual(f.chartTrait(many), ["BREAK 가 222개인 보면"]);
  // BPM / 노트 수 / 길이 줄은 카드에서 뺐다(2026-12-08 사용자 요청)
  assert.equal(f.factsLine, undefined);
});

test("운세: 날마다 구간 등수(1~6위, 모두에게 같다), 등수에 맞는 한마디 / 버튼 1~8 / 색 / 문장 말투(기본 문장)", () => {
  const { DEFAULT_FORTUNE_TEXTS: D } = require("../../dist/fortuneTextDefaults.js");
  assert.deepEqual(f.fortuneLuck("2026-12-08", "gold"), f.fortuneLuck("2026-12-08", "gold"));
  const seen = { rank: new Set(), button: new Set(), color: new Set(), line: new Set(), buttonLine: new Set(), colorLine: new Set(), cautionLine: new Set() };
  let differsByTier = 0;
  const firsts = new Set();
  for (let d = 0; d < 600; d++) {
    const day = f.shiftDay("2026-12-01", d);
    // 그날 등수는 6구간을 한 번씩(겹치지 않는다)
    const ranking = f.fortuneRanking(day);
    assert.deepEqual(ranking.slice().sort(), f.FORTUNE_TIERS.map((t) => t.id).sort(), day);
    firsts.add(ranking[0]);
    const lucks = f.FORTUNE_TIERS.map((t) => f.fortuneLuck(day, t.id));
    if (new Set(lucks.map((l) => JSON.stringify(l))).size > 1) differsByTier++;
    assert.deepEqual(lucks.map((l) => l.rank).sort(), [1, 2, 3, 4, 5, 6]);
    for (const [i, l] of lucks.entries()) {
      assert.equal(l.rank, ranking.indexOf(f.FORTUNE_TIERS[i].id) + 1);
      assert.equal(l.rank, f.fortuneRank(day, f.FORTUNE_TIERS[i].id));
      assert.ok(D[`rank${l.rank}`].includes(l.line), `${l.rank} ${l.line}`);
      assert.ok(l.button >= 1 && l.button <= 8);
      assert.ok(D.colorName.includes(l.color));
      assert.ok(D.button.includes(l.buttonLine) && D.color.includes(l.colorLine) && D.caution.includes(l.cautionLine));
      for (const k of Object.keys(seen)) seen[k].add(l[k]);
    }
  }
  assert.equal(differsByTier, 600, "날마다 구간끼리 운세가 다르다");
  assert.equal(firsts.size, 6, "어느 구간이든 1위가 된다");
  assert.equal(seen.rank.size, 6);
  assert.equal(seen.button.size, 8);
  assert.equal(seen.color.size, D.colorName.length);
  assert.equal(seen.line.size, 60, "한마디를 고루 쓴다");
  for (const k of ["buttonLine", "colorLine", "cautionLine"]) assert.equal(seen[k].size, 6, k);
  assert.equal(f.starsText, undefined, "종합운 별점은 없앴다(등수로)");
  assert.equal(f.fillText("**{button}번 버튼** {x}", { button: 3 }), "**3번 버튼** {x}", "모르는 자리 표시는 그대로");
});

test("운세 문장: 기본 문장은 한마디 등수마다 10개, 버튼/색/조심할 것 6개, 색 이름 12개, 자리 표시가 있고 가운뎃점이 없다", () => {
  const d = require("../../dist/fortuneTextDefaults.js");
  const D = d.DEFAULT_FORTUNE_TEXTS;
  for (const k of ["rank1", "rank2", "rank3", "rank4", "rank5", "rank6"]) assert.equal(D[k].length, 10, k);
  assert.equal(f.FORTUNE_TIERS.length, 6, "한마디 묶음 수 = 구간 수");
  for (const k of ["button", "color", "caution"]) assert.equal(D[k].length, 6, k);
  assert.equal(D.colorName.length, 12);
  for (const k of d.FORTUNE_TEXT_KINDS) {
    assert.equal(new Set(D[k]).size, D[k].length, `${k} 겹치는 문장 없음`);
    assert.equal(d.validateFortuneTexts(k, D[k]), null, k);
    for (const line of D[k]) assert.ok(!line.includes("·"), `${k}: ${line}`);
  }
});

test("운세 문장: 관리 페이지 값 검사(자리 표시 필수, 길이, 개수)와 다듬기, 바꾼 목록에서 고른다", () => {
  const d = require("../../dist/fortuneTextDefaults.js");
  assert.deepEqual(d.cleanFortuneTexts(["  첫 문장  ", "", "   ", "둘째\t 문장"]), ["첫 문장", "둘째 문장"]);
  assert.equal(d.validateFortuneTexts("rank3", []), null, "빈 목록은 기본 문장으로 되돌린다는 뜻");
  assert.match(d.validateFortuneTexts("button", ["버튼이 좋아요"]), /\{button\}/);
  assert.match(d.validateFortuneTexts("color", ["좋아요", "그냥"]), /1번째/);
  assert.equal(d.validateFortuneTexts("caution", ["**{caution}** 조심"]), null);
  assert.match(d.validateFortuneTexts("rank6", ["가".repeat(d.FORTUNE_TEXT_MAX_LEN + 1)]), /자를 넘습니다/);
  assert.match(d.validateFortuneTexts("colorName", Array(d.FORTUNE_TEXT_MAX_LINES + 1).fill("빨강")), /개까지/);
  assert.equal(d.isFortuneTextKind("rank1"), true);
  assert.equal(d.isFortuneTextKind("nope"), false);
  // 관리 페이지에서 바꾼 목록에서 고른다
  const pools = { ...d.DEFAULT_FORTUNE_TEXTS, colorName: ["무지개색"], button: ["{button}번만 믿어요."] };
  const l = f.fortuneLuck("2026-12-08", "gold", pools);
  assert.equal(l.color, "무지개색");
  assert.equal(l.buttonLine, "{button}번만 믿어요.");
  // 비어 있으면 기본 문장
  assert.ok(d.DEFAULT_FORTUNE_TEXTS.colorName.includes(f.fortuneLuck("2026-12-08", "gold", { ...pools, colorName: [] }).color));
});

test("관리 페이지 운세 문장 탭: 묶음마다 문장 칸(−/+ 버튼), 수정 여부, 글을 이스케이프한다", () => {
  const { fortuneTextsAdminPage } = require("../../dist/web/fortuneTextsAdminPage.js");
  const d = require("../../dist/fortuneTextDefaults.js");
  const sections = d.FORTUNE_TEXT_KINDS.map((kind) => ({ kind, lines: d.DEFAULT_FORTUNE_TEXTS[kind], custom: false, defaultCount: d.DEFAULT_FORTUNE_TEXTS[kind].length }));
  sections[0] = { ...sections[0], lines: ["<b>굵게</b> 문장", "둘째"], custom: true };
  const html = fortuneTextsAdminPage("tok", sections);
  assert.equal((html.match(/class="crl-card sec"/g) || []).length, d.FORTUNE_TEXT_KINDS.length);
  // 문장은 스크립트가 칸으로 그린다: 데이터는 JSON 으로 싣고 < 는 < 로 바꾼다(</script> 로 끊기지 않게)
  const m = /const DATA=(.*);\n/.exec(html);
  assert.ok(m, "문장 데이터");
  assert.ok(!m[1].includes("<"), "데이터 안에 < 가 그대로 없다");
  const data = JSON.parse(m[1]);
  assert.deepEqual(data.rank1.lines, ["<b>굵게</b> 문장", "둘째"]);
  assert.equal(data.button.required, "{button}");
  assert.equal(data.rank1.required, "");
  assert.deepEqual(Object.keys(data), [...d.FORTUNE_TEXT_KINDS]);
  assert.ok(!html.includes("<b>굵게</b>"));
  assert.equal((html.match(/class="crl-btn crl-btn--sm add">\+ 문장 추가</g) || []).length, d.FORTUNE_TEXT_KINDS.length, "묶음마다 + 버튼");
  assert.ok(html.includes('del.textContent="−"'), "문장마다 − 버튼");
  assert.ok(html.includes(">수정됨<") && html.includes(">기본값<"));
  assert.ok(html.includes('href="/admin/fortune-texts?code=tok"'), "탭");
  assert.ok(html.includes("/api/admin/fortune-texts"));
});

test("조심할 것: 행운의 곡 특징 — 패턴 태그 → 경향 태그 → 노트 수로 본 특징, 없으면 null", () => {
  const tag = (name, jp, group) => ({ name, jp, group });
  const trill = tag("트릴", "トリル", "タップ"), mass = tag("물량", "物量", "傾向"), yabai = tag("위험한 보면", "やべー譜面", "おすすめ");
  assert.deepEqual(f.chartCaution(null, [yabai, mass, trill]), { text: "트릴", fromTag: true }, "패턴 태그가 먼저");
  assert.deepEqual(f.chartCaution(null, [yabai, mass]), { text: "물량", fromTag: true });
  const breaks = facts({ tap: 1485, hold: 127, slide: 103, touch: 134, touchHold: 46, break: 222, total: 2117 }, { bpmMin: 120, bpmMax: 240, sec: 257 });
  assert.deepEqual(f.chartCaution(breaks, [yabai]), { text: "BREAK", fromTag: false }, "추천 태그는 특징이 아니다");
  assert.deepEqual(f.chartCaution(facts({ tap: 500, slide: 250, total: 750 })), { text: "많은 슬라이드", fromTag: false });
  assert.equal(f.chartCaution(facts({ tap: 800, hold: 50, slide: 60, break: 20, total: 930 })), null, "두드러진 특징이 없으면");
  assert.equal(f.chartCaution(null), null);
});

test("카드 위 운세 글: 덩어리마다 빈 줄, 날짜·레이팅 범위 없이, 럭키 아이템·조심할 것은 문장으로", () => {
  const { fortuneIntro } = require("../../dist/bot/commands/fortune.js");
  const { DEFAULT_FORTUNE_TEXTS } = require("../../dist/fortuneTextDefaults.js");
  const luck = f.fortuneLuck("2026-12-08", "hyper");
  const blocks = fortuneIntro("2026-12-08", "hyper", "동시치기난", DEFAULT_FORTUNE_TEXTS).split("\n\n");
  assert.deepEqual(blocks, [
    "### 오늘의 레이팅 구간별 운세\n> **무지개(극)**",
    `**${luck.rank}위**\n${luck.line}`,
    [
      `> 🍀 ${f.fillText(luck.buttonLine, { button: luck.button })}`,
      `> 🎨 ${f.fillText(luck.colorLine, { color: luck.color })}`,
      `> ⚠️ ${f.fillText(luck.cautionLine, { caution: "동시치기난" })}`,
    ].join("\n"),
  ]);
  const items = blocks[2].split("\n");
  assert.ok(items[0].includes(`**${luck.button}번 버튼**`), items[0]);
  assert.ok(items[1].includes(`**${luck.color}**`), items[1]);
  assert.ok(items[2].startsWith("> ⚠️ 행운의 곡") && items[2].includes("**동시치기난**"), items[2]);
  for (const s of items) assert.ok(/[.요]$/.test(s), `문장: ${s}`);
  assert.ok(!blocks.join("").includes("·") && !/레이팅 \d|2026년/.test(blocks.join("")));
  // 행운의 곡 특징을 모르면 조심할 것 줄을 뺀다
  assert.equal(fortuneIntro("2026-12-08", "hyper", null).split("\n\n")[2].split("\n").length, 2);
});

test("주격 조사: 받침이면 이, 아니면 가, 한글이 아니면 이(가)", () => {
  assert.equal(f.subjectParticle("트릴"), "이");
  assert.equal(f.subjectParticle("연타"), "가");
  assert.equal(f.subjectParticle("간접 주의"), "가");
  assert.equal(f.subjectParticle("Future"), "이(가)");
  assert.equal(f.subjectParticle("같은 시작점 연속(8분 미만)"), "이", "끝 괄호는 건너뛴다");
  assert.equal(f.subjectParticle("연속(교대)"), "이");
});

test("태그 기본 번역: 지금 mai-notes 태그 57개 모두 한국어 이름이 있다", () => {
  const { DEFAULT_TAG_KO } = require("../../dist/mainotes/tagNames.js");
  const names = Object.keys(DEFAULT_TAG_KO);
  assert.equal(names.length, 57);
  for (const n of names) assert.ok(DEFAULT_TAG_KO[n].trim(), n);
  const { tagDisplayName } = require("../../dist/nameTranslations.js");
  assert.equal(tagDisplayName("縦連"), "연타");
  assert.equal(tagDisplayName("새태그"), "새태그", "모르는 태그는 일본어 이름 그대로");
});

test("해설 재료: 채보의 BPM 범위·길이·노트 수", () => {
  const chart = { bpm: 150, bpmEvents: [{ timeMs: 0, beat: 0, bpm: 150 }, { timeMs: 1000, beat: 2, bpm: 300 }], durationMs: 90000, stats: { total: 10 } };
  assert.deepEqual(f.chartFacts(chart), { bpmMin: 150, bpmMax: 300, durationMs: 90000, stats: { total: 10 } });
  assert.equal(f.chartFacts({ ...chart, bpmEvents: [] }).bpmMax, 150);
});

test("곡 카드: 운세(intro)는 곡 위에, 행운의 곡(kicker)은 제목 위에, 특징(body)은 그림 아래에", () => {
  const { songContainer } = require("../../dist/bot/utils/songCard.js");
  const json = songContainer({
    title: "곡", kind: "DX", diff: "MASTER", constant: 13.8, translate: false,
    intro: "### 금 ★★★★☆", kicker: "-# 🍀 행운의 곡", lines: ["🎉 **행운을 잡았어요!**"], body: "-# 특징", image: "preview.gif",
  }, null).toJSON();
  const types = json.components.map((c) => c.type);
  // 글(10) 구분선(14) 글(10: 곡 제목) 미디어 갤러리(12) 구분선(14) 글(10: 특징) 버튼 줄(1)
  assert.deepEqual(types, [10, 14, 10, 12, 14, 10, 1]);
  assert.equal(json.components[0].content, "### 금 ★★★★☆");
  const heading = json.components[2].content.split("\n");
  assert.equal(heading[0], "-# 🍀 행운의 곡", "제목 위 한 줄");
  assert.ok(heading[1].startsWith("### 곡"), heading[1]);
  assert.equal(heading.at(-1), "🎉 **행운을 잡았어요!**", "곡 옆 줄은 난이도 줄 아래");
  assert.equal(json.components[5].content, "-# 특징");
  // intro·body 가 없으면 예전 모양 그대로
  const plainTypes = songContainer({ title: "곡", kind: "DX", diff: "MASTER", constant: 13.8, translate: false }, null).toJSON().components.map((c) => c.type);
  assert.deepEqual(plainTypes, [10, 1]);
});

test("관리 페이지: 운세 해설 목록을 그리고 글을 이스케이프한다", () => {
  const { fortuneAdminPage } = require("../../dist/web/fortuneAdminPage.js");
  const html = fortuneAdminPage("tok", [
    { title: "</script><b>x", kind: "DX", diff: "MASTER", constant: 13.8, body: "", today: "금" },
  ], { date: "2026년 12월 7일 월요일", lines: ["금 — <b>곡</b>"] });
  assert.ok(html.includes("운세 해설"));
  assert.ok(!html.includes("</script><b>x"));
  assert.ok(html.includes("&lt;b&gt;곡&lt;/b&gt;"));
});

test("구간별 운세 목록: 한 구간 한 줄(레이팅 / 상수 / 제목 [ST|DX]), 이모지 없이, /검색 처럼 열을 맞춘다", () => {
  const { tiersContainer } = require("../../dist/bot/commands/fortune.js");
  const { measureEm } = require("../../dist/bot/utils/ggsans.js");
  const fortune = f.makeDailyFortune("2026-12-07", pool(300));
  const json = tiersContainer(fortune, false).toJSON();
  assert.deepEqual(json.components.map((c) => c.type), [10, 14, 10], "제목 / 구분선 / 목록");
  assert.equal(json.components[0].content, "### 구간별 행운의 곡\n-# 2026년 12월 7일 월요일\n-# 레이팅 / 난이도 / 제목");
  const lines = json.components[2].content.split("\n");
  assert.equal(lines.length, fortune.entries.length, "한 구간 한 줄");
  const ratingW = [], constW = [];
  fortune.entries.forEach((e, i) => {
    // 칸 사이는 보통 띄어쓰기, 맞춤 공백은 U+2002~U+200A 라 첫 두 칸은 띄어쓰기로 나뉜다
    const [rating, constant] = lines[i].split(" ");
    assert.equal(rating.trim(), String(f.fortuneTier(e.tier).min));
    assert.equal(constant.trim(), e.chart.constant.toFixed(1));
    ratingW.push(measureEm(rating));
    constW.push(measureEm(constant));
    assert.ok(lines[i].endsWith(` ${e.chart.title} [${e.chart.kind}]`), lines[i]);
  });
  // 줄마다 목표 폭과 hair space 반 칸 안이라 줄끼리는 hair space 한 칸(0.0625em, 14px 에서 1px 미만)까지 다를 수 있다
  for (const ws of [ratingW, constW]) assert.ok(Math.max(...ws) - Math.min(...ws) <= 0.0625 + 1e-9, ws.join(","));
  assert.equal(lines.at(-1).split(" ")[0].trim(), "0", "동(동 미만 포함)은 0");
  const all = json.components.map((c) => c.content ?? "").join("\n");
  assert.ok(!/<a?:\w+:\d+>|\p{Extended_Pictographic}/u.test(all), "이모지 없음");
  assert.ok(!all.includes("·") && !all.includes("**"), "가운뎃점·굵게 없음");
});

test("clipTitle: 넓은 글자 2칸으로 세어 넘으면 … 로 줄인다", () => {
  assert.equal(f.clipTitle("Rising on the horizon"), "Rising on the horizon");
  assert.equal(f.clipTitle("華天月兎"), "華天月兎");
  const long = "ガチャガチャきゅ～と・ふぃぎゅ@メイト";
  const clipped = f.clipTitle(long);
  assert.ok(clipped.endsWith("…") && clipped.length < long.length, clipped);
  assert.equal(f.clipTitle("ABCDEFGHIJ", 6), "ABCDE…");
  assert.equal(f.clipTitle("가나다라마", 6), "가나…", "한글 2칸씩: 가나(4) + …(1) = 5, 다를 넣으면 7");
});

test("곡 카드: 외부 출력 옆에 버튼을 더 붙인다", () => {
  const { ButtonBuilder, ButtonStyle } = require("discord.js");
  const { songContainer } = require("../../dist/bot/utils/songCard.js");
  const extra = new ButtonBuilder().setCustomId("fortune:tiers:20261207").setLabel("구간별 운세").setStyle(ButtonStyle.Secondary);
  const json = songContainer({ title: "곡", kind: "DX", diff: "MASTER", constant: 13.8, translate: false, buttons: [extra] }, null).toJSON();
  const row = json.components.at(-1);
  const { msg } = require("../../dist/messages.js");
  assert.deepEqual(row.components.map((b) => b.label), [msg("searchResult.externalButton"), "구간별 운세"]);
  assert.equal(row.components[1].custom_id, "fortune:tiers:20261207");
});

test("구간별 운세 버튼은 지금 꺼 두었다(사용자 요청, SHOW_TIERS_BUTTON)", () => {
  assert.equal(require("../../dist/bot/commands/fortune.js").SHOW_TIERS_BUTTON, false);
});

test("행운의 곡 버튼: /검색 자동완성과 같은 곡 고르기 해시로 그 곡(ST/DX)을 가리킨다", () => {
  const { luckySongButton } = require("../../dist/bot/commands/fortune.js");
  const { songPickValue } = require("../../dist/constants.js");
  const dx = luckySongButton({ title: "ウミユリ海底譚", kind: "DX" }).toJSON();
  const st = luckySongButton({ title: "ウミユリ海底譚", kind: "ST" }).toJSON();
  assert.equal(dx.label, "행운의 곡");
  assert.equal(dx.style, 1, "서클 챌린지처럼 Primary");
  assert.match(dx.custom_id, /^fortune:song:[0-9a-f]{10}$/);
  assert.equal(`#${dx.custom_id.split(":")[2]}`, songPickValue("ウミユリ海底譚", "DX"));
  assert.notEqual(dx.custom_id, st.custom_id, "ST 와 DX 는 다른 곡");
});

test("다른 구간 운세 보기 드롭다운: 6구간(높은 구간부터), 설명에 레이팅 범위와 그날 등수", () => {
  const { otherTiersMenu } = require("../../dist/bot/commands/fortune.js");
  const row = otherTiersMenu("2026-12-08").toJSON();
  const menu = row.components[0];
  assert.equal(menu.type, 3, "문자열 선택 메뉴");
  assert.equal(menu.custom_id, "fortune:tier:20261208");
  assert.equal(menu.placeholder, "다른 구간 운세 보기");
  assert.deepEqual(menu.options.map((o) => o.value), f.FORTUNE_TIERS.map((t) => t.id));
  assert.deepEqual(menu.options.map((o) => o.label), ["무지개(극)", "무지개", "백금", "금", "은", "동"]);
  const ranking = f.fortuneRanking("2026-12-08");
  for (const o of menu.options) assert.equal(o.description, `${f.tierRangeText(o.value)}, ${ranking.indexOf(o.value) + 1}위`);
  // 곡 카드에서는 버튼 줄 위에 온다
  const { songContainer } = require("../../dist/bot/utils/songCard.js");
  const types = songContainer({ title: "곡", kind: "DX", diff: "MASTER", constant: 13.8, translate: false, menus: [otherTiersMenu("2026-12-08")] }, null)
    .toJSON().components.map((c) => c.type === 1 ? `row:${c.components[0].type}` : c.type);
  assert.deepEqual(types, [10, "row:3", "row:2"]);
});
