// 일본어 → 한국어 공지 번역. Claude(Anthropic API)를 먼저 쓰고, 안 되면 Gemini, 둘 다 안 되면
// 번역 없이 원문만 노출한다(기능이 죽지 않는다). 호출부는 isConfigured / translateNewsItem 만 알면 된다.
//
// Claude 는 유료다(운영자의 Console 조직 크레딧에서 나간다). 그래서 호출 수를 여러 겹으로 묶는다:
// 하루 상한(CLAUDE_DAILY_LIMIT), 10분 폭주 감지(BURST_LIMIT), 실패 뒤 쿨다운, 그리고 백필 쪽의
// 공지별 재시도 상한(newsPoller.ts). 이 가드를 풀지 말 것 — 고장 난 루프가 크레딧을 태운다.
import Anthropic from "@anthropic-ai/sdk";
import { CONFIG } from "./config";
import { protectImages, restoreImages } from "./newsBody";

// ── 공통 규칙 ────────────────────────────────────────────────────────────────
// 공지문은 날짜·조건 같은 사실이 핵심이라 의역보다 정확성을 요구한다.
// 용어집을 고정해 같은 단어가 호출마다 다르게 번역되는 것을 막는다(ちほー가 "지방"/"치호"로 갈리던 문제).
const GLOSSARY: [string, string][] = [
  ["ちほー", "지방"],
  ["つあーメンバー", "투어 멤버"],
  ["ネームプレート", "네임플레이트"],
  ["フレーム", "프레임"],
  ["おともだち対戦", "친구 대전"],
  ["あそびかた", "플레이 방법"],
  ["稼働", "가동"],
  ["楽曲追加", "신곡 추가"],
  // 宴(우타게)은 한국에서 "연회장"이라 부른다(2026-12-23 사용자). 원문은 카테고리를 「宴会場」, 그 채보를 「宴譜面」으로
  // 따로 쓰는데, 용어집에 없으면 뒤쪽을 글자 그대로 "연회 보면"으로 옮긴다.
  ["宴会場", "연회장"],
  ["宴譜面", "연회장 보면"],
  // 譜面 은 "채보"가 아니라 "보면"으로 옮긴다(2026-12-23 사용자).
  ["譜面", "보면"],
  ["収録", "수록"],
  // でらっくす 도 "디럭스"로 옮긴다(2026-12-23 사용자: 번역문에 일본어가 남지 않고 다 번역되길 원함).
  // 예전에는 게임 이름을 원문 그대로 뒀는데, 그러면 "でらっくす RATING" 처럼 일본어가 섞여 나온다.
  ["maimai でらっくす", "maimai 디럭스"],
  ["でらっくすRATING", "디럭스 RATING"],
  ["でらっくすスコア", "디럭스 스코어"],
  ["でらっくす", "디럭스"],
  // 알파벳 서비스명은 그대로 쓴다.
  ["Aime", "Aime"],
];

const RULES = [
  "다음 일본어 게임(maimai でらっくす) 공지를 한국어로 번역해라.",
  "규칙:",
  "- 날짜, 시각, 숫자, 가격, 조건은 절대 바꾸지 마라.",
  "- 곡 제목, 캐릭터 이름, 콜라보 작품명, 지방(ちほー) 이름도 한국어로 옮겨라.",
  "- 이름을 옮길 때는 한국에서 실제로 통용되는 정식 번역명/관용 표기를 최우선으로 써라.",
  "  정식 번역명을 모르면 뜻으로 의역하지 말고 발음대로 음차해라. 없는 이름을 지어내지 마라.",
  "- 알파벳으로 표기된 곡명·아티스트명은 그대로 두어라(예: ZEUS, DÉ DÉ MOUSE).",
  "- 같은 이름은 문서 안에서 항상 같은 표기로 써라.",
  "- 번역문에 일본어(가나·한자)를 남기지 마라. 아래에서 원문 그대로 두라고 한 것만 예외다.",
  "- 설명, 해설, 인사말을 덧붙이지 마라. 번역문만 출력해라.",
  "- 아래 용어는 반드시 지정된 표기를 써라:",
  ...GLOSSARY.map(([ja, ko]) => `  ${ja} → ${ko}`),
].join("\n");

