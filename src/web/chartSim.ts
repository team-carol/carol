// 슬라이드 판정 시뮬레이션("간접 시뮬레이션").
//
// 슬라이드를 처리하려고 센서를 누를 때 그 입력이 같은 때 떠 있는 다른 슬라이드의 판정을 어떻게 건드리는지
// (간접) 보려고, 손가락이 별을 따라간다고 치고 채보 전체의 슬라이드 판정을 프레임 단위로 돌려 본다.
//
// 판정 방식은 MajdataPlay(https://github.com/LingFeng-bbben/MajdataPlay, GPL-3.0)의 소스를 읽고 옮긴 것이다.
//   - 판정 구역표(SLIDE_TABLES·WIFI_TABLE): Scenes/Game/Utils/SlideTables.cs 의 표를 표기만 바꿔 옮김
//   - 구역 판정(On/Off, 건너뛰기, 마지막 구역): Notes/Slide/SlideArea.cs, NoteBehaviours/SlideBase.cs SensorCheck
//   - 판정 시각·등급: SlideBase.cs Judge, SingleSlideBase.cs SlideCheck, NoteLongDrop.cs 의 상수
//   - 이어진 슬라이드: SlideDrop.cs InitializeSlideGroup·UpdateJudgeQueue, Notes/Slide/ConnSlideInfo.cs
//   - 모양 이름·뒤집기·돌리기: NoteLoader.cs detectShapeFromText, IO/Base/Extensions/SensorAreaExtensions.cs
//   - 손가락 입력(DJAuto): SingleSlideBase.cs DJAutoplay, WifiDrop.cs DJAutoplay 의 손가락 반지름
// 이 파일은 MajdataPlay 에서 온 부분이 있어 GPL-3.0 의 영향을 받을 수 있다. 서버에서만 돌리고 결과(JSON)만
// 브라우저로 보낸다 — 이 코드를 브라우저로 내려보내지 말 것.
//
// 캐롤봇이 따로 정한 것:
//   - 센서 영역의 모양: 실기 화면에서 잰 센서 그림(chartRenderer.ts drawSensors 와 같은 수치)
//   - 손가락은 별의 위치를 그대로 따라간다(MajdataPlay 는 조금 뒤에서 쫓아간다)
//   - 한 프레임은 1/60초. 프레임 안에서 손가락이 지나간 자리는 2ms 간격으로 훑어 모두 누른 것으로 친다
//   - `V`(꺾이는 직선)는 파서가 직선 둘로 풀어 놓으므로 이어진 직선 둘로 판정한다(MajdataPlay 의 L 표는 쓰지 못한다)
import * as vm from "vm";
import type { Chart, ChartNote, SlideBody, SlideSegment } from "../simai/types";
import { RENDERER_JS } from "./chartRenderer";

/** 한 프레임(ms). 실기의 판정 단위. */
export const SIM_FRAME_MS = 1000 / 60;
const SUB_MS = 2;
const R = 330, CX = 460, CY = 460;

