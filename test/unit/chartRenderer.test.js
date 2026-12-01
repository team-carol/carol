// 보면 플레이어 그리기 코어(src/web/chartRenderer.ts): 슬라이드 궤적이 사라지는 순서, 노트 겹침 순서.
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { RENDERER_JS } = require("../../dist/web/chartRenderer.js");

// 기하·궤적 부분만 떼어 돌린다(캔버스·DOM 없이).
function geometry() {
  const a = RENDERER_JS.indexOf("var CX = 460"), b = RENDERER_JS.indexOf("// ── 색");
  assert.ok(a >= 0 && b > a);
  const ctx = vm.createContext({ Math });
  vm.runInContext("var ARROW_GAP = Math.PI * 330 / 32;\n" + RENDERER_JS.slice(a, b), ctx);
  return ctx;
}

/** 한 슬라이드의 화살표 묶음: 묶음마다 [사라지는 호 길이, 마지막 화살표의 호 길이]. */
function groups(ctx, segments) {
  ctx.__segments = segments;
  const r = vm.runInContext(`(function(){
    var built = pathOf({ segments: __segments });
    var pc = { pts: built.pts, segEnd: built.segEnd, len: pathLen(built.pts) };
    var arrows = buildArrows(pc);
    return { total: pc.len[pc.len.length - 1], rel: pc.groupStarts, arrows: arrows.map(function(x){ return [x.g, x.d]; }) };
  })()`, ctx);
  const last = [];
  for (const [g, d] of r.arrows) last[g] = d;
  return { total: r.total, rel: Array.from(r.rel), last };
}

test("슬라이드 궤적: 별이 지나간 화살표가 뒤에 남지 않는다(한 바퀴 도는 p/q 포함)", () => {
  const ctx = geometry();
  const gap = ctx.ARROW_GAP;
  const shapes = [];
  for (const type of ["-", "^", ">", "<", "v", "p", "q", "pp", "qq", "s", "z"]) {
    for (let from = 1; from <= 8; from++) for (let to = 1; to <= 8; to++) {
      const d = (to - from + 8) % 8;
      if (type === "-" && (d === 0 || d === 1 || d === 7)) continue;
      if (type === "^" && (d === 0 || d === 4)) continue;
      if (type === "v" && d === 0) continue;
      if ((type === "s" || type === "z") && d !== 4) continue;
      shapes.push([{ type, from, to }]);
    }
  }
  // 이어 붙인 슬라이드도 몇 개
  shapes.push([{ type: "q", from: 1, to: 4 }, { type: "p", from: 4, to: 1 }], [{ type: "pp", from: 1, to: 5 }, { type: "-", from: 5, to: 1 }, { type: "q", from: 1, to: 3 }]);
  assert.ok(shapes.length > 500);
  for (const segments of shapes) {
    const name = segments.map((s) => `${s.from}${s.type}${s.to}`).join(" ");
    const { total, rel, last } = groups(ctx, segments);
    for (let g = 0; g < rel.length; g++) {
      // 뒤 묶음이 먼저 사라지면 앞 묶음 한 칸이 덩그러니 남는다(2.6.3 까지 1p6·1q4 같은 한 바퀴 p/q 에서 22칸 뒤까지 남았다)
      if (g + 1 < rel.length) assert.ok(rel[g] <= rel[g + 1], `${name}: 묶음 ${g} 가 다음 묶음보다 늦게 사라진다`);
      // 센서 감지 원을 벗어나야 사라지므로(MajdataPlay 의 On && Off) 안쪽 센서를 지나 바깥으로 나가는 묶음은 3칸 남짓 남는다
      assert.ok(rel[g] - last[g] <= 3.5 * gap, `${name}: 묶음 ${g} 가 별이 지난 뒤 ${((rel[g] - last[g]) / gap).toFixed(1)}칸이나 남는다`);
      assert.ok(rel[g] <= total + 1e-6, `${name}: 묶음 ${g} 가 끝까지 남는다`);
    }
  }
});