// 본문은 src/newsBody.ts 형식(줄 단위 구조)이다. 번역이 구조를 깨면 화면이 무너지므로 규칙으로 못 박는다.
// 그림 줄은 보내기 전에 [[IMG:n]] 자리표로 바꾼다(protectImages).
const FORMAT_RULES = [
  "",
  "본문은 줄 단위 형식이다. 줄 구조를 그대로 유지해라.",
  "- 빈 줄과 줄바꿈 자리를 바꾸지 마라(문단을 합치거나 나누지 마라).",
  "- `[[IMG:번호]]` 로만 된 줄은 그림 자리다. 글자 하나 바꾸지 말고 같은 자리에 그대로 두어라.",
  "- `---` 로만 된 줄(구분선)도 그대로 두어라.",
  "- 줄 맨 앞의 `# `, `## `, `- ` 표시는 그대로 두고 뒤의 글만 번역해라.",
  "- `<https://...>` 처럼 꺾쇠로 감싼 주소는 그대로 두어라.",
  "- 굵게·기울임 같은 꾸밈 표시(`**`, `_` 등)를 새로 넣지 마라.",
  "- `[[IMG:번호]]` 줄 바로 아래에 빈 줄 없이 붙은 줄은 그 그림의 설명이다. 곡 제목과 아티스트 이름이면",
  "  번역하지 말고 원문 그대로 두되, 곡 제목에 가나나 한자가 있으면 그 줄 끝에 괄호로 한국어 표기를",
  "  붙여라(예: `ヒバナ (히바나)`). 곡이 아닌 설명이면 번역해라.",
].join("\n");

export interface NewsTranslation {
  title?: string;
  body?: string;
  /** 본문을 번역한 엔진. 본문 번역이 없으면 비어 있다. */
  engine?: "Claude" | "Gemini";
}
type Engine = (title: string, body: string) => Promise<NewsTranslation | undefined>;

// ── 호출 수 가드(엔진 공통) ──────────────────────────────────────────────────
// 폭주 감지: 최근 창 안의 실제 API 호출 수가 임계 이상이면(백필 루프 오작동 등으로 요청이 몰리는
// 상황) 모든 엔진에 쿨다운을 건다. 정상 사용(새 공지 몇 건 + 10분 주기 백필)은 한참 못 미친다.
const BURST_WINDOW_MS = 10 * 60 * 1000;
const BURST_LIMIT = 10;
const QUOTA_COOLDOWN_MS = 60 * 60 * 1000;
let callTimes: number[] = [];
let geminiCooldownUntil = 0;
let claudeCooldownUntil = 0;

/** 호출 직전에 부른다. false 면 폭주로 보고 호출하지 않는다. */
function allowCall(): boolean {
  const now = Date.now();
  callTimes = callTimes.filter((t) => now - t < BURST_WINDOW_MS);
  if (callTimes.length >= BURST_LIMIT) {
    geminiCooldownUntil = claudeCooldownUntil = now + QUOTA_COOLDOWN_MS;
    console.warn(`[translate] 다중 요청 감지(${callTimes.length}/${Math.round(BURST_WINDOW_MS / 60000)}분) → ${Math.round(QUOTA_COOLDOWN_MS / 60000)}분 쿨다운`);
    return false;
  }
  callTimes.push(now);
  return true;
}

function geminiKey(): string { return CONFIG.geminiApiKey?.trim() ?? ""; }
function claudeKey(): string { return CONFIG.anthropicApiKey?.trim() ?? ""; }
// 테스트가 엔진을 갈아 끼우면(setEnginesForTest) 설정의 키는 보지 않는다 — 실제 API 를 부르지 않게.
function claudeConfigured(): boolean { return testEngines ? !!testEngines.claude : !!claudeKey(); }
function geminiConfigured(): boolean { return testEngines ? !!testEngines.gemini : !!geminiKey(); }

export function isConfigured(): boolean {
  return claudeConfigured() || geminiConfigured();
}

/** Claude 번역이 설정돼 있는지(키가 있는지). */
export function claudeEnabled(): boolean {
  return claudeConfigured();
}

/** 지금 쓸 수 있는 엔진이 하나도 없으면 true. 백필이 헛돌지 않게 본다. */
export function isQuotaCoolingDown(): boolean {
  const now = Date.now();
  const claudeReady = claudeConfigured() && now >= claudeCooldownUntil && claudeCallsToday() < CLAUDE_DAILY_LIMIT;
  const geminiReady = geminiConfigured() && now >= geminiCooldownUntil;
  return !claudeReady && !geminiReady;
}