// ── 판정 구역표 ──────────────────────────────────────────────────────────────
// 1번 버튼에서 시작하는 모양 기준. c = 판정 시각 상수(끝에서 이 비율만큼 앞선 때가 JUST),
// q = 구역 목록: 센서(|는 어느 쪽이든):켜질 때 사라지는 화살표 수:끝날 때 사라지는 화살표 수[:n = 건너뛸 수 없음][:l = 마지막 구역]
const SLIDE_TABLES: Record<string, { c: number; q: string }> = {
  circle2: { c: 0.465, q: "A1:0:3:n A2:5:7:l" },
  circle3: { c: 0.233, q: "A1:0:3 A2:7:11:n A3:13:15:l" },
  circle4: { c: 0.155, q: "A1:0:3 A2:7:11 A3:14:19 A4:21:23:l" },
  circle5: { c: 0.116, q: "A1:0:3 A2:7:11 A3:14:19 A4:23:27 A5:29:31:l" },
  circle6: { c: 0.093, q: "A1:0:3 A2:7:11 A3:14:19 A4:23:27 A5:31:35 A6:37:39:l" },
  circle7: { c: 0.078, q: "A1:0:3 A2:7:11 A3:14:19 A4:23:27 A5:31:35 A6:39:43 A7:45:47:l" },
  circle8: { c: 0.066, q: "A1:0:3 A2:7:11 A3:14:19 A4:23:27 A5:31:35 A6:39:43 A7:46:51 A8:53:55:l" },
  circle1: { c: 0.058, q: "A1:0:3 A2:7:11 A3:14:19 A4:23:27 A5:31:35 A6:39:43 A7:46:51 A8:54:59 A1:61:63:l" },
  line3: { c: 0.182, q: "A1:0:3 A2|B2:6:9:n A3:10:13:l" },
  line4: { c: 0.19, q: "A1:0:4 B2:6:9 B3:11:14 A4:15:18:l" },
  line5: { c: 0.152, q: "A1:0:4 B1:5:7 C:10:12 B5:13:16 A5:17:19:l" },
  line6: { c: 0.19, q: "A1:0:4 B8:6:9 B7:11:14 A6:15:18:l" },
  line7: { c: 0.182, q: "A1:0:3 A8|B8:6:9:n A7:10:13:l" },
  v1: { c: 0.185, q: "A1:0:3 B1:4:7 C:8:13 B1:14:16 A1:17:19:l" },
  v2: { c: 0.15, q: "A1:0:3 B1:4:7 C:8:13 B2:14:16 A2:17:19:l" },
  v3: { c: 0.158, q: "A1:0:3 B1:4:7 C:8:13 B3:14:16 A3:17:19:l" },
  v4: { c: 0.158, q: "A1:0:3 B1:4:7 C:8:13 B4:14:16 A4:17:19:l" },
  v6: { c: 0.158, q: "A1:0:3 B1:4:7 C:8:13 B6:14:16 A6:17:19:l" },
  v7: { c: 0.158, q: "A1:0:3 B1:4:7 C:8:13 B7:14:16 A7:17:19:l" },
  v8: { c: 0.154, q: "A1:0:3 B1:4:7 C:8:13 B8:14:16 A8:17:19:l" },
  ppqq1: { c: 0.065, q: "A1:0:3 B1:5:7 C:10:13 B4:15:17 A3:21:26 A2:29:32 A1:33:35:l" },
  ppqq2: { c: 0.086, q: "A1:0:3 B1:5:7 C:9:13 B4:14:17 A3:20:25 A2:26:28:l" },
  ppqq3: { c: 0.157, q: "A1:0:3 B1:4:7 C:9:13 B4:14:17 A3:19:22:l" },
  ppqq4: { c: 0.065, q: "A1:0:3 B1:5:7 C:9:13 B4:14:17 A3:20:25 A2:28:33 B1:34:37 C:39:43 B4:44:46 A4:47:49:l" },
  ppqq5: { c: 0.065, q: "A1:0:3 B1:5:7 C:9:13 B4:14:17 A3:20:25 A2:28:33 B1:34:37 C:39:43 B5:44:46 A5:47:49:l" },
  ppqq6: { c: 0.067, q: "A1:0:3 B1:5:7 C:9:13 B4:14:17 A3:20:25 A2:28:33 B1:34:37 C|B8:38:40 B7|B6:42:44 A6:46:48:l" },
  ppqq7: { c: 0.079, q: "A1:0:3 B1:5:7 C:9:13 B4:14:17 A3:20:25 A2:28:33 B1:34:37 B8:38:42 A7:43:46:l" },
  ppqq8: { c: 0.0626, q: "A1:0:3 B1:5:7 C:9:13 B4:14:17 A3:20:25 A2:28:33 B1|A1:35:37 A8:38:41:l" },
  L2: { c: 0.1, q: "A1:0:3 B8|A8:6:10:n A7:12:19 B8:21:24 B1:25:28 A2:29:32:l" },
  L3: { c: 0.104, q: "A1:0:3 B8|A8:6:10:n A7:12:18 B7:20:22 C:25:27 B3:28:31 A3:32:34:l" },
  L4: { c: 0.098, q: "A1:0:3 B8|A8:6:10:n A7:12:19 B6:21:24 B5:25:28 A4:29:32:l" },
  L5: { c: 0.105, q: "A1:0:3 B8|A8:6:10:n A7:12:18 B6|A6:21:24:n A5:27:28:l" },
  s: { c: 0.13, q: "A1:0:4 B8:7:9 B7:10:12 C:14:17 B3:19:21 B4:22:25 A5:27:30:l" },
  pq1: { c: 0.095, q: "A1:0:4 B8:5:8 B7:9:11 B6:12:14 B5:15:17 B4:19:21 B3:22:24 B2:25:29 A1:30:33:l" },
  pq2: { c: 0.112, q: "A1:0:4 B8:5:8 B7:9:11 B6:12:14 B5:16:18 B4:19:21 B3:22:26 A2:27:30:l" },
  pq3: { c: 0.125, q: "A1:0:4 B8:5:8 B7:9:11 B6:12:14 B5:16:18 B4:20:23 A3:25:27:l" },
  pq4: { c: 0.139, q: "A1:0:4 B8:5:8 B7:9:11 B6:12:14 B5:16:20 A4:22:24:l" },
  pq5: { c: 0.16, q: "A1:0:4 B8:5:8 B7:9:12 B6:14:17 A5:19:21:l" },
  pq6: { c: 0.08, q: "A1:0:4 B8:5:8 B7:9:11 B6:13:15 B5:16:18 B4:19:21 B3:22:24 B2:25:27 B1:28:30 B8:31:33 B7:35:38 A6:40:42:l" },
  pq7: { c: 0.084, q: "A1:0:4 B8:7:9 B7:10:12 B6:13:15 B5:16:18 B4:20:22 B3:23:25 B2:26:28 B1:30:32 B8:33:36 A7:37:40:l" },
  pq8: { c: 0.0895, q: "A1:0:4 B8:5:8 B7:9:11 B6:12:14 B5:15:17 B4:19:21 B3:22:24 B2:25:27 B1:28:32 A8:33:36:l" },
};
/** 扇形(w). 왼쪽·가운데·오른쪽 세 줄을 따로 판정하고 셋이 모두 끝나야 끝난다. */
const WIFI_TABLE = {
  c: 0.16287,
  queues: ["A1:0:0 B8:2:2 B7:4:4 A6|D6:7:7:l", "A1:0:0 B1:2:2 C:4:4 A5|B5:7:7:l", "A1:0:0 B2:2:2 B3:4:4 A4|D5:7:7:l"],
};

