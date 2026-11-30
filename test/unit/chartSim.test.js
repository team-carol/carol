// 슬라이드 판정 시뮬레이션(src/web/chartSim.ts): 판정 구역표·센서 영역·판정 시각, 간접 감지.
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseMaidata } = require("../../dist/simai/parse.js");
const { simulateSlides, sensorAt, SENSORS, gradeLabel } = require("../../dist/web/chartSim.js");

const chartOf = (inote) => parseMaidata(`&title=t\n&artist=a\n&lv_4=13\n&des_4=c\n&inote_4=${inote}\n`).charts[4];
const run = (inote, opts) => { const chart = chartOf(inote); return { chart, sim: simulateSlides(chart, opts) }; };
const name = (s) => SENSORS[s];

test("센서 영역: 버튼 앞은 A, 그 안쪽은 B, 한가운데는 C, 버튼 사이는 바깥부터 D·E", () => {
  const at = (deg, r) => { const a = deg * Math.PI / 180; return name(sensorAt(Math.cos(a) * r, Math.sin(a) * r)); };
  // 1번 버튼은 위에서 오른쪽으로 22.5도(화면 각도 -67.5도), 번호는 시계 방향
  assert.equal(at(-67.5, 0.9), "A1");
  assert.equal(at(-67.5, 0.45), "B1");
  assert.equal(at(-22.5, 0.9), "A2");
  assert.equal(at(22.5, 0.45), "B3");
  assert.equal(name(sensorAt(0, 0)), "C");
  // D1·E1 은 8번과 1번 사이(맨 위)
  assert.equal(at(-90, 0.95), "D1");
  assert.equal(at(-90, 0.65), "E1");
  assert.equal(at(-45, 0.95), "D2");
  assert.equal(at(-45, 0.65), "E2");
  assert.equal(sensorAt(2, 2), -1);
});

test("혼자 있는 슬라이드는 모양·시작 버튼·길이에 상관없이 PERFECT 로 끝난다(구역표·돌리기·뒤집기·판정 시각)", () => {
  let count = 0;
  for (const dur of ["[8:1]", "[2:1]"]) for (const type of ["-", "^", ">", "<", "v", "p", "q", "pp", "qq", "s", "z", "w"]) {
    for (let from = 1; from <= 8; from++) for (let to = 1; to <= 8; to++) {
      const d = (to - from + 8) % 8;
      if (type === "-" && (d === 0 || d === 1 || d === 7)) continue;
      if ((type === "^" || type === "v") && (d === 0 || d === 4)) continue;
      if ((type === "s" || type === "z" || type === "w") && d !== 4) continue;
      const code = `${from}${type}${to}${dur}`;
      const s = run(`(120){1},${code},{1},{1},`).sim.slides[0];
      assert.ok(s, code);
      assert.equal(gradeLabel(s), "PERFECT", `${code}: ${gradeLabel(s)} (${s.diffMs}ms)`);
      assert.equal(s.foreign.length, 0, code);
      assert.ok(Math.abs(s.diffMs) < 120, `${code}: JUST 와 ${s.diffMs}ms`);
      count++;
    }
  }
  assert.ok(count > 1000);
});

test("이어진 슬라이드·V·같은 별의 두 궤적도 혼자면 PERFECT", () => {
  for (const code of ["1-4q7[2:1]", "1-4[8:1]q7[4:1]-2[8:1]", "1V35[4:1]", "1-4[4:1]*-6[4:1]", "3pp6-2>5[1:1]"]) {
    const { sim } = run(`(120){1},${code},{1},{1},{1},`);
    assert.ok(sim.slides.length >= 1, code);
    for (const s of sim.slides) { assert.equal(gradeLabel(s), "PERFECT", code); assert.equal(s.foreign.length, 0, code); }
  }
});

