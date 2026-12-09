// /운세 운세 문장 관리 페이지(/admin/fortune-texts, "운세 문장" 탭). 한마디(별 수마다)·행운의 버튼·행운의 색·색 이름·조심할 것 문장을
// 묶음마다 고치고 개수도 바꾼다(2026-12-08 사용자 요청). 문장마다 한 칸과 − 버튼, 묶음 끝의 + 버튼으로 지우고 더한다(같은 날 사용자 요청 —
// 처음엔 한 줄에 한 문장인 큰 입력칸이었다). 묶음의 "저장"을 눌러야 반영된다. 저장·검사는 src/fortuneTexts.ts.
// 저장 안 된 칸(고쳤거나 새로 쓴 칸)과 그 묶음은 노랗게 강조한다(같은 날 사용자 요청, 봇 문구 탭과 같은 표시 — theme.ts `.unsaved`·`.is-dirty`).
// 디자인 토큰은 theme.ts(캐롤봇 랜딩 디자인 시스템)를 따른다.

import { BASE_CSS, ADMIN_CSS, ADMIN_BADGE, pageHead, topbar, adminTabs } from "./theme";
import { FORTUNE_TEXT_KINDS, FORTUNE_TEXT_MAX_LEN, FORTUNE_TEXT_MAX_LINES, FORTUNE_TEXT_REQUIRED, type FortuneTextKind } from "../fortuneTextDefaults";

export interface FortuneTextSection {
  kind: FortuneTextKind;
  /** 지금 쓰는 문장 */
  lines: readonly string[];
  /** 관리 페이지에서 저장한 값인지(아니면 기본 문장) */
  custom: boolean;
  /** 기본 문장 수 */
  defaultCount: number;
}

const LABELS: Record<FortuneTextKind, { title: string; hint: string; example: string }> = {
  rank1: { title: "한마디 1위", hint: "그날 1위 구간의 한마디(가장 좋은 날).", example: "새 한마디" },
  rank2: { title: "한마디 2위", hint: "그날 2위 구간의 한마디.", example: "새 한마디" },
  rank3: { title: "한마디 3위", hint: "그날 3위 구간의 한마디(조금 좋은 날).", example: "새 한마디" },
  rank4: { title: "한마디 4위", hint: "그날 4위 구간의 한마디(평범한 날).", example: "새 한마디" },
  rank5: { title: "한마디 5위", hint: "그날 5위 구간의 한마디.", example: "새 한마디" },
  rank6: { title: "한마디 6위", hint: "그날 6위 구간의 한마디(가장 안 좋은 날).", example: "새 한마디" },
  button: {
    title: "행운의 버튼 문장",
    hint: "{button} 자리에 1~8 버튼 번호가 들어갑니다. 문장마다 {button} 이 있어야 합니다.",
    example: "예: 오늘은 **{button}번 버튼**이 행운을 불러와요.",
  },
  color: {
    title: "행운의 색 문장",
    hint: "{color} 자리에 아래 \"행운의 색 이름\" 중 하나가 들어갑니다. 문장마다 {color} 가 있어야 합니다.",
    example: "예: **{color}** 물건을 하나 챙기면 운이 따라와요.",
  },
  colorName: { title: "행운의 색 이름", hint: "행운의 색 문장의 {color} 에 들어갈 색.", example: "예: 민트색" },
  caution: {
    title: "조심할 것 문장",
    hint: "{caution} 자리에 행운의 곡의 특징(연타, 트릴 같은 mai-notes 태그, 태그가 없으면 노트 수로 본 특징)이 들어갑니다. 문장마다 {caution} 이 있어야 하고, 행운의 곡의 특징을 모르면 이 줄은 카드에 나오지 않습니다.",
    example: "예: 행운의 곡의 **{caution}**에서 손이 꼬이지 않게 조심해요.",
  },
};