// 판정 시각 창(프레임 수 × 1/60초). NoteLongDrop.cs
const F = SIM_FRAME_MS;
const PERFECT_BASE_MS = 14 * F, PERFECT_EXT_MAX_MS = 22 * F;
const GREAT_MS = 29 * F, GOOD_AREA_MS = 36 * F;
/** 슬라이드 머리의 판정 시각보다 이만큼 앞서부터 센서를 본다. */
const CHECK_LEAD_MS = 50;

// ── 센서 ─────────────────────────────────────────────────────────────────────
/** 센서 이름. 순서가 결과(JSON)의 센서 번호다: A1~A8, B1~B8, C, D1~D8, E1~E8. */
export const SENSORS: string[] = (() => {
  const out: string[] = [];
  for (const g of ["A", "B"]) for (let i = 1; i <= 8; i++) out.push(g + i);
  out.push("C");
  for (const g of ["D", "E"]) for (let i = 1; i <= 8; i++) out.push(g + i);
  return out;
})();
const SENSOR_INDEX = new Map(SENSORS.map((s, i) => [s, i] as const));
const idx = (name: string): number => SENSOR_INDEX.get(name) ?? -1;
const wrap8 = (i: number): number => ((i - 1) % 8 + 8) % 8 + 1;

/** 센서를 버튼 n 칸만큼 시계 방향으로 돌린다. */
function rotateSensor(s: string, n: number): string {
  return s === "C" ? s : s[0] + String(wrap8(Number(s.slice(1)) + n));
}
/** 1번 버튼을 지나는 축으로 뒤집는다. A·B 는 i → 2-i, 버튼 사이에 놓인 D·E 는 i → 3-i. */
function mirrorSensor(s: string): string {
  if (s === "C") return s;
  const i = Number(s.slice(1)), g = s[0]!;
  return g + String(wrap8(g === "A" || g === "B" ? 2 - i : 3 - i));
}

// 센서 영역. 실기 화면의 센서 그림에서 잰 수치(판정 링 반지름 = 1, 중심 기준, y 는 아래). chartRenderer.ts drawSensors 와 같다.
const B1_SHAPE: number[][] = [[0.3254, -0.5033], [0.1253, -0.5862], [0.0104, -0.4713], [0.0104, -0.3950], [0.1171, -0.2892], [0.2692, -0.2892], [0.3254, -0.3454]];
const E_R = 0.6456, E_A = 0.15, A_RAD = 0.333, A_HALF = 13.7 * Math.PI / 180;
// 가운데 C 는 위아래·좌우 변이 반듯한 팔각형. 변까지의 거리는 B 의 안쪽 변(0.2892)까지로 잡아 틈이 없게 한다
const C_APOTHEM = 0.2892;
const A_IN = Math.cos(A_HALF) - Math.sqrt(A_RAD * A_RAD - Math.sin(A_HALF) ** 2);
const laneAngle = (i: number): number => (-90 + 22.5 + (i - 1) * 45) * Math.PI / 180;
const POLYS: { sensor: number; pts: number[][] }[] = (() => {
  const out: { sensor: number; pts: number[][] }[] = [];
  for (let q = 0; q < 4; q++) {
    const c = Math.cos(q * Math.PI / 2), s = Math.sin(q * Math.PI / 2);
    // 1번 모양을 90도씩 돌리면 1·3·5·7번, 대각선으로 뒤집어 돌리면 2·4·6·8번
    out.push({ sensor: idx("B" + (1 + 2 * q)), pts: B1_SHAPE.map(([x, y]) => [x! * c - y! * s, x! * s + y! * c]) });
    out.push({ sensor: idx("B" + (2 + 2 * q)), pts: B1_SHAPE.map(([x, y]) => [x! * s - y! * c, -x! * c - y! * s]) });
  }
  for (let i = 1; i <= 8; i++) {
    const da = laneAngle(i) - Math.PI / 8, pts: number[][] = [];
    for (let k = 0; k < 4; k++) pts.push([Math.cos(da) * E_R + Math.cos(da + k * Math.PI / 2) * E_A, Math.sin(da) * E_R + Math.sin(da + k * Math.PI / 2) * E_A]);
    out.push({ sensor: idx("E" + i), pts });
  }
  return out;
})();
function inPoly(pts: number[][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i]![0]!, yi = pts[i]![1]!, xj = pts[j]![0]!, yj = pts[j]![1]!;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const angDiff = (a: number, b: number): number => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d <= -Math.PI) d += 2 * Math.PI; return d; };
/** 한 점(판정 링 반지름 = 1)이 속한 센서 번호. 도형 사이의 좁은 틈은 어느 센서도 아니다(-1). */
export function sensorAt(x: number, y: number): number {
  for (const p of POLYS) if (inPoly(p.pts, x, y)) return p.sensor;
  if (Math.abs(x) <= C_APOTHEM && Math.abs(y) <= C_APOTHEM && (Math.abs(x) + Math.abs(y)) / Math.SQRT2 <= C_APOTHEM) return idx("C");
  const r = Math.hypot(x, y);
  if (r < A_IN - 0.02 || r > 1.15) return -1;
  const a = Math.atan2(y, x);
  for (let i = 1; i <= 8; i++) {
    const la = laneAngle(i);
    // A: 버튼 둘레 원과 ±13.7도 부채꼴이 겹친 곳
    if (Math.abs(angDiff(a, la)) <= A_HALF) return Math.hypot(x - Math.cos(la), y - Math.sin(la)) <= A_RAD ? idx("A" + i) : -1;
    // D: A 와 A 사이(i 번은 i-1 번 버튼과 i 번 버튼 사이)
    if (Math.abs(angDiff(a, la - Math.PI / 8)) < Math.PI / 8 - A_HALF) return r >= A_IN ? idx("D" + i) : -1;
  }
  return -1;
}
const RING_12 = Array.from({ length: 12 }, (_, k) => [Math.cos(k * Math.PI / 6), Math.sin(k * Math.PI / 6)]);
/** 손가락(중심 px·반지름은 판정 링 반지름의 배수)이 닿는 센서를 모두 켠다. */
function pressUnder(px: number, py: number, rad: number, src: number, state: Uint8Array, srcs: number[][]): void {
  const x = (px - CX) / R, y = (py - CY) / R;
  const hit = (s: number): void => {
    if (s < 0) return;
    state[s] = 1;
    if (!srcs[s]!.includes(src)) srcs[s]!.push(src);
  };
  hit(sensorAt(x, y));
  for (const [cx, cy] of RING_12) { hit(sensorAt(x + cx! * rad, y + cy! * rad)); hit(sensorAt(x + cx! * rad * 0.5, y + cy! * rad * 0.5)); }
}