// ── Claude ───────────────────────────────────────────────────────────────────
// 기본은 Opus 5.6(2026-12-23 사용자가 정함). config.json 의 anthropicModel 로 재빌드 없이 바꾼다
// (claude-sonnet-5-6, claude-haiku-5-5 등 — thinking 을 보내지 않고 effort·구조화 출력을 받는 요즘 모델이어야 한다).
// 공지는 월 60건쯤이고 건당 입력 2~3천·출력 3천 토큰쯤이라(추정) Opus 급으로도 부담이 작다.
const CLAUDE_DEFAULT_MODEL = "claude-opus-5-6";
const CLAUDE_TIMEOUT_MS = 90_000;
const CLAUDE_MAX_TOKENS = 16000;
// 하루(최근 24시간) 호출 상한. 버전 가동일에도 공지는 열 건 안쪽이다. 넘으면 Gemini 로 넘어간다.
export const CLAUDE_DAILY_LIMIT = 40;
// 키가 틀렸거나 크레딧이 떨어졌을 때. 사람이 고칠 때까지 계속 실패하므로 길게 쉰다.
const CLAUDE_ACCOUNT_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
let claudeCallTimes: number[] = [];

function claudeCallsToday(): number {
  const now = Date.now();
  claudeCallTimes = claudeCallTimes.filter((t) => now - t < DAY_MS);
  return claudeCallTimes.length;
}

const CLAUDE_SYSTEM = [
  RULES,
  FORMAT_RULES,
  "",
  "입력은 <title> 안에 제목, <body> 안에 본문이 온다. 출력의 title 에는 제목 번역, body 에는 본문 번역을 넣어라.",
  "제목과 본문에 같은 이름이 나오면 똑같은 표기를 써라. 본문이 비어 있으면 body 는 빈 문자열로 두어라.",
].join("\n");

const NEWS_SCHEMA = {
  type: "object",
  properties: { title: { type: "string" }, body: { type: "string" } },
  required: ["title", "body"],
  additionalProperties: false,
} as const;

type ClaudeParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
/** 번역에 쓰는 만큼만 본 Claude 클라이언트 모양. 테스트가 가짜를 끼운다. */
export interface ClaudeLike {
  beta: { messages: { create(params: ClaudeParams): Promise<{
    stop_reason: string | null;
    content: { type: string; text?: string }[];
    usage?: { input_tokens: number; output_tokens: number };
  }> } };
}
let claudeClient: Anthropic | null = null;
let testEngines: { claude?: ClaudeLike; gemini?: Engine } | null = null;
/** 테스트용: 엔진을 가짜로 갈아 끼우고(빠진 엔진은 설정 안 된 것으로 본다) 가드 상태를 비운다. null 이면 되돌린다. */
export function setEnginesForTest(engines: { claude?: ClaudeLike; gemini?: Engine } | null): void {
  testEngines = engines;
  claudeCallTimes = [];
  callTimes = [];
  claudeCooldownUntil = geminiCooldownUntil = 0;
}

function claude(): ClaudeLike | null {
  if (testEngines) return testEngines.claude ?? null;
  const key = claudeKey();
  if (!key) return null;
  // SDK 가 연결 오류·429·5xx 를 스스로 재시도한다(maxRetries). 여기서 다시 루프를 돌리지 않는다.
  return (claudeClient ??= new Anthropic({ apiKey: key, timeout: CLAUDE_TIMEOUT_MS, maxRetries: 1 }));
}

