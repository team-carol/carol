// 채보 플레이어의 그리기 코어.
//
// 브라우저에서는 이 문자열을 <script> 안에 그대로 넣고, 서버에서는 같은 문자열을
// vm 에 올려 캔버스 컨텍스트만 갈아끼워 프레임을 뽑는다(미리보기 GIF 생성).
// 코드를 두 벌 두지 않으려고 원문 그대로 보관한다 — 여기서 ` 와 ${ 는 쓰지 말 것.
//
// 실행 시 필요한 것:
//   전역 DATA  : { id, title, artist, designer, level, difficulty, chart }
//   document.getElementById(...)  : 'cv' 는 getContext('2d') 를 주는 캔버스
//   requestAnimationFrame / performance / window
// 노출되는 것(같은 스코프의 전역): t, draw(), NOTES, END, speedIdx, mirror, guide, sound ...

export const RENDERER_JS = `var CHART = DATA.chart;
var NOTES = CHART.notes;
// 궤적 캐시 키에 쓸 고유 번호. 같은 timeMs 를 가진 슬라이드가 둘 이상일 때
// (EACH 슬라이드) 키가 겹쳐서 한쪽이 다른 쪽 경로로 그려지는 버그가 있었다.
for (var _n = 0; _n < NOTES.length; _n++) NOTES[_n].__idx = _n;

var cv = document.getElementById('cv'), ctx = cv.getContext('2d');
var CX = 460, CY = 460, R = 330;

// ── 기하 ───────────────────────────────────────────────────────────────────
// 사양서: "時計の1時の方向にあるボタンを1番として、時計回りに1～8番".
// 미러는 화면을 좌우로 뒤집는 것이므로, 도형은 항상 원래 좌표로 만들고 마지막에
// 점을 세로축 기준으로 뒤집는다. 번호를 9-i 로 바꾸는 방식은 버튼에서는 맞지만
// D/E 센서(버튼 사이 22.5도)에서 한 칸 어긋난다.
var mirror = false;
function ang(i){ return (-90 + 22.5 + (i - 1) * 45) * Math.PI / 180; }
function mir(p){ return mirror ? { x: 2 * CX - p.x, y: p.y } : p; }
function polRaw(a, r){ return { x: CX + Math.cos(a) * r, y: CY + Math.sin(a) * r }; }
function btnRaw(i){ return polRaw(ang(i), R); }
function btn(i){ return mir(btnRaw(i)); }
/** 중심에서 pos 번 버튼 방향으로 반지름 r 인 점 (노트가 날아오는 궤도 위). */
function rayPt(pos, r){ return mir(polRaw(ang(pos), r)); }

// 터치 센서. 사양서: A=버튼에 인접, B=A와 중앙 사이, C=중앙, D=A끼리의 사이,
// E=D보다 안쪽으로 B에 인접. A/B 는 버튼과 같은 각도, D/E 는 22.5도 어긋난 선 위.
function touchPt(area, n){
  if (area === 'A') return mir(polRaw(ang(n), R * (4.1 / MJ_R)));
  if (area === 'B') return mir(polRaw(ang(n), R * (2.3 / MJ_R)));
  if (area === 'D') return mir(polRaw(ang(n) - Math.PI / 8, R * (4.1 / MJ_R)));
  if (area === 'E') return mir(polRaw(ang(n) - Math.PI / 8, R * (3.0 / MJ_R)));
  return mir({ x: CX, y: CY });   // C: 구획은 둘이지만 언제나 한가운데 하나로 나온다
}

// ── 슬라이드 궤적 ──────────────────────────────────────────────────────────
// 형상 정의는 전부 사양서 "SLIDE (基本・形状)" 절을 따른다.
function clamp01(v){ return v < 0 ? 0 : v > 1 ? 1 : v; }
function lineP(a, b, n){
  var o = [];
  for (var i = 0; i <= n; i++){ var t = i / n; o.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
  return o;
}
function arcP(cx, cy, r, a0, sweep, n){
  var o = [];
  for (var i = 0; i <= n; i++){ var a = a0 + sweep * (i / n); o.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }); }
  return o;
}
function join(out, pts){
  for (var i = out.length ? 1 : 0; i < pts.length; i++) out.push(pts[i]);
  return out;
}

// 「-」直線形
function straightP(from, to){ return [btnRaw(from), btnRaw(to)]; }

// 「>」「<」「^」外周形 — 画面の外側をなぞる
function ringArc(from, to, cw){
  var a0 = ang(from), d = ang(to) - a0;
  if (from === to){
    // 시작과 도착이 같으면 한 바퀴 ('7<7' 등). 각도차가 0 이라 그냥 두면 사라진다.
    d = cw ? Math.PI * 2 : -Math.PI * 2;
  } else {
    while (d <= 0) d += Math.PI * 2;
    if (!cw) d -= Math.PI * 2;
  }
  return arcP(CX, CY, R, a0, d, 36);
}
// 「^」は距離が全体の半分未満のときだけ使え、向きを考えずに短い方を回る
function shortCw(from, to){ var d = (to - from + 8) % 8; return d !== 0 && d <= 4; }
// 「>」=始点から右へ、「<」=始点から左へ。画면 위쪽(1,2,7,8)에서 오른쪽은
// 시계방향, 아래쪽(3~6)에서는 반시계방향이 된다.
function arrowCw(from, right){ return [1, 2, 7, 8].indexOf(from) >= 0 ? right : !right; }

// 「v」V字形 — 始点から中心を経由して終点
function vP(from, to){
  var a = btnRaw(from), b = btnRaw(to);
  if (Math.abs(to - from) === 4) return [a, b];   // 정반대는 중심을 지나는 직선과 같다
  return [a, { x: CX, y: CY }, b];
}

// 「s」「z」稲妻形 — 稲妻を描くように3本の短い直線を繋げて結ぶ
function boltP(from, to, isZ){
  var a = btnRaw(from), b = btnRaw(to);
  var vx = b.x - a.x, vy = b.y - a.y, L = Math.sqrt(vx * vx + vy * vy) || 1;
  var ux = vx / L, uy = vy / L, px = -uy, py = ux, off = 0.4 * R;
  var near = { x: a.x + ux * L * 0.49 + px * off, y: a.y + uy * L * 0.49 + py * off };
  var far  = { x: a.x + ux * L * 0.51 - px * off, y: a.y + uy * L * 0.51 - py * off };
  return isZ ? [a, far, near, b] : [a, near, far, b];
}

// 「p」「q」p字形・q字形 — 中心の周りで円を描くように湾曲しながら結ぶ.
// 진입점은 시작 버튼과 (시작±3)번 버튼의 중점이고, 그 점을 지나는 "중심이 필드
// 한가운데인 원"을 따라 돈 뒤 도착점으로 빠진다.
// MajdataView(MajGeo)의 기하 정의를 그대로 쓴다.
//   CenterRadius = R·cos(3π/8)      — p/q 가 도는 중심원 반지름
//   PPQQRadius   = R·cos(π/8)/2     — pp/qq 원 반지름
//   GroupBRadius = CenterRadius/cos(π/8) — B 구역 노드 반지름
var PQ_ARC_R = R * Math.cos(Math.PI * 3 / 8);
var PQQ_R = R * Math.cos(Math.PI / 8) / 2;
var GROUP_B_R = PQ_ARC_R / Math.cos(Math.PI / 8);
var PQ_STEP = Math.PI / 4;
function pqSmallP(from, to, isQ){
  var a = btnRaw(from), b = btnRaw(to);
  var via = btnRaw(isQ ? ((from + 2) % 8) + 1 : ((from + 4) % 8) + 1);
  var o = { x: (a.x + via.x) / 2, y: (a.y + via.y) / 2 };
  var rad = PQ_ARC_R;   // = R*cos(3π/8), 시작·시작±3 버튼 중점까지의 거리와 같다
  var a0 = Math.atan2(o.y - CY, o.x - CX);
  var d = (to - from + 8) % 8;
  var sweep = isQ ? PQ_STEP * (((d - 4 + 8) % 8) + 1) : -PQ_STEP * (((4 - d + 8) % 8) + 1);
  var exit = { x: CX + Math.cos(a0 + sweep) * rad, y: CY + Math.sin(a0 + sweep) * rad };
  var out = [];
  join(out, lineP(a, o, 4));
  join(out, arcP(CX, CY, rad, a0, sweep, 40));
  join(out, lineP(exit, b, 4));
  return out;
}

// 「pp」「qq」大きなp字形・q字形 — 中心から外周を結んだ直線を直径とした円を描く.
// 돌아가는 양은 시작·도착 간격마다 정해져 있다((to-from)%8 → ×π).
var QQ_SWEEP = [1.25, 1.5, 1.625, 1.875, 2, 2.25, 0.75, 1.125];
function pqBigP(from, to, isQ){
  var a = btnRaw(from), b = btnRaw(to);
  var opp = btnRaw(((from - 1 + 4) % 8) + 1);
  var o = { x: a.x + 0.4 * (opp.x - a.x), y: a.y + 0.4 * (opp.y - a.y) };
  var dx = opp.x - a.x, dy = opp.y - a.y, L = Math.sqrt(dx * dx + dy * dy) || 1;
  var ux = dx / L, uy = dy / L, rad = PQQ_R;
  var cx = o.x + (isQ ? -uy : uy) * rad;
  var cy = o.y + (isQ ? ux : -ux) * rad;
  var a0 = Math.atan2(o.y - cy, o.x - cx);
  var d = (to - from + 8) % 8;
  var sweep = (isQ ? QQ_SWEEP[d] : -QQ_SWEEP[(8 - d) % 8]) * Math.PI;
  var exit = { x: cx + Math.cos(a0 + sweep) * rad, y: cy + Math.sin(a0 + sweep) * rad };
  var out = [];
  join(out, lineP(a, o, 4));
  join(out, arcP(cx, cy, rad, a0, sweep, 40));
  join(out, lineP(exit, b, 4));
  return out;
}

function segPts(seg){
  var t = seg.type;
  if (t === '-') return straightP(seg.from, seg.to);
  if (t === 'v') return vP(seg.from, seg.to);
  if (t === '^') return ringArc(seg.from, seg.to, shortCw(seg.from, seg.to));
  if (t === '>') return ringArc(seg.from, seg.to, arrowCw(seg.from, true));
  if (t === '<') return ringArc(seg.from, seg.to, arrowCw(seg.from, false));
  if (t === 's') return boltP(seg.from, seg.to, false);
  if (t === 'z') return boltP(seg.from, seg.to, true);
  if (t === 'q') return pqSmallP(seg.from, seg.to, true);
  if (t === 'p') return pqSmallP(seg.from, seg.to, false);
  if (t === 'qq') return pqBigP(seg.from, seg.to, true);
  if (t === 'pp') return pqBigP(seg.from, seg.to, false);
  return straightP(seg.from, seg.to);   // 'w': 가운데 줄. 양옆은 wifiFans()
}

// 「w」扇形 — 始点が1点に対し終点が3つ。도착점 양옆(to-1, to+1)까지 퍼진다.
function wifiFans(segments){
  var out = [];
  for (var i = 0; i < segments.length; i++){
    var sg = segments[i];
    if (sg.type !== 'w') continue;
    var a = btnRaw(sg.from);
    out.push([a, btnRaw((sg.to + 6) % 8 + 1)]);
    out.push([a, btnRaw(sg.to % 8 + 1)]);
  }
  return out;
}

function pathOf(body){
  var pts = [], segEnd = [];
  for (var i = 0; i < body.segments.length; i++){
    join(pts, segPts(body.segments[i]));
    segEnd.push(pts.length - 1);
  }
  return { pts: mirror ? pts.map(mir) : pts, segEnd: segEnd };
}
function pathLen(pts){
  var L = [0], t = 0;
  for (var i = 1; i < pts.length; i++){
    t += Math.sqrt(Math.pow(pts[i].x - pts[i-1].x, 2) + Math.pow(pts[i].y - pts[i-1].y, 2));
    L.push(t);
  }
  return L;
}
function atLen(pts, L, d){
  if (d <= 0) return pts[0];
  var n = L.length;
  if (d >= L[n-1]) return pts[n-1];
  var lo = 1, hi = n - 1;
  while (lo < hi){ var mid = (lo + hi) >> 1; if (L[mid] >= d) hi = mid; else lo = mid + 1; }
  var f = (d - L[lo-1]) / ((L[lo] - L[lo-1]) || 1);
  return { x: pts[lo-1].x + (pts[lo].x - pts[lo-1].x)*f, y: pts[lo-1].y + (pts[lo].y - pts[lo-1].y)*f };
}

// 사양서: "あらゆるSLIDEは必ず始点から終点まで一定のスピードで流れます" —
// 그래서 기본은 호 길이에 비례해 보간한다. 다만 연결 슬라이드에서 구간마다
// 길이를 따로 지정하면 구간별로 속도가 달라지므로 그때는 묶음 단위로 나눈다.
function slideProgressLen(pc, body, elapsed){
  var total = pc.len[pc.len.length-1];
  if (!pc.groups) return total * clamp01(elapsed / (body.durationMs || 1));
  var acc = 0, seg = 0;
  for (var g = 0; g < pc.groups.length; g++){
    var d = pc.groups[g].durationMs || 1;
    var last = Math.min(seg + pc.groups[g].count - 1, pc.segEnd.length - 1);
    if (elapsed <= acc + d || g === pc.groups.length - 1){
      var L0 = pc.len[seg === 0 ? 0 : pc.segEnd[seg-1]];
      var L1 = pc.len[pc.segEnd[last]];
      return L0 + (L1 - L0) * clamp01((elapsed - acc) / d);
    }
    acc += d; seg = last + 1;
  }
  return total;
}
function slidePos(pc, body, elapsed){
  return atLen(pc.pts, pc.len, slideProgressLen(pc, body, elapsed));
}
// 별의 회전각. MajdataView 처럼 경로 기하(접선)만으로 정한다 — 고정 호길이(바 간격
// ARROW_GAP ≈ MajGeo.DefaultDistance) 만큼의 중심차분으로 접선을 낸다. 시간 기준
// 앞보기가 아니라 공간 기준이라 슬라이드 속도가 달라도 회전 로직이 같다.
function starAngle(pts, len, arcLen){
  var total = len[len.length - 1] || 1;
  var d = ARROW_GAP * 0.5;
  var a = atLen(pts, len, Math.min(total, arcLen + d));
  var b = atLen(pts, len, Math.max(0, arcLen - d));
  if (a.x === b.x && a.y === b.y) return 0;
  return Math.atan2(a.y - b.y, a.x - b.x) + Math.PI / 2;
}

// 궤적은 매 프레임 다시 계산하면 비싸다. 노트별로 한 번만 만들어 캐시한다.
var cache = {};
var WIFI_BARS = 11;   // 실기의 wifi_0 ~ wifi_10
/**
 * 한 점이 어느 판정 구역에 속하는지. 실기는 별이 센서를 지날 때마다 그 구역의
 * 궤적이 통째로 사라지므로(MajdataView 는 judgeSensors 단위로 slideBars 를
 * 한꺼번에 끈다), 화살표를 구역 단위로 묶어 두려고 쓴다.
 */
function sensorKey(x, y){
  var dx = x - CX, dy = y - CY;
  var r = Math.sqrt(dx*dx + dy*dy) / R;
  if (r < 0.26) return 'C';
  var k = Math.round((Math.atan2(dy, dx) - ang(1)) / (Math.PI / 4));
  return (r < 0.56 ? 'B' : 'A') + (((k % 8) + 8) % 8);
}
// 별이 센서를 밟았다고 보는 반경. MajdataView 의 starRadius 0.7637 (단위 4.8).
// (MJ_R 은 아래에서 선언되므로 여기서는 값 4.8 을 직접 쓴다)
var STAR_TRIG = R * (0.763736616 / 4.8);
var SENSOR_RAD = { A: R * 0.11, B: R * 0.09, C: R * 0.12 };
function sensorCenter(key){
  if (key === 'C') return { x: CX, y: CY };
  var k = +key.slice(1);
  return polRaw(ang(1) + k * Math.PI / 4, key.charAt(0) === 'A' ? R * 0.854 : R * 0.479);
}
/**
 * 묶음마다 "이 호 길이를 지나면 통째로 사라진다" 는 값을 매긴다.
 *
 * MajdataView 의 판정은 Area.IsFinished => On && Off 다. 즉 별이 그 센서의
 * 감지 원에 들어갔다가(On) 벗어나야(Off) 그 구역 몫이 사라진다. 구역 경계가
 * 아니라 센서 중심 기준이라, 구역을 다 빠져나가기 전에 사라진다.
 *   ON 조건: |별 - 센서중심|² <= 센서반지름² + 별반지름²
 */
function groupBySensor(list, pc){
  var g = 0, prev = null, keys = [], from = [], to = [], rel = [];
  for (var i = 0; i < list.length; i++){
    var k = sensorKey(list[i].x, list[i].y);
    if (prev !== null && k !== prev) g++;
    list[i].g = g; keys[g] = k; prev = k;
    if (from[g] === undefined) from[g] = i;
    to[g] = i;
  }
  var step = list.length > 1 ? list[1].d - list[0].d : 1;
  for (var gi = 0; gi <= g; gi++){
    var c = sensorCenter(keys[gi]);
    var sr = SENSOR_RAD[keys[gi].charAt(0)];
    var th = Math.sqrt(sr * sr + STAR_TRIG * STAR_TRIG);
    var enter = null, leave = null;
    // 왕복해서 같은 구역을 다시 지나는 경로가 있으므로, 반드시 이 묶음이
    // 시작하는 지점부터 훑는다. 처음부터 훑으면 앞선 방문의 이탈 지점을
    // 물려받아 뒤쪽 궤적이 먼저 사라진다.
    for (var j = from[gi]; j < list.length; j++){
      var dx = list[j].x - c.x, dy = list[j].y - c.y;
      var inside = dx * dx + dy * dy <= th * th;
      if (enter === null){
        // 들어가는 지점은 이 묶음 안에서만 찾는다. p/q 처럼 한 바퀴 돌아 같은 센서를 다시 지나는 경로에서
        // 끝까지 훑으면, 감지 원을 스치지도 않은 묶음이 "다시 지날 때" 의 지점을 물려받아 화살표 한 칸이 오래 남는다.
        if (j > to[gi]) break;
        if (inside) enter = list[j].d;
      } else if (!inside){ leave = list[j].d; break; }
    }
    // 마지막 구역은 IsLast => On 이라 닿는 순간 끝난다. 나머지는 On && Off.
    var r = (gi === g) ? enter : leave;
    // 감지 원에 한 번도 못 들어간 구역은 그냥 그 묶음이 끝나는 자리에서 지운다.
    // (그대로 두면 소거 지점이 경로 밖으로 밀려 화살표가 영영 남는다.)
    if (r === null || r === undefined) r = list[to[gi]].d + step;
    rel[gi] = r;
  }
  // 판정 대기열은 앞에서부터 차례로 끝나므로, 뒤 묶음이 사라졌는데 앞 묶음이 남는 일은 없다.
  for (var gj = g - 1; gj >= 0; gj--) if (rel[gj] > rel[gj + 1]) rel[gj] = rel[gj + 1];
  pc.groupStarts = rel;
}
/** 화살표를 놓을 지점과 방향을 미리 구해 둔다 (매 프레임 경로를 훑지 않도록). 간격은 판정원 둘레의 1/64(ARROW_GAP, 실기 캡처에서도 29.2U)이고 경로 길이에 맞춰 고르게 나눈다. */
function buildArrows(pc){
  var out = [], total = pc.len[pc.len.length - 1];
  var count = Math.floor(total / ARROW_GAP);
  for (var ai = 0; ai < count; ai++){
    var d = (ai + 0.5) * total / count;
    var p = atLen(pc.pts, pc.len, d), q = atLen(pc.pts, pc.len, Math.min(total, d + 4));
    var vx = q.x - p.x, vy = q.y - p.y, m = Math.sqrt(vx*vx + vy*vy) || 1;
    out.push({ x: p.x, y: p.y, ux: vx/m, uy: vy/m, d: d });
  }
  groupBySensor(out, pc);
  return out;
}
/**
 * 扇形(w)은 화살표가 아니라 "와이파이 아이콘" 처럼 겹겹이 놓인 꺾인 막대다.
 * 세 갈래 위의 같은 진행률 지점을 이어 막대 하나를 만든다.
 */
function buildWifiBars(pc){
  var lines = [pc.fans[0], { pts: pc.pts, len: pc.len }, pc.fans[1]];
  var out = [];
  for (var i = 0; i < WIFI_BARS; i++){
    var f = (i + 1) / (WIFI_BARS + 0.5), row = [];
    for (var j = 0; j < 3; j++){
      var L = lines[j];
      row.push(atLen(L.pts, L.len, L.len[L.len.length - 1] * f));
    }
    out.push({ f: f, pts: row });
  }
  // 가운데 줄 기준으로 구역을 나누고, 화살표와 같은 기준(센서 감지 원을
  // 벗어나는 지점)으로 묶음마다 사라지는 진행률을 매긴다.
  var mid = out.map(function(o){ return { x: o.pts[1].x, y: o.pts[1].y, d: o.f }; });
  var fake = {};
  groupBySensor(mid, fake);
  for (var k = 0; k < out.length; k++){ out[k].g = mid[k].g; out[k].gStart = fake.groupStarts[mid[k].g]; }
  return out;
}
function cachedPath(note, k){
  var key = note.__idx + ':' + k + ':' + (mirror ? 'm' : 'n');
  if (!cache[key]){
    var body = note.slides[k];
    var built = pathOf(body);
    var fans = wifiFans(body.segments);
    if (mirror) fans = fans.map(function(f){ return f.map(mir); });
    var pc = {
      pts: built.pts, segEnd: built.segEnd, len: pathLen(built.pts),
      fans: fans.map(function(f){ return { pts: f, len: pathLen(f) }; }),
      groups: body.groups || null,
    };
    pc.isWifi = pc.fans.length === 2;
    if (pc.isWifi) pc.bars = buildWifiBars(pc);
    else pc.arrows = buildArrows(pc);
    cache[key] = pc;
  }
  return cache[key];
}

// ── 색 ─────────────────────────────────────────────────────────────────────
// maimai 의 노트 색: 단일 TAP 은 분홍, EACH 는 노랑, BREAK 는 주황(EACH 여도 안 바뀐다).
// 슬라이드 머리의 별·궤적 위를 흐르는 별·별 모양 탭은 파랑이다. EACH·BREAK 는 탭과 같다.
// 색 값은 실기(maimai DX) 화면 캡처에서 잰 것이다. 여기 값은 노트 종류를 가르는 대표색이고(판정 파열·홀드에 쓴다),
// 탭 링과 별은 단색이라 이 대표색 그대로 칠하고, 터치 조각의 짙고 밝은 색만 TOUCH_PAL 이 따로 갖는다.
var C_TAP = '#ff3c96', C_EACH = '#ffe100', C_BREAK = '#ff8a00';
var C_STAR = '#38a6ff', C_STAR_EACH = '#ffe100';
var C_TOUCH = '#12a8ff', C_TOUCH_EACH = '#ffe81a';
var C_ARROW = '#00f5f5', C_ARROW_EACH = '#ffe81a', C_ARROW_BREAK = '#ff8a00';
// 노트 속 무늬. false(기본) = 탭 링·별을 단색으로, true = 실기처럼 탭 링의 네 칸 무늬와 별의 그라데이션을 그린다.
// 실기와 너무 똑같아 보이지 않게 2.6.6 부터 꺼 두었다. 두 그림 모두 코드에 남아 있으니 이 값만 바꾸면 된다.
var NOTE_SHADING = false;
var FIELD_BG = '#11111e';
var TAU = Math.PI * 2;

function colorOf(n){
  if (n.isBreak) return C_BREAK;
  if (n.type === 'touch' || n.type === 'touchHold') return n.isEach ? C_TOUCH_EACH : C_TOUCH;
  // 슬라이드 별은 동시 타이밍이거나 슬라이드끼리 겹칠 때 노랗게 된다.
  // 별로 그리는 노트(슬라이드 머리, '$' 별 모양 탭)는 하늘색. 머리를 탭 모양으로 바꾼 슬라이드('@')는 탭 색.
  var star = (n.type === 'slide' && !n.plainStar) || n.starTap;
  if (n.isEach || n.slideEach) return star ? C_STAR_EACH : C_EACH;
  return star ? C_STAR : C_TAP;
}

// ── 등장 방식 ───────────────────────────────────────────────────────────────
// MajdataView 의 낙하 모델을 그대로 옮겼다 (TapBase.Update).
//   distance = timing * speed + 4.8        (4.8 = 판정원 반지름)
//   scale    = distance * 0.4 + 0.51
// 즉 노트는 거리 1.225(= 0.2552R)에 머무른 채 크기 0 에서 1 로 떠오르고,
// 거기서부터 판정선까지 흘러나간다. 크기 0 이 되는 지점이 거리 -1.275 이므로
// 보이는 구간의 41% 가 "떠오르는" 시간, 59% 가 "흐르는" 시간이다.
var MJ_R = 4.8;
var MJ_SPAWN = 1.225;
// MajdataPlay 의 NoteAppearRate 기본값. scale = distance*rate + (1 - rate*1.225) 이므로
// 크기 0 이 되는 거리(= 노트가 처음 나타나는 지점)가 여기서 정해진다.
var NOTE_APPEAR_RATE = 0.265;
var MJ_APPEAR = -(1 - NOTE_APPEAR_RATE * MJ_SPAWN) / NOTE_APPEAR_RATE;   // -2.549
var MJ_TOTAL = MJ_R - MJ_APPEAR;                                          // 7.349
var SPAWN_R = MJ_SPAWN / MJ_R;                                            // 0.2552
var SLIDE_FADE_MS = 200;                  // 알파 0 → 0.55 에 걸리는 시간
var SLIDE_FULL_MS = 50;                   // 별 착지 직전 알파 1 이 되는 구간

/**
 * 화면의 속도 설정(TapSpeed, 기본 6.5)은 내부 속도와 다르다.
 * MajdataPlay 가 쓰는 변환식을 그대로 옮긴다.
 *   NoteSpeed = 107.25 / (71.4184491 * (TapSpeed + 0.9975)^-0.985558604)
 * 7.5 에서 내부 속도 약 12.37 → 접근 시간 7.349/12.37 ≈ 594ms.
 */
function internalSpeed(){
  return 107.25 / (71.4184491 * Math.pow(speedIdx + 0.9975, -0.985558604));
}
function approachMs(){ return MJ_TOTAL * 1000 / internalSpeed(); }
function slideFadeMs(){ return 3926.913 / internalSpeed(); }
// 터치는 변환 없이 설정값을 그대로 쓴다 (TouchSpeed).
function touchWholeMs(){ return 3209.385682 * Math.pow(speedIdx, -0.9549621752); }

/** 링 노트(탭·홀드·별)의 현재 반지름 비율과 크기. null 이면 아직/이미 안 보인다. */
function fall(lead, ap){
  if (lead > ap || lead < 0) return null;
  var du = MJ_APPEAR + MJ_TOTAL * (1 - lead / ap);
  if (du < MJ_SPAWN) return { rf: SPAWN_R, grow: du * NOTE_APPEAR_RATE + (1 - NOTE_APPEAR_RATE * MJ_SPAWN) };
  return { rf: du / MJ_R, grow: 1 };
}

/**
 * TOUCH 의 등장 (TouchDrop.Update).
 * 조각은 처음엔 바깥에 펼쳐진 채 서서히 나타나다가, 판정이 가까워지면
 * 지수적으로 센서 위로 빨려든다.
 */
function touchFall(lead){
  var whole = touchWholeMs();
  if (lead > whole || lead < 0) return null;
  var move = whole * 0.8, disp = whole * 0.2;
  var alpha = lead > move ? Math.max(0, Math.min(1, (whole - lead) / disp)) : 1;
  var off = -Math.exp(-3.2 * lead / move - 0.85) + 0.42;
  off = Math.max(0, Math.min(0.4, off));
  return { alpha: alpha, off: (0.226 + off) / MJ_R, moving: lead <= move };
}

// ── 노트 그리기 ────────────────────────────────────────────────────────────
// 노트 모양·크기·색은 실기(maimai DX) 화면 캡처에서 잰 값이다(판정 링 반지름 대비). U = 판정 링 반지름 / 300.
var U = R / 300;
var NOTE_R = R * 0.1045;               // 탭 바깥 반지름
var TAP_INNER = 0.6;                   // 탭 링의 구멍 반지름 / 바깥 반지름
var STAR_R = R * 0.1135;               // 별의 바깥 꼭짓점 반지름 (슬라이드 머리·흐르는 별 공통)
var STAR_IN = 0.5;                     // 별의 안쪽 꼭짓점 / 바깥 꼭짓점
var STAR_HOLE = 0.45;                  // 별 속을 비우는 크기 비율
var EDGE_W = 2 * U;                    // 흰 테두리 두께(홀드·터치)
var DOT_K = 0.15;                      // 홀드 양 끝 가운데 점 반지름 / 캡 반지름
// 노트 둘레의 옅은 그림자. 실기처럼 노트 가장자리(바깥과 구멍 안쪽)에 어두운 테를 둘러, 궤적·배경 위에서도 윤곽이 또렷하다.
// 캔버스 그림자(shadowBlur)는 축척을 따르지 않아 GIF 에서 번지므로 어두운 선·띠를 먼저 그려 만든다.
var SHADOW = 'rgba(0,0,0,.5)', SHADOW_W = 2.4 * U;
var EX_K = 1.24;                       // EX 노트 바깥으로 번지는 빛의 바깥 크기
var EX_STEPS = [[1.24, 0.16], [1.16, 0.3], [1.08, 0.5]];   // 원이 아닌 노트(홀드·별)는 빛을 세 겹으로 나눠 그린다
var ARROW_GAP = Math.PI * R / 32;      // MajGeo.DefaultDistance = 판정원 둘레의 1/64
var FLASH_MS = 130;

/**
 * 판정선에 닿는 순간의 짧은 파열.
 * 노트를 판정선에서 없애면 "언제 치는지"가 오히려 안 보이므로, 사라지는 자리에
 * 한 번 퍼지는 링을 남겨 입력 타이밍을 눈으로 잡을 수 있게 한다.
 */
function hitFlash(x, y, size, color, f){
  ctx.save();
  ctx.globalAlpha = (1 - f) * 0.85;
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, size * 0.45 * (1 - f));
  ctx.beginPath(); ctx.arc(x, y, size * (1 + f * 1.05), 0, TAU); ctx.stroke();
  ctx.globalAlpha = (1 - f) * 0.5;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, size * (1 + f * 1.7), 0, TAU); ctx.stroke();
  ctx.restore();
}

function rgba(hex, a){
  var v = parseInt(hex.slice(1), 16);
  return 'rgba(' + ((v >> 16) & 255) + ',' + ((v >> 8) & 255) + ',' + (v & 255) + ',' + a + ')';
}
/** 미러를 반영해 호를 그린다. 세로축 대칭이므로 각도는 π 에서 뺀다. */
function strokeArc(r, a0, a1){
  ctx.beginPath();
  if (mirror) ctx.arc(CX, CY, r, Math.PI - a1, Math.PI - a0);
  else ctx.arc(CX, CY, r, a0, a1);
  ctx.stroke();
}
/** 안내 호의 색. 실기는 노트보다 조금 옅고(탭은 보랏빛 분홍), 별은 청록, BREAK 는 붉은색이다. 동시치기(EACH)는 BREAK 여도 노랑이다. */
function arcColor(color){
  if (color === C_BREAK) return '#f02a22';
  if (color === C_EACH) return '#ffe100';
  return color === C_STAR ? '#22d8b6' : '#f27ee2';
}
/**
 * 노트와 함께 바깥으로 커지는 레인 안내 호. 노트마다 하나씩 붙어 있고, 노트 크기가 0.3 을 넘을 때부터 보인다.
 * 실기처럼 레인 한 칸(±22.5°)짜리 가는 호이고 양 끝만 더 옅어진다. 노트 구멍 안으로 비쳐 보이므로 노트보다 눈에 띄지 않게 반쯤 투명하다.
 */
function laneArc(pos, rf, color){
  var c = ang(pos), r = R * rf, seg = Math.PI / 8;
  ctx.save();
  ctx.lineWidth = 2 * U; ctx.strokeStyle = arcColor(color);
  ctx.globalAlpha = 0.5;
  strokeArc(r, c - seg * 0.78, c + seg * 0.78);
  ctx.globalAlpha = 0.3;
  strokeArc(r, c - seg * 0.9, c - seg * 0.78); strokeArc(r, c + seg * 0.78, c + seg * 0.9);
  ctx.globalAlpha = 0.13;
  strokeArc(r, c - seg, c - seg * 0.9); strokeArc(r, c + seg * 0.9, c + seg);
  ctx.restore();
}
/**
 * EACH 노트를 잇는 호. 간격 1~3 칸은 그만큼의 호이고, 정반대(4칸)는 어느 쪽으로 이어도 되므로 통째로 원이다.
 */
function eachArc(p1, p2, rf){
  var d = ((p2 - p1) % 8 + 8) % 8;
  if (d === 0) return;
  ctx.save(); ctx.globalAlpha = 0.85;
  ctx.strokeStyle = C_EACH; ctx.lineWidth = 2 * U;
  if (d === 4){
    ctx.beginPath(); ctx.arc(CX, CY, R * rf, 0, TAU); ctx.stroke();
  } else {
    var from = d < 4 ? p1 : p2;
    strokeArc(R * rf, ang(from), ang(from) + Math.min(d, 8 - d) * Math.PI / 4);
  }
  ctx.restore();
}
/** 노트 한가운데의 빛나는 점(안내 호가 지나는 자리). rgb = 'r,g,b'. */
function glowRgb(color){
  if (color === C_BREAK) return '255,80,40';
  if (color === C_EACH) return '255,240,90';
  return color === C_STAR ? '120,240,250' : '255,150,235';
}
function glowDot(x, y, r, rgb){
  var g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, 'rgba(255,255,255,.95)');
  g.addColorStop(0.3, 'rgba(' + rgb + ',.85)');
  g.addColorStop(1, 'rgba(' + rgb + ',0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}
/** 탭 링 무늬의 짙은 색 → 사이 색 → 밝은 색 (실기 캡처에서 잰 값). NOTE_SHADING 을 켰을 때만 쓴다. */
function ringShade(color){
  if (color === C_BREAK) return ['#f03c10', '#fe8202', '#ffc818'];
  if (color === C_EACH) return ['#f9b200', '#fcd400', '#fff905'];
  return ['#f8187c', '#fa4a9e', '#fb80d0'];
}
function mixHex(a, b, f){
  var x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  function ch(s){ return Math.round(((x >> s) & 255) + (((y >> s) & 255) - ((x >> s) & 255)) * f); }
  return 'rgb(' + ch(16) + ',' + ch(8) + ',' + ch(0) + ')';
}
/**
 * TAP: 속이 뚫린 링. 안팎에 가는 흰 테두리가 있고, 한가운데에는 빛나는 점이 있다.
 * 기본은 단색이다. 실기의 링에는 네 칸으로 나뉜 무늬(칸마다 시계 방향으로 짙은 색에서 밝은 색으로 번지고,
 * 칸의 경계는 노트가 놓인 방향에 맞는다)가 있는데, 게임의 그림을 그대로 옮긴 것처럼 보이지 않게 2.6.6 부터 꺼 두었다.
 * NOTE_SHADING 을 켜면 그 무늬로 그린다.
 * 구멍은 칠하지 않는다 — 아래 깔린 슬라이드 궤적·레인 호가 그대로 비쳐야 한다.
 */
function noteDonut(x, y, size, color){
  var inner = size * TAP_INNER, w = size * 0.05, sd = SHADOW_W * (size / NOTE_R), k;
  ctx.beginPath();
  ctx.arc(x, y, size + sd, 0, TAU, false);
  ctx.moveTo(x + Math.max(0, inner - sd), y);
  ctx.arc(x, y, Math.max(0, inner - sd), 0, TAU, true);
  ctx.fillStyle = SHADOW; ctx.fill();
  if (NOTE_SHADING && !ctx.createConicGradient){
    // 원뿔 그라데이션이 없는 브라우저: 칸마다 다섯 토막으로 나눠 칠한다
    var sh2 = ringShade(color), rot2 = Math.atan2(y - CY, x - CX);
    for (k = 0; k < 20; k++){
      var f = (k % 5) / 4, a0 = rot2 + k * TAU / 20, a1 = a0 + TAU / 20 + 0.01;
      ctx.beginPath();
      ctx.arc(x, y, size, a0, a1, false);
      ctx.arc(x, y, inner, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = f < 0.5 ? mixHex(sh2[0], sh2[1], f * 2) : mixHex(sh2[1], sh2[2], f * 2 - 1);
      ctx.fill();
    }
  } else {
    var fill = color;
    if (NOTE_SHADING){
      var sh = ringShade(color);
      fill = ctx.createConicGradient(Math.atan2(y - CY, x - CX), x, y);
      for (k = 0; k < 4; k++){
        fill.addColorStop(k / 4, sh[0]);
        fill.addColorStop(k / 4 + 0.11, sh[1]);
        fill.addColorStop(k / 4 + 0.2, sh[2]);
        fill.addColorStop(k / 4 + 0.2499, sh[2]);
      }
    }
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TAU, false);
    ctx.moveTo(x + inner, y);
    ctx.arc(x, y, inner, 0, TAU, true);   // 반대 방향으로 한 바퀴 → 속이 뚫린다
    ctx.fillStyle = fill; ctx.fill();
  }
  ctx.lineWidth = w; ctx.strokeStyle = '#fff';
  ctx.beginPath(); ctx.arc(x, y, size - w / 2, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, inner + w / 2, 0, TAU); ctx.stroke();
  glowDot(x, y, size * 0.26, glowRgb(color));
}
/** EX 노트는 노트 바깥으로 희끄무레한 빛이 번진다(노트 색에 따라 빛깔이 조금 다르다). 'r,g,b' 를 돌려준다. */
function exTint(color){
  if (color === C_BREAK) return '255,226,170';
  if (color === C_EACH) return '255,250,190';
  return color === C_STAR ? '190,240,255' : '255,205,245';
}
function exRing(x, y, size, color){
  var rgb = exTint(color), r0 = size * 0.96, r1 = size * EX_K;
  var g = ctx.createRadialGradient(x, y, r0, x, y, r1);
  g.addColorStop(0, 'rgba(' + rgb + ',.95)');
  g.addColorStop(0.45, 'rgba(' + rgb + ',.5)');
  g.addColorStop(1, 'rgba(' + rgb + ',0)');
  ctx.beginPath();
  ctx.arc(x, y, r1, 0, TAU, false);
  ctx.moveTo(x + r0, y);
  ctx.arc(x, y, r0, 0, TAU, true);
  ctx.fillStyle = g; ctx.fill();
}

/**
 * HOLD 는 머리와 꼬리에 각각 캡이 있고, 둘을 이은 육각형이 몸통이 된다
 * (mai-notes 의 방식). 캡은 각자의 등장 진행률만큼 커지므로, 머리가 아직
 * 제자리에 있는 동안에는 길이가 늘지 않고 크기만 커진다.
 */
var HOLD_CAP = R / 12.5 * 1.5;   // 캡 반지름 ≈ 0.12R
var HOLD_INNER = 0.62;           // 속을 비우는 비율

/** rev: 꼭짓점을 반대 방향으로 돈다. cont: 지금 경로에 이어 붙인다(바깥 + 반대로 돈 안쪽 = 속이 뚫린 링). */
function holdHexPath(a, head, tail, capH, capT, k, rev, cont){
  var m = a + Math.PI / 3, b = a - Math.PI / 3, o = a + Math.PI;
  function at(p, ang2, r){ return mir({ x: p.x + Math.cos(ang2) * r, y: p.y + Math.sin(ang2) * r }); }
  var pts = [
    at(head, a, capH * k), at(head, b, capH * k),
    at(tail, o + Math.PI / 3, capT * k), at(tail, o, capT * k),
    at(tail, o - Math.PI / 3, capT * k), at(head, m, capH * k),
  ];
  if (rev) pts.reverse();
  if (!cont) ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (var i = 1; i < 6; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}
function holdBody(pos, headRf, tailRf, capH, capT, color, isEx){
  var a = ang(pos);
  var head = polRaw(a, R * headRf), tail = polRaw(a, R * tailRf);
  var k = capH / HOLD_CAP;
  if (isEx){
    for (var ei = 0; ei < EX_STEPS.length; ei++){
      holdHexPath(a, head, tail, capH, capT, EX_STEPS[ei][0]);
      holdHexPath(a, head, tail, capH, capT, 1, true, true);
      ctx.fillStyle = 'rgba(' + exTint(color) + ',' + EX_STEPS[ei][1] + ')'; ctx.fill();
    }
  }
  ctx.lineJoin = 'miter'; ctx.lineWidth = (EDGE_W + 2 * SHADOW_W) * k; ctx.strokeStyle = SHADOW;
  holdHexPath(a, head, tail, capH, capT, 1); ctx.stroke();
  holdHexPath(a, head, tail, capH, capT, HOLD_INNER); ctx.stroke();
  // 탭처럼 속은 칠하지 않는다(아래가 비친다)
  holdHexPath(a, head, tail, capH, capT, 1);
  holdHexPath(a, head, tail, capH, capT, HOLD_INNER, true, true);
  ctx.fillStyle = color === C_BREAK ? '#ffe100' : color; ctx.fill();
  if (color === C_BREAK){
    // 실기의 BREAK 홀드는 바깥쪽이 노랗고 안쪽이 붉은 주황이다
    var mid = (1 + HOLD_INNER) / 2;
    holdHexPath(a, head, tail, capH, capT, mid);
    holdHexPath(a, head, tail, capH, capT, HOLD_INNER, true, true);
    ctx.fillStyle = '#ff5a10'; ctx.fill();
  }
  ctx.lineWidth = EDGE_W * k; ctx.strokeStyle = '#fff';
  holdHexPath(a, head, tail, capH, capT, 1); ctx.stroke();
  holdHexPath(a, head, tail, capH, capT, HOLD_INNER); ctx.stroke();
  // 탭처럼 양 끝 한가운데에 점이 하나씩 있다
  var dot = capH * DOT_K;
  var hp2 = mir(head), tp2 = mir(tail);
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(hp2.x, hp2.y, dot, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(tp2.x, tp2.y, dot, 0, TAU); ctx.fill();
}

/** 별 하나를 지금 경로에 이어 붙인다. rev 면 반대 방향으로 돈다(바깥 별 + 반대로 돈 안쪽 별 = 속이 뚫린 별). */
function starSub(x, y, outer, rot, rev){
  for (var i = 0; i < 10; i++){
    var j = rev ? (10 - i) % 10 : i;
    var a = j * Math.PI / 5 - Math.PI / 2 + rot;
    var rr = (j % 2 === 0) ? outer : outer * STAR_IN;
    var fx = x + Math.cos(a) * rr, fy = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
  }
  ctx.closePath();
}
/** 별의 안쪽 짙은 색 → 가운데 색 → 바깥 밝은 색 → 바깥 테두리 색 (실기 캡처에서 잰 값, 파랑만 한 단계 밝게). NOTE_SHADING 을 켰을 때만 쓴다. */
function starShade(color){
  if (color === C_BREAK) return ['#e3261a', '#ff7410', '#ffc02a', '#fff1c0'];
  if (color === C_EACH) return ['#f08c00', '#ffc400', '#fff000', '#fffbd2'];
  return ['#1f72f0', '#38a6ff', '#7fe2ff', '#f0feff'];
}
/**
 * 슬라이드 별: 속이 뚫린 별. 안팎에 가는 흰 테두리가 있고 한가운데에 빛나는 점이 있다.
 * 기본은 단색이다(파란 별은 어두운 바탕에서 묻히지 않게 밝은 파랑, EACH 는 노랑, BREAK 는 주황).
 * 실기의 별은 안쪽이 짙고 꼭짓점으로 갈수록 밝아지는데, 탭 링과 같은 이유로 2.6.6 부터 꺼 두었다. NOTE_SHADING 을 켜면 그렇게 그린다.
 * '*' 분기 슬라이드의 별은 뒤집힌 별 하나가 더 겹친 모양이다 (star_double).
 */
function starNote(x, y, size, color, spin, dbl){
  var rot = spin || 0, hole = size * STAR_HOLE, w = size * 0.06;
  // 머리를 탭 모양으로 바꾼 슬라이드('@')의 흐르는 별은 탭 색으로 넘어오므로 별 색으로 돌린다
  var base = (color === C_BREAK || color === C_EACH) ? color : C_STAR;
  var fill = base, edge = '#fff';
  if (NOTE_SHADING){
    var sh = starShade(base);
    fill = ctx.createRadialGradient(x, y, size * 0.2, x, y, size * 0.8);
    fill.addColorStop(0, sh[0]); fill.addColorStop(0.38, sh[1]); fill.addColorStop(1, sh[2]);
    edge = sh[3];
  }
  var sd = SHADOW_W * (size / STAR_R);
  function one(r0){
    ctx.lineJoin = 'miter'; ctx.lineWidth = w + 2 * sd; ctx.strokeStyle = SHADOW;
    ctx.beginPath(); starSub(x, y, size, r0, false); ctx.stroke();
    ctx.beginPath(); starSub(x, y, hole, r0, false); ctx.stroke();
    ctx.beginPath(); starSub(x, y, size, r0, false); starSub(x, y, hole, r0, true);
    ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = w; ctx.lineJoin = 'miter'; ctx.strokeStyle = edge;
    ctx.beginPath(); starSub(x, y, size, r0, false); ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.beginPath(); starSub(x, y, hole, r0, false); ctx.stroke();
  }
  if (dbl) one(rot + Math.PI / 5);
  one(rot);
  glowDot(x, y, size * 0.22, glowRgb(base));
}
function exStar(x, y, size, color, spin, dbl){
  var rot = spin || 0, rgb = exTint(color === C_TAP ? C_STAR : color);
  for (var i = 0; i < EX_STEPS.length; i++){
    ctx.fillStyle = 'rgba(' + rgb + ',' + EX_STEPS[i][1] + ')';
    if (dbl){ ctx.beginPath(); starSub(x, y, size * EX_STEPS[i][0], rot + Math.PI / 5, false); starSub(x, y, size, rot + Math.PI / 5, true); ctx.fill(); }
    ctx.beginPath(); starSub(x, y, size * EX_STEPS[i][0], rot, false); starSub(x, y, size, rot, true); ctx.fill();
  }
}

/**
 * TOUCH: 꼭짓점이 센서 중심을 향하는 삼각 조각 넷(위·오른쪽·아래·왼쪽) + 가운데 점. 모양·색은 실기 캡처를 따른다.
 *   조각은 밑변 2L·높이 L 인 직각이등변 삼각형(L = 판정 링 반지름의 0.1)이고 모서리가 둥글다. 다 모이면 꼭짓점 넷이 중심에서 만난다.
 *   속은 내심 기준으로 줄여 뚫어 띠 두께가 세 변에서 같고, 밑변에서 꼭짓점으로 가며 짙어진다.
 *   바깥에는 밝은 테두리, 속 구멍에는 옅은 테두리가 있고, 중심을 향한 꼭짓점이 빛난다.
 * 모여드는 움직임(거리·알파)은 touchFall 이 정한다.
 */
var TOUCH_L = R * 0.1;
var TOUCH_DOT = R * 0.0225;
var TOUCH_HOLE = 0.42;                 // 속 구멍 크기(내심 기준)
var TOUCH_REST = 0.226 / 4.8;          // touchFall 의 off 가 다 모였을 때 값(R 배수). 이때 조각 거리가 TOUCH_L 이 된다
var TOUCH_PAL = { c0: '#19b6ff', c1: '#0a6af0', out: '#9aeaff', inn: '#d8f8ff', glow: '120,235,255', dot: '#19dcf5' };
var TOUCH_PAL_EACH = { c0: '#ffee22', c1: '#ffc800', out: '#fffbc4', inn: '#ffb400', glow: '255,250,130', dot: '#fff30a' };
var TOUCH_PAL_BREAK = { c0: '#ffb020', c1: '#ff5a10', out: '#ffe9b0', inn: '#fff0c8', glow: '255,190,90', dot: '#ffa020' };
function touchDist(off){ return TOUCH_L + R * (off - TOUCH_REST); }
/** 모서리를 둥글린 삼각형을 지금 경로에 이어 붙인다. rads = 꼭짓점별 둥글림. rev 면 반대 방향(구멍). */
function roundTri(P, rads, rev){
  var pts = rev ? [P[0], P[2], P[1]] : P, rr = rev ? [rads[0], rads[2], rads[1]] : rads;
  for (var i = 0; i < 3; i++){
    var prev = pts[(i + 2) % 3], cur = pts[i], next = pts[(i + 1) % 3];
    var ax = cur[0] - prev[0], ay = cur[1] - prev[1], al = Math.sqrt(ax * ax + ay * ay) || 1;
    var bx = next[0] - cur[0], by = next[1] - cur[1], bl = Math.sqrt(bx * bx + by * by) || 1;
    var r = Math.min(rr[i], al / 2, bl / 2);
    var sx = cur[0] - ax / al * r, sy = cur[1] - ay / al * r;
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    ctx.quadraticCurveTo(cur[0], cur[1], cur[0] + bx / bl * r, cur[1] + by / bl * r);
  }
  ctx.closePath();
}
/** 조각 하나. a = 놓이는 방향, d = 센서 중심에서 밑변 가운데까지의 거리, pal = 색(c0 → c1 = 밑변 → 꼭짓점, c1 이 없으면 단색). */
function touchPiece(x, y, a, d, pal, hollow){
  var ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux, l = TOUCH_L;
  var bx = x + ux * d, by = y + uy * d;
  var P = [[bx - ux * l, by - uy * l], [bx + px * l, by + py * l], [bx - px * l, by - py * l]];
  var ic = l * (Math.SQRT2 - 1), ix = bx - ux * ic, iy = by - uy * ic, Q = [];
  for (var i = 0; i < 3; i++) Q.push([ix + (P[i][0] - ix) * TOUCH_HOLE, iy + (P[i][1] - iy) * TOUCH_HOLE]);
  var rads = [l * 0.1, l * 0.22, l * 0.22], qr = [l * 0.03, l * 0.07, l * 0.07];
  // 둘레 그림자
  ctx.lineJoin = 'round'; ctx.lineWidth = EDGE_W * 0.9 + 2 * SHADOW_W; ctx.strokeStyle = SHADOW;
  ctx.beginPath(); roundTri(P, rads, false); ctx.stroke();
  if (hollow){ ctx.lineWidth = EDGE_W * 0.7 + 2 * SHADOW_W * 0.7; ctx.beginPath(); roundTri(Q, qr, false); ctx.stroke(); }
  ctx.beginPath(); roundTri(P, rads, false); if (hollow) roundTri(Q, qr, true);
  if (pal.c1){
    var g = ctx.createLinearGradient(bx, by, P[0][0], P[0][1]);
    g.addColorStop(0, pal.c0); g.addColorStop(1, pal.c1);
    ctx.fillStyle = g;
  } else ctx.fillStyle = pal.c0;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = EDGE_W * 0.9; ctx.strokeStyle = pal.out;
  ctx.beginPath(); roundTri(P, rads, false); ctx.stroke();
  if (hollow){
    ctx.lineWidth = EDGE_W * 0.7; ctx.strokeStyle = pal.inn;
    ctx.beginPath(); roundTri(Q, qr, false); ctx.stroke();
  }
  if (pal.glow) glowDot(P[0][0] + ux * l * 0.08, P[0][1] + uy * l * 0.08, l * 0.26, pal.glow);
}
function touchDot(x, y, color){
  ctx.beginPath(); ctx.arc(x, y, TOUCH_DOT, 0, TAU);
  ctx.fillStyle = color; ctx.fill();
  ctx.lineWidth = U; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke();
}
function touchNote(x, y, off, color){
  var d = touchDist(off);
  var pal = color === C_BREAK ? TOUCH_PAL_BREAK : color === C_TOUCH_EACH ? TOUCH_PAL_EACH : TOUCH_PAL;
  for (var i = 0; i < 4; i++) touchPiece(x, y, -Math.PI / 2 + i * Math.PI / 2, d, pal, true);
  touchDot(x, y, pal.dot);
}
/** 같은 센서에 터치가 둘 이상 겹쳐 올 때 두르는 테두리(셋 이상이면 바깥에 한 겹 더). 변 가운데가 끊긴 둥근 사각형. */
function touchBorder(x, y, count, color){
  var sizes = count >= 3 ? [1.2, 1] : [1];
  ctx.save(); ctx.translate(x, y);
  ctx.strokeStyle = color; ctx.lineWidth = 3 * U;
  for (var si = 0; si < sizes.length; si++){
    var s = R / 4.46 * 1.1 * 1.2 * sizes[si], h = s / 2, rad = R / 12.5, gap = 0.3 * s;
    for (var k = 0; k < 4; k++){
      ctx.rotate(Math.PI / 2);
      ctx.beginPath(); ctx.moveTo(-h + rad, -h); ctx.lineTo(-gap / 2, -h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(gap / 2, -h); ctx.lineTo(h - rad, -h); ctx.arcTo(h, -h, h, -h + rad, rad); ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * TOUCH HOLD 는 네 조각이 서로 다른 색이고 대각선 방향에 놓여 마름모를 이룬다(터치는 정사각형).
 * 누르는 동안 4색의 굵은 마름모 테두리가 위 꼭짓점에서 시계 방향으로 차오른다. 색·크기는 실기 캡처.
 *   left: 남은 시간 비율(1 → 0). 음수면 아직 판정 전이라 테두리를 그리지 않는다.
 */
var TH_COLORS = ['#fd540d', '#f6ea02', '#21b270', '#07a2ee'];   // 오른쪽 위 → 오른쪽 아래 → 왼쪽 아래 → 왼쪽 위
function touchHoldNote(x, y, off, left){
  var d = touchDist(off);
  for (var k = 0; k < 4; k++) touchPiece(x, y, -Math.PI / 4 + k * Math.PI / 2, d, { c0: TH_COLORS[k], out: '#fff' }, false);
  touchDot(x, y, '#fafe00');
  if (left < 0) return;
  var prog = 4 * Math.max(0, Math.min(1, 1 - left));
  var half = TOUCH_L * Math.SQRT2, o = half * 1.26;
  var V = [[x, y - o], [x + o, y], [x, y + o], [x - o, y]];
  ctx.save();
  ctx.lineWidth = half * 0.34; ctx.lineCap = 'round';
  for (var j = 0; j < 4; j++){
    var e = Math.max(0, Math.min(1, prog - j));
    if (e <= 0) continue;
    var p0 = V[j], p1 = V[(j + 1) % 4];
    ctx.strokeStyle = TH_COLORS[j];
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p0[0] + (p1[0] - p0[0]) * e, p0[1] + (p1[1] - p0[1]) * e); ctx.stroke();
  }
  ctx.restore();
}

/**
 * 슬라이드 궤적. 판정원 둘레 1/64 간격으로 화살표를 늘어놓고, 별이 지나간 구역의 화살표부터 지운다.
 * 화살표는 실기처럼 모서리가 선 납작한 갈매기 무늬다(실기 캡처에서 잰 값: 폭 45.5U, 진행 방향 두께 16.3U,
 * 날개가 뒤로 12U 젖혀지고 날개 끝은 진행 방향과 나란히 잘린다). 단색이고 가는 어두운 가장자리만 있다.
 */
var ARW_HALF = 22.75 * U, ARW_LEN = 16.3 * U, ARW_SWEEP = 12 * U;
var C_ARROW_BREAK_2 = '#ffe81a';   // BREAK 슬라이드 화살표의 다른 쪽 날개(실기는 주황·노랑 두 색이다)
function chevronPath(x, y, ux, uy){
  var px = -uy, py = ux, f = (ARW_LEN + ARW_SWEEP) / 2;
  var a = f - ARW_SWEEP, b = a - ARW_LEN, c = f - ARW_LEN;
  ctx.beginPath();
  ctx.moveTo(x + ux * f, y + uy * f);
  ctx.lineTo(x + ux * a + px * ARW_HALF, y + uy * a + py * ARW_HALF);
  ctx.lineTo(x + ux * b + px * ARW_HALF, y + uy * b + py * ARW_HALF);
  ctx.lineTo(x + ux * c, y + uy * c);
  ctx.lineTo(x + ux * b - px * ARW_HALF, y + uy * b - py * ARW_HALF);
  ctx.lineTo(x + ux * a - px * ARW_HALF, y + uy * a - py * ARW_HALF);
  ctx.closePath();
}
/** 화살표의 왼쪽 날개(진행 방향 기준)만. BREAK 슬라이드의 두 색 화살표에 쓴다. */
function wingPath(x, y, ux, uy){
  var px = -uy, py = ux, f = (ARW_LEN + ARW_SWEEP) / 2;
  var a = f - ARW_SWEEP, b = a - ARW_LEN, c = f - ARW_LEN;
  ctx.beginPath();
  ctx.moveTo(x + ux * f, y + uy * f);
  ctx.lineTo(x + ux * a - px * ARW_HALF, y + uy * a - py * ARW_HALF);
  ctx.lineTo(x + ux * b - px * ARW_HALF, y + uy * b - py * ARW_HALF);
  ctx.lineTo(x + ux * c, y + uy * c);
  ctx.closePath();
}
function slideArrows(pc, passedLen, color, alpha, simHide){
  var arrows = pc.arrows;
  if (!arrows || !arrows.length) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineJoin = 'miter'; ctx.lineWidth = 1.6 * U; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.fillStyle = color;
  // 시작 쪽 화살표가 위에 오도록 끝에서부터 그린다(MajdataPlay 는 막대마다 정렬 순서를 하나씩 낮춘다).
  for (var i = arrows.length - 1; i >= 0; i--){
    var a = arrows[i];
    // 별이 그 구역에 들어선 순간 묶음 전체가 한 번에 사라진다. 간접이 켜져 있으면 판정이 진행된 데까지(simHide)가 사라진다
    if (simHide !== undefined ? a.d < simHide : pc.groupStarts[a.g] <= passedLen) continue;
    chevronPath(a.x, a.y, a.ux, a.uy);
    ctx.stroke(); ctx.fill();
    if (color === C_ARROW_BREAK){ wingPath(a.x, a.y, a.ux, a.uy); ctx.fillStyle = C_ARROW_BREAK_2; ctx.fill(); ctx.fillStyle = color; }
  }
  ctx.restore();
}

/**
 * 扇形(w) 전용. 겹겹이 놓인 꺾인 막대이고, 실기처럼 끝이 반듯하게 잘린 단색 막대다(두께 14.7U).
 * 사라지는 것은 화살표와 같은 구역 단위다.
 */
function wifiBars(pc, progress, color, alpha, simHide){
  if (!pc.bars) return;
  var w = 14.7 * U;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  for (var i = pc.bars.length - 1; i >= 0; i--){
    var b = pc.bars[i];
    if (simHide !== undefined ? i < simHide : b.gStart <= progress) continue;
    var q = b.pts;
    ctx.beginPath();
    ctx.moveTo(q[0].x, q[0].y); ctx.lineTo(q[1].x, q[1].y); ctx.lineTo(q[2].x, q[2].y);
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = w + 2.4 * U; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
    if (color === C_ARROW_BREAK){
      ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); ctx.lineTo(q[1].x, q[1].y);
      ctx.strokeStyle = C_ARROW_BREAK_2; ctx.stroke();
    }
  }
  ctx.restore();
}

// ── 필드 ───────────────────────────────────────────────────────────────────
/**
 * 배경을 maimai 의 센서 배치로 그린다 (실기에서 판정 라인 디자인을 "센서"로 뒀을 때의 그림).
 * 모양·수치는 실기 화면 캡처에서 잰 값이다(판정 링 반지름 대비). 배치는 가로·세로·대각선으로 대칭이다.
 *   E(사각 8개)   버튼 사이 각도, 중심 0.6456R. 꼭짓점이 중심을 향한 정사각형(외접 반지름 0.15R)
 *   B(칠각형 8개) 버튼 각도. 바깥 변만 레인에 수직이고 나머지 변은 45도 단위라, E·이웃 B 와 좁은 틈을 두고 맞물린다
 *   A(점선 8개)   버튼을 중심으로 한 반지름 0.333R 원과 ±13.7도 부채꼴이 겹친 구역. A 와 A 사이가 D 다
 *   C(가운데)는 실기 그림에도 테두리가 없다
 */
var SENS_B1 = [[0.3254, -0.5033], [0.1253, -0.5862], [0.0104, -0.4713], [0.0104, -0.3950], [0.1171, -0.2892], [0.2692, -0.2892], [0.3254, -0.3454]];
var SENS_E_R = 0.6456, SENS_E_A = 0.15, SENS_A_RAD = 0.333, SENS_A_HALF = 13.7 * Math.PI / 180;
// 부채꼴의 옆선이 원과 만나는 반지름, 그 점을 버튼에서 본 각(안쪽 방향 기준)
var SENS_A_IN = Math.cos(SENS_A_HALF) - Math.sqrt(SENS_A_RAD * SENS_A_RAD - Math.sin(SENS_A_HALF) * Math.sin(SENS_A_HALF));
var SENS_A_TH = Math.atan2(SENS_A_IN * Math.sin(SENS_A_HALF), 1 - SENS_A_IN * Math.cos(SENS_A_HALF));
/** 꼭짓점(R 배수, 중심 기준)을 이어 칠하고 테두리를 긋는다. */
function sensorPoly(pts){
  ctx.beginPath();
  for (var i = 0; i < pts.length; i++){
    if (i === 0) ctx.moveTo(CX + pts[i][0] * R, CY + pts[i][1] * R);
    else ctx.lineTo(CX + pts[i][0] * R, CY + pts[i][1] * R);
  }
  ctx.closePath();
  ctx.fill(); ctx.stroke();
}
function drawSensors(){
  var i, k, q;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,.035)';
  ctx.strokeStyle = 'rgba(255,255,255,.26)';
  ctx.lineWidth = Math.max(1, R * 0.004); ctx.lineJoin = 'miter';
  // B: 1번(오른쪽 위) 모양을 대각선으로 뒤집으면 2번이고, 그 둘을 90도씩 돌리면 나머지다
  for (q = 0; q < 4; q++){
    var c = Math.cos(q * Math.PI / 2), s = Math.sin(q * Math.PI / 2), b1 = [], b2 = [];
    for (k = 0; k < SENS_B1.length; k++){
      var x = SENS_B1[k][0], y = SENS_B1[k][1];
      b1.push([x * c - y * s, x * s + y * c]);
      b2.push([x * s - y * c, -x * c - y * s]);
    }
    sensorPoly(b1); sensorPoly(b2);
  }
  // E
  for (i = 1; i <= 8; i++){
    var da = ang(i) - Math.PI / 8, e = [];
    for (k = 0; k < 4; k++){
      var ea = da + k * Math.PI / 2;
      e.push([Math.cos(da) * SENS_E_R + Math.cos(ea) * SENS_E_A, Math.sin(da) * SENS_E_R + Math.sin(ea) * SENS_E_A]);
    }
    sensorPoly(e);
  }
  // A: 점선. 판정 링에서 안으로 들어와 버튼 둘레 원을 따라 돈 뒤 다시 링으로 나간다
  ctx.setLineDash([R * 0.002, R * 0.019]); ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.2, R * 0.006); ctx.strokeStyle = 'rgba(255,255,255,.3)';
  for (i = 1; i <= 8; i++){
    var a = ang(i), bx = CX + Math.cos(a) * R, by = CY + Math.sin(a) * R;
    ctx.beginPath();
    ctx.moveTo(CX + Math.cos(a - SENS_A_HALF) * R, CY + Math.sin(a - SENS_A_HALF) * R);
    for (k = 0; k <= 14; k++){
      var ta = a + Math.PI + SENS_A_TH - 2 * SENS_A_TH * k / 14;
      ctx.lineTo(bx + Math.cos(ta) * SENS_A_RAD * R, by + Math.sin(ta) * SENS_A_RAD * R);
    }
    ctx.lineTo(CX + Math.cos(a + SENS_A_HALF) * R, CY + Math.sin(a + SENS_A_HALF) * R);
    ctx.stroke();
  }
  ctx.restore();
}

function drawField(){
  ctx.clearRect(0, 0, 920, 920);
  ctx.beginPath(); ctx.arc(CX, CY, R + 30, 0, TAU);
  ctx.fillStyle = FIELD_BG; ctx.fill();
  drawSensors();
  drawSimSensors();
  // 판정 링과 버튼. 타이밍을 읽는 기준이라 센서 위에 남겨 둔다.
  ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = Math.max(1.5, R * 0.012);
  ctx.beginPath(); ctx.arc(CX, CY, R, 0, TAU); ctx.stroke();
  for (var j = 1; j <= 8; j++){
    var p = btn(j);
    ctx.beginPath(); ctx.arc(p.x, p.y, R * 0.026, 0, TAU);
    ctx.fillStyle = '#fff'; ctx.fill();
  }
}

// ── 간접 ───────────────────────────────────────────────────────────────────
// 슬라이드를 처리하는 손이 다른 슬라이드의 센서를 지나가면 그 슬라이드의 궤적도 같이 지워진다(간접).
// 서버가 채보 전체의 슬라이드 판정을 돌린 결과(DATA.sim, chartSim.ts)가 실려 있으면 기본으로 켜져서,
// 궤적이 별의 위치가 아니라 판정이 진행된 만큼 사라진다(웹 플레이어·GIF·영상). 결과가 없는 화면에서는 예전처럼 별을 따라 사라진다.
// simSensors 를 켜면 그때 눌린 센서가 파랗게 빛난다(기본 꺼짐).
var SIM = DATA.sim || null;
var simOn = !!SIM, simSensors = false;
var SIM_BY = {}, SIM_MAX_PRESS = 0;
if (SIM){
  for (var _s = 0; _s < SIM.slides.length; _s++) SIM_BY[SIM.slides[_s].n + ':' + SIM.slides[_s].k] = SIM.slides[_s];
  for (var _p = 0; _p < SIM.presses.length; _p++) SIM_MAX_PRESS = Math.max(SIM_MAX_PRESS, SIM.presses[_p][2] - SIM.presses[_p][1]);
}
/** 그 슬라이드의 궤적이 지금 어디까지 사라졌는지(호 길이, 扇形은 막대 수). */
function simHideAt(sl){
  var v = 0;
  for (var i = 0; i < sl.hides.length && sl.hides[i][0] <= t; i++) v = sl.hides[i][1];
  return v;
}
// 센서 영역(판정 링 반지름 배수의 꼭짓점). 번호는 chartSim.ts SENSORS 와 같다: A1~8, B1~8, C, D1~8, E1~8
var SENS_C_A = 0.264;   // 가운데 C 는 위아래·좌우 변이 반듯한 팔각형(중심에서 변까지의 거리)
var SENSOR_SHAPES = (function(){
  var out = [], i, k, q;
  function arcPts(cx, cy, r, a0, a1, n){ var p = []; for (var j = 0; j <= n; j++){ var a = a0 + (a1 - a0) * j / n; p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return p; }
  for (i = 1; i <= 8; i++){
    var a = ang(i);
    var pts = arcPts(0, 0, 1, a - SENS_A_HALF, a + SENS_A_HALF, 6);
    out[i - 1] = pts.concat(arcPts(Math.cos(a), Math.sin(a), SENS_A_RAD, a + Math.PI - SENS_A_TH, a + Math.PI + SENS_A_TH, 10));
  }
  for (q = 0; q < 4; q++){
    var c = Math.cos(q * Math.PI / 2), s = Math.sin(q * Math.PI / 2), b1 = [], b2 = [];
    for (k = 0; k < SENS_B1.length; k++){
      var x = SENS_B1[k][0], y = SENS_B1[k][1];
      b1.push([x * c - y * s, x * s + y * c]); b2.push([x * s - y * c, -x * c - y * s]);
    }
    out[8 + 2 * q] = b1; out[8 + 2 * q + 1] = b2;
  }
  var ca = SENS_C_A, ck = ca * Math.tan(Math.PI / 8);
  out[16] = [[-ck, -ca], [ck, -ca], [ca, -ck], [ca, ck], [ck, ca], [-ck, ca], [-ca, ck], [-ca, -ck]];
  for (i = 1; i <= 8; i++){
    var da = ang(i) - Math.PI / 8, half = Math.PI / 8 - SENS_A_HALF;
    out[16 + i] = arcPts(0, 0, 1, da - half, da + half, 4).concat(arcPts(0, 0, SENS_A_IN, da + half, da - half, 4));
    var e = [];
    for (k = 0; k < 4; k++) e.push([Math.cos(da) * SENS_E_R + Math.cos(da + k * Math.PI / 2) * SENS_E_A, Math.sin(da) * SENS_E_R + Math.sin(da + k * Math.PI / 2) * SENS_E_A]);
    out[24 + i] = e;
  }
  return out;
})();
/** 지금 눌린 센서를 파랗게 밝힌다(simSensors 를 켰을 때만). */
function drawSimSensors(){
  if (!simSensors || !SIM) return;
  var P = SIM.presses, lo = 0, hi = P.length, seen = {}, i, j;
  while (lo < hi){ var m = (lo + hi) >> 1; if (P[m][1] <= t) lo = m + 1; else hi = m; }
  ctx.save();
  ctx.fillStyle = 'rgba(40,140,255,.36)'; ctx.strokeStyle = 'rgba(120,195,255,.9)';
  ctx.lineWidth = 1.6 * U; ctx.lineJoin = 'round';
  for (i = lo - 1; i >= 0 && P[i][1] >= t - SIM_MAX_PRESS - 1; i--){
    if (P[i][2] <= t || seen[P[i][0]]) continue;
    seen[P[i][0]] = 1;
    var pts = SENSOR_SHAPES[P[i][0]];
    if (!pts) continue;
    ctx.beginPath();
    for (j = 0; j < pts.length; j++){
      var p = mir({ x: CX + pts[j][0] * R, y: CY + pts[j][1] * R });
      if (j === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

// ── 상태 ───────────────────────────────────────────────────────────────────
var END = CHART.durationMs + 1500;
// 0박부터 시작하는 보면은 첫 탭이 곧장 판정선에 있어 보기 어렵다. 첫 노트가
// 1마디 안에 있으면 그만큼 앞에서(음수 t) 시작해 최소 1마디의 여유를 준다.
// GIF 는 매 프레임 t 를 직접 지정하므로 이 초기값에 영향받지 않는다. 오디오를
// 붙여 재생하면 t 가 오디오에 끌려가 리드인은 자연히 생략된다(원하는 동작).
var FIRST_MS = NOTES.length ? NOTES[0].timeMs : 0;
var MEASURE_MS = 4 * 60000 / (CHART.bpm || 120);
var LEADIN = Math.max(0, MEASURE_MS - FIRST_MS);
// 타임라인 시작점. 리드인이 있으면 음수다. seek/진행바/화살표 모두 이 값을
// 왼쪽 끝으로 삼아, 맨 앞으로 돌려도 리드인이 유지된다.
var T0 = -LEADIN;
var t = T0, playing = false, last = 0;
var rate = 1, speedIdx = 6.5, sound = true, guide = true;
// 슬라이드 속도(실기의 "슬라이드 표시 타이밍"): 궤적이 뜨는 때를 노트 속도와 따로 앞뒤로 옮긴다. 단위는 초, 기본 0.
// + 는 늦게, - 는 일찍 뜬다(MajdataPlay 의 SlideFadeInOffset 과 같다).
var slideSpeed = 0;
// rAF 의 now 는 "지금 합성 중인 프레임" 시각이고 그 내용은 다음 vsync 에 나온다.
// 그래서 t 기준으로 그리면 화면에는 늘 한 프레임 늦게 보인다. 실측한 프레임
// 간격만큼 미리 그려 그 지연을 없앤다. userOffset 은 사용자가 더 미세 조정하는 값.
var frameMs = 16.7, userOffset = 0;

// 같은 타이밍의 링 노트들은 maimai 에서 노란 선으로 이어진다(EACH 표시).
var EACH_LINKS = (function(){
  var by = {}, out = [];
  for (var i = 0; i < NOTES.length; i++){
    var n = NOTES[i];
    if (n.type === 'touch' || n.type === 'touchHold') continue;
    var k = String(n.timeMs);
    if (!by[k]) by[k] = [];
    by[k].push(n);
  }
  for (var k2 in by) if (by[k2].length >= 2) out.push(by[k2]);
  return out;
})();

// 프레임마다 전 노트를 여러 번 훑으면 물량 채보에서 그대로 프레임이 떨어진다.
// 노트가 시각순이므로 지금 보일 수 있는 구간만 이진 탐색으로 잘라 쓴다.
var TIMES = NOTES.map(function(n){ return n.timeMs; });
var MAX_SPAN = (function(){
  var m = 0;
  for (var i = 0; i < NOTES.length; i++){
    var n = NOTES[i], e = n.durationMs || 0;
    for (var k = 0; n.slides && k < n.slides.length; k++){
      var b = n.slides[k];
      if (b.delayMs + b.durationMs > e) e = b.delayMs + b.durationMs;
    }
    if (e > m) m = e;
  }
  return m;
})();
function firstAtOrAfter(v){
  var lo = 0, hi = TIMES.length;
  while (lo < hi){ var mid = (lo + hi) >> 1; if (TIMES[mid] < v) lo = mid + 1; else hi = mid; }
  return lo;
}

var soundIdx = 0;
var actx = null, audioEl = null, audioReady = false, audioWarm = false;
// 오디오 컨텍스트를 준비한다. 처음엔 거의 안 들리는 톤을 한 번 흘려 출력
// 파이프라인을 깨워, 첫 가이드음이 느리게 나오는 콜드 스타트를 없앤다.
// 반드시 재생 버튼 같은 사용자 제스처에서 먼저 부른다.
function ensureAudio(){
  if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
  // 타격음 파일을 미리 받아 둔다(chartSound.ts SOUND_JS 가 같이 실려 있을 때).
  if (typeof carolLoadHits === 'function') carolLoadHits(actx);
  if (!audioWarm){
    var wg = actx.createGain(); wg.gain.value = 0.0001;
    var wo = actx.createOscillator(); wo.connect(wg); wg.connect(actx.destination);
    wo.start(); wo.stop(actx.currentTime + 0.03);
    audioWarm = true;
  }
  return actx;
}
function click(kind, isEx, note){
  if (!sound) return;
  ensureAudio();
  // 타격음(chartSound.ts SOUND_JS: TOUCH 는 박수 합성음, 나머지는 hit.wav). 파일을 아직 못 받았으면 아래 비프로 대신한다.
  if (typeof carolPlayHit === 'function' && carolPlayHit(actx, kind, isEx, note)) return;
  var hv = typeof CAROL_HIT !== 'undefined' ? CAROL_HIT.volume : 1;
  if (!(hv > 0)) return;
  var o = actx.createOscillator(), g = actx.createGain();
  var f = kind === 'break' ? 1500 : kind === 'slide' ? 720 : 1050;
  if (isEx) f *= 1.5;   // EX 노트는 가이드음을 한 옥타브 반 높게
  o.frequency.value = f;
  o.type = 'square';
  g.gain.setValueAtTime(0.14 * hv, actx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0008, actx.currentTime + 0.05);
  o.connect(g); g.connect(actx.destination);
  o.start(); o.stop(actx.currentTime + 0.055);
}

function frame(now){
  if (playing){
    var raw = now - last;
    if (raw > 4 && raw < 40) frameMs = frameMs * 0.9 + raw * 0.1;
    var dt = Math.min(120, raw) * rate;
    last = now;
    var prev = t;
    if (audioReady && !audioEl.paused) t = audioEl.currentTime * 1000;
    else t += dt;
    // 지나간 노트를 가리키는 포인터만 앞으로 민다 (매 프레임 전체를 훑지 않는다)
    if (t < prev) soundIdx = firstAtOrAfter(t);
    while (soundIdx < NOTES.length && NOTES[soundIdx].timeMs <= t){
      var sn = NOTES[soundIdx];
      // 세 번째 인자(노트)는 효과음을 노트 종류별로 고르는 쪽(효과음 비교 페이지 등)이 쓴다.
      if (sn.timeMs > prev) click(sn.isBreak ? 'break' : sn.type === 'slide' ? 'slide' : 'tap', sn.isEx, sn);
      soundIdx++;
    }
    if (t >= END) { t = END; pause(); }
  }
  draw();
  requestAnimationFrame(frame);
}

function draw(){
  // 표시 지연 보정: 화면에 나오는 시점 기준으로 그린다.
  var logical = t;
  t += frameMs + userOffset;
  drawNotes();
  t = logical;
  drawHudCanvas();
  paintBar();
}
function drawNotes(){
  drawField();
  var ap = approachMs();
  var spin = t / 260;
  var i, n, st, k;
  // 지금 화면에 나올 수 있는 노트 구간 [lo, hi).
  var lo = firstAtOrAfter(t - MAX_SPAN - FLASH_MS - 50);
  var hi = firstAtOrAfter(t + ap + 1);

  // 겹치는 순서는 MajdataPlay 의 NoteLayer 를 따른다(뒤 → 앞):
  //   슬라이드 궤적 → 궤적 위를 흐르는 별 → 레인 안내 호·EACH 호 → 탭·홀드·슬라이드 머리 → 터치 → 판정 이펙트
  // 같은 층 안에서는 먼저 오는 노트가 위에 오도록 뒤에서부터 그린다.

  // 1) 슬라이드 궤적 — 별이 닿기 한참 전부터 옅게 떠오르고, 착지 직전 또렷해진다
  for (i = hi - 1; i >= lo; i--){
    n = NOTES[i];
    if (n.type !== 'slide') continue;
    // 궤적이 뜨기 시작하는 때 = 별 판정 시각 - (노트 속도에 따른 앞당김) + 슬라이드 속도. 별이 닿기 50ms 전에는 또렷해져 있어야 하므로,
    // 그 사이가 0.2초보다 짧으면 그만큼만 걸려 밝아지고, 아예 그 뒤로 밀리면 뜨는 순간 바로 또렷하다(SlideDrop.cs 의 FadeIn 계산).
    var fadeStart = n.timeMs - slideFadeMs() + slideSpeed * 1000;
    if (t < fadeStart || !guide) continue;
    var fullAt = n.timeMs - SLIDE_FULL_MS, fadeDur = Math.max(0, Math.min(SLIDE_FADE_MS, fullAt - fadeStart));
    for (k = 0; k < n.slides.length; k++){
      var b = n.slides[k];
      var s0 = n.timeMs + b.delayMs, s1 = s0 + b.durationMs;
      var sim = simOn && SIM ? SIM_BY[n.__idx + ':' + k] : null;
      // 간접이 켜져 있으면 판정이 날 때까지(늦으면 별이 닿은 뒤에도) 궤적이 남는다
      if (sim ? (sim.judgedMs >= 0 && t >= sim.judgedMs) : t > s1 + 80) continue;
      var pc = cachedPath(n, k);
      var passed = 0, alpha;
      if (t >= s0){ passed = slideProgressLen(pc, b, t - s0); alpha = 1; }
      else if (t >= fullAt) alpha = 1;
      else alpha = fadeDur > 0 ? 0.55 * Math.min(1, (t - fadeStart) / fadeDur) : 0.55;
      var acol = b.isBreak ? C_ARROW_BREAK : n.slideEach ? C_ARROW_EACH : C_ARROW;
      var total = pc.len[pc.len.length - 1] || 1;
      if (sim){
        if (pc.isWifi) wifiBars(pc, 0, acol, alpha, simHideAt(sim));
        else slideArrows(pc, 0, acol, alpha, simHideAt(sim));
      } else if (pc.isWifi) wifiBars(pc, passed / total, acol, alpha);
      else slideArrows(pc, passed, acol, alpha);
    }
  }

  // 2) 궤적 위를 흐르는 별 — 궤적 바로 위, 다른 노트보다는 아래
  //    머리가 판정선에 닿은 뒤 출발할 때까지는 그 자리에서 진행 방향을 향한 채 0.5 → 1.5 배로 커지며 또렷해진다
  //    (MajdataPlay SingleSlideBase 의 Scaling 단계. 실기처럼 이때는 돌지 않는다)
  for (i = hi - 1; i >= lo; i--){
    n = NOTES[i];
    if (n.type !== 'slide') continue;
    var scol = colorOf(n);
    for (k = 0; k < n.slides.length; k++){
      var b2 = n.slides[k];
      var m0 = n.timeMs + b2.delayMs, m1 = m0 + b2.durationMs;
      if (t < n.timeMs || t > m1) continue;
      var pc2 = cachedPath(n, k);
      var scol2 = b2.isBreak ? C_BREAK : scol;
      if (t < m0){
        if (n.starless) continue;
        var wf = b2.delayMs > 0 ? (t - n.timeMs) / b2.delayMs : 1;
        var wp = atLen(pc2.pts, pc2.len, 0);
        ctx.save(); ctx.globalAlpha = wf;
        starNote(wp.x, wp.y, STAR_R * (0.5 + wf) / 1.5, scol2, starAngle(pc2.pts, pc2.len, 0));
        ctx.restore();
        continue;
      }
      var mLen = slideProgressLen(pc2, b2, t - m0);
      var mp = atLen(pc2.pts, pc2.len, mLen);
      starNote(mp.x, mp.y, STAR_R, scol2, starAngle(pc2.pts, pc2.len, mLen));
      // 扇形(w)은 별이 세 갈래로 동시에 흐른다 (WifiDrop 의 star_slide[0..2])
      var pf = Math.max(0, Math.min(1, (t - m0) / (b2.durationMs || 1)));
      for (var fi = 0; fi < pc2.fans.length; fi++){
        var fp = pc2.fans[fi], ftot = fp.len[fp.len.length - 1];
        var q0 = atLen(fp.pts, fp.len, ftot * pf);
        starNote(q0.x, q0.y, STAR_R, scol2, starAngle(fp.pts, fp.len, ftot * pf));
      }
    }
  }

  // 3) 레인 안내 호 — 노트마다 하나씩 붙어서 함께 커진다 (MajdataView 의 tapLine)
  for (i = hi - 1; i >= lo; i--){
    n = NOTES[i];
    if (n.type === 'touch' || n.type === 'touchHold') continue;
    st = fall(n.timeMs - t, ap);
    if (st){
      if (st.grow > 0.3) laneArc(n.pos, st.rf, n.isEach ? C_EACH : colorOf(n));
    } else if (n.type === 'hold' && t <= n.timeMs + (n.durationMs || 0)){
      // 홀드는 누르고 있는 동안 레인 호가 판정선에 남는다
      laneArc(n.pos, 1, n.isEach ? C_EACH : colorOf(n));
    }
  }
  //    EACH 연결 호 — 두 노트 사이를 원을 따라 잇고 함께 커진다(레인 호보다 위)
  for (i = 0; i < EACH_LINKS.length; i++){
    var grp = EACH_LINKS[i];
    st = fall(grp[0].timeMs - t, ap);
    if (!st || st.grow <= 0.3) continue;
    for (var e = 0; e < grp.length - 1; e++) eachArc(grp[e].pos, grp[e + 1].pos, st.rf);
  }

  // 4) 탭·홀드·슬라이드 머리 — 한 층에서 시각 순서대로 겹친다
  for (i = hi - 1; i >= lo; i--){
    n = NOTES[i];
    if (n.type === 'hold') drawHoldNote(n, ap, spin);
    else if (n.type === 'tap') drawTapNote(n, ap, spin);
    else if (n.type === 'slide') drawSlideHead(n, ap, spin);
  }

  // 5) TOUCH / TOUCH HOLD — 탭 층보다 위
  //    같은 센서에 터치가 겹쳐 오면 먼저 테두리를 두른다
  var stack = {};
  for (i = lo; i < hi; i++){
    n = NOTES[i];
    if (n.type !== 'touch' || n.timeMs - t <= 0 || !touchFall(n.timeMs - t)) continue;
    var sk = n.area + n.pos;
    if (!stack[sk]) stack[sk] = { n: n, count: 0 };
    stack[sk].count++;
  }
  for (var key in stack){
    if (stack[key].count < 2) continue;
    var bn = stack[key].n, bpt = touchPt(bn.area, bn.pos);
    touchBorder(bpt.x, bpt.y, stack[key].count, colorOf(bn));
  }
  for (i = hi - 1; i >= lo; i--){
    n = NOTES[i];
    if (n.type !== 'touch' && n.type !== 'touchHold') continue;
    var tail = n.type === 'touchHold' ? (n.durationMs || 0) : 0;
    var lead = n.timeMs - t, over = t - (n.timeMs + tail);
    if (over >= 0) continue;
    var tp = touchPt(n.area, n.pos);
    if (lead > 0){
      var tf = touchFall(lead);
      if (!tf) continue;
      ctx.save(); ctx.globalAlpha = tf.alpha;
      if (tail > 0) touchHoldNote(tp.x, tp.y, tf.off, tf.moving ? 1 : -1);
      else touchNote(tp.x, tp.y, tf.off, colorOf(n));
      ctx.restore();
    } else if (tail > 0){
      touchHoldNote(tp.x, tp.y, touchFall(0).off, -over / tail);
    }
  }

  // 6) 판정 이펙트 — 모든 노트 위
  for (i = hi - 1; i >= lo; i--) drawHitEffect(NOTES[i]);
}

/** HOLD — 머리·꼬리가 각자 커지고, 둘 사이가 몸통이 된다 */
function drawHoldNote(n, ap, spin){
  var hold = n.durationMs || 0;
  var hLead = n.timeMs - t, tLead = n.timeMs + hold - t;
  if (hLead > ap || tLead < 0) return;
  var hs = fall(hLead, ap), ts = fall(tLead, ap);
  var headRf = hs ? hs.rf : 1;
  var tailRf = ts ? ts.rf : (tLead > ap ? SPAWN_R : 1);
  if (tailRf > headRf) tailRf = headRf;
  // 몸통 폭은 머리 쪽 성장률을 따른다. 떠오르는 동안에는 머리와 꼬리가 같은
  // 자리라 작은 육각형이 커지기만 하고, 다 커진 뒤부터 길이가 늘어난다.
  var sc = hs ? Math.max(0, Math.min(1, hs.grow)) : 1;
  if (sc <= 0.02) return;
  var cap = HOLD_CAP * sc;
  holdBody(n.pos, headRf, tailRf, cap, cap, colorOf(n), n.isEx);
}

/** TAP (별 모양 탭 포함) */
function drawTapNote(n, ap, spin){
  var st = fall(n.timeMs - t, ap);
  if (!st) return;
  var col = colorOf(n);
  var p = rayPt(n.pos, R * st.rf), sz = NOTE_R * st.grow;
  if (n.starTap){
    var srot = n.starTap === 2 ? spin * 2 : 0;
    if (n.isEx) exStar(p.x, p.y, STAR_R * st.grow, col, srot);
    starNote(p.x, p.y, STAR_R * st.grow, col, srot);
  } else {
    if (n.isEx) exRing(p.x, p.y, sz, col);
    noteDonut(p.x, p.y, sz, col);
  }
}

/** 슬라이드 머리 — 판정선까지 나가는 별. 착지한 뒤 출발을 기다리는 별은 흐르는 별 층에서 그린다. */
function drawSlideHead(n, ap, spin){
  if (n.starless || t >= n.timeMs) return;
  var st = fall(n.timeMs - t, ap);
  if (!st) return;
  var scol = colorOf(n);
  var sp = rayPt(n.pos, R * st.rf);
  if (n.plainStar){
    if (n.isEx) exRing(sp.x, sp.y, NOTE_R * st.grow, scol);
    noteDonut(sp.x, sp.y, NOTE_R * st.grow, scol);
    return;
  }
  // 별 탭은 판정선으로 나오는 동안 시계 방향으로 돈다. 빠르기는 슬라이드가 흐르는 빠르기에 비례하고 초당 3바퀴를 넘지 않는다
  // (MajdataPlay NoteLoader.UpdateStarRotateSpeed: 속도 0.00348 단위/ms 일 때 초당 68.55°, 판정 링 반지름 = 4.8 단위).
  // 한 박자에 지름을 가로지르는 슬라이드가 BPM 120 에서 초당 한 바퀴쯤이다.
  var pc0 = cachedPath(n, 0);
  var lenU = (pc0.len[pc0.len.length - 1] || 0) / R * MJ_R;
  var degPerSec = Math.min(1080, 68.54838709677419 * (lenU / (n.slides[0].durationMs || 1)) / 0.0034803742562305);
  var elapsedSec = Math.max(0, (t - (n.timeMs - ap)) / 1000);   // 등장(판정시각-접근시간) 이후 경과
  var starSpin = degPerSec * Math.PI / 180 * elapsedSec;
  if (n.isEx) exStar(sp.x, sp.y, STAR_R * st.grow, scol, starSpin, n.starDouble);
  starNote(sp.x, sp.y, STAR_R * st.grow, scol, starSpin, n.starDouble);
}

/** 판정 순간의 파열(탭·홀드 머리/꼬리·슬라이드 머리·터치)과 터치 불꽃. */
function drawHitEffect(n){
  var col = colorOf(n), dt = t - n.timeMs, p;
  if (n.type === 'touch' || n.type === 'touchHold'){
    var over = dt - (n.type === 'touchHold' ? (n.durationMs || 0) : 0);
    if (over < 0 || over > FLASH_MS) return;
    var tp = touchPt(n.area, n.pos), tsz = TOUCH_L, fw = over / FLASH_MS;
    ctx.save();
    hitFlash(tp.x, tp.y, tsz * 1.2, col, fw);
    if (n.hasFirework){
      ctx.globalAlpha = 1 - fw;
      ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 3;
      for (var f2 = 0; f2 < 8; f2++){
        var fa = f2 * Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(tp.x + Math.cos(fa)*tsz*(1 + fw*1.6), tp.y + Math.sin(fa)*tsz*(1 + fw*1.6));
        ctx.lineTo(tp.x + Math.cos(fa)*tsz*(1.6 + fw*2.4), tp.y + Math.sin(fa)*tsz*(1.6 + fw*2.4));
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }
  if (n.type === 'slide' && n.starless) return;
  // 탭은 판정 시각 그 프레임까지는 노트를 그리므로 파열은 그 뒤부터(같은 프레임에 겹치면 노트가 뭉개져 보인다)
  if ((n.type === 'tap' ? dt > 0 : dt >= 0) && dt <= FLASH_MS){
    p = btn(n.pos);
    hitFlash(p.x, p.y, NOTE_R * (n.type === 'slide' ? 1.2 : 1.1), col, dt / FLASH_MS);
  }
  if (n.type === 'hold'){
    var td = dt - (n.durationMs || 0);
    if (td >= 0 && td <= FLASH_MS){
      p = btn(n.pos);
      hitFlash(p.x, p.y, NOTE_R * 1.1, col, td / FLASH_MS);
    }
  }
}

// ── 컨트롤 ─────────────────────────────────────────────────────────────────
var ppEl = document.getElementById('pp'), fillEl = document.getElementById('fill'), curEl = document.getElementById('cur');
function fmt(ms){
  var s = Math.max(0, Math.floor(ms/1000));
  return Math.floor(s/60) + ':' + String(s%60).padStart(2,'0');
}
function paintBar(){
  var frac = Math.max(0, Math.min(1, (t - T0) / (END - T0)));
  fillEl.style.width = (frac * 100) + '%';
  curEl.textContent = fmt(t);
  if (densPlay) densPlay.style.left = (frac * 100) + '%';
  if (HUD_ON) paintHud();
}

// 화면 구석 정보(웹 플레이어): 지금 BPM, 지금 구간의 분할(비트), 지나간 노트 수.
// 글자를 넣을 요소가 없는 화면(Activity·GIF·영상)에서는 아무것도 하지 않는다.
var hudBpm = document.getElementById('hudBpm'), hudDiv = document.getElementById('hudDiv'), hudNotes = document.getElementById('hudNotes');
var HUD_ON = !!(hudBpm && hudBpm.nodeType === 1);
var BPM_EVENTS = (CHART.bpmEvents && CHART.bpmEvents.length) ? CHART.bpmEvents : [{ beat: 0, timeMs: 0, bpm: CHART.bpm || 120 }];
/** 그 시각에 적용되는 BPM 구간(첫 구간 앞이면 첫 구간). */
function bpmEventAt(ms){
  var lo = 0, hi = BPM_EVENTS.length - 1;
  while (lo < hi){ var m = (lo + hi + 1) >> 1; if (BPM_EVENTS[m].timeMs <= ms) lo = m; else hi = m - 1; }
  return BPM_EVENTS[lo];
}
// 노트 수는 통계(TOTAL)와 같은 기준으로 센다: 슬라이드는 궤적마다 끝나는 시각에 하나, 머리 별은 BREAK 일 때만.
var JUDGE_TIMES = (function(){
  var out = [];
  for (var i = 0; i < NOTES.length; i++){
    var n = NOTES[i];
    if (n.type === 'slide'){
      for (var k = 0; k < (n.slides || []).length; k++) out.push(n.timeMs + n.slides[k].delayMs + n.slides[k].durationMs);
      if (n.isBreak) out.push(n.timeMs);
    } else out.push(n.timeMs);
  }
  out.sort(function(a, b){ return a - b; });
  return out;
})();
// 지금 구간의 분할("16비트"): 채보에 적힌 {N} 그대로다(파서가 divEvents 로 넘긴다). 칸을 건너뛴 구간을 따져 고치지 않는다.
// {#초} 로 적은 구간과 분할 정보가 없는 옛 저장본은 0(표시는 '-').
var DIV_EVENTS = CHART.divEvents || [];
function divAt(ms){
  if (!DIV_EVENTS.length) return 0;
  var lo = 0, hi = DIV_EVENTS.length - 1;
  while (lo < hi){ var m = (lo + hi + 1) >> 1; if (DIV_EVENTS[m].timeMs <= ms) lo = m; else hi = m - 1; }
  return DIV_EVENTS[lo].div;
}
/** 지금 시각의 구석 정보: BPM 글자, 분할(비트), 지나간 노트 수. */
function hudValues(){
  var ev = bpmEventAt(t);
  var lo = 0, hi = JUDGE_TIMES.length;
  while (lo < hi){ var m = (lo + hi) >> 1; if (JUDGE_TIMES[m] <= t) lo = m + 1; else hi = m; }
  return { bpm: String(Math.round(ev.bpm * 100) / 100), div: divAt(t), notes: lo };
}
var hudLast = '';
function paintHud(){
  var v = hudValues();
  var key = v.bpm + '|' + v.div + '|' + v.notes;
  if (key === hudLast) return;
  hudLast = key;
  hudBpm.textContent = v.bpm;
  if (hudDiv) hudDiv.textContent = v.div ? String(v.div) : '-';
  if (hudNotes) hudNotes.textContent = String(v.notes);
}
// GIF·영상에는 페이지 요소가 없으므로 같은 정보를 캔버스 네 귀퉁이(판정 원 바깥의 빈 자리)에 직접 쓴다.
// hudCanvas 는 그리는 쪽(서버 렌더·브라우저 GIF 워커)이 켠다. 웹 플레이어·Activity 화면에서는 끄고 페이지 요소로 보여 준다.
// HUD_FONT 는 서버에서 등록한 글꼴 이름으로 바꿔 쓴다(서버에는 시스템 글꼴이 없다).
var hudCanvas = false;
var HUD_FONT = 'Pretendard, "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
function drawHudCanvas(){
  if (!hudCanvas) return;
  var v = hudValues(), pad = 16, big = 32, small = 22, gap = 8;
  var INK = '#f2edef', DIM = '#8a8087';
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  function seg(text, x, y, size, color, bold){
    ctx.font = (bold ? '700 ' : '500 ') + size + 'px ' + HUD_FONT;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    return ctx.measureText(text).width;
  }
  // 왼쪽 위: BPM
  ctx.textAlign = 'left';
  var x = pad + seg('BPM', pad, pad + big, small, DIM, false) + gap;
  seg(v.bpm, x, pad + big, big, INK, true);
  // 오른쪽 위: 노트 수(오른쪽 끝에서부터 거꾸로 쓴다)
  ctx.textAlign = 'right';
  var total = ' / ' + JUDGE_TIMES.length;
  x = 920 - pad - seg(v.notes + total, 920 - pad, pad + big, big, INK, true) - gap;
  seg('노트', x, pad + big, small, DIM, false);
  // 왼쪽 아래: 비트
  ctx.textAlign = 'left';
  x = pad + seg(v.div ? String(v.div) : '-', pad, 920 - pad - 6, big, INK, true) + 4;
  seg('비트', x, 920 - pad - 6, small, DIM, false);
  ctx.restore();
}

// 구간별 노트 밀도 그래프(웹 플레이어의 탐색 막대 위). 가로축은 탐색 막대와 같아서 누른 자리로 바로 간다.
// 막대는 아래부터 탭·홀드(분홍) / 슬라이드(파랑) / 터치(하늘) / BREAK(주황)을 쌓는다. 그래프 캔버스가 있는 화면에서만 그린다.
var densEl = document.getElementById('dens'), densPlay = document.getElementById('densPlay');
if (densPlay && densPlay.nodeType !== 1) densPlay = null;
var DENS_COLORS = [C_TAP, C_STAR, TOUCH_PAL.dot, C_BREAK];   // 터치는 슬라이드의 파랑과 가려지게 터치 가운데 점의 하늘색
function densKind(n){ return n.isBreak ? 3 : n.type === 'slide' ? 1 : (n.type === 'touch' || n.type === 'touchHold') ? 2 : 0; }
function drawDensity(){
  if (!densEl || typeof densEl.getContext !== 'function') return;
  var w = densEl.clientWidth, h = densEl.clientHeight;
  if (!w || !h) return;
  var dpr = window.devicePixelRatio || 1;
  var pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (densEl.width !== pw) densEl.width = pw;
  if (densEl.height !== ph) densEl.height = ph;
  var g = densEl.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  var span = END - T0, step = 3, count = Math.max(1, Math.floor(w / step)), bw = w / count;
  var bins = [], max = 0, i, k;
  for (i = 0; i < count; i++) bins.push([0, 0, 0, 0]);
  for (i = 0; i < NOTES.length; i++){
    var bi = Math.floor((NOTES[i].timeMs - T0) / span * count);
    if (bi >= 0 && bi < count) bins[bi][densKind(NOTES[i])]++;
  }
  for (i = 0; i < count; i++) max = Math.max(max, bins[i][0] + bins[i][1] + bins[i][2] + bins[i][3]);
  // 시간 눈금: 글자가 겹치지 않는 가장 촘촘한 간격
  var top = 14, cs = window.getComputedStyle ? window.getComputedStyle(densEl) : null;
  var gaps = [15000, 30000, 60000, 120000, 300000], gap = gaps[gaps.length - 1];
  for (i = 0; i < gaps.length; i++) if (gaps[i] / span * w >= 46){ gap = gaps[i]; break; }
  g.font = '10px ' + ((cs && cs.fontFamily) || 'sans-serif'); g.textAlign = 'center'; g.textBaseline = 'top';
  g.fillStyle = (cs && cs.color) || '#8a8087';
  for (var ms = gap; ms < END; ms += gap){
    var x = (ms - T0) / span * w;
    g.globalAlpha = 0.3; g.fillRect(Math.round(x), top, 1, h - top);
    g.globalAlpha = 1; g.fillText(fmt(ms), Math.max(13, Math.min(w - 13, x)), 2);
  }
  if (!max) return;
  for (i = 0; i < count; i++){
    var y = h;
    for (k = 0; k < 4; k++){
      var bh = bins[i][k] / max * (h - top - 2);
      if (bh <= 0) continue;
      g.fillStyle = DENS_COLORS[k]; g.fillRect(i * bw, y - bh, Math.max(1, bw - 1), bh);
      y -= bh;
    }
  }
}
drawDensity();
// 폭이 바뀌면 다시 그린다(처음에 화면이 가려져 폭이 0 이었던 경우도 여기서 잡힌다)
if (densEl && window.ResizeObserver && densEl.nodeType === 1) new window.ResizeObserver(drawDensity).observe(densEl);
else if (densEl && window.addEventListener) window.addEventListener('resize', drawDensity);
// 범례의 색 칸은 그래프와 같은 색을 여기서 칠한다(색 값을 페이지에 한 번 더 적지 않으려고).
if (typeof document.querySelectorAll === 'function'){
  var densKeys = document.querySelectorAll('[data-dens]');
  for (var dk = 0; dk < densKeys.length; dk++) if (densKeys[dk].style) densKeys[dk].style.background = DENS_COLORS[+densKeys[dk].getAttribute('data-dens')] || '';
}
function play(){
  playing = true; last = performance.now(); ppEl.textContent = '❚❚';
  // 사용자 제스처 시점에 오디오를 미리 깨운다(첫 가이드음 지연 방지).
  if (sound) ensureAudio();
  if (audioReady){ audioEl.currentTime = Math.max(0, t/1000); audioEl.playbackRate = rate; audioEl.play(); }
}
function pause(){
  playing = false; ppEl.textContent = '▶';
  if (audioReady) audioEl.pause();
}
ppEl.onclick = function(){ playing ? pause() : play(); };

var sk = document.getElementById('sk');
function seekTo(clientX){
  var r = sk.getBoundingClientRect();
  var frac = (clientX - r.left) / r.width;
  t = Math.max(T0, Math.min(END, T0 + frac * (END - T0)));
  soundIdx = firstAtOrAfter(t);
  if (audioReady) audioEl.currentTime = Math.max(0, t/1000);
}
sk.onpointerdown = function(e){ seekTo(e.clientX); sk.setPointerCapture(e.pointerId); sk.onpointermove = function(m){ seekTo(m.clientX); }; };
sk.onpointerup = function(e){ sk.onpointermove = null; sk.releasePointerCapture(e.pointerId); };

var spd = document.getElementById('spd'), spdv = document.getElementById('spdv');
spd.oninput = function(){ speedIdx = parseFloat(spd.value); spdv.textContent = speedIdx.toFixed(2); };
var sspdEl = document.getElementById('sspd'), sspdv = document.getElementById('sspdv');
if (sspdEl && sspdEl.nodeType === 1) sspdEl.oninput = function(){
  slideSpeed = parseFloat(sspdEl.value) || 0;
  if (sspdv) sspdv.textContent = (slideSpeed > 0 ? '+' : '') + slideSpeed.toFixed(1);
};
var offEl = document.getElementById('off'), offv = document.getElementById('offv');
offEl.oninput = function(){
  userOffset = parseFloat(offEl.value);
  offv.textContent = (userOffset > 0 ? '+' : '') + userOffset + 'ms';
};
var rateEl = document.getElementById('rate'), ratev = document.getElementById('ratev');
rateEl.oninput = function(){
  rate = parseFloat(rateEl.value); ratev.textContent = rate.toFixed(2) + 'x';
  if (audioReady) audioEl.playbackRate = rate;
};
function toggle(el, get, set){
  el.onclick = function(){ set(!get()); el.classList.toggle('on', get()); };
}
toggle(document.getElementById('tSound'), function(){ return sound; }, function(v){ sound = v; });
toggle(document.getElementById('tGuide'), function(){ return guide; }, function(v){ guide = v; });
toggle(document.getElementById('tMirror'), function(){ return mirror; }, function(v){ mirror = v; cache = {}; });
// 간접·누른 센서: 판정 결과(DATA.sim)가 실린 화면에만 버튼이 있다
var tSimEl = document.getElementById('tSim'), tSensorEl = document.getElementById('tSensor');
if (tSimEl && tSimEl.nodeType === 1 && SIM) toggle(tSimEl, function(){ return simOn; }, function(v){ simOn = v; });
if (tSensorEl && tSensorEl.nodeType === 1 && SIM) toggle(tSensorEl, function(){ return simSensors; }, function(v){ simSensors = v; });

// 타격음 크기(웹 플레이어·Activity 설정, 0~150%). 이 브라우저에 기억한다. 타격음 코드(chartSound.ts)가 실린 페이지만.
var hvolEl = document.getElementById('hvol'), hvolv = document.getElementById('hvolv');
if (hvolEl && typeof carolSetHitVolume === 'function'){
  try {
    var savedHv = window.localStorage ? window.localStorage.getItem('carol-hit-volume') : null;
    if (savedHv !== null && !isNaN(parseFloat(savedHv))) hvolEl.value = savedHv;
  } catch (e) {}
  var applyHv = function(){
    var hp = parseFloat(hvolEl.value);
    carolSetHitVolume(hp / 100);
    if (hvolv) hvolv.textContent = Math.round(hp) + '%';
  };
  applyHv();
  hvolEl.oninput = function(){
    applyHv();
    try { window.localStorage.setItem('carol-hit-volume', hvolEl.value); } catch (e) {}
  };
}

// 음원 고르기는 웹 플레이어에만 있다(디스코드 Activity 화면에는 없음).
var audioInput = document.getElementById('audio');
if (audioInput) audioInput.onchange = function(e){
  var f = e.target.files && e.target.files[0];
  if (!f) return;
  if (!audioEl) audioEl = new Audio();
  audioEl.src = URL.createObjectURL(f);
  audioEl.playbackRate = rate;
  audioReady = true;
  sound = false;
  document.getElementById('tSound').classList.remove('on');
  document.getElementById('pickLabel').textContent = f.name;
};

// ← → 는 한 마디(4박)씩 옮긴다. 마디 길이는 그 자리의 BPM 을 따른다.
function measureMsAt(ms){ return 4 * 60000 / (bpmEventAt(ms).bpm || 120); }
document.addEventListener('keydown', function(e){
  if (e.target && e.target.tagName === 'INPUT') return;
  if (e.code === 'Space'){ e.preventDefault(); playing ? pause() : play(); }
  else if (e.code === 'ArrowRight'){ t = Math.min(END, t + measureMsAt(t)); if (audioReady) audioEl.currentTime = Math.max(0, t/1000); }
  else if (e.code === 'ArrowLeft'){ t = Math.max(T0, t - measureMsAt(t - 1)); if (audioReady) audioEl.currentTime = Math.max(0, t/1000); }
});

requestAnimationFrame(frame);
`;