// ── 궤적(그리기 코어의 기하를 그대로 쓴다) ──────────────────────────────────
interface Pt { x: number; y: number }
interface PathCache { pts: Pt[]; segEnd: number[]; len: number[]; groups: SlideBody["groups"] | null }
interface Geo {
  pathOf(b: { segments: SlideSegment[] }): { pts: Pt[]; segEnd: number[] };
  pathLen(p: Pt[]): number[];
  atLen(p: Pt[], L: number[], d: number): Pt;
  slideProgressLen(pc: PathCache, b: SlideBody, elapsed: number): number;
  btnRaw(i: number): Pt;
}
let geo: Geo | null = null;
function geometry(): Geo {
  if (geo) return geo;
  const a = RENDERER_JS.indexOf("var CX = 460"), b = RENDERER_JS.indexOf("// ── 색");
  if (a < 0 || b < a) throw new Error("chartRenderer geometry block not found");
  const ctx = vm.createContext({ Math });
  vm.runInContext("var ARROW_GAP = Math.PI * 330 / 32;\n" + RENDERER_JS.slice(a, b), ctx);
  geo = ctx as unknown as Geo;
  return geo;
}

// ── 판정 구역 ────────────────────────────────────────────────────────────────
interface Area {
  sensors: number[];
  /** 켜졌을 때 / 끝났을 때 사라지는 화살표 수(표의 단위) */
  on: number; fin: number;
  skip: boolean; last: boolean;
  wasOn: boolean[]; wasOff: boolean[];
}
function parseQueue(q: string, map: (s: string) => string): Area[] {
  return q.split(" ").map((a) => {
    const p = a.split(":"), flags = p.slice(3), sensors = p[0]!.split("|").map((s) => idx(map(s)));
    return { sensors, on: Number(p[1]), fin: Number(p[2]), skip: !flags.includes("n"), last: flags.includes("l"), wasOn: sensors.map(() => false), wasOff: sensors.map(() => false) };
  });
}
const areaOn = (a: Area): boolean => a.wasOn.some(Boolean);
/** 마지막 구역은 닿기만 하면 끝나고, 나머지는 닿았다가 떨어져야 끝난다. 센서가 여럿이면 어느 하나만 채워도 된다. */
const areaFinished = (a: Area): boolean => a.sensors.some((_, i) => a.last ? a.wasOn[i]! : a.wasOn[i]! && a.wasOff[i]!);

/** simai 한 구간의 모양 이름과 뒤집기 여부. 표에 없는 모양이면 null. */
function shapeOf(seg: SlideSegment): { name: string; mirror: boolean } | null {
  const rel = wrap8(seg.to - seg.from + 1);          // 시작을 1번으로 봤을 때 끝 버튼
  const mk = (k: number): number => wrap8(2 - k);    // 뒤집었을 때의 끝 버튼
  const upper = [7, 8, 1, 2].includes(seg.from);
  const plain = (name: string): { name: string; mirror: boolean } => ({ name, mirror: false });
  const flip = (name: string): { name: string; mirror: boolean } => ({ name, mirror: true });
  switch (seg.type) {
    case "-": return rel >= 3 && rel <= 7 ? plain("line" + rel) : null;
    case ">": return upper ? plain("circle" + rel) : flip("circle" + mk(rel));
    case "<": return !upper ? plain("circle" + rel) : flip("circle" + mk(rel));
    case "^": return rel === 1 || rel === 5 ? null : rel < 5 ? plain("circle" + rel) : flip("circle" + mk(rel));
    case "v": return rel === 5 ? null : plain("v" + rel);
    case "pp": return plain("ppqq" + rel);
    case "qq": return flip("ppqq" + mk(rel));
    case "p": return plain("pq" + rel);
    case "q": return flip("pq" + mk(rel));
    case "s": return rel === 5 ? plain("s") : null;
    case "z": return rel === 5 ? flip("s") : null;
    default: return null;
  }
}
/** 표에 없는 모양: 궤적이 지나는 센서를 차례로 구역으로 삼는다. */
function geometricQueue(pts: Pt[], len: number[], l0: number, l1: number): Area[] {
  const g = geometry(), out: Area[] = [];
  const steps = Math.max(8, Math.ceil((l1 - l0) / 4));
  for (let i = 0; i <= steps; i++) {
    const p = g.atLen(pts, len, l0 + (l1 - l0) * i / steps);
    const s = sensorAt((p.x - CX) / R, (p.y - CY) / R);
    if (s < 0) continue;
    const prev = out[out.length - 1];
    const prog = Math.round(100 * i / steps);
    if (prev && prev.sensors[0] === s) { prev.fin = prog; continue; }
    out.push({ sensors: [s], on: prog, fin: prog, skip: true, last: false, wasOn: [false], wasOff: [false] });
  }
  if (out.length) { const last = out[out.length - 1]!; last.last = true; last.fin = 100; }
  return out;
}

