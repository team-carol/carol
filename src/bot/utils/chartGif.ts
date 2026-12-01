import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import * as fs from "fs";
import * as path from "path";
import { GIFEncoder, quantize, applyPalette } from "gifenc";
import * as vm from "vm";
import { RENDERER_JS } from "../../web/chartRenderer";
import { playerSim } from "../../web/chartSim";
import type { Chart, ChartNote } from "../../simai/types";

/** 렌더러가 그리는 내부 캔버스 크기. chartRenderer 안에 박혀 있는 값이다. */
const SRC = 920;

/** 모서리 정보(BPM·비트·노트 수)를 캔버스에 쓸 때의 글꼴 이름. */
export const HUD_FONT_FAMILY = "CarolHud";
let hudFontReady: boolean | null = null;
/**
 * GIF·영상의 모서리 정보에 쓸 글꼴을 캔버스에 등록한다. 서버(도커)에는 시스템 글꼴이 없어서, 카드용으로 받아 둔
 * Noto Sans KR(DATA_DIR/fonts, src/fonts.ts 가 처음 켤 때 받는다)을 쓴다. 파일이 아직 없으면 false — 그때는 정보를 그리지 않는다.
 * 렌더는 워커 스레드에서 돌므로 스레드마다 한 번씩 등록한다.
 */
export function ensureHudFont(): boolean {
  if (hudFontReady !== null) return hudFontReady;
  try {
    const file = path.join(process.env.DATA_DIR || ".", "fonts", "NotoSansKR-Bold.ttf");
    hudFontReady = fs.existsSync(file) && !!GlobalFonts.registerFromPath(file, HUD_FONT_FAMILY);
  } catch {
    hudFontReady = false;
  }
  return hudFontReady;
}
/** 렌더러(vm)에 모서리 정보를 그리도록 알린다. 글꼴을 못 쓰면 그리지 않는다. */
export function enableHud(sandbox: Record<string, unknown>, on: boolean): void {
  if (!on || !ensureHudFont()) return;
  sandbox.HUD_FONT = HUD_FONT_FAMILY;
  sandbox.hudCanvas = true;
}

export interface GifOptions {
  /** 잘라낼 구간의 시작(ms). */
  startMs: number;
  /** 길이(ms). */
  durationMs: number;
  /** 출력 한 변(px). */
  size: number;
  fps: number;
  /** 노트 속도(TapSpeed). 웹 플레이어 기본값과 맞춘다. */
  speed: number;
  /** 좌우 반전. 생략 시 렌더러 기본값(꺼짐). */
  mirror?: boolean;
  /** 슬라이드 가이드 표시. 생략 시 렌더러 기본값(켜짐). */
  guide?: boolean;
  /** 간접(다른 슬라이드를 처리하는 손에 궤적이 같이 지워지는 것). 생략 시 켜짐. */
  indirect?: boolean;
  /** 눌린 센서를 파랗게 밝힐지. 생략 시 꺼짐. */
  sensors?: boolean;
  /** 슬라이드 속도(궤적이 뜨는 때를 옮기는 초, + 는 늦게). 생략 시 0. */
  slideSpeed?: number;
  /** 네 귀퉁이의 정보(BPM·비트·노트 수)를 그릴지. 생략 시 켜짐. */
  hud?: boolean;
}

/**
 * 그 fps 로 만들 GIF 의 프레임 간격(ms).
 * GIF 는 프레임 간격을 0.01초 단위로만 적을 수 있고, 0.02초보다 짧으면 디스코드·브라우저가 0.1초로 바꿔 재생한다(그래서 최대 50fps).
 * 프레임을 뽑는 간격과 파일에 적는 간격이 다르면 재생이 빨라지거나 느려지므로(예전에는 15fps 가 5% 느리고 30fps 가 11% 빨랐다),
 * 둘 다 이 값으로 맞춘다. 15 → 70ms(14.3fps), 20 → 50ms, 25 → 40ms, 30 → 30ms(33.3fps), 50 → 20ms.
 * 브라우저 워커(chartGifClient.ts)도 같은 식을 쓴다.
 */
