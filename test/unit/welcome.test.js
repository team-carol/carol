// 처음 추가했을 때 인사·시작 안내(src/bot/welcome.ts), 디스코드 이벤트 웹후크(src/web/discordEvents.ts), /도움말(src/bot/commands/help.ts):
// 안내 메시지 모양, 인사 채널 고르기, 명령 멘션, 이벤트 서명 확인·PING·앱 추가 이벤트, 도움말 묶음.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const { ChannelType } = require("discord.js");
const w = require("../../dist/bot/welcome.js");
const ev = require("../../dist/web/discordEvents.js");
const help = require("../../dist/bot/commands/help.js");
const { setLiveCommands, commandMention } = require("../../dist/bot/utils/commandMention.js");
const { MESSAGES } = require("../../dist/messages.js");

/** 컴포넌트 JSON 에서 글(type 10)과 버튼을 모은다. */
function walk(json, out = { texts: [], buttons: [] }) {
  for (const c of json.components ?? []) {
    if (c.type === 10) out.texts.push(c.content);
    else if (c.type === 2) out.buttons.push(c);
    if (c.components) walk(c, out);
  }
  return out;
}
function render(payload) {
  assert.equal(payload.components.length, 1);
  return walk(payload.components[0].toJSON());
}

test("명령 멘션: 등록 ID 를 알면 </이름 하위:ID>, 모르거나 다른 서버의 길드 명령이면 글자", () => {
  setLiveCommands(new Map(), null);
  assert.equal(commandMention("마이시프트", "연동", "g1"), "`/마이시프트 연동`");
  setLiveCommands(new Map([["마이시프트", { id: "111", name: "마이시프트" }], ["도움말", { id: "222", name: "help" }]]), null);
  assert.equal(commandMention("마이시프트", "연동", "g1"), "</마이시프트 연동:111>");
  assert.equal(commandMention("도움말", undefined, null), "</help:222>", "관리에서 바꾼 이름으로, DM 에서도");
  // 개발 봇은 길드 명령으로 올려 그 서버에서만 눌린다
  setLiveCommands(new Map([["도움말", { id: "222", name: "도움말" }]]), "dev");
  assert.equal(commandMention("도움말", undefined, "dev"), "</도움말:222>");
  assert.equal(commandMention("도움말", undefined, "other"), "`/도움말`");
  assert.equal(commandMention("도움말", undefined, null), "`/도움말`", "DM 에서는 길드 명령을 못 누른다");
  setLiveCommands(new Map(), null);
});

test("시작 안내: 사용자가 정한 문구 그대로 한 메시지(버튼 없음), 서버와 DM 이 같다", () => {
  const guild = render(w.welcomeMessage("g1", "https://cdn.example/a.png"));
  assert.equal(guild.buttons.length, 0, "공지 연결 버튼은 뺐다");
  // 명령이 등록되지 않은 곳(테스트)에서는 멘션 대신 `/이름` 글자 — 사용자가 준 문구와 같은 모양
  assert.equal(guild.texts.join("\n"), [
    "## 우리 처음 만나네요!",
    "> 캐롤봇은 디스코드에서 maimai DX의 프로필과 성과를 쉽게 공유할 수 있도록 도와줍니다.",
    "### 어떻게 사용하나요?",
    "1. 먼저 maishift에 maimai DX 기록을 업로드해 주세요!",
    "2. `/마이시프트 연동` 명령어로 캐롤봇과 maishift를 연동할 수 있어요.",
    "3. `/프로필` `/레이팅표` `/성과` 등 다양한 명령어를 사용해 보세요!",
    "4. 더 많은 명령어는 `/도움말`을 통해 확인하실 수 있습니다.",
    "-# 더 많은 기능을 사용하고 싶으시다면 `/북마클릿` 명령어를 확인해 보세요!",
  ].join("\n"));
  const dm = render(w.welcomeMessage(null));
  assert.deepEqual(dm.texts, guild.texts, "DM 도 같은 안내");
  // 멘션 알림은 보내지 않는다
  assert.deepEqual(w.welcomeMessage(null).allowedMentions, { parse: [] });
});

/** 가짜 채널. canPost=false 면 봇이 글을 못 쓴다. */
function ch(id, { type = ChannelType.GuildText, pos = 0, parentPos = null, canPost = true } = {}) {
  return {
    id, type, rawPosition: pos, parent: parentPos === null ? null : { rawPosition: parentPos },
    permissionsFor: () => ({ has: () => canPost }),
  };
}
function guild(system, channels) {
  return { systemChannel: system, channels: { cache: new Map(channels.map((c) => [c.id, c])) } };
}