// ── 시뮬레이션 ───────────────────────────────────────────────────────────────
/** 이어진 슬라이드의 한 조각(구간 하나). 이어지지 않은 슬라이드는 조각이 하나다. */
interface Part {
  /** 남은 구역(앞에서부터 줄어든다). 扇形은 세 줄 */
  queues: Area[][];
  maxProg: number;
  len0: number; len1: number;
  startMs: number; endMs: number;
  c: number;
  checkable: boolean;
}
interface Unit {
  n: number; k: number; src: number;
  body: SlideBody;
  pc: PathCache;
  headMs: number; startMs: number; endMs: number;
  wifi: boolean; fans: Pt[][];
  parts: Part[];
  hides: number[][]; hideMax: number;
  judgedMs: number; grade: SimGrade; fast: boolean; diffMs: number;
  foreign: number[][];
}
export type SimGrade = "" | "perfect" | "great" | "good" | "miss";
export interface SimSlide {
  /** 노트 번호(chart.notes), 그 노트의 몇 번째 궤적인지 */
  n: number; k: number;
  /** 궤적이 사라지는 기록 [시각 ms, 사라진 데까지의 호 길이(扇形은 막대 수)] */
  hides: number[][];
  judgedMs: number;
  grade: SimGrade;
  /** 판정이 빨랐는지(늦었으면 false). diffMs 는 JUST 와의 차이(음수 = 빠름) */
  fast: boolean; diffMs: number;
  /** 남이 누른 센서로 이 슬라이드의 구역이 켜진 기록 [시각 ms, 센서 번호, 누른 쪽 노트 번호] */
  foreign: number[][];
}
export interface SimResult {
  frameMs: number;
  /** 센서가 눌린 구간 [센서 번호, 시작 ms, 끝 ms, 누른 노트 번호] — 시작 순 */
  presses: number[][];
  slides: SimSlide[];
}
export interface SimOptions {
  /** 탭·홀드·슬라이드 머리도 버튼이 아니라 화면(A 센서)으로 친다고 볼지. 기본은 버튼. */
  tapsOnScreen?: boolean;
}

const SRC_SHIFT = 16;   // 누른 쪽 = 노트 번호 × 16 + 궤적 번호(노트 자체는 15)
const srcNote = (src: number): number => Math.floor(src / SRC_SHIFT);

