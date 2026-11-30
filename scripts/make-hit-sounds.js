// 보면 플레이어 타격음(assets/sounds/hit.wav)을 합성한다. 녹음·게임 효과음 없이 감쇠 사인(모드)과 걸러 낸 잡음만으로 만든다.
// 지금 쓰는 소리(2.6.4~)는 answer_up5_short(2.6.3 은 두 반음 낮은 answer_high_short) — mai-notes 보면 플레이어의 앤서음처럼 울리지 않고 둔탁한 "딱"(answerLike 참고).
// 크기는 앞 60ms 의 A 가중 에너지를 2.6.2 까지 쓰던 hit.wav(Kenney rollover2, 62ms)와 같게 맞춘다
// (chartSound.ts 의 CAROL_HIT_FILE_GAIN·CAROL_TOUCH_GAIN 균형을 그대로 쓰려고).
//
//   node scripts/make-hit-sounds.js                         # 후보를 data/sound-candidates/synth/<이름>.wav 로(npm run preview → /sounds 에서 듣기)
//   node scripts/make-hit-sounds.js --use answer_up5_short  # 그 후보를 assets/sounds/hit.wav 로도 쓴다
//
// 같은 입력이면 늘 같은 파일(잡음은 고정 시드). 소리를 바꿔 hit.wav 를 새로 쓰면 chartVideoQueue.ts 의 RENDER_VERSION 도 올린다.

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(ROOT, "data", "sound-candidates", "synth");
const HIT_PATH = path.join(ROOT, "assets", "sounds", "hit.wav");
const SR = 44100;
/** Kenney rollover2(2.6.2 까지의 hit.wav)의 A 가중 에너지(합, 샘플 단위). 후보의 앞 60ms 를 이 크기에 맞춘다(타격감은 앞부분이라 꼬리는 세지 않는다). */
const TARGET_A_ENERGY = 8.93;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2147483648 - 1; };
}

/** RBJ 2차 필터(lowpass/highpass/bandpass, Q 기본 0.707). */
function biquad(type, f, q = Math.SQRT1_2) {
  const w = (2 * Math.PI * Math.min(f, SR * 0.45)) / SR, c = Math.cos(w), a = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === "lp") { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  else if (type === "hp") { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  else { b0 = a; b1 = 0; b2 = -a; }
  const a0 = 1 + a, a1 = -2 * c, a2 = 1 - a;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

/** 감쇠 사인 하나(울림 모드). */
function mode(out, { f, tau, amp }) {
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, env = Math.exp(-t / tau);
    if (env < 1e-4) break;
    ph += (2 * Math.PI * f) / SR;
    out[i] += Math.sin(ph) * amp * env * Math.min(1, i / (SR * 0.0001));
  }
}

/** 걸러 낸 잡음 한 덩어리(타격 순간의 "칙"). */
function noise(out, seed, { amp, decay, hp, lp, len = 0.06 }) {
  const r = rng(seed), H = hp ? [biquad("hp", hp), biquad("hp", hp)] : [], L = lp ? [biquad("lp", lp)] : [];
  const n = Math.round(len * SR);
  for (let i = 0; i < n && i < out.length; i++) {
    let x = r();
    for (const h of H) x = h(x);
    for (const l of L) x = l(x);
    out[i] += x * amp * Math.exp(-(i / SR) / decay) * Math.min(1, i / (SR * 0.00008));
  }
}

/**
 * 띠 잡음 꼬리: 잡음 → 대역 통과 2번 → 고역 통과(f·0.8, 아래쪽 치마 자르기) → 감쇠 덩어리들의 합.
 * env 는 [크기, 시상수, 유지] 목록 — 유지(초) 동안 그 크기로 있다가 줄어든다. 잡음은 RMS 1 로 맞춘 뒤 곱한다.
 */
function bandNoise(out, seed, { f, q, env, attack = 0.0005 }) {
  const r = rng(seed), b1 = biquad("bp", f, q), b2 = biquad("bp", f, q), h = biquad("hp", f * 0.8), tmp = new Float32Array(out.length);
  for (let i = 0; i < out.length; i++) tmp[i] = h(b2(b1(r())));
  let e = 0;
  const m = Math.min(4096, out.length);
  for (let i = 0; i < m; i++) e += tmp[i] * tmp[i];
  const k = 1 / Math.sqrt(e / m);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    let a = 0;
    for (const [amp, tau, hold = 0] of env) a += amp * Math.exp(-Math.max(0, t - hold) / tau);
    out[i] += tmp[i] * k * a * Math.min(1, t / attack);
  }
}

/**
 * mai-notes 보면 플레이어의 앤서음(answer.wav)처럼 들리게 만든 합성음. 그 파일은 쓰지 않고, 브라우저에서 잰 특징만 따랐다(2026-11-30):
 * 길이 90ms 남짓, 처음 2~3ms 에 1~6kHz "딱"(1.2kHz 가 가장 큼), 이어 1.0~1.35kHz 띠의 거친 꼬리가 10ms 쯤 버티다
 * 시상수 20ms 남짓으로 줄어듦, 6kHz 위는 없음(둔탁함). 1ms 창 에너지 곡선을 3dB 안쪽으로 맞춘 값이 기본값이다.
 * f 는 꼬리 띠의 가운데, 어택 음높이는 f 를 따라 같이 옮긴다(1180 → 1220Hz).
 */