test("간접: 같은 길을 한 박자 뒤에 가는 슬라이드는 앞 슬라이드의 손에 구역이 다 켜져 FAST GOOD 이 된다", () => {
  const { chart, sim } = run("(120){1},{4}1-5[4:1],1-5[4:1],{1},{1},");
  const [a, b] = sim.slides;
  assert.equal(gradeLabel(a), "PERFECT");
  assert.equal(a.foreign.length, 0);
  assert.equal(gradeLabel(b), "FAST GOOD");
  // 직선 1→5 의 구역: A1 B1 C B5 A5. 모두 앞 슬라이드(노트 0)의 손이 켰다
  assert.deepEqual(b.foreign.map((f) => name(f[1])), ["A1", "B1", "C", "B5", "A5"]);
  assert.ok(b.foreign.every((f) => f[2] === a.n));
  assert.equal(chart.notes[a.n].timeMs, 2000);
  // 앞 슬라이드가 끝나는 프레임에 같이 끝난다 → JUST 보다 반 초 가까이 빠르다
  assert.equal(b.judgedMs, a.judgedMs);
  assert.ok(b.diffMs < -400);
  // 궤적은 판정이 진행된 만큼 사라진다: 기록이 시각 순이고 끝에서는 전부
  for (const s of sim.slides) for (let i = 1; i < s.hides.length; i++) { assert.ok(s.hides[i][0] >= s.hides[i - 1][0]); assert.ok(s.hides[i][1] > s.hides[i - 1][1]); }
});

test("간접: 마주 보는 직선은 서로의 안쪽 센서를 먼저 켜지만 판정은 그대로다. 엇갈리는 직선은 간접이 없다", () => {
  const facing = run("(120){1},{4}1-5[4:1]/5-1[4:1],{1},{1},").sim.slides;
  assert.deepEqual(facing.map(gradeLabel), ["PERFECT", "PERFECT"]);
  assert.deepEqual(facing.map((s) => s.foreign.map((f) => name(f[1]))), [["B5"], ["B1"]]);
  const crossing = run("(120){1},{4}1-5[4:1]/3-7[4:1],{1},{1},").sim.slides;
  assert.deepEqual(crossing.map((s) => [gradeLabel(s), s.foreign.length]), [["PERFECT", 0], ["PERFECT", 0]]);
});

test("입력: 터치는 제 센서를 누르고, 탭은 화면으로 친다고 할 때만 A 센서를 누른다", () => {
  const pressed = (sim) => [...new Set(sim.presses.map((p) => name(p[0])))].sort();
  // 슬라이드가 떠 있는 동안의 입력만 돌린다(그 전의 입력은 어느 슬라이드에도 닿지 않는다)
  const touch = run("(120){1},{4}1-3[4:1],C,E3,{1},").sim;
  assert.ok(pressed(touch).includes("C") && pressed(touch).includes("E3"));
  // 탭 5번: 기본은 버튼이라 센서가 안 눌린다
  assert.ok(!pressed(run("(120){1},{4}1-3[4:1],5,{1},{1},").sim).includes("A5"));
  assert.ok(pressed(run("(120){1},{4}1-3[4:1],5,{1},{1},", { tapsOnScreen: true }).sim).includes("A5"));
  // 제 머리(별 탭)를 화면으로 친 것은 간접으로 세지 않는다
  assert.equal(run("(120){1},{4}1-5[2:1],{1},{1},", { tapsOnScreen: true }).sim.slides[0].foreign.length, 0);
  // 눌린 구간은 시작 순이고 끝이 시작보다 뒤다
  for (let i = 0; i < touch.presses.length; i++) { assert.ok(touch.presses[i][2] > touch.presses[i][1]); if (i) assert.ok(touch.presses[i][1] >= touch.presses[i - 1][1]); }
});

test("가운데 C 센서는 팔각형이다(네모의 모서리 쪽은 C 가 아니다)", () => {
  assert.equal(name(sensorAt(0, 0.28)), "C");
  assert.equal(name(sensorAt(-0.28, 0)), "C");
  assert.equal(name(sensorAt(0.19, 0.19)), "C");
  assert.notEqual(name(sensorAt(0.26, 0.26)), "C");
});