function buildUnit(note: ChartNote, n: number, k: number): Unit | null {
  const body = note.slides![k]!;
  if (!(body.durationMs > 0) || !body.segments.length) return null;
  const g = geometry(), built = g.pathOf(body);
  const pc: PathCache = { pts: built.pts, segEnd: built.segEnd, len: g.pathLen(built.pts), groups: body.groups ?? null };
  const total = pc.len[pc.len.length - 1] ?? 0;
  const startMs = note.timeMs + body.delayMs, endMs = startMs + body.durationMs;
  const u: Unit = {
    n, k, src: n * SRC_SHIFT + k, body, pc, headMs: note.timeMs, startMs, endMs, wifi: false, fans: [], parts: [],
    hides: [], hideMax: 0, judgedMs: -1, grade: "", fast: false, diffMs: 0, foreign: [],
  };
  const first = body.segments[0]!;
  if (body.segments.length === 1 && first.type === "w") {
    u.wifi = true;
    const a = g.btnRaw(first.from);
    // 손가락 셋: 왼쪽(끝 -1)·가운데·오른쪽(끝 +1)
    u.fans = [[a, g.btnRaw(wrap8(first.to - 1))], [a, g.btnRaw(first.to)], [a, g.btnRaw(wrap8(first.to + 1))]];
    const rot = (s: string): string => rotateSensor(s, first.from - 1);
    u.parts.push({ queues: WIFI_TABLE.queues.map((q) => parseQueue(q, rot)), maxProg: 11, len0: 0, len1: total, startMs, endMs, c: WIFI_TABLE.c, checkable: false });
    return u;
  }
  // 구간이 끝나는 호 길이에 별이 닿는 시각(구간별 길이 지정이 있으면 그 묶음 안에서 고르게)
  const timeAtLen = (L: number): number => {
    if (!pc.groups) return body.durationMs * (total > 0 ? L / total : 1);
    let acc = 0, seg = 0;
    for (let gi = 0; gi < pc.groups.length; gi++) {
      const d = pc.groups[gi]!.durationMs || 1;
      const last = Math.min(seg + pc.groups[gi]!.count - 1, pc.segEnd.length - 1);
      const L0 = pc.len[seg === 0 ? 0 : pc.segEnd[seg - 1]!]!, L1 = pc.len[pc.segEnd[last]!]!;
      if (L <= L1 || gi === pc.groups.length - 1) return acc + d * Math.max(0, Math.min(1, (L - L0) / ((L1 - L0) || 1)));
      acc += d; seg = last + 1;
    }
    return body.durationMs;
  };
  for (let i = 0; i < body.segments.length; i++) {
    const seg = body.segments[i]!;
    const len0 = i === 0 ? 0 : pc.len[pc.segEnd[i - 1]!]!, len1 = pc.len[pc.segEnd[i]!]!;
    const sh = shapeOf(seg), table = sh ? SLIDE_TABLES[sh.name] : undefined;
    let queue: Area[], c = 0.15;
    if (sh && table) {
      queue = parseQueue(table.q, (s) => rotateSensor(sh.mirror ? mirrorSensor(s) : s, seg.from - 1));
      c = table.c;
    } else queue = geometricQueue(pc.pts, pc.len, len0, len1);
    if (!queue.length) continue;
    u.parts.push({ queues: [queue], maxProg: Math.max(1, ...queue.map((a) => a.fin)), len0, len1, startMs: startMs + timeAtLen(len0), endMs: startMs + timeAtLen(len1), c, checkable: false });
  }
  if (!u.parts.length) return null;
  // 이어진 슬라이드: 마지막 조각만 "닿으면 끝", 건너뛰기 규칙은 전체 구역 수에 따라 다시 매긴다(SlideDrop.cs)
  if (u.parts.length > 1) {
    const lastIdx = u.parts.length - 1;
    let totalAreas = 0;
    u.parts.forEach((p, i) => { totalAreas += i === lastIdx ? p.queues[0]!.length : p.queues[0]!.length - 1; });
    u.parts.forEach((p, i) => {
      const q = p.queues[0]!;
      q[q.length - 1]!.last = i === lastIdx;
      if (totalAreas < 4) {
        if (i === 0) { q[0]!.skip = true; if (q[1]) q[1].skip = false; }
        else if (i === lastIdx) { q[0]!.skip = false; if (q[1]) q[1].skip = true; }
      } else for (const a of q) a.skip = true;
    });
  }
  return u;
}

const remaining = (p: Part): number => Math.max(...p.queues.map((q) => q.length));

/**
 * 채보의 슬라이드 판정을 돌린다. 손가락은 슬라이드마다 별을 그대로 따라가고(扇形은 셋),
 * 터치·터치 홀드는 제 센서를 누른다. 판정은 1/60초 단위로 본다.
 */
