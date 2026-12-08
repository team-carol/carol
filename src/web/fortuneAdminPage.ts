// /운세 해설 관리 페이지(/admin/fortune). 운세 후보 보면(상수 14+~15)마다 해설을 쓴다(fortune_comments).
// 비워 두면 /운세 가 특징 한 줄(src/fortune.ts chartTrait — mai-notes 태그 또는 노트 수)만 붙인다.
// 디자인 토큰은 theme.ts(캐롤봇 랜딩 디자인 시스템)를 따른다.

import { BASE_CSS, ADMIN_CSS, ADMIN_BADGE, pageHead, topbar, adminTabs } from "./theme";

export interface FortuneAdminRow {
  title: string;
  kind: "ST" | "DX";
  diff: string;
  /** 지금 카탈로그 상수(후보에서 빠졌으면 null) */
  constant: number | null;
  body: string;
  /** 오늘 이 보면이 배정된 구간("금"), 없으면 "" */
  today: string;
}

export interface FortuneAdminToday {
  /** "2026년 12월 7일 월요일" */
  date: string;
  /** "금 — 곡명 [DX] MASTER 13.4" 같은 한 줄들 */
  lines: string[];
}

export const FORTUNE_COMMENT_MAX = 500;
/** 한 번에 그리는 보면 수(후보가 수천 개라 검색으로 좁힌다). */
const RENDER_LIMIT = 200;

export function fortuneAdminPage(token: string, rows: FortuneAdminRow[], today: FortuneAdminToday | null): string {
  return `<!DOCTYPE html><html lang="ko"><head>${pageHead("운세 해설 · 캐롤봇")}
<style>
${BASE_CSS}
${ADMIN_CSS}
.today{padding:14px 16px;margin-bottom:20px}
.today h2{font-size:15px;margin:0 0 8px;color:var(--crl-ink)}
.today ol{margin:0;padding-left:20px;font-size:14px;line-height:1.7;color:var(--crl-muted)}
.bar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
#q{flex:1;width:auto;min-width:180px;font-size:15px}
.count{font-size:13px;color:var(--crl-dim);margin:4px 0 12px}
.page .item{padding:12px 14px;margin-bottom:8px}
.head{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.src{font-size:14.5px;color:var(--crl-ink);word-break:break-word;margin-right:4px}
.item textarea{width:100%;min-height:72px;margin-top:8px;resize:vertical;font:inherit;font-size:14px}
.row{display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap}
.len{font-size:12px;color:var(--crl-dim);margin-left:auto}
</style></head><body>
${topbar(ADMIN_BADGE)}
<main class="page">
${adminTabs(token, "fortune")}
<h1 class="crl-heading-2 page-title">운세 해설</h1>
<p class="admin-sub">/운세 행운의 곡 후보(구간마다 정한 레벨대, 상수 11.0~15.0) 보면마다 곡 아래에 붙는 한마디를 씁니다. 운세 카드라 권하는 말보다 짧은 곡 소개가 어울립니다. 비워 두면 특징 한 줄(mai-notes 태그, 없으면 노트 수로 본 특징)이 나갑니다. 한마디 아래에는 BPM·노트 수·길이 한 줄이 늘 붙습니다. 저장하면 바로 반영되고, 비워서 저장하면 해설을 지웁니다. 운세 한마디와 럭키 아이템 문장은 운세 문장 탭에서, 구간 이름과 특징 문구는 봇 문구 탭의 fortune.* 에서 고칩니다.</p>
${today ? `<div class="crl-card today"><h2>오늘의 배정 · ${esc(today.date)}</h2><ol>${today.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ol></div>` : ""}
<div class="bar">
<div class="crl-tabs crl-tabs--contained" id="state"><button data-s="today" class="crl-tab is-active">오늘</button><button data-s="done" class="crl-tab">해설 있음</button><button data-s="all" class="crl-tab">전체</button></div>
<input class="crl-input" id="q" placeholder="곡명 검색">
</div>
<div class="count" id="count"></div>
<div id="list"></div>
</main>
<script>
const TOKEN=${JSON.stringify(token)};
const MAX=${FORTUNE_COMMENT_MAX};
const ROWS=${JSON.stringify(rows).replace(/</g, "\\u003c")};
const LIMIT=${RENDER_LIMIT};
let state="today";
const $=id=>document.getElementById(id);
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function render(){
  const q=$("q").value.trim().toLowerCase();
  const all=ROWS.filter(r=>(state==="all"||(state==="done"&&r.body)||(state==="today"&&r.today))&&(!q||r.title.toLowerCase().includes(q)||r.body.toLowerCase().includes(q)));
  const rows=all.slice(0,LIMIT);
  $("count").textContent='해설 '+ROWS.filter(r=>r.body).length+' / 후보 '+ROWS.length+(all.length>LIMIT?' · '+all.length+'개 중 '+LIMIT+'개만 보입니다. 곡명으로 검색해 좁혀 주세요.':'');
  $("list").innerHTML=rows.map(r=>'<div class="crl-card item'+(r.body?' is-on':'')+'" data-i="'+ROWS.indexOf(r)+'">'
    +'<div class="head"><span class="src">'+esc(r.title)+'</span><span class="crl-tag">'+r.kind+'</span><span class="crl-tag">'+esc(r.diff)+(r.constant!=null?' '+r.constant.toFixed(1):'')+'</span>'
    +(r.today?'<span class="crl-tag crl-tag--accent">오늘 '+esc(r.today)+'</span>':'')
    +(r.constant==null?'<span class="crl-tag">후보에서 빠짐</span>':'')+'</div>'
    +'<textarea class="crl-input" maxlength="'+MAX+'" placeholder="비워 두면 특징 한 줄">'+esc(r.body)+'</textarea>'
    +'<div class="row"><button class="crl-btn crl-btn--primary crl-btn--sm save">저장</button><span class="st"></span><span class="len">'+r.body.length+' / '+MAX+'</span></div></div>').join("")
    ||'<div class="admin-sub">'+(state==="done"?'아직 쓴 해설이 없습니다.':'보여 줄 보면이 없습니다.')+'</div>';
}
async function save(item){
  const r=ROWS[+item.dataset.i], st=item.querySelector(".st"), input=item.querySelector("textarea");
  st.className="st"; st.textContent="저장 중…";
  try{
    const res=await fetch('/api/admin/fortune?code='+encodeURIComponent(TOKEN),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:r.title,kind:r.kind,diff:r.diff,body:input.value})});
    const d=await res.json();
    if(d.ok){ r.body=d.body; input.value=d.body; st.className="st ok"; st.textContent=d.body?"저장됨":"해설 지움"; item.classList.toggle("is-on",!!d.body); }
    else { st.className="st err"; st.textContent=d.error||'오류'; }
  }catch(e){ st.className="st err"; st.textContent='오류'; }
}
$("list").addEventListener("click",e=>{ if(e.target.classList.contains("save")) save(e.target.closest(".item")); });
$("list").addEventListener("keydown",e=>{ if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)&&e.target.tagName==="TEXTAREA") save(e.target.closest(".item")); });
$("list").addEventListener("input",e=>{ if(e.target.tagName==="TEXTAREA") e.target.closest(".item").querySelector(".len").textContent=e.target.value.length+' / '+MAX; });
$("state").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b)return; state=b.dataset.s; for(const x of $("state").children)x.classList.toggle("is-active",x===b); render(); });
$("q").oninput=render;
render();
</script>
</body></html>`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