async function claudeTranslate(title: string, body: string): Promise<NewsTranslation | undefined> {
  const client = claude();
  if (!client) return undefined;
  if (Date.now() < claudeCooldownUntil) return undefined;
  if (claudeCallsToday() >= CLAUDE_DAILY_LIMIT) {
    console.warn(`[translate] Claude 하루 상한(${CLAUDE_DAILY_LIMIT}회) 도달 → 건너뜀`);
    return undefined;
  }
  if (!allowCall()) return undefined;
  claudeCallTimes.push(Date.now());

  const model = CONFIG.anthropicModel?.trim() || CLAUDE_DEFAULT_MODEL;
  try {
    const res = await client.beta.messages.create({
      model,
      max_tokens: CLAUDE_MAX_TOKENS,
      // 안전 분류기가 요청을 거절하면 같은 호출 안에서 권장 모델로 다시 돌린다(게임 공지라 거의 없지만 기본으로 켠다).
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: CLAUDE_SYSTEM,
      output_config: { effort: "medium", format: { type: "json_schema", schema: NEWS_SCHEMA } },
      messages: [{ role: "user", content: `<title>\n${title}\n</title>\n<body>\n${body}\n</body>` }],
    });
    if (res.stop_reason === "refusal") {
      console.warn(`[translate] ${model}: 요청이 거절됨(refusal)`);
      return undefined;
    }
    if (res.stop_reason === "max_tokens") {
      console.warn(`[translate] ${model}: 출력이 max_tokens 에서 잘림(본문 ${body.length}자)`);
      return undefined;
    }
    const text = res.content.map((b) => (b.type === "text" ? b.text ?? "" : "")).join("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      console.warn(`[translate] ${model}: 응답이 JSON 이 아님`);
      return undefined;
    }
    const out = parsed as { title?: unknown; body?: unknown };
    const t = typeof out.title === "string" ? out.title.trim() : "";
    const b = typeof out.body === "string" ? out.body.trim() : "";
    // 번역이 안 된 결과를 "번역본"으로 보여주면 원문보다 나쁘므로 실패로 친다.
    if (body.trim() && (!b || b === body.trim())) {
      console.warn(`[translate] ${model}: 본문이 비었거나 원문 그대로`);
      return undefined;
    }
    if (res.usage) console.log(`[translate] ${model} 입력 ${res.usage.input_tokens} · 출력 ${res.usage.output_tokens} 토큰`);
    return { title: t || undefined, body: b || undefined };
  } catch (e) {
    // 키가 틀렸거나(401/403) 크레딧이 없으면(400 "credit balance is too low") 사람이 고칠 때까지 계속
    // 실패한다. 400 은 요청 모양이 틀린 경우(모델 이름 오타 등)도 같으니 함께 길게 쉰다.
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError
      || e instanceof Anthropic.BadRequestError || e instanceof Anthropic.NotFoundError) {
      claudeCooldownUntil = Date.now() + CLAUDE_ACCOUNT_COOLDOWN_MS;
      console.warn(`[translate] Claude ${e.status}: ${e.message.slice(0, 200)} → ${Math.round(CLAUDE_ACCOUNT_COOLDOWN_MS / 3600000)}시간 쿨다운`);
    } else if (e instanceof Anthropic.RateLimitError) {
      claudeCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
      console.warn(`[translate] Claude 429 → ${Math.round(QUOTA_COOLDOWN_MS / 60000)}분 쿨다운`);
    } else if (e instanceof Anthropic.APIError) {
      console.warn(`[translate] Claude ${e.status ?? "연결 오류"}: ${e.message.slice(0, 200)}`);
    } else {
      console.warn("[translate] Claude 실패:", e instanceof Error ? e.message : e);
    }
    return undefined;
  }
}

// ── Gemini (예비) ────────────────────────────────────────────────────────────
// 코딩 특화(3.8-flash)나 레거시 표기(3.5-flash)는 피했다. config.json 의 geminiModel 로 바꿀 수 있다.
const GEMINI_DEFAULT_MODEL = "gemini-3.6-flash";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 30000;
// 한 번에 보낼 수 있는 양. 공지 본문은 평균 1.5천자, 최대 6천자대다.
const MAX_INPUT_CHARS = 12000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 3000;
// 5xx 는 일시적 과부하라 몇 초 뒤 재시도가 통한다. 429 는 무료 티어 일일 한도 소진이라 재시도로
// 회복되지 않고 계속 때리면 로그만 도배된다 — 한 번 맞으면 QUOTA_COOLDOWN_MS 동안 건너뛴다.
const RETRYABLE = new Set([500, 502, 503, 504]);

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

// 제목과 본문을 따로 호출하면 문맥이 안 이어져 같은 고유명사가 다르게 표기된다
// (실측: 제목 "초 카구야히메!" / 본문 "초카구야히메!"). 한 번에 번역하고, 구획 표시를 못 찾으면 개별 번역으로 돌아간다.
const TITLE_MARK = "<<<TITLE>>>";
const BODY_MARK = "<<<BODY>>>";
const MERGE_HINT = [
  "",
  `입력은 ${TITLE_MARK} 다음 줄에 제목, ${BODY_MARK} 다음 줄에 본문이 온다.`,
  `출력에도 ${TITLE_MARK} 와 ${BODY_MARK} 를 같은 순서로 그대로 넣어라.`,
  "제목과 본문에 같은 이름이 나오면 반드시 똑같은 표기를 써라.",
].join("\n");

