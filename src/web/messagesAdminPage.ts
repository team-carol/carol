// 봇 출력 문구 관리 페이지. 키별 기본값을 보여주고 오버라이드를 저장/복원한다.
// 고쳤지만 저장하지 않은 칸은 노랗게 강조하고, 검색창 아래 "저장 안 된 문구 N개"로 차례로 옮겨 간다(2026-12-08 사용자 요청).
// 디자인 토큰은 theme.ts(캐롤봇 랜딩 디자인 시스템)를 따른다.

import { BASE_CSS, ADMIN_CSS, ADMIN_BADGE, pageHead, topbar, adminTabs } from "./theme";

export interface MessageRowVM {
  key: string;
  group: string;
  text: string;        // 현재 적용 중인 문구 (오버라이드 있으면 그 값)
  def: string;         // 코드 기본값
  overridden: boolean;
  vars: string[];      // 허용 자리표시자
}

export function messagesAdminPage(token: string, rows: MessageRowVM[]): string {
  return `<!DOCTYPE html><html lang="ko"><head>${pageHead("봇 문구 관리 · 캐롤봇")}
<style>
${BASE_CSS}
${ADMIN_CSS}
#q{margin-bottom:12px;font-size:15px}
.dsum{display:block;background:none;border:0;padding:0;margin:-4px 0 12px;font:inherit;font-size:13px;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.dsum[hidden]{display:none}
.group{font-size:13px;font-weight:500;color:var(--crl-accent-soft);margin:28px 0 10px}
.page .item{padding:16px 18px;margin-bottom:10px}
.k{font-family:var(--crl-font-mono);font-size:12.5px;color:var(--crl-ink-2);word-break:break-all}
.k .crl-tag{font-family:var(--crl-font-sans);margin-left:8px;vertical-align:middle}
.vars{font-family:var(--crl-font-mono);font-size:11.5px;color:var(--crl-dim);margin-top:4px}
textarea.crl-input{min-height:68px;margin-top:10px}
.act{display:flex;gap:8px;align-items:center;margin-top:10px}
.act .st{margin-left:auto}
.def{font-size:12.5px;color:var(--crl-dim);margin-top:8px;white-space:pre-wrap;word-break:break-word}
</style></head><body>
${topbar(ADMIN_BADGE)}
<main class="page">
${adminTabs(token, "messages")}
<h1 class="crl-heading-2 page-title">봇 문구 관리</h1>
<p class="admin-sub">저장하면 즉시 반영됩니다. 슬래시 명령의 이름·설명은 Discord에 기동 시 등록되어 여기서 바꿀 수 없습니다.</p>
<input class="crl-input" id="q" placeholder="키 또는 문구 검색">
<button type="button" class="st warn dsum" id="dsum" hidden></button>
<div id="list"></div>
</main>
<script>
const TOKEN=${JSON.stringify(token)};
const ROWS=${JSON.stringify(rows)};
const $=id=>document.getElementById(id);
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
// 저장 안 된 문구: 고친 글은 행(row.draft)에 두어 검색으로 다시 그려도 남고, 저장된 글과 다르면 노랗게 강조한다.
function isDirty(r){return r.draft!==undefined&&r.draft!==r.text;}
function updateSum(){const n=ROWS.filter(isDirty).length, b=$("dsum"); b.hidden=!n; b.textContent='저장 안 된 문구 '+n+'개 (눌러서 이동)';}
function itemOf(key){return [...document.querySelectorAll("#list .item")].find(x=>x.dataset.key===key);}
function render(){
  const q=$("q").value.trim().toLowerCase();
  const rows=ROWS.filter(r=>!q||r.key.toLowerCase().includes(q)||r.text.toLowerCase().includes(q)||r.def.toLowerCase().includes(q));
  let html="",group=null;
  for(const r of rows){
    if(r.group!==group){group=r.group;html+='<div class="group">'+esc(group)+'</div>';}
    const d=isDirty(r);
    html+='<div class="crl-card item'+(r.overridden?' is-on':'')+(d?' is-dirty':'')+'" data-key="'+esc(r.key)+'">'
      +'<div class="k">'+esc(r.key)+(r.overridden?'<span class="crl-tag crl-tag--accent">수정됨</span>':'')+'</div>'
      +(r.vars.length?'<div class="vars">자리표시자: '+r.vars.map(v=>'{'+esc(v)+'}').join(" ")+'</div>':'')
      +'<textarea class="crl-input'+(d?' unsaved':'')+'" spellcheck="false">'+esc(d?r.draft:r.text)+'</textarea>'
      +'<div class="act"><button class="crl-btn crl-btn--primary crl-btn--sm save">저장</button>'
      +(r.overridden?'<button class="crl-btn crl-btn--secondary crl-btn--sm reset">기본값으로</button>':'')
      +'<span class="st'+(d?' warn':'')+'">'+(d?'저장 안 됨':'')+'</span></div>'
      +(r.overridden?'<div class="def">기본값: '+esc(r.def)+'</div>':'')
      +'</div>';
  }
  $("list").innerHTML=html||'<div class="admin-sub">일치하는 문구가 없습니다.</div>';
  updateSum();
}
function mark(item,row){
  const d=isDirty(row);
  item.classList.toggle("is-dirty",d); item.querySelector("textarea").classList.toggle("unsaved",d);
  const st=item.querySelector(".st");
  if(d){ st.className="st warn"; st.textContent="저장 안 됨"; }
  else if(st.classList.contains("warn")){ st.className="st"; st.textContent=""; }
  updateSum();
}
async function post(path,body){
  const res=await fetch(path+'?code='+encodeURIComponent(TOKEN),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return res.json();
}
$("list").addEventListener("click",async e=>{
  const item=e.target.closest(".item"); if(!item)return;
  const key=item.dataset.key, st=item.querySelector(".st"), ta=item.querySelector("textarea");
  const row=ROWS.find(r=>r.key===key);
  if(e.target.classList.contains("save")){
    const text=ta.value;
    st.className="st"; st.textContent="저장 중…";
    const d=await post('/api/admin/messages',{key,text});
    if(d.ok){
      row.text=text; row.overridden=true; if(!isDirty(row)) delete row.draft; mark(item,row);
      if(!isDirty(row)){ st.className="st ok"; st.textContent="저장됨"; }
      setTimeout(render,600);
    }
    else { st.className="st err"; st.textContent=d.error||'오류'; }
  }
  if(e.target.classList.contains("reset")){
    st.className="st"; st.textContent="복원 중…";
    const d=await post('/api/admin/messages/reset',{key});
    if(d.ok){ row.text=row.def; row.overridden=false; delete row.draft; mark(item,row); st.className="st ok"; st.textContent="기본값으로 복원됨"; setTimeout(render,600); }
    else { st.className="st err"; st.textContent=d.error||'오류'; }
  }
});
$("list").addEventListener("input",e=>{
  if(e.target.tagName!=="TEXTAREA")return;
  const item=e.target.closest(".item"), row=ROWS.find(r=>r.key===item.dataset.key);
  row.draft=e.target.value; if(!isDirty(row)) delete row.draft;
  mark(item,row);
});
// 저장 안 된 문구로 차례로 옮겨 간다(마지막으로 들어간 칸 다음 것부터, 끝이면 처음으로). 검색에 가려졌으면 검색을 지운다.
let lastKey=null;
$("list").addEventListener("focusin",e=>{const it=e.target.closest(".item"); if(it) lastKey=it.dataset.key;});
$("dsum").onclick=()=>{
  const dirty=ROWS.filter(isDirty); if(!dirty.length)return;
  const at=lastKey?ROWS.findIndex(r=>r.key===lastKey):-1;
  const next=dirty.find(r=>ROWS.indexOf(r)>at)||dirty[0];
  let item=itemOf(next.key);
  if(!item){ $("q").value=""; render(); item=itemOf(next.key); }
  item.scrollIntoView({block:"center"}); item.querySelector("textarea").focus({preventScroll:true});
};
$("q").oninput=render;
render();
</script>
</body></html>`;
}