export function gifFrameMs(fps: number): number {
  return Math.max(2, Math.round(100 / fps)) * 10;
}

export const GIF_DEFAULTS: Omit<GifOptions, "startMs"> = {
  durationMs: 12000, size: 400, fps: 15, speed: 6.5,
};

/**
 * 노트가 가장 빽빽한 구간의 시작 시각을 고른다.
 * 길이 window 짜리 창을 굴리며 노트 수가 가장 많은 자리를 찾는다.
 */
export function densestStart(chart: Chart, windowMs: number): number {
  const notes = chart.notes;
  if (notes.length === 0) return 0;
  let best = 0, bestCount = -1, lo = 0;
  for (let hi = 0; hi < notes.length; hi++) {
    while (notes[hi].timeMs - notes[lo].timeMs > windowMs) lo++;
    const count = hi - lo + 1;
    if (count > bestCount) { bestCount = count; best = notes[lo].timeMs; }
  }
  // 노트가 창 한가운데 오도록 조금 앞에서 시작한다.
  return Math.max(0, best - windowMs * 0.15);
}

/** 길이 windowMs 짜리 창에 들어가는 최대 노트 수. */
function densestCount(chart: Chart, windowMs: number): number {
  const notes = chart.notes;
  let best = 0, lo = 0;
  for (let hi = 0; hi < notes.length; hi++) {
    while (notes[hi].timeMs - notes[lo].timeMs > windowMs) lo++;
    const c = hi - lo + 1;
    if (c > best) best = c;
  }
  return best;
}

/**
 * 미리보기 구간을 고른다. 밀도 높은 구간이 얼마나 길게 이어지는지에 따라 클립
 * 길이를 minMs~maxMs 로 유동 조절한다.
 *   - 긴 창(max)이 짧은 창(min)보다 노트를 얼마나 더 담는지로 "밀집이 이어지는
 *     정도"를 잰다. 균등하게 빽빽하면 노트 수가 창 길이에 비례해 늘어(→ max),
 *     밀집이 min 안에서 끝나면 더 늘려도 노트가 안 늘어(→ min).
 *   - 시작점은 정해진 길이의 가장 빽빽한 창(densestStart)으로 잡는다.
 */
export function densePreviewRange(chart: Chart, minMs: number, maxMs: number): { startMs: number; durationMs: number } {
  if (chart.notes.length === 0 || maxMs <= minMs) return { startMs: 0, durationMs: minMs };
  const nMin = densestCount(chart, minMs), nMax = densestCount(chart, maxMs);
  const full = maxMs / minMs;               // 노트가 창 길이에 완전 비례할 때의 비율
  const ratio = nMax / Math.max(1, nMin);   // 실제 비율 [1, full]
  const f = Math.min(1, Math.max(0, (ratio - 1) / (full - 1)));
  const durationMs = Math.round((minMs + (maxMs - minMs) * f) / 1000) * 1000;
  return { startMs: densestStart(chart, durationMs), durationMs };
}

interface Sandbox {
  t: number;
  draw: () => void;
  speedIdx: number;
  NOTES: ChartNote[];
  [k: string]: unknown;
}

/** 브라우저 렌더러를 그대로 돌리기 위한 최소 DOM 대역. */
function makeSandbox(ctx: unknown, data: unknown): Sandbox {
  const el = () => ({
    style: {}, classList: { toggle() {}, add() {}, remove() {} },
    getBoundingClientRect: () => ({ left: 0, width: 100 }),
    setPointerCapture() {}, releasePointerCapture() {},
    textContent: "", value: "1", files: null,
    scrollIntoView() {}, addEventListener() {},
  });
  const sandbox: Record<string, unknown> = {
    DATA: data,
    document: {
      getElementById: (id: string) =>
        id === "cv" ? Object.assign(el(), { getContext: () => ctx, width: SRC, height: SRC }) : el(),
      querySelector: () => el(),
      addEventListener() {},
    },
    window: {},
    requestAnimationFrame: () => 0,
    performance: { now: () => 0 },
    Audio: function () { return { play() {}, pause() {} }; },
    URL: { createObjectURL: () => "" },
    Math, console, isNaN, parseFloat, parseInt, String, Number, Array, Object, JSON, Date,
  };
  sandbox.globalThis = sandbox;
  return sandbox as unknown as Sandbox;
}