export function simulateSlides(chart: Chart, opts: SimOptions = {}): SimResult {
  const g = geometry();
  const units: Unit[] = [];
  chart.notes.forEach((note, n) => {
    if (note.type !== "slide" || !note.slides) return;
    for (let k = 0; k < note.slides.length; k++) { const u = buildUnit(note, n, k); if (u) units.push(u); }
  });
  const presses: number[][] = [];
  if (!units.length) return { frameMs: F, presses, slides: [] };

  const state = new Uint8Array(SENSORS.length);
  const srcs: number[][] = SENSORS.map(() => []);
  /** 센서×누른 쪽별로 지금 눌려 있는 구간의 시작 시각 */
  const open = new Map<number, number>();
  const tStart = Math.floor((Math.min(...units.map((u) => u.headMs)) - 200) / F) * F;
  const tEnd = Math.max(...units.map((u) => u.endMs)) + GOOD_AREA_MS + 4 * F;

  // 손가락이 아닌 입력(터치·터치 홀드, 선택에 따라 탭·홀드·슬라이드 머리)
  const taps: { s: number; on: number; off: number; src: number }[] = [];
  chart.notes.forEach((note, n) => {
    const src = n * SRC_SHIFT + 15;
    if (note.type === "touch" || note.type === "touchHold") {
      const s = idx(note.area === "C" ? "C" : note.area + note.pos);
      if (s >= 0) taps.push({ s, on: note.timeMs, off: note.timeMs + (note.type === "touchHold" ? note.durationMs ?? 0 : 0), src });
    } else if (opts.tapsOnScreen) {
      taps.push({ s: idx("A" + note.pos), on: note.timeMs, off: note.timeMs + (note.type === "hold" ? note.durationMs ?? 0 : 0), src });
    }
  });
  taps.sort((a, b) => a.on - b.on);
  let tapFrom = 0;

  const hide = (u: Unit, t: number, v: number): void => {
    if (v > u.hideMax) { u.hideMax = v; u.hides.push([Math.round(t), Math.round(v * 10) / 10]); }
  };
  const hideAll = (u: Unit, t: number): void => hide(u, t, u.wifi ? 11 : u.pc.len[u.pc.len.length - 1]! + 1);
  const fingerAt = (u: Unit, t: number, prevT: number): void => {
    const from = Math.max(prevT, u.startMs);
    for (let s = from; ; s = Math.min(t, s + SUB_MS)) {
      const el = s - u.startMs;
      if (u.wifi) {
        const f = Math.max(0, Math.min(1, el / u.body.durationMs));
        for (let j = 0; j < 3; j++) {
          const [a, b] = u.fans[j]!;
          // 扇形의 손가락 반지름: 가운데 0.8, 양옆 0.15 (판정 링 반지름 4.8 기준)
          pressUnder(a!.x + (b!.x - a!.x) * f, a!.y + (b!.y - a!.y) * f, (j === 1 ? 0.8 : 0.15) / 4.8, u.src, state, srcs);
        }
      } else {
        const p = g.atLen(u.pc.pts, u.pc.len, g.slideProgressLen(u.pc, u.body, el));
        pressUnder(p.x, p.y, 0.3 / 4.8, u.src, state, srcs);
      }
      if (s >= t) break;
    }
  };
  /** 구역에 이번 프레임의 센서 상태를 먹인다. 새로 켜졌는데 누른 쪽에 제 손가락이 없으면 간접으로 적는다. */
  const feed = (u: Unit, a: Area, t: number): void => {
    for (let i = 0; i < a.sensors.length; i++) {
      const s = a.sensors[i]!;
      if (state[s]) {
        if (!a.wasOn[i]) {
          a.wasOn[i] = true;
          // 제 손가락이나 제 머리(별 탭)를 친 손이 누른 것은 간접이 아니다
          if (!srcs[s]!.includes(u.src) && !srcs[s]!.includes(u.n * SRC_SHIFT + 15)) u.foreign.push([Math.round(t), s, srcNote(srcs[s]![0]!)]);
        }
      } else if (a.wasOn[i]) a.wasOff[i] = true;
    }
  };
  /** SlideBase.SensorCheck. 줄마다 맨 앞 구역과 그다음 구역을 본다. 돌려주는 값은 첫 줄에서 마지막으로 건드린 구역. */
  const sensorCheck = (u: Unit, p: Part, t: number): { any: boolean; last: Area | null } => {
    let any = false, last0: Area | null = null;
    for (let x = 0; x < p.queues.length; x++) {
      let q = p.queues[x]!;
      let last: Area | null = null;
      while (q.length) {
        const first = q[0]!, second = q.length >= 2 ? q[1]! : null;
        feed(u, first, t);
        if (second && (first.skip || areaOn(first))) {
          feed(u, second, t);
          if (areaFinished(second)) { q = q.slice(2); last = second; any = true; continue; }
          if (areaOn(second)) { q = q.slice(1); last = second; any = true; continue; }
        }
        if (areaFinished(first)) { q = q.slice(1); last = first; any = true; }
        else if (areaOn(first)) { last = first; any = true; }
        break;
      }
      p.queues[x] = q;
      if (x === 0) last0 = last;
    }
    return { any, last: last0 };
  };
  const judge = (u: Unit, end: Part, t: number): void => {
    const length = end.endMs - end.startMs;
    const diff = t - (end.startMs + length * (1 - end.c));
    const ad = Math.abs(diff);
    // 슬라이드가 길수록(끝에 머무는 시간이 길수록) PERFECT 창이 넓어진다
    const perfect = PERFECT_BASE_MS + Math.min(length * end.c / 4, PERFECT_EXT_MAX_MS);
    u.grade = ad <= perfect ? "perfect" : ad <= GREAT_MS ? "great" : "good";
    u.fast = diff < 0; u.diffMs = Math.round(diff); u.judgedMs = Math.round(t);
    hideAll(u, t);
  };

  let prevT = tStart - F;
  for (let t = tStart; t <= tEnd; prevT = t, t += F) {
    // 1) 이번 프레임에 눌린 센서
    state.fill(0);
    for (const s of srcs) s.length = 0;
    for (const u of units) {
      if (u.judgedMs >= 0 || t < u.startMs) continue;
      // 손가락은 별이 출발할 때 닿아서 판정이 끝날 때까지 따라간다(끝에 닿은 뒤에는 그 자리에 머문다)
      if (remaining(u.parts[u.parts.length - 1]!) > 0) fingerAt(u, t, prevT);
    }
    while (tapFrom < taps.length && taps[tapFrom]!.off < prevT - F) tapFrom++;
    for (let i = tapFrom; i < taps.length && taps[i]!.on <= t; i++) {
      const tp = taps[i]!;
      // 누르는 순간이 이 프레임 안이거나, 누르고 있는 중이면 켜진다
      if (tp.on <= t && (tp.off > prevT || tp.on > prevT)) { state[tp.s] = 1; if (!srcs[tp.s]!.includes(tp.src)) srcs[tp.s]!.push(tp.src); }
    }
    // 눌린 구간 기록
    for (let s = 0; s < SENSORS.length; s++) for (const src of srcs[s]!) { const key = s * 0x100000 + src; if (!open.has(key)) open.set(key, t); }
    for (const [key, on] of open) {
      const s = Math.floor(key / 0x100000), src = key % 0x100000;
      if (!srcs[s]!.includes(src)) { presses.push([s, Math.round(on), Math.round(t), srcNote(src)]); open.delete(key); }
    }

    // 2) 슬라이드마다 구역 판정
    for (const u of units) {
      if (u.judgedMs >= 0 || t < u.headMs - CHECK_LEAD_MS - F) continue;
      const lastIdx = u.parts.length - 1;
      for (let i = 0; i <= lastIdx; i++) {
        const p = u.parts[i]!;
        if (!p.checkable) {
          // 맨 앞 조각은 머리의 판정 시각 50ms 전부터, 뒤 조각은 앞 조각이 끝났거나 한 구역만 남았을 때부터
          if (i === 0) p.checkable = t - u.headMs >= -CHECK_LEAD_MS;
          else { const rem = remaining(u.parts[i - 1]!); p.checkable = rem <= 1; }
        }
        if (!p.checkable || remaining(p) === 0) continue;
        const r = sensorCheck(u, p, t);
        if (!r.any) continue;
        if (u.wifi) {
          // WifiDrop.GetIndex: 가운데가 끝나고 양옆이 한 구역 이하면 9, 아니면 가장 많이 남은 줄의 맨 앞 구역
          const [l, c, rr] = p.queues;
          let v = 11;
          if (remaining(p) > 0) {
            if (!c!.length && l!.length <= 1 && rr!.length <= 1) v = 9;
            else { let max = 0; for (const q of p.queues) if (q.length > max) { max = q.length; v = q[0]!.fin; } }
          }
          hide(u, t, v);
        } else if (r.last) {
          const prog = areaFinished(r.last) ? r.last.fin : r.last.on;
          hide(u, t, p.len0 + Math.min(1, prog / p.maxProg) * (p.len1 - p.len0));
        }
        // 뒤 조각이 건드려지면 앞 조각은 통째로 끝난 것으로 친다(ForceFinish)
        if (i > 0 && remaining(u.parts[i - 1]!) > 0) { u.parts[i - 1]!.queues = [[]]; hide(u, t, p.len0); }
      }
      const end = u.parts[lastIdx]!;
      if (remaining(end) === 0) judge(u, end, t);
      else if (t - (end.endMs + GOOD_AREA_MS) > 0) {
        // 끝까지 못 채움: 한 구역만 남았으면 LATE GOOD, 아니면 MISS
        u.grade = remaining(end) === 1 ? "good" : "miss";
        u.fast = false; u.diffMs = Math.round(t - (end.startMs + (end.endMs - end.startMs) * (1 - end.c))); u.judgedMs = Math.round(t);
        hideAll(u, t);
      }
    }
  }
  for (const [key, on] of open) presses.push([Math.floor(key / 0x100000), Math.round(on), Math.round(tEnd), srcNote(key % 0x100000)]);
  presses.sort((a, b) => a[1]! - b[1]!);
  return {
    frameMs: F,
    presses,
    slides: units.map((u) => ({ n: u.n, k: u.k, hides: u.hides, judgedMs: u.judgedMs, grade: u.grade, fast: u.fast, diffMs: u.diffMs, foreign: u.foreign })),
  };
}