test("겹치는 순서: 궤적 → 흐르는 별 → 레인·EACH 호 → 탭 층 → 터치 → 판정 이펙트", () => {
  const a = RENDERER_JS.indexOf("function drawNotes(){"), b = RENDERER_JS.indexOf("function drawHoldNote(");
  assert.ok(a >= 0 && b > a);
  const body = RENDERER_JS.slice(a, b);
  const order = ["slideArrows(", "starAngle(", "laneArc(", "eachArc(", "drawTapNote(", "touchNote(", "drawHitEffect("].map((s) => body.indexOf(s));
  assert.ok(order.every((v) => v >= 0), "그리기 호출이 모두 있다");
  assert.deepEqual([...order].sort((x, y) => x - y), order);
  // 탭·홀드·슬라이드 머리는 한 번의 순회에서 시각 순서대로 그린다(종류별로 따로 돌면 먼저 온 홀드가 나중 탭에 덮인다)
  assert.match(body, /if \(n\.type === 'hold'\) drawHoldNote\(n, ap, spin\);\s*else if \(n\.type === 'tap'\) drawTapNote\(n, ap, spin\);\s*else if \(n\.type === 'slide'\) drawSlideHead\(n, ap, spin\);/);
});

test("노트 속은 배경색으로 칠하지 않는다(아래 깔린 궤적이 비쳐야 한다)", () => {
  for (const fn of ["noteDonut", "holdBody", "starNote", "touchPiece"]) {
    const a = RENDERER_JS.indexOf(`function ${fn}(`);
    assert.ok(a >= 0, fn);
    const end = RENDERER_JS.indexOf("\nfunction ", a + 10);
    assert.doesNotMatch(RENDERER_JS.slice(a, end), /FIELD_BG/, fn);
  }
});