/**
 * 채보 한 구간을 움직이는 GIF 로 만든다.
 * 웹 플레이어와 같은 렌더러 코드를 vm 에 올려 캔버스만 갈아끼우므로,
 * 화면에서 보이는 것과 같은 그림이 나온다.
 */
export function renderChartGif(
  data: { id: string; title: string; artist: string; designer: string; level: string; difficulty: number; chart: Chart },
  opts: GifOptions,
): Buffer {
  // 920 로 그린 뒤 줄이면 픽셀을 5배 넘게 낭비한다. 캔버스를 출력 크기로 잡고
  // 컨텍스트만 축척해서 렌더러가 그대로 920 좌표로 그리게 한다.
  const cv = createCanvas(opts.size, opts.size);
  const ctx = cv.getContext("2d");
  ctx.scale(opts.size / SRC, opts.size / SRC);

  // 간접: 슬라이드 판정 결과를 같이 실어 웹 플레이어와 같은 그림이 나오게 한다
  const sandbox = makeSandbox(ctx, { ...data, sim: playerSim(data.id, data.chart) });
  vm.createContext(sandbox);
  vm.runInContext(RENDERER_JS, sandbox);
  sandbox.speedIdx = opts.speed;
  if (opts.mirror !== undefined) sandbox.mirror = opts.mirror;
  if (opts.guide !== undefined) sandbox.guide = opts.guide;
  if (opts.indirect === false) sandbox.simOn = false;
  if (opts.sensors) sandbox.simSensors = true;
  if (opts.slideSpeed) sandbox.slideSpeed = opts.slideSpeed;
  enableHud(sandbox, opts.hud !== false);

  // 프레임을 뽑는 간격 = 파일에 적는 간격(0.01초 단위) → 어느 fps 에서든 실제 속도로 재생된다
  const frameMs = gifFrameMs(opts.fps);
  const frames = Math.max(1, Math.round(opts.durationMs / frameMs));
  const delay = frameMs;

  const renderFrame = (fi: number): Uint8ClampedArray => {
    sandbox.t = opts.startMs + fi * frameMs;
    sandbox.draw();
    // 필드 바깥은 투명하게 남으므로 카드 배경색을 뒤에 깔아 준다.
    ctx.save();
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#1a1a1a";
    ctx.fillRect(0, 0, SRC, SRC);
    ctx.restore();
    return ctx.getImageData(0, 0, opts.size, opts.size).data;
  };

  // 팔레트는 첫 프레임 하나가 아니라 클립 전체에서 뽑은 표본으로 만든다. 시작이
  // 빈 화면이거나 노트가 적으면 그 프레임에 없는 색(분홍·노랑·주황)이 팔레트에서
  // 빠져 노트가 회색으로 뭉개지기 때문이다.
  const sampleN = Math.min(frames, 16);
  const chunks: Uint8ClampedArray[] = [];
  for (let s = 0; s < sampleN; s++) {
    const fi = sampleN <= 1 ? 0 : Math.round(s * (frames - 1) / (sampleN - 1));
    chunks.push(renderFrame(fi));
  }
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const merged = new Uint8Array(totalLen);
  let mo = 0;
  for (const c of chunks) { merged.set(c, mo); mo += c.length; }
  const palette = quantize(merged, 128) as number[][];

  const gif = GIFEncoder();
  for (let i = 0; i < frames; i++) {
    const rgba = renderFrame(i);
    const indexed = applyPalette(rgba, palette);
    gif.writeFrame(indexed, opts.size, opts.size, { palette: i === 0 ? palette : undefined, delay });
  }
  gif.finish();
  return Buffer.from(gif.bytes());
}