export function fortuneTextsAdminPage(token: string, sections: FortuneTextSection[]): string {
  const ordered = FORTUNE_TEXT_KINDS.map((k) => sections.find((s) => s.kind === k)).filter((s): s is FortuneTextSection => !!s);
  // 문장은 스크립트가 칸으로 그린다(값은 input.value 로 넣어 이스케이프 걱정이 없다).
  const data = Object.fromEntries(ordered.map((s) => [s.kind, {
    lines: s.lines, example: LABELS[s.kind].example, required: FORTUNE_TEXT_REQUIRED[s.kind] ?? "",
  }]));
  return `<!DOCTYPE html><html lang="ko"><head>${pageHead("운세 문장 | 캐롤봇")}
<style>
${BASE_CSS}
${ADMIN_CSS}
.sec{padding:14px 16px;margin-bottom:12px}
.sec .head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.sec h2{font-size:15.5px;margin:0;color:var(--crl-ink)}
.sec .hint{font-size:13px;color:var(--crl-dim);margin:6px 0 0;line-height:1.55}
.lines{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.line{display:flex;gap:6px;align-items:flex-start}
.line .no{flex:none;width:24px;text-align:right;font-size:12px;color:var(--crl-dim);padding-top:11px}
.line textarea{flex:1;min-width:0;min-height:0;font:inherit;font-size:14px;line-height:1.5;resize:none;overflow:hidden}
.line textarea.bad{border-color:var(--crl-danger)}
.line .del{flex:none;width:34px;padding-left:0;padding-right:0}
.row{display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap}
.len{font-size:12px;color:var(--crl-dim);margin-left:auto}
</style></head><body>
${topbar(ADMIN_BADGE)}
<main class="page">
${adminTabs(token, "fortune-texts")}
<h1 class="crl-heading-2 page-title">운세 문장</h1>
<p class="admin-sub">/운세 카드의 한마디와 럭키 아이템 문장입니다. 문장마다 한 칸이고, − 로 지우고 + 로 더합니다(묶음마다 ${FORTUNE_TEXT_MAX_LINES}개, 한 문장 ${FORTUNE_TEXT_MAX_LEN}자까지). 칸에서 Enter 를 누르면 아래에 새 칸이 생깁니다. 고친 뒤 그 묶음의 "저장"을 눌러야 반영됩니다. 같은 날 같은 구간이면 모두 같은 문장이 나오고, 문장 수를 바꾸면 오늘 운세도 바뀔 수 있습니다. **굵게** 같은 디스코드 꾸밈을 쓸 수 있습니다. "기본값으로"를 누르면 처음 문장으로 돌아갑니다. 문장 앞 아이콘(🍀 🎨 ⚠️)과 구간 이름은 봇 문구 탭의 fortune.* 에서 고칩니다.</p>
<div id="list">
${ordered.map((s) => `<div class="crl-card sec" data-kind="${s.kind}">
<div class="head"><h2>${esc(LABELS[s.kind].title)}</h2><span class="crl-tag${s.custom ? " crl-tag--accent" : ""} state">${s.custom ? "수정됨" : "기본값"}</span></div>
<p class="hint">${esc(LABELS[s.kind].hint)} 기본 문장은 ${s.defaultCount}개입니다.</p>
<div class="lines"></div>
<div class="row"><button class="crl-btn crl-btn--sm add">+ 문장 추가</button><button class="crl-btn crl-btn--primary crl-btn--sm save">저장</button><button class="crl-btn crl-btn--sm reset">기본값으로</button><span class="st"></span><span class="len"></span></div>
</div>`).join("\n")}
</div>
</main>
<script>
const TOKEN=${JSON.stringify(token)};
const DATA=${JSON.stringify(data).replace(/</g, "\\u003c")};
const MAX_LEN=${FORTUNE_TEXT_MAX_LEN}, MAX_LINES=${FORTUNE_TEXT_MAX_LINES};
function secOf(el){return el.closest(".sec");}
function inputs(sec){return [...sec.querySelectorAll(".line textarea")];}
// 문장 칸은 긴 문장이 다 보이게 글 높이만큼 늘어나는 textarea(줄바꿈은 넣지 않는다 — Enter 는 새 칸).
function grow(t){t.style.height="auto"; t.style.height=(t.scrollHeight+t.offsetHeight-t.clientHeight)+"px";}
function check(sec,input){const req=DATA[sec.dataset.kind].required; input.classList.toggle("bad",!!(req&&input.value.trim()&&!input.value.includes(req)));}
function renumber(sec){
  sec.querySelectorAll(".line .no").forEach((n,i)=>n.textContent=i+1);
  const n=inputs(sec).filter(x=>x.value.trim()).length;
  sec.querySelector(".len").textContent=n+'개';
  sec.querySelector(".add").disabled=inputs(sec).length>=MAX_LINES;
}
// 저장된 문장(서버가 다듬은 값). 지금 칸들과 다르면 그 묶음에 저장 안 된 것이 있다.
const SAVED=Object.fromEntries(Object.entries(DATA).map(([k,v])=>[k,v.lines.slice()]));
// 서버와 같은 다듬기(cleanFortuneTexts): 공백을 하나로, 앞뒤 공백은 뺀다.
function clean(v){return v.replace(/\\s+/g," ").trim();}
// 칸 강조: 저장된 문장에서 고친 칸, 새로 더해 글을 쓴 칸.
function markLine(input){const o=input.dataset.orig, v=clean(input.value); input.classList.toggle("unsaved", o===undefined ? !!v : v!==clean(o));}
// 묶음 강조와 "저장 안 됨": 지운 칸까지 따지려고 묶음 전체를 저장된 값과 견준다. 고친 것을 되돌리면 강조도 사라진다.
function refresh(sec){
  inputs(sec).forEach(markLine);
  const cur=inputs(sec).map(x=>clean(x.value)).filter(Boolean);
  const dirty=JSON.stringify(cur)!==JSON.stringify(SAVED[sec.dataset.kind]);
  sec.classList.toggle("is-dirty",dirty);
  const st=sec.querySelector(".st");
  if(dirty){ st.className="st warn"; st.textContent="저장 안 됨"; }
  else if(st.classList.contains("warn")){ st.className="st"; st.textContent=""; }
}
function addLine(sec,value,after,orig){
  const line=document.createElement("div"); line.className="line";
  const no=document.createElement("span"); no.className="no";
  const input=document.createElement("textarea"); input.className="crl-input"; input.rows=1; input.maxLength=MAX_LEN; input.value=value; input.placeholder=DATA[sec.dataset.kind].example; input.spellcheck=false;
  if(orig!==undefined) input.dataset.orig=orig;
  const del=document.createElement("button"); del.className="crl-btn crl-btn--sm del"; del.type="button"; del.textContent="−"; del.title="이 문장 지우기"; del.setAttribute("aria-label","이 문장 지우기");
  line.append(no,input,del);
  const box=sec.querySelector(".lines");
  if(after) after.after(line); else box.append(line);
  grow(input); check(sec,input); renumber(sec);
  return input;
}
function fill(sec,lines){ sec.querySelector(".lines").replaceChildren(); for(const l of lines) addLine(sec,l,null,l); renumber(sec); refresh(sec); }
async function send(sec,lines){
  const st=sec.querySelector(".st");
  st.className="st"; st.textContent="저장 중…";
  try{
    const res=await fetch('/api/admin/fortune-texts?code='+encodeURIComponent(TOKEN),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:sec.dataset.kind,lines})});
    const d=await res.json();
    if(d.ok){
      SAVED[sec.dataset.kind]=d.lines.slice();
      fill(sec,d.lines);
      const tag=sec.querySelector(".state"); tag.textContent=d.custom?"수정됨":"기본값"; tag.classList.toggle("crl-tag--accent",d.custom);
      st.className="st ok"; st.textContent=d.custom?"저장됨":"기본값으로 돌림";
    } else { st.className="st err"; st.textContent=d.error||'오류'; }
  }catch(e){ st.className="st err"; st.textContent='오류'; }
}
const list=document.getElementById("list");
for(const sec of list.querySelectorAll(".sec")) fill(sec,DATA[sec.dataset.kind].lines);
list.addEventListener("click",e=>{
  const sec=secOf(e.target); if(!sec)return;
  const b=e.target.closest("button"); if(!b)return;
  if(b.classList.contains("del")){ b.closest(".line").remove(); renumber(sec); refresh(sec); }
  else if(b.classList.contains("add")){ addLine(sec,"").focus(); refresh(sec); }
  else if(b.classList.contains("save")){
    const lines=inputs(sec).map(x=>x.value);
    if(!lines.some(l=>l.trim())&&!confirm("문장을 모두 지우면 기본 문장으로 돌아갑니다. 저장할까요?")) return;
    send(sec,lines);
  }
  else if(b.classList.contains("reset")&&confirm("이 묶음을 기본 문장으로 되돌릴까요?")) send(sec,[]);
});
list.addEventListener("input",e=>{
  if(e.target.tagName!=="TEXTAREA")return;
  // 붙여 넣은 줄바꿈은 띄어쓰기로(한 칸이 한 문장)
  if(/[\\r\\n]/.test(e.target.value)) e.target.value=e.target.value.replace(/[\\r\\n]+/g," ");
  const sec=secOf(e.target); grow(e.target); check(sec,e.target); renumber(sec); refresh(sec);
});
let resizeTimer; window.addEventListener("resize",()=>{ clearTimeout(resizeTimer); resizeTimer=setTimeout(()=>document.querySelectorAll(".line textarea").forEach(grow),100); });
list.addEventListener("keydown",e=>{
  if(e.target.tagName!=="TEXTAREA"||e.key!=="Enter"||e.isComposing)return;
  e.preventDefault();
  const sec=secOf(e.target);
  if(e.ctrlKey||e.metaKey){ sec.querySelector(".save").click(); return; }
  if(inputs(sec).length<MAX_LINES){ addLine(sec,"",e.target.closest(".line")).focus(); refresh(sec); }
});
</script>
</body></html>`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