function answerLike({ f = 1180, tail = 0.12, tailTau = 0.024 } = {}) {
  const s = f / 1180, click = 0.45, hi = 0.5;
  return (o) => {
    mode(o, { f: 1220 * s, tau: 0.002, amp: click });
    noise(o, 41, { amp: click * 0.6, decay: 0.0015, hp: 1800 * s, lp: 6000 });
    mode(o, { f: 2300 * s, tau: 0.002, amp: click * hi * 0.6 });
    mode(o, { f: 3100 * s, tau: 0.002, amp: click * hi });
    mode(o, { f: 3700 * s, tau: 0.002, amp: click * hi });
    mode(o, { f: 4800 * s, tau: 0.0015, amp: click * hi * 0.7 });
    bandNoise(o, 42, { f, q: 3, env: [[0.26, 0.0025, 0.007], [tail, tailTau]] });
  };
}

const UP3 = 1180 * 2 ** (3 / 12), UP5 = 1180 * 2 ** (5 / 12);
/** 후보. 이름은 파일 이름, label 은 듣기 페이지·안내에 쓴다. lp 는 마지막에 거는 저역 통과(4차) — 6kHz 위를 깎아 둔탁하게. */
const CANDIDATES = [
  { name: "answer", label: "앤서음 느낌 — mai-notes 와 비슷하게", lp: 6000, make: answerLike() },
  { name: "answer_high", label: "앤서음 느낌, 3반음 높게", lp: 6000, make: answerLike({ f: UP3 }) },
  { name: "answer_short", label: "앤서음 느낌, 꼬리 짧게", lp: 6000, make: answerLike({ tail: 0.07, tailTau: 0.014 }) },
  { name: "answer_high_short", label: "앤서음 느낌, 3반음 높고 꼬리 짧게(2.6.3 hit.wav)", lp: 6000, make: answerLike({ f: UP3, tail: 0.07, tailTau: 0.014 }) },
  { name: "answer_up5_short", label: "앤서음 느낌, 5반음 높고 꼬리 짧게(2.6.4~ hit.wav)", lp: 6000, make: answerLike({ f: UP5, tail: 0.07, tailTau: 0.014 }) },
];

/** A 가중 곡선(선형 배율). */
function aWeight(f) {
  const f2 = f * f;
  const ra = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
  return ra * 10 ** (2 / 20);
}

/** A 가중 에너지(파스발: 시간 영역 에너지와 같은 단위). 짧은 소리라 직접 DFT 한다. */
function aEnergy(x) {
  const N = 1 << Math.ceil(Math.log2(Math.max(x.length, 64)));
  let e = 0;
  for (let k = 1; k < N / 2; k++) {
    let re = 0, im = 0;
    const w = (2 * Math.PI * k) / N;
    for (let n = 0; n < x.length; n++) { re += x[n] * Math.cos(w * n); im -= x[n] * Math.sin(w * n); }
    const g = aWeight((k * SR) / N);
    e += ((re * re + im * im) * g * g * 2) / N;
  }
  return e;
}

function render(c) {
  let o = new Float32Array(Math.round(0.4 * SR));
  c.make(o);
  // 저역 정리(DC·웅웅거림), 6kHz 위 깎기
  const filters = [biquad("hp", 150)];
  if (c.lp) filters.push(biquad("lp", c.lp), biquad("lp", c.lp));
  for (let i = 0; i < o.length; i++) for (const f of filters) o[i] = f(o[i]);
  // 끝 무음 자르기(최고점 -60dB 아래), 최소 40ms
  let peak = 0;
  for (const v of o) peak = Math.max(peak, Math.abs(v));
  let end = o.length;
  while (end > Math.round(0.04 * SR) && Math.abs(o[end - 1]) < peak * 0.001) end--;
  o = o.slice(0, end);
  // 크기 맞추기(최고점 0.95 넘지 않게)
  let k = Math.sqrt(TARGET_A_ENERGY / aEnergy(o.subarray(0, Math.round(0.06 * SR))));
  if (peak * k > 0.95) k = 0.95 / peak;
  for (let i = 0; i < o.length; i++) o[i] *= k;
  const fade = Math.min(o.length, Math.round(0.002 * SR));
  for (let e = 0; e < fade; e++) o[o.length - 1 - e] *= e / fade;
  return o;
}

function wav(samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

module.exports = { CANDIDATES, render, wav, aEnergy, SR };

if (require.main === module) {
  const useIdx = process.argv.indexOf("--use");
  const use = useIdx >= 0 ? process.argv[useIdx + 1] : null;
  if (use && !CANDIDATES.some((c) => c.name === use)) {
    console.error(`모르는 후보: ${use} (${CANDIDATES.map((c) => c.name).join(", ")})`);
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // 목록에서 뺀 후보가 듣기 페이지에 남지 않게 이 폴더의 예전 결과는 지운다(git 제외 폴더, 이 스크립트만 쓴다).
  for (const f of fs.readdirSync(OUT_DIR)) if (f.endsWith(".wav")) fs.unlinkSync(path.join(OUT_DIR, f));
  for (const c of CANDIDATES) {
    const s = render(c);
    const bytes = wav(s);
    fs.writeFileSync(path.join(OUT_DIR, `${c.name}.wav`), bytes);
    let peak = 0;
    for (const v of s) peak = Math.max(peak, Math.abs(v));
    console.log(`${c.name.padEnd(18)} ${(s.length / SR * 1000).toFixed(0).padStart(4)}ms  peak ${peak.toFixed(2)}  ${c.label}`);
    if (c.name === use) { fs.writeFileSync(HIT_PATH, bytes); console.log(`  → ${path.relative(ROOT, HIT_PATH)}`); }
  }
}