/**
 * 프레임 렌더와 GIF 인코딩은 수 초짜리 동기 작업이라 메인 스레드에서 돌리면
 * 그동안 봇이 멈춘다. 요청이 잦지 않으므로 그때그때 워커를 띄워 처리한다.
 */
export function renderChartGifAsync(
  data: { id: string; title: string; artist: string; designer: string; level: string; difficulty: number; chart: Chart },
  opts: GifOptions,
  timeoutMs = 60000,
): Promise<Buffer> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Worker } = require("worker_threads") as typeof import("worker_threads");
  const path = require("path") as typeof import("path");
  const ext = path.extname(__filename);            // 프로덕션 .js / ts-node .ts
  const file = path.join(__dirname, "gifWorker" + ext);
  return new Promise((resolve, reject) => {
    const worker = new Worker(file, {
      resourceLimits: { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 64 },
      ...(ext === ".ts" ? { execArgv: ["-r", "ts-node/register/transpile-only"] } : {}),
    });
    const timer = setTimeout(() => { worker.terminate(); reject(new Error("gif render timeout")); }, timeoutMs);
    const done = (fn: () => void) => { clearTimeout(timer); void worker.terminate(); fn(); };
    worker.on("message", (m: { ok: boolean; gif?: Uint8Array; error?: string }) => {
      if (m.ok && m.gif) done(() => resolve(Buffer.from(m.gif!)));
      else done(() => reject(new Error(m.error || "gif render failed")));
    });
    worker.on("error", (e) => done(() => reject(e)));
    worker.on("exit", (code) => { if (code !== 0) done(() => reject(new Error("gif worker exited " + code))); });
    worker.postMessage({ data, opts });
  });
}

/** 미리보기 GIF 메타(렌더러가 요구하는 채보 데이터). */
export type PreviewMeta = {
  id: string; title: string; artist: string; designer: string;
  level: string; difficulty: number; chart: Chart;
};

/**
 * 미리보기 길이의 상한. 지금 값으로는 가장 긴 구간이 30초 × 1.15 + 끝까지 15초 + 여운 0.4초 = 49.9초라 걸리는 일이 없고,
 * 위 값들을 늘렸을 때의 안전선이다. 빽빽한 보면이 400px·15fps 에서 1초에 190~215KB 라 47초를 넘기면 첨부 한도에 닿는데,
 * 그런 보면은 renderPreviewGif 가 줄여서 다시 만든다.
 */
export const PREVIEW_MAX_MS = 50000;
/** 미리보기가 끝난 뒤 곡이 이만큼도 안 남았으면 끝까지 보여 준다. */
export const PREVIEW_TAIL_MS = 15000;
/** 곡이 끝난 뒤 조금 더(마지막 노트의 판정 이펙트가 보이게). */
const PREVIEW_OUTRO_MS = 400;

/**
 * 미리보기로 자를 구간. 가장 빽빽한 구간을 15~30초(밀도가 길게 이어질수록 길게) 고른 뒤, 끝이 잘리지 않게 다듬는다.
 *   - densestStart 는 첫 노트가 날아오는 것부터 보이게 창을 15% 앞으로 당겨 잡는다. 예전에는 길이를 그대로 둬서 그만큼
 *     가장 빽빽한 창의 뒤쪽이 잘렸다(마지막이 가장 어려운 보면이 클라이맥스 직전에 끊겼다). 당긴 만큼 뒤를 더 붙인다.
 *   - 그러고도 곡이 곧 끝나면(PREVIEW_TAIL_MS 안) 끝까지 보여 준다.
 *   - 길이는 PREVIEW_MAX_MS 를 넘지 않는다. 끝까지 보여 주려다 넘치면 시작을 그만큼 뒤로 민다(지금 값으로는 넘칠 일이 없다).
 * startOverrideMs 를 주면 그 시각부터 시작한다(곡을 넘지 않게 맞춘다). 이때도 곡이 곧 끝나면 끝까지 보여 준다.
 */