async function geminiTranslate(title: string, body: string): Promise<NewsTranslation | undefined> {
  if (testEngines) return testEngines.gemini ? testEngines.gemini(title, body) : undefined;
  if (!geminiKey()) return undefined;
  if (!body.trim()) {
    const t = await geminiCall(title);
    return t ? { title: t } : undefined;
  }
  const out = await geminiCall(`${TITLE_MARK}\n${title}\n${BODY_MARK}\n${body}`, MERGE_HINT);
  if (out) {
    const ti = out.indexOf(TITLE_MARK);
    const bi = out.indexOf(BODY_MARK);
    if (ti !== -1 && bi > ti) {
      return {
        title: out.slice(ti + TITLE_MARK.length, bi).trim() || undefined,
        body: out.slice(bi + BODY_MARK.length).trim() || undefined,
      };
    }
    console.warn("[translate] 구획 표시를 찾지 못해 개별 번역으로 대체");
  }
  const [t, b] = await Promise.all([geminiCall(title), geminiCall(body)]);
  return t || b ? { title: t, body: b } : undefined;
}

/** 실패하면 undefined. 번역은 부가 기능이라 호출부를 중단시키지 않는다. */
async function geminiCall(text: string, extraHint = ""): Promise<string | undefined> {
  const key = geminiKey();
  if (!key) return undefined;
  const source = text.trim();
  if (!source) return undefined;
  if (Date.now() < geminiCooldownUntil) return undefined;
  const clipped = source.length > MAX_INPUT_CHARS ? source.slice(0, MAX_INPUT_CHARS) : source;

  const model = CONFIG.geminiModel?.trim() || GEMINI_DEFAULT_MODEL;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (!allowCall()) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: RULES + FORMAT_RULES + extraHint }] },
          contents: [{ role: "user", parts: [{ text: clipped }] }],
          generationConfig: { temperature: 0 },
        }),
      });
      if (!res.ok) {
        const detail = (await res.text()).slice(0, 200);
        if (res.status === 429) {
          geminiCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
          console.warn(`[translate] ${model} HTTP 429 할당량 소진 → ${Math.round(QUOTA_COOLDOWN_MS / 60000)}분 쿨다운`);
          return undefined;
        }
        if (RETRYABLE.has(res.status) && attempt < MAX_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS * attempt));
          continue;
        }
        console.warn(`[translate] ${model} HTTP ${res.status}: ${detail}`);
        return undefined;
      }
      const data = await res.json() as GeminiResponse;
      const out = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
      if (!out) return undefined;
      // 지시를 무시하고 입력을 그대로 되돌려주는 모델이 있다(실측: 3.5-flash-lite).
      if (out === clipped) {
        console.warn(`[translate] ${model}: 입력을 그대로 반환(번역 안 됨)`);
        return undefined;
      }
      return out;
    } catch (e) {
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS * attempt));
        continue;
      }
      console.warn("[translate] Gemini 실패:", e instanceof Error ? e.message : e);
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
  return undefined;
}

// ── 호출부가 쓰는 것 ─────────────────────────────────────────────────────────
/**
 * 제목과 본문을 한 번에 번역한다. Claude → Gemini 순으로 시도하고, 본문의 그림 자리가 어긋난 결과는
 * 버리고 다음 엔진으로 넘어간다. 본문 번역이 끝내 안 되면 제목만(또는 빈 값) 돌려준다 — 호출부가 나중에 다시 시도한다.
 */
export async function translateNewsItem(title: string, body: string): Promise<NewsTranslation> {
  if (!isConfigured()) return {};
  const { text, urls } = protectImages(body);
  let titleOnly: string | undefined;
  for (const [name, engine] of [["Claude", claudeTranslate], ["Gemini", geminiTranslate]] as const) {
    const out = await engine(title, text);
    if (!out) continue;
    titleOnly ??= out.title;
    if (!text.trim()) return { title: out.title };
    if (!out.body) continue;
    const restored = restoreImages(out.body, urls);
    if (restored === null) {
      console.warn(`[translate] ${name}: 그림 자리가 원문과 달라 본문 번역을 버림`);
      continue;
    }
    return { title: out.title ?? titleOnly, body: restored, engine: name };
  }
  return titleOnly ? { title: titleOnly } : {};
}
