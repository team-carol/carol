// src/bot/utils/chartGif.ts — 구간 선택 로직 (렌더는 네이티브 캔버스라 여기선 제외).
process.env.DATABASE_URL ||= "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder";

const test = require("node:test");
const assert = require("node:assert/strict");
const { densestStart, GIF_DEFAULTS } = require("../../dist/bot/utils/chartGif");
const { parseInote } = require("../../dist/simai/parse");

function chartOf(src) { return parseInote(src, 120); }

test("densestStart: 노트가 가장 몰린 구간을 고른다", () => {
  // 앞은 4분(느슨), 뒤는 16분(빽빽) — 뒤쪽을 골라야 한다
  const c = chartOf("(120){4}1,2,3,4,1,2,3,4,{16}1,2,3,4,5,6,7,8,1,2,3,4,5,6,7,8,");
  const dense = c.notes[8].timeMs;          // 16분이 시작되는 시각
  const s = densestStart(c, 2000);
  assert.ok(s <= dense && s > dense - 2000,
    `빽빽한 구간(${Math.round(dense)}ms) 근처여야 하는데 ${Math.round(s)}ms`);
});

test("densestStart: 균등하면 앞쪽을 고르고, 음수가 되지 않는다", () => {
  const c = chartOf("(120){4}1,2,3,4,5,6,7,8,");
  const s = densestStart(c, 2000);
  assert.equal(s, 0);
});

test("densestStart: 노트가 없으면 0", () => {
  assert.equal(densestStart({ notes: [] }, 2000), 0);
});

test("GIF 기본값이 Discord 첨부 한도 안에서 잡혀 있다", () => {
  assert.ok(GIF_DEFAULTS.durationMs <= 12000, "미리보기는 12초 이하");
  assert.ok(GIF_DEFAULTS.size <= 480, "한 변 480px 이하");
  assert.ok(GIF_DEFAULTS.fps <= 20);
  // 대략적인 상한: 프레임 수 × 한 변² 이 너무 커지면 10MB 를 넘길 수 있다
  const frames = GIF_DEFAULTS.durationMs / 1000 * GIF_DEFAULTS.fps;
  assert.ok(frames * GIF_DEFAULTS.size * GIF_DEFAULTS.size < 3.2e7, "프레임×픽셀 예산 초과");
});

test("densePreviewRange: 밀도 높은 구간이 길면 길이도 길어진다(최대 20초)", () => {
  const { densePreviewRange } = require("../../dist/bot/utils/chartGif");
  // 30초 내내 16분음표로 빽빽 → 고밀도 구간이 길다 → 20초(최대)에 수렴
  let body = "(120){16}";
  for (let i = 0; i < 30 * 8; i++) body += (i % 8 + 1) + ",";  // 30초분(120bpm, 16분=0.125s → 8/박... 넉넉히)
  const c = chartOf(body);
  const r = densePreviewRange(c, 12000, 20000);
  assert.equal(r.durationMs, 20000, "길게 이어지면 최대 20초");
});

test("densePreviewRange: 짧은 밀집 뒤 성긴 구간이면 최소 12초", () => {
  const { densePreviewRange } = require("../../dist/bot/utils/chartGif");
  // 앞 2초만 빽빽, 이후 길게 성김
  let body = "(120){16}1,2,3,4,5,6,7,8,1,2,3,4,5,6,7,8,{1}1,,,,,,,,,,,,,,,,";
  const c = chartOf(body);
  const r = densePreviewRange(c, 12000, 20000);
  assert.ok(r.durationMs <= 13000, "밀집 구간이 짧으면 최소 12초 근처: " + r.durationMs);
});

test("densePreviewRange: 빈 채보는 최소 길이", () => {
  const { densePreviewRange } = require("../../dist/bot/utils/chartGif");
  assert.deepEqual(densePreviewRange({ notes: [], durationMs: 0 }, 12000, 20000), { startMs: 0, durationMs: 12000 });
});

// GIF 파일에서 프레임마다 적힌 간격(0.01초 단위)을 읽는다(Graphic Control Extension: 21 F9 04 <flags> <delay lo> <delay hi>).
function frameDelays(gif) {
  const out = [];
  for (let i = 0; i + 7 < gif.length; i++) {
    if (gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 0x04 && gif[i + 7] === 0x00) out.push(gif[i + 4] | (gif[i + 5] << 8));
  }
  return out;
}