export function previewClip(chart: Chart, startOverrideMs?: number): { startMs: number; clipMs: number } {
  const dyn = densePreviewRange(chart, 15000, 30000);
  const total = Math.max(2000, chart.durationMs);
  const songEnd = total + PREVIEW_OUTRO_MS;
  let startMs: number, endMs: number;
  if (startOverrideMs != null) {
    startMs = Math.min(Math.max(0, startOverrideMs), Math.max(0, total - dyn.durationMs));
    endMs = startMs + dyn.durationMs;
  } else {
    startMs = Math.min(dyn.startMs, Math.max(0, total - dyn.durationMs));
    endMs = startMs + dyn.durationMs * 1.15;
  }
  if (total - endMs <= PREVIEW_TAIL_MS) endMs = songEnd;
  endMs = Math.min(endMs, songEnd);
  if (endMs - startMs > PREVIEW_MAX_MS) {
    // 끝까지 보여 주는 중이면 시작을 뒤로 밀고, 아니면 뒤를 자른다. 시작을 직접 정했으면 시작은 건드리지 않는다
    if (startOverrideMs == null && endMs >= songEnd) startMs = endMs - PREVIEW_MAX_MS;
    else endMs = startMs + PREVIEW_MAX_MS;
  }
  return { startMs: Math.round(startMs), clipMs: Math.max(2000, Math.round(endMs - startMs)) };
}

/** 디스코드 첨부 한도(10MiB)보다 조금 작게 잡은 미리보기 GIF 크기 상한. */
export const PREVIEW_MAX_BYTES = Math.floor(9.5 * 1024 * 1024);
/** 한도를 넘었을 때 줄여서 다시 만드는 횟수. */
const PREVIEW_SHRINK_TRIES = 3;
/**
 * 만든 GIF 가 상한을 넘었을 때 다시 만들 구간. 넘은 비율만큼(여유 5%) 길이를 줄인다.
 * keepEnd 면 끝을 지키고 시작을 뒤로 밀고(곡 끝까지 보여 주던 구간), 아니면 뒤를 자른다.
 */
export function shrinkClip(startMs: number, clipMs: number, bytes: number, keepEnd: boolean): { startMs: number; clipMs: number } {
  const shorter = Math.max(2000, Math.floor(clipMs * PREVIEW_MAX_BYTES / bytes * 0.95));
  if (shorter >= clipMs) return { startMs, clipMs };
  return { startMs: keepEnd ? startMs + (clipMs - shorter) : startMs, clipMs: shorter };
}

/**
 * 미리보기 GIF 를 만든다(`/보면`·`/운세` 공용). 자르는 구간은 previewClip 이 정한다.
 * 첨부 한도를 넘는 크기가 나오면(화살표가 많은 보면은 같은 길이에도 크다) 구간을 줄여 다시 만든다(세 번까지, 그래도 넘으면 실패).
 */
export async function renderPreviewGif(
  meta: PreviewMeta,
  startOverrideMs?: number,
): Promise<{ gif: Buffer; startMs: number; clipMs: number }> {
  let { startMs, clipMs } = previewClip(meta.chart, startOverrideMs);
  const keepEnd = startOverrideMs == null && startMs + clipMs >= meta.chart.durationMs;
  let gif = await renderChartGifAsync(meta, { ...GIF_DEFAULTS, durationMs: clipMs, startMs });
  // 한 번 줄여도 넘을 수 있다(잘려 나간 쪽이 성긴 구간이면 남은 쪽은 1초당 크기가 더 크다). 그때는 잰 크기로 다시 줄인다.
  for (let i = 0; i < PREVIEW_SHRINK_TRIES && gif.length > PREVIEW_MAX_BYTES; i++) {
    ({ startMs, clipMs } = shrinkClip(startMs, clipMs, gif.length, keepEnd));
    gif = await renderChartGifAsync(meta, { ...GIF_DEFAULTS, durationMs: clipMs, startMs });
  }
  // 한도를 넘는 파일을 붙이면 응답 전체가 실패한다. 부르는 쪽은 미리보기 없이 나머지를 보낸다.
  if (gif.length > PREVIEW_MAX_BYTES) throw new Error("preview gif too large: " + gif.length + " bytes");
  return { gif, startMs, clipMs };
}