test("RENDERER_JS 는 템플릿에 넣을 수 있는 원문이다", () => {
  assert.doesNotMatch(RENDERER_JS, /`|\$\{/);
});

// 캔버스·DOM 없이 렌더러 전체를 올린다(요소는 빈 껍데기 — GIF·영상 워커와 같은 조건).
function runtime(inote) {
  const { parseMaidata } = require("../../dist/simai/parse.js");
  const chart = parseMaidata(`&title=t\n&artist=a\n&lv_4=13\n&des_4=c\n&inote_4=${inote}\n`).charts[4];
  const noop = () => {};
  const ctx2d = new Proxy({}, { get: (_, k) => k === "createRadialGradient" || k === "createLinearGradient" || k === "createConicGradient" ? () => ({ addColorStop: noop }) : noop, set: () => true });
  const el = () => ({ style: {}, classList: { toggle: noop, add: noop, remove: noop }, getBoundingClientRect: () => ({ left: 0, width: 100 }), setPointerCapture: noop, releasePointerCapture: noop, textContent: "", value: "1", files: null, addEventListener: noop });
  const sb = { DATA: { chart }, document: { getElementById: (id) => id === "cv" ? Object.assign(el(), { getContext: () => ctx2d, width: 920, height: 920 }) : el(), querySelector: el, addEventListener: noop },
    window: {}, requestAnimationFrame: () => 0, performance: { now: () => 0 }, Audio: function () { return {}; }, URL: {}, Math, console, isNaN, parseFloat, parseInt, String, Number, Array, Object, JSON, Date };
  vm.createContext(sb); vm.runInContext(RENDERER_JS, sb);
  return sb;
}

test("구간 분할(N비트): 채보에 적힌 {N} 그대로 보여 준다(칸을 건너뛰어도 고치지 않는다)", () => {
  const sb = runtime("(120){1},{4}1,2,3,4,{8}1,,2,,3,,4,,{16}1,2,3,4,5,6,7,8,1,,2,,3,,4,,{24}1,2,3,4,5,6,7,8,1,2,3,4,5,6,7,8,1,2,3,4,5,6,7,8,{#0.5}1,2,{1}1,");
  const events = vm.runInContext("JSON.stringify(CHART.divEvents)", sb);
  // {1} 한 마디(2초) → {4} → {8}(한 칸씩 건너뛰어도 8) → {16} → {24} → {#초}(0) → {1}
  // 시각은 칸마다 더해 가므로 소수점 오차가 있다 → ms 로 반올림해 견준다
  assert.deepEqual(JSON.parse(events).map((e) => ({ timeMs: Math.round(e.timeMs), div: e.div })), [
    { timeMs: 0, div: 1 }, { timeMs: 2000, div: 4 }, { timeMs: 4000, div: 8 }, { timeMs: 6000, div: 16 },
    { timeMs: 8000, div: 24 }, { timeMs: 10000, div: 0 }, { timeMs: 11000, div: 1 },
  ]);
  const at = (ms) => vm.runInContext("divAt(" + ms + ")", sb);
  assert.deepEqual([0, 1999, 2000, 5000, 7999, 9000, 10500, 99999].map(at), [1, 1, 4, 8, 16, 24, 0, 1]);
  // 분할을 적지 않고 시작하면 기본값 4
  assert.deepEqual(JSON.parse(vm.runInContext("JSON.stringify(CHART.divEvents)", runtime("(120)1,2,{8}3,"))), [{ timeMs: 0, div: 4 }, { timeMs: 1000, div: 8 }]);
});

test("화면 구석 정보·밀도 그래프는 요소가 없는 화면(GIF·영상)에서 아무것도 하지 않고, 그리기는 그대로 돈다", () => {
  const sb = runtime("(120){1},{8}4,1/8,3b,6x,2-6[4:1],7b-3[4:1],{4}C/B1,E3/E7,Ch[2:1],1w5[2:1],(180){8}1,2,3,4,{1},");
  assert.equal(vm.runInContext("HUD_ON", sb), false);
  assert.equal(vm.runInContext("bpmEventAt(0).bpm", sb), 120);
  assert.equal(vm.runInContext("bpmEventAt(999999).bpm", sb), 180);
  // 노트 수는 통계(TOTAL)와 같은 기준
  assert.equal(vm.runInContext("JUDGE_TIMES.length", sb), vm.runInContext("CHART.stats.total", sb));
  for (let ms = 0; ms <= 9000; ms += 37) { sb.t = ms; vm.runInContext("draw()", sb); }
});

test("별 탭은 슬라이드 빠르기에 비례해 돌고(초당 3바퀴까지), 출발을 기다리는 별은 흐르는 별 층에서 그린다", () => {
  const head = RENDERER_JS.slice(RENDERER_JS.indexOf("function drawSlideHead("), RENDERER_JS.indexOf("function drawHitEffect("));
  assert.match(head, /Math\.min\(1080, 68\.54838709677419 \* /);
  assert.doesNotMatch(head, /delay/);
  const body = RENDERER_JS.slice(RENDERER_JS.indexOf("function drawNotes(){"), RENDERER_JS.indexOf("function drawHoldNote("));
  assert.ok(body.indexOf("starAngle(pc2.pts, pc2.len, 0)") > body.indexOf("slideArrows(") && body.indexOf("starAngle(pc2.pts, pc2.len, 0)") < body.indexOf("laneArc("));
});

test("웹 플레이어 페이지: 구석 정보(BPM·비트·노트 수)와 밀도 그래프 요소가 있다", () => {
  const { chartPlayerPage } = require("../../dist/web/chartPlayer.js");
  const { parseMaidata } = require("../../dist/simai/parse.js");
  const chart = parseMaidata("&title=t\n&artist=a\n&lv_4=13\n&des_4=c\n&inote_4=(150){4}1,2,3,4,\n").charts[4];
  const html = chartPlayerPage({ id: "x", title: "t", artist: "a", designer: "c", level: "13", difficulty: 4, chart });
  for (const id of ["hudBpm", "hudDiv", "hudNotes", "dens", "densPlay", "sk", "fill", "sspd", "sspdv"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /id="hudBpm">150</);
  assert.match(html, /<span id="hudNotes">0<\/span> \/ 4</);
});

test("슬라이드 속도: 궤적이 뜨는 때를 노트 속도와 따로 옮긴다(+ 는 늦게, - 는 일찍, 단위 초)", () => {
  const { parseMaidata } = require("../../dist/simai/parse.js");
  const NL = String.fromCharCode(10);
  const chart = parseMaidata(["&title=t", "&artist=a", "&lv_4=13", "&des_4=c", "&inote_4=(120){1},1-5[4:1],{1},", ""].join(NL)).charts[4];
  // 화살표 색으로 칠한 횟수를 센다
  let style = "", fills = 0;
  const noop = () => {};
  const grad = () => ({ addColorStop: noop });
  const ctx2d = new Proxy({}, {
    get: (_, k) => k === "fill" ? () => { if (style === "#00f5f5") fills++; } : k === "createRadialGradient" || k === "createLinearGradient" || k === "createConicGradient" ? grad : noop,
    set: (_, k, v) => { if (k === "fillStyle") style = v; return true; },
  });
  const el = () => ({ style: {}, classList: { toggle: noop, add: noop, remove: noop }, getBoundingClientRect: () => ({ left: 0, width: 100 }), setPointerCapture: noop, releasePointerCapture: noop, textContent: "", value: "1", files: null, addEventListener: noop });
  const sb = { DATA: { chart }, document: { getElementById: (id) => id === "cv" ? Object.assign(el(), { getContext: () => ctx2d, width: 920, height: 920 }) : el(), querySelector: el, addEventListener: noop },
    window: {}, requestAnimationFrame: () => 0, performance: { now: () => 0 }, Audio: function () { return {}; }, URL: {}, Math, console, isNaN, parseFloat, parseInt, String, Number, Array, Object, JSON, Date };
  vm.createContext(sb); vm.runInContext(RENDERER_JS, sb);
  vm.runInContext("frameMs = 0; userOffset = 0;", sb);
  const shown = (ms, speed) => { fills = 0; vm.runInContext("slideSpeed = " + speed + "; t = " + ms + "; draw();", sb); return fills > 0; };
  assert.equal(vm.runInContext("slideSpeed", sb), 0);
  // 별 판정은 2000ms, 노트 속도 6.5 에서 궤적은 359ms 전(1641ms)부터 뜬다
  assert.equal(shown(1600, 0), false);
  assert.equal(shown(1700, 0), true);
  // +0.2: 0.2초 늦게
  assert.equal(shown(1700, 0.2), false);
  assert.equal(shown(1900, 0.2), true);
  // -0.3: 0.3초 일찍
  assert.equal(shown(1400, -0.3), true);
  assert.equal(shown(1300, -0.3), false);
  // +1.0: 별이 출발(2500ms)한 뒤에야 뜬다
  assert.equal(shown(2550, 1), false);
  assert.equal(shown(2700, 1), true);
  // 노트 속도와는 따로다: 노트 속도를 올리면 기준(앞당김)만 짧아지고 슬라이드 속도 값은 그대로 더해진다
  vm.runInContext("speedIdx = 8;", sb);   // 300ms 전
  assert.equal(shown(1650, 0), false);
  assert.equal(shown(1720, 0), true);
  assert.equal(shown(1720, 0.1), false);
});

// 캔버스에 무엇을 그리는지 기록하는 렌더러 실행 환경.
function recorder(inote) {
  const { parseMaidata } = require("../../dist/simai/parse.js");
  const NL = String.fromCharCode(10);
  const chart = parseMaidata(["&title=t", "&artist=a", "&lv_4=13", "&des_4=c", "&inote_4=" + inote, ""].join(NL)).charts[4];
  const log = { conic: 0, texts: [], strokes: new Set(), fonts: new Set() };
  const noop = () => {};
  const grad = () => ({ addColorStop: noop });
  const ctx2d = new Proxy({}, {
    get: (_, k) => k === "createConicGradient" ? () => { log.conic++; return grad(); }
      : k === "createRadialGradient" || k === "createLinearGradient" ? grad
      : k === "fillText" ? (text) => { log.texts.push(String(text)); }
      : k === "measureText" ? () => ({ width: 10 })
      : noop,
    set: (_, k, v) => { if (k === "strokeStyle") log.strokes.add(v); if (k === "font") log.fonts.add(v); return true; },
  });
  const el = () => ({ style: {}, classList: { toggle: noop, add: noop, remove: noop }, getBoundingClientRect: () => ({ left: 0, width: 100 }), setPointerCapture: noop, releasePointerCapture: noop, textContent: "", value: "1", files: null, addEventListener: noop });
  const sb = { DATA: { chart }, document: { getElementById: (id) => id === "cv" ? Object.assign(el(), { getContext: () => ctx2d, width: 920, height: 920 }) : el(), querySelector: el, addEventListener: noop },
    window: {}, requestAnimationFrame: () => 0, performance: { now: () => 0 }, Audio: function () { return {}; }, URL: {}, Math, console, isNaN, parseFloat, parseInt, String, Number, Array, Object, JSON, Date };
  vm.createContext(sb); vm.runInContext(RENDERER_JS, sb);
  vm.runInContext("frameMs = 0; userOffset = 0;", sb);
  const drawAt = (ms, before) => { log.conic = 0; log.texts.length = 0; log.strokes.clear(); log.fonts.clear(); vm.runInContext((before || "") + "; t = " + ms + "; draw();", sb); return log; };
  return { sb, drawAt, get: (code) => vm.runInContext(code, sb) };
}

test("노트 속 무늬는 코드에서 고른다: 기본은 단색, NOTE_SHADING 을 켜면 탭 링의 네 칸 무늬와 별의 그라데이션", () => {
  // 탭(1900ms 에 화면 안), 슬라이드 별(2000ms 판정)
  const r = recorder("(120){1},{8}4,,,,2-6[4:1],{1},");
  assert.equal(r.get("NOTE_SHADING"), false);
  const flat = r.drawAt(1900);
  assert.equal(flat.conic, 0, "단색일 때는 원뿔 그라데이션을 만들지 않는다");
  assert.ok(!flat.strokes.has("#f0feff"), "단색 별의 바깥 테두리는 흰색");
  const tap = r.drawAt(1900, "NOTE_SHADING = true");
  assert.ok(tap.conic > 0, "무늬를 켜면 탭 링을 원뿔 그라데이션으로 칠한다");
  const star = r.drawAt(2350, "NOTE_SHADING = true");
  assert.ok(star.strokes.has("#f0feff"), "무늬를 켜면 별의 바깥 테두리가 밝은 하늘색");
  // 원뿔 그라데이션이 없는 브라우저에서도 켤 수 있다(토막으로 칠한다)
  for (const fn of ["ringShade", "starShade", "mixHex"]) assert.ok(RENDERER_JS.includes("function " + fn + "("), fn);
  r.drawAt(1900, "NOTE_SHADING = false");
});

test("모서리 정보(BPM·비트·노트 수)는 hudCanvas 를 켠 화면(GIF·영상)에서만 캔버스에 쓴다", () => {
  const r = recorder("(150){4}1,2,3,4,{16}1,2,3,4,5,6,7,8,");
  assert.equal(r.get("hudCanvas"), false);
  assert.deepEqual(r.drawAt(1700).texts, [], "웹 플레이어·Activity 는 페이지 요소로 보여 주므로 캔버스에 쓰지 않는다");
  const on = r.drawAt(1700, "hudCanvas = true; HUD_FONT = 'CarolHud'");
  // 1.7초: 4분 넷(0~1.2초)이 지나고 16분 구간(1.6초~)의 두 번째 노트까지 → 6개, 분할은 16
  assert.deepEqual(on.texts, ["BPM", "150", "6 / 12", "노트", "16", "비트"]);
  assert.ok([...on.fonts].every((f) => f.endsWith("px CarolHud")), "서버에서는 등록한 글꼴 이름으로 쓴다");
});

test("GIF: 모서리 정보는 기본으로 들어가고 hud:false 로 뺄 수 있다. 웹 플레이어의 GIF 만들기에 끄는 버튼이 있다", () => {
  const { renderChartGif, ensureHudFont } = require("../../dist/bot/utils/chartGif.js");
  const { parseInote } = require("../../dist/simai/parse.js");
  const chart = parseInote("(150){4}1,2,3,4,", 150);
  const data = { id: "x", title: "t", artist: "a", designer: "c", level: "13", difficulty: 4, chart };
  const opts = { startMs: 0, durationMs: 140, size: 120, fps: 15, speed: 6.5 };
  const on = renderChartGif(data, opts), off = renderChartGif(data, { ...opts, hud: false });
  // 글꼴 파일(DATA_DIR/fonts)이 있는 환경에서만 글자가 그려진다. 없으면 둘 다 정보 없이 같은 그림이다
  if (ensureHudFont()) assert.notDeepEqual(Buffer.from(on), Buffer.from(off));
  else assert.deepEqual(Buffer.from(on), Buffer.from(off));
  const { chartPlayerPage } = require("../../dist/web/chartPlayer.js");
  const html = chartPlayerPage(data);
  assert.ok(html.includes('<button class="crl-chip chip on" id="gHud" type="button">모서리 정보</button>'));
  const { gifWorkerSource, GIF_CLIENT_JS } = require("../../dist/web/chartGifClient.js");
  assert.ok(GIF_CLIENT_JS.includes("hud: !hudChip || hudChip.classList.contains('on')"));
  const worker = gifWorkerSource() || "";
  if (worker) assert.ok(worker.includes("self.hudCanvas = opts.hud !== false;"));
});