test("gifFrameMs: 프레임 간격은 0.01초 단위이고 0.02초(50fps)보다 짧아지지 않는다", () => {
  const { gifFrameMs } = require("../../dist/bot/utils/chartGif");
  assert.deepEqual([10, 15, 20, 25, 30, 50, 60, 100].map(gifFrameMs), [100, 70, 50, 40, 30, 20, 20, 20]);
});

test("GIF 는 어느 fps 에서든 실제 속도로 재생된다: 프레임 수 × 간격 = 잘라낸 길이", () => {
  const { renderChartGif } = require("../../dist/bot/utils/chartGif");
  const { parseMaidata } = require("../../dist/simai/parse");
  const NL = String.fromCharCode(10);
  const chart = parseMaidata(["&title=t", "&artist=a", "&lv_4=13", "&des_4=c", "&inote_4=(120){8}1,2,3,4,5,6,7,8,1-5[4:1],,,,C,B1,E3,5,", ""].join(NL)).charts[4];
  const data = { id: "x", title: "t", artist: "a", designer: "c", level: "13", difficulty: 4, chart };
  // [fps, 길이(ms), 기대하는 간격(0.01초), 기대하는 프레임 수]
  for (const [fps, durationMs, cs, frames] of [[15, 1400, 7, 20], [20, 1000, 5, 20], [30, 900, 3, 30], [50, 600, 2, 30]]) {
    const gif = renderChartGif(data, { startMs: 0, durationMs, size: 64, fps, speed: 6.5 });
    const delays = frameDelays(gif);
    assert.equal(delays.length, frames, `${fps}fps 프레임 수`);
    assert.ok(delays.every((d) => d === cs), `${fps}fps 간격 ${delays[0]}`);
    // 예전에는 15fps 가 21프레임 × 0.07초 = 1.47초(5% 느림), 30fps 가 27프레임 × 0.03초 = 0.81초(11% 빠름)였다
    assert.equal(delays.length * cs * 10, durationMs, `${fps}fps 재생 길이`);
  }
});

test("브라우저 GIF 워커도 같은 프레임 간격 식을 쓰고, 웹 플레이어에서 50fps 를 고를 수 있다", () => {
  const { gifWorkerSource } = require("../../dist/web/chartGifClient");
  const src = gifWorkerSource() || "";
  if (src) {
    assert.ok(src.includes("var frameMs = Math.max(2, Math.round(100 / opts.fps)) * 10;"));
    assert.ok(src.includes("self.t = opts.startMs + fi * frameMs;"));
    assert.ok(!src.includes("Math.round(1000 / opts.fps)"));
  }
  const { chartPlayerPage } = require("../../dist/web/chartPlayer");
  const { parseInote } = require("../../dist/simai/parse");
  const html = chartPlayerPage({ id: "x", title: "t", artist: "a", designer: "c", level: "13", difficulty: 4, chart: parseInote("(120){4}1,2,3,4,", 120) });
  assert.ok(html.includes('<option value="50">50</option>'));
});

// 120bpm 에서 {1} 한 칸 = 2초, {16} 한 칸 = 0.125초
const sparse = (measures) => "{1}" + "1,".repeat(measures);
const dense = (seconds) => "{16}" + Array.from({ length: seconds * 8 }, (_, i) => (i % 8 + 1) + ",").join("");

test("previewClip: 마지막이 가장 빽빽한 보면은 곡 끝까지 보여 준다(시작은 그대로)", () => {
  const { previewClip, densePreviewRange } = require("../../dist/bot/utils/chartGif");
  // 60초 성기게 → 마지막 20초가 16분 연타
  const c = chartOf("(120)" + sparse(30) + dense(20));
  const old = densePreviewRange(c, 15000, 30000);
  // 예전에는 창을 앞으로 당긴 만큼 뒤가 잘려, 마지막 노트 전에 끊겼다
  assert.ok(old.startMs + old.durationMs < c.durationMs - 1000, "전제: 예전 구간은 끝을 못 담는다");
  const clip = previewClip(c);
  assert.equal(clip.startMs, old.startMs);
  assert.ok(clip.startMs + clip.clipMs >= c.durationMs, `끝(${Math.round(c.durationMs)}ms)까지 가야 하는데 ${clip.startMs + clip.clipMs}ms 에서 끊긴다`);
});