// 그리기 코어를 캔버스·DOM 없이 올린다(GIF·영상 워커와 같은 조건).
function renderer(data) {
  const vm = require("node:vm");
  const { RENDERER_JS } = require("../../dist/web/chartRenderer.js");
  const noop = () => {};
  const ctx2d = new Proxy({}, { get: (_, k) => k === "createRadialGradient" || k === "createLinearGradient" || k === "createConicGradient" ? () => ({ addColorStop: noop }) : noop, set: () => true });
  const el = () => ({ style: {}, classList: { toggle: noop, add: noop, remove: noop }, getBoundingClientRect: () => ({ left: 0, width: 100 }), setPointerCapture: noop, releasePointerCapture: noop, textContent: "", value: "1", files: null, addEventListener: noop });
  const sb = { DATA: data, document: { getElementById: (id) => id === "cv" ? Object.assign(el(), { getContext: () => ctx2d, width: 920, height: 920 }) : el(), querySelector: el, addEventListener: noop },
    window: {}, requestAnimationFrame: () => 0, performance: { now: () => 0 }, Audio: function () { return {}; }, URL: {}, Math, console, isNaN, parseFloat, parseInt, String, Number, Array, Object, JSON, Date };
  vm.createContext(sb); vm.runInContext(RENDERER_JS, sb);
  return { sb, get: (code) => vm.runInContext(code, sb) };
}

test("플레이어: 판정 결과가 실리면 간접이 기본으로 켜지고 눌린 센서 표시는 꺼져 있다. 결과가 없으면 예전처럼 그린다", () => {
  const { playerSim } = require("../../dist/web/chartSim.js");
  const chart = chartOf("(120){1},{4}1-5[4:1],1-5[4:1],{1},{1},");
  const sim = playerSim("t", chart);
  // 싣는 것은 눌린 센서와 궤적이 사라지는 기록뿐(판정·간접 내역은 싣지 않는다)
  assert.deepEqual(Object.keys(sim).sort(), ["presses", "slides"]);
  assert.deepEqual(Object.keys(sim.slides[0]).sort(), ["hides", "judgedMs", "k", "n"]);
  const on = renderer({ chart, sim });
  assert.equal(on.get("simOn"), true);
  assert.equal(on.get("simSensors"), false);
  // 두 번째 슬라이드(2500 에 머리, 3000 에 출발)는 제 별이 출발하기 전에 앞 슬라이드의 손에 궤적이 지워진다
  on.sb.t = 2950;
  assert.ok(on.get("simHideAt(SIM_BY[\"1:0\"])") > 0);
  for (let ms = 1500; ms <= 4500; ms += 41) { on.sb.t = ms; on.get("simSensors = (" + ms + " % 2 === 0); draw()"); }
  const off = renderer({ chart });
  assert.equal(off.get("simOn"), false);
  for (let ms = 1500; ms <= 4500; ms += 41) { off.sb.t = ms; off.get("draw()"); }
  assert.equal(playerSim("t2", chartOf("(120){4}1,2,3,4,")), null);
});

test("웹 플레이어 페이지: 슬라이드가 있으면 간접(켜짐)·누른 센서(꺼짐) 버튼과 판정 결과가 실린다. 판정 구역표는 내려가지 않는다", () => {
  const { chartPlayerPage } = require("../../dist/web/chartPlayer.js");
  const page = (inote) => chartPlayerPage({ id: "x", title: "t", artist: "a", designer: "c", level: "13", difficulty: 4, chart: chartOf(inote) });
  const dataOf = (html) => { const a = html.indexOf("var DATA = ") + 11; return JSON.parse(html.slice(a, html.indexOf(";\n", a))); };
  const none = page("(120){4}1,2,3,4,");
  assert.doesNotMatch(none, /id="tSim"|id="tSensor"/);
  assert.equal(dataOf(none).sim, null);
  const some = page("(120){1},{4}1-5[4:1],1-5[4:1],{1},{1},");
  assert.ok(some.includes('<button class="crl-chip chip on" id="tSim">간접</button>'));
  assert.ok(some.includes('<button class="crl-chip chip" id="tSensor">누른 센서</button>'));
  assert.equal(dataOf(some).sim.slides.length, 2);
  // 판정 구역표("A2|B2:6:9:n" 같은 표기)는 서버에만 둔다
  assert.ok(!some.includes("SLIDE_TABLES") && !some.includes("WIFI_TABLE") && !some.includes("A2|B2:"));
  assert.doesNotMatch(some, /간섭/);
});