test("인사 채널: 시스템 채널 → 글을 쓸 수 있는 첫 텍스트 채널(분류 없는 채널, 분류 순, 분류 안 순)", () => {
  const sys = ch("sys");
  assert.equal(w.pickWelcomeChannel(guild(sys, [sys, ch("a")]), {}).id, "sys");
  const blocked = ch("sys", { canPost: false });
  const list = [
    blocked,
    ch("cat2-first", { pos: 0, parentPos: 2 }),
    ch("cat1-second", { pos: 5, parentPos: 1 }),
    ch("cat1-first", { pos: 3, parentPos: 1 }),
    ch("cat0-readonly", { pos: 0, parentPos: 0, canPost: false }),
    ch("voice", { type: ChannelType.GuildVoice, pos: 0 }),
  ];
  assert.equal(w.pickWelcomeChannel(guild(blocked, list), {}).id, "cat1-first");
  assert.equal(w.pickWelcomeChannel(guild(null, [...list, ch("top", { pos: 9 })]), {}).id, "top", "분류 없는 채널이 먼저");
  assert.equal(w.pickWelcomeChannel(guild(null, [ch("x", { canPost: false })]), {}), null, "쓸 곳이 없으면 인사하지 않는다");
});

test("앱 추가 DM: 내 계정에 추가(integration_type 1)만, 서버에 추가·이상한 id 는 건너뛴다(DB 전에)", async () => {
  let sent = 0;
  const client = { users: { send: async () => { sent++; } }, user: null };
  await w.welcomeUser(client, { integration_type: 0, user: { id: "123456789012345678" } });
  await w.welcomeUser(client, { integration_type: 1, user: { id: "abc" } });
  await w.welcomeUser(client, { integration_type: 1 });
  assert.equal(sent, 0);
});

// ─── 이벤트 웹후크 ─────────────────────────────────────────────────────────
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const PUBLIC_HEX = publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("hex");
function signed(body, { ts = "1765330000", key = privateKey, tamper = false } = {}) {
  const raw = Buffer.from(JSON.stringify(body));
  const sig = crypto.sign(null, Buffer.concat([Buffer.from(ts), raw]), key).toString("hex");
  const req = Readable.from([tamper ? Buffer.from(JSON.stringify({ ...body, x: 1 })) : raw]);
  req.headers = { "x-signature-ed25519": sig, "x-signature-timestamp": ts };
  return req;
}
function fakeRes() {
  const r = { status: 0, body: "" };
  r.writeHead = (s) => { r.status = s; return r; };
  r.end = (b) => { r.body = b ?? ""; };
  return r;
}

test("이벤트 서명: 앱 공개 키로 Ed25519(timestamp + 본문) 확인", () => {
  const key = ev.ed25519PublicKey(PUBLIC_HEX);
  assert.ok(key);
  assert.equal(ev.ed25519PublicKey("zz"), null);
  const body = Buffer.from("{\"type\":0}");
  const sig = crypto.sign(null, Buffer.concat([Buffer.from("100"), body]), privateKey).toString("hex");
  assert.equal(ev.verifyDiscordSignature(key, sig, "100", body), true);
  assert.equal(ev.verifyDiscordSignature(key, sig, "101", body), false, "다른 시각");
  assert.equal(ev.verifyDiscordSignature(key, sig, "100", Buffer.from("{\"type\":1}")), false, "다른 본문");
  assert.equal(ev.verifyDiscordSignature(key, "00", "100", body), false, "모양이 틀린 서명");
});