test("previewClip: 빽빽한 구간이 가운데면 당긴 만큼만 뒤를 붙이고, 곡 끝까지 늘리지 않는다", () => {
  const { previewClip, densePreviewRange } = require("../../dist/bot/utils/chartGif");
  const c = chartOf("(120)" + sparse(20) + dense(20) + sparse(30));
  const old = densePreviewRange(c, 15000, 30000), clip = previewClip(c);
  assert.equal(clip.startMs, old.startMs);
  assert.equal(clip.clipMs, Math.round(old.durationMs * 1.15));
  // 가장 빽빽한 20초(40~60초)가 통째로 들어간다
  assert.ok(clip.startMs <= 40000 && clip.startMs + clip.clipMs >= 60000 - 200);
  assert.ok(clip.startMs + clip.clipMs < c.durationMs - 15000);
});

test("previewClip: 끝까지 보여 주느라 길어져도 시작은 밀지 않고, 길이는 50초를 넘지 않는다", () => {
  const { previewClip, densePreviewRange, PREVIEW_MAX_MS, PREVIEW_TAIL_MS } = require("../../dist/bot/utils/chartGif");
  assert.equal(PREVIEW_MAX_MS, 50000);
  // 빽빽한 구간이 30초보다 길고 그 뒤로 곡이 곧 끝나는 보면: 40초를 넘겨도 고른 시작 그대로 끝까지 간다
  for (const inote of [sparse(10) + dense(38), sparse(20) + dense(30) + sparse(7)]) {
    const c = chartOf("(120)" + inote);
    const clip = previewClip(c);
    assert.equal(clip.startMs, densePreviewRange(c, 15000, 30000).startMs);
    assert.ok(clip.clipMs > 40000 && clip.clipMs <= PREVIEW_MAX_MS, `${clip.clipMs}ms`);
    assert.ok(clip.startMs + clip.clipMs >= c.durationMs);
  }
  // 가장 긴 구간(30초 × 1.15 + 끝까지 남은 시간 + 여운)도 상한 안이다
  assert.ok(30000 * 1.15 + PREVIEW_TAIL_MS + 400 <= PREVIEW_MAX_MS);
  for (const inote of [dense(120), sparse(10) + dense(48), sparse(40) + dense(49), dense(49)]) {
    assert.ok(previewClip(chartOf("(120)" + inote)).clipMs <= PREVIEW_MAX_MS);
  }
});

test("previewClip: 시작을 직접 정해도 곡이 곧 끝나면 끝까지, 가운데면 고른 길이만큼", () => {
  const { previewClip, densePreviewRange } = require("../../dist/bot/utils/chartGif");
  const tail = chartOf("(120)" + sparse(30) + dense(20));
  const late = previewClip(tail, 70000);
  assert.ok(late.startMs <= 70000 && late.startMs + late.clipMs >= tail.durationMs);
  const mid = chartOf("(120)" + sparse(20) + dense(20) + sparse(30));
  const picked = previewClip(mid, 5000);
  assert.deepEqual(picked, { startMs: 5000, clipMs: densePreviewRange(mid, 15000, 30000).durationMs });
  // 곡보다 뒤를 고르면 곡 안으로 당긴다
  assert.ok(previewClip(mid, 999999).startMs < mid.durationMs);
});

test("shrinkClip: 첨부 한도를 넘은 만큼 구간을 줄인다. 곡 끝까지 보여 주던 구간은 끝을 지킨다", () => {
  const { shrinkClip, PREVIEW_MAX_BYTES } = require("../../dist/bot/utils/chartGif");
  assert.ok(PREVIEW_MAX_BYTES < 10 * 1024 * 1024);
  // 한도의 1.25배가 나왔으면 길이를 1/1.25 로, 여유 5% 를 더 줄인다
  const cut = shrinkClip(100000, 40000, Math.round(PREVIEW_MAX_BYTES * 1.25), false);
  assert.deepEqual(cut, { startMs: 100000, clipMs: 30400 });
  const kept = shrinkClip(100000, 40000, Math.round(PREVIEW_MAX_BYTES * 1.25), true);
  assert.equal(kept.clipMs, 30400);
  assert.equal(kept.startMs + kept.clipMs, 140000, "끝은 그대로");
  // 한도 안이면 그대로
  assert.deepEqual(shrinkClip(0, 20000, 1000, true), { startMs: 0, clipMs: 20000 });
});
