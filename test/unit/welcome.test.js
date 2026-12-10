// 서버 입장 인사(src/bot/welcome.ts)와 /도움말(src/bot/commands/help.ts): 인사 메시지 모양(공지 칸·버튼),
// 인사 채널 고르기, 명령 멘션, 도움말 묶음.
const test = require("node:test");
const assert = require("node:assert/strict");
const { ChannelType } = require("discord.js");
const { CONFIG } = require("../../dist/config.js");
const w = require("../../dist/bot/welcome.js");
const help = require("../../dist/bot/commands/help.js");
const { setLiveCommands, commandMention } = require("../../dist/bot/utils/commandMention.js");
const { MESSAGES } = require("../../dist/messages.js");

/** 컴포넌트 JSON 에서 글(type 10)과 버튼·메뉴를 모은다. */
function walk(json, out = { texts: [], buttons: [], selects: [] }) {
  for (const c of json.components ?? []) {
    if (c.type === 10) out.texts.push(c.content);
    else if (c.type === 2) out.buttons.push(c);
    else if (c.type === 8) out.selects.push(c);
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
  assert.equal(commandMention("도움말", undefined, "g1"), "</help:222>", "관리에서 바꾼 이름으로");
  // 개발 봇은 길드 명령으로 올려 그 서버에서만 눌린다
  setLiveCommands(new Map([["도움말", { id: "222", name: "도움말" }]]), "dev");
  assert.equal(commandMention("도움말", undefined, "dev"), "</도움말:222>");
  assert.equal(commandMention("도움말", undefined, "other"), "`/도움말`");
  setLiveCommands(new Map(), null);
});

test("인사 메시지: 공지 채널 설정이 없으면 인사만(버튼 없음), 연결했으면 채널과 두 버튼", () => {
  const off = render(w.welcomeMessage({ kind: "disabled" }, "g1"));
  assert.equal(off.buttons.length, 0);
  assert.ok(off.texts[0].startsWith(MESSAGES["welcome.title"]));
  assert.ok(off.texts[0].includes("`/마이시프트 연동`") && off.texts[0].includes("`/도움말`"), "시작 명령과 /도움말 안내");

  const on = render(w.welcomeMessage({ kind: "followed", channelId: "555" }, "g1", "https://cdn.example/a.png"));
  assert.deepEqual(on.buttons.map((b) => b.custom_id), ["welcome:move", "welcome:create"]);
  assert.equal(on.buttons[0].label, MESSAGES["welcome.moveButton"]);
  assert.equal(on.buttons[1].label, MESSAGES["welcome.createButton"]);
  assert.ok(on.texts.some((t) => t.includes("<#555>")), "공지가 오는 채널");
  assert.ok(on.texts.some((t) => t === MESSAGES["welcome.adminHint"]), "관리 권한 안내");

  const perm = render(w.welcomeMessage({ kind: "needPermission", channelId: "555" }, "g1"));
  assert.equal(perm.buttons[0].label, MESSAGES["welcome.chooseButton"], "연결하지 못했으면 채널 고르기");
  assert.ok(perm.texts.some((t) => t.includes("웹후크 관리")), "어떤 권한이 필요한지");
  for (const kind of ["failed", "off"]) {
    const r = render(w.welcomeMessage({ kind }, "g1"));
    assert.equal(r.buttons.length, 2, kind);
    assert.ok(r.texts.some((t) => t === MESSAGES[`welcome.announce.${kind}`]), kind);
  }
  // 멘션 알림은 보내지 않는다
  assert.deepEqual(w.welcomeMessage({ kind: "disabled" }, null).allowedMentions, { parse: [] });
});

test("공지 채널 ID: 설정이 비었거나 모양이 틀리면 꺼짐", () => {
  const saved = CONFIG.carolAnnounceChannelId;
  try {
    CONFIG.carolAnnounceChannelId = "";
    assert.equal(w.announceSourceId(), null);
    CONFIG.carolAnnounceChannelId = "공지 채널";
    assert.equal(w.announceSourceId(), null);
    CONFIG.carolAnnounceChannelId = " 1234567890123456789 ";
    assert.equal(w.announceSourceId(), "1234567890123456789");
  } finally {
    CONFIG.carolAnnounceChannelId = saved;
  }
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

test("/도움말: 묶음 순서, 하위 명령은 한 줄씩, /관리 숨김, 묶음에 없는 새 명령은 마지막 묶음 끝", () => {
  const def = (key, description, options) => ({ key, json: { name: key, description, ...(options ? { options } : {}) } });
  const defs = [
    def("프로필", "프로필 보기"),
    def("관리", "관리 페이지"),
    def("새명령", "새로 만든 명령"),
    def("문의", "이슈 등록"),
    def("마이시프트", "maishift 계정 연동", [
      { type: 1, name: "연동", description: "maishift 아이디를 연동합니다" },
      { type: 1, name: "해제", description: "연동을 해제합니다" },
    ]),
    def("도움말", "캐롤봇 명령어 안내"),
  ];
  const { texts } = walk(help.helpContainer(defs, "g1").toJSON());
  assert.equal(texts[0], MESSAGES["help.title"]);
  const body = texts.slice(2).join("\n");
  assert.ok(!body.includes("관리 페이지"), "/관리 는 숨긴다");
  const order = ["### 시작하기", "`/마이시프트 연동` maishift 아이디를 연동합니다", "`/마이시프트 해제` 연동을 해제합니다",
    "### 기록 보기", "`/프로필` 프로필 보기", "### 서버와 그 밖", "`/문의` 이슈 등록", "`/도움말` 캐롤봇 명령어 안내", "`/새명령` 새로 만든 명령"];
  let at = -1;
  for (const line of order) {
    const k = body.indexOf(line);
    assert.ok(k > at, `${line} 순서`);
    at = k;
  }
  assert.ok(!body.includes("### 곡 고르기"), "명령이 없는 묶음은 뺀다");
  const noReport = walk(help.helpContainer(defs, "g1", { hideReport: true }).toJSON()).texts.join("\n");
  assert.ok(!noReport.includes("/문의"), "/문의 설정이 없으면 숨긴다");
});

test("문구: 인사·도움말 키가 다 있고 비어 있지 않다", () => {
  const keys = Object.keys(MESSAGES).filter((k) => k.startsWith("welcome.") || k.startsWith("help."));
  assert.ok(keys.length > 30);
  for (const k of keys) assert.ok(MESSAGES[k].trim(), k);
  // 디스코드 채널 이름 규칙: 띄어쓰기 없음, 100자 이하
  assert.ok(!/\s/.test(MESSAGES["welcome.channelName"]) && MESSAGES["welcome.channelName"].length <= 100);
  // 버튼 글자 80자 한도
  for (const k of ["welcome.moveButton", "welcome.chooseButton", "welcome.createButton", "welcome.offButton"]) assert.ok(MESSAGES[k].length <= 80, k);
});