test("이벤트 웹후크: 처리 함수가 없으면 503, PING 은 204, 앱 추가는 204 뒤 처리, 서명이 틀리면 401", async () => {
  const before = fakeRes();
  await ev.handleDiscordEventRequest(signed({ type: 0 }), before);
  assert.equal(before.status, 503, "봇이 공개 키를 넣기 전");

  const got = [];
  ev.setDiscordEventHandler(PUBLIC_HEX, (d) => got.push(d));
  const ping = fakeRes();
  await ev.handleDiscordEventRequest(signed({ version: 1, application_id: "1", type: 0 }), ping);
  assert.equal(ping.status, 204);
  assert.equal(ping.body, "");
  assert.equal(got.length, 0);

  const data = { integration_type: 1, scopes: ["applications.commands"], user: { id: "123456789012345678" } };
  const auth = fakeRes();
  await ev.handleDiscordEventRequest(signed({ version: 1, application_id: "1", type: 1, event: { type: "APPLICATION_AUTHORIZED", timestamp: "2026-12-10T00:00:00Z", data } }), auth);
  assert.equal(auth.status, 204);
  assert.deepEqual(got, [data]);

  const other = fakeRes();
  await ev.handleDiscordEventRequest(signed({ version: 1, type: 1, event: { type: "ENTITLEMENT_CREATE", data: {} } }), other);
  assert.equal(other.status, 204);
  assert.equal(got.length, 1, "다른 이벤트는 처리하지 않는다");

  const bad = fakeRes();
  await ev.handleDiscordEventRequest(signed({ version: 1, type: 1, event: { type: "APPLICATION_AUTHORIZED", data } }, { tamper: true }), bad);
  assert.equal(bad.status, 401);
  const wrongKey = fakeRes();
  await ev.handleDiscordEventRequest(signed({ type: 0 }, { key: crypto.generateKeyPairSync("ed25519").privateKey }), wrongKey);
  assert.equal(wrongKey.status, 401);
  assert.equal(got.length, 1);
});

test("/도움말: 인사·버전 → 아이콘 묶음별 인용 줄(명령어 설명 그대로) → 초대 버튼 → 작은 글", () => {
  const def = (key, description, options) => ({ key, json: { name: key, description, ...(options ? { options } : {}) } });
  const defs = [
    def("프로필", "maimai DX 프로필 카드를 봅니다."),
    def("관리", "관리 페이지"),
    def("새명령", "새로 만든 명령"),
    def("문의", "버그나 문의를 보냅니다."),
    def("마이시프트", "maishift 계정 연동", [
      { type: 1, name: "연동", description: "maishift 아이디를 연동합니다." },
      { type: 1, name: "해제", description: "maishift 연동을 해제합니다." },
    ]),
    def("도움말", "이 메시지를 표시합니다."),
  ];
  const json = help.helpContainer(defs, "g1", { version: "9.9.9", avatarUrl: "https://cdn.example/a.png", inviteUrl: "https://carol.example/invite" }).toJSON();
  assert.equal(json.components[0].type, 9, "제목 옆 봇 아바타(섹션)");
  const { texts, buttons } = walk(json);
  assert.ok(texts[0].startsWith("## 👋 안녕하세요, 캐롤봇입니다!"));
  assert.ok(texts[0].includes("배포 버전 `v9.9.9`"));
  const body = texts.slice(1, -1).join("\n");
  assert.ok(!body.includes("관리 페이지"), "/관리 는 숨긴다");
  const order = ["### 🔰 시작하기", "> `/마이시프트 연동` - maishift 아이디를 연동합니다.", "> `/마이시프트 해제` - maishift 연동을 해제합니다.",
    "### 📊 기록 보기", "> `/프로필` - maimai DX 프로필 카드를 봅니다.",
    "### ⚙️ 서버와 그 밖", "> `/문의` - 버그나 문의를 보냅니다.", "> `/도움말` - 이 메시지를 표시합니다.", "> `/새명령` - 새로 만든 명령"];
  let at = -1;
  for (const line of order) {
    const k = body.indexOf(line);
    assert.ok(k > at, `${line} 순서`);
    at = k;
  }
  assert.ok(!body.includes("곡 고르기"), "명령이 없는 묶음은 뺀다");
  assert.deepEqual(buttons.map((b) => [b.style, b.url, b.label]), [[5, "https://carol.example/invite", MESSAGES["help.invite"]]]);
  assert.equal(texts.at(-1), MESSAGES["help.footer"]);

  const plain = walk(help.helpContainer(defs, "g1", { hideReport: true }).toJSON());
  assert.ok(!plain.texts.join("\n").includes("/문의"), "/문의 설정이 없으면 숨긴다");
  assert.equal(plain.buttons.length, 0, "초대 주소가 없으면 버튼 없음");
});

test("문구: 시작 안내·도움말 키가 다 있고, 공지 연결 문구는 없다", () => {
  const keys = Object.keys(MESSAGES).filter((k) => k.startsWith("welcome.") || k.startsWith("help."));
  for (const k of ["welcome.title", "welcome.body", "welcome.stepsTitle", "welcome.steps", "welcome.extra", "help.title", "help.row", "help.footer"]) {
    assert.ok(keys.includes(k), k);
  }
  for (const k of keys) assert.ok(MESSAGES[k].trim(), k);
  assert.ok(!keys.some((k) => k.startsWith("welcome.announce.") || k === "welcome.channelName"), "공지 연결은 뺐다(2026-12-10)");
});