// 긴 채보는 한 번 돌리는 데 수백 ms 가 걸린다. 같은 채보를 다시 열 때는 기억해 둔 결과를 쓴다(최근 64개).
const simCache = new Map<string, SimResult>();
/** 채보 내용이 같으면 같은 결과를 돌려준다. key 는 채보를 가리는 이름(id 등)이고, 내용이 바뀌면 다시 돌린다. */
export function simulateSlidesCached(key: string, chart: Chart): SimResult {
  let h = chart.notes.length;
  for (let i = 0; i < chart.notes.length; i++) h = (h * 31 + Math.round(chart.notes[i]!.timeMs) + chart.notes[i]!.pos * 7) % 2147483647;
  const full = key + ":" + h + ":" + Math.round(chart.durationMs);
  const hit = simCache.get(full);
  if (hit) { simCache.delete(full); simCache.set(full, hit); return hit; }
  const sim = simulateSlides(chart);
  simCache.set(full, sim);
  if (simCache.size > 64) simCache.delete(simCache.keys().next().value as string);
  return sim;
}

/** 플레이어(웹·GIF·영상)에 싣는 결과: 눌린 센서와, 슬라이드마다 궤적이 사라지는 기록·판정이 끝난 시각만. */
export interface PlayerSim {
  presses: number[][];
  slides: { n: number; k: number; hides: number[][]; judgedMs: number }[];
}
/** 채보에 슬라이드가 없거나 계산에 실패하면 null(그러면 플레이어는 예전처럼 별을 따라 궤적을 지운다). */
export function playerSim(key: string, chart: Chart): PlayerSim | null {
  try {
    const sim = simulateSlidesCached(key, chart);
    if (!sim.slides.length) return null;
    return { presses: sim.presses, slides: sim.slides.map((s) => ({ n: s.n, k: s.k, hides: s.hides, judgedMs: s.judgedMs })) };
  } catch (e) {
    console.warn("[chart] 간접 계산 실패:", (e as Error).message);
    return null;
  }
}

/** 판정 표시용 글자("FAST GOOD"). PERFECT 는 빠르고 늦음을 붙이지 않는다. */
export function gradeLabel(s: { grade: SimGrade; fast: boolean }): string {
  if (s.grade === "perfect") return "PERFECT";
  if (s.grade === "miss" || s.grade === "") return "MISS";
  return (s.fast ? "FAST " : "LATE ") + s.grade.toUpperCase();
}
