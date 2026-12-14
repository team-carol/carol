// 슬래시 명령어 현지화(src/commandLocalizations.ts): 모든 명령·옵션·선택지에 영어(en-US·en-GB)·일본어(ja) 번역이 있고
// 디스코드 규칙(이름 정규식·길이·소문자, 같은 명령 안에서 이름이 겹치지 않음)을 지키는지 본다.
// 등록하지 않는 명령(스탬프 등)도 src/bot/commands 에 있으면 함께 본다.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const l10n = require("../../dist/commandLocalizations.js");
const co = require("../../dist/commandOverrides.js");

const LOCALES = ["en-US", "en-GB", "ja"];
// 디스코드 문서의 CHAT_INPUT 이름 규칙(유니코드). 영문처럼 소문자가 있는 글자는 소문자만.
const NAME_RE = /^[-_\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;
const SUBCOMMAND = 1;
const SUBCOMMAND_GROUP = 2;

const dir = path.join(__dirname, "../../dist/bot/commands");
const modules = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => ({ file: f, mod: require(path.join(dir, f)) }));
const raw = modules.filter((m) => m.mod.data).map((m) => m.mod.data.toJSON());
const commands = raw.map((j) => l10n.localizeCommand(j));

function checkName(where, name) {
  assert.ok(NAME_RE.test(name), `${where}: 디스코드 이름 규칙에 맞지 않습니다: "${name}"`);
  assert.equal(name, name.toLowerCase(), `${where}: 소문자여야 합니다: "${name}"`);
}
function checkLocales(where, map, max, isName) {
  assert.ok(map, `${where}: 번역이 없습니다 (src/commandLocalizations.ts 에 넣을 것)`);
  assert.deepEqual(Object.keys(map).sort(), [...LOCALES].sort(), `${where}: en-US·en-GB·ja 가 모두 있어야 합니다`);
  for (const loc of LOCALES) {
    const v = map[loc];
    assert.ok(typeof v === "string" && v.trim().length > 0 && v.length <= max, `${where} [${loc}]: 1~${max}자여야 합니다: "${v}"`);
    if (isName) checkName(`${where} [${loc}]`, v);
  }
  assert.equal(map["en-US"], map["en-GB"], `${where}: 영어는 미국·영국이 같아야 합니다`);
}

/** 한 옵션 배열(같은 명령·하위 명령 안)의 이름 겹침: 같은 언어끼리, 그리고 다른 옵션의 기본 이름과. */
function checkSiblings(where, opts) {
  const defaults = opts.map((o) => o.name);
  for (const loc of LOCALES) {
    const names = opts.map((o) => o.name_localizations?.[loc] ?? o.name);
    const dup = names.find((n, k) => names.indexOf(n) !== k);
    assert.equal(dup, undefined, `${where} [${loc}]: 옵션 이름이 겹칩니다: ${dup}`);
    names.forEach((n, k) => {
      const clash = defaults.findIndex((d, j) => j !== k && d === n);
      assert.equal(clash, -1, `${where} [${loc}]: "${n}" 이(가) 다른 옵션의 기본 이름과 겹칩니다`);
    });
  }
}

function walkOptions(where, opts) {
  checkSiblings(where, opts);
  for (const o of opts) {
    const w = `${where} ${o.name}`;
    checkLocales(`${w} 이름`, o.name_localizations, 32, true);
    checkLocales(`${w} 설명`, o.description_localizations, 100, false);
    for (const c of o.choices ?? []) checkLocales(`${w} 선택지 ${c.name}`, c.name_localizations, 100, false);
    if (o.type === SUBCOMMAND || o.type === SUBCOMMAND_GROUP) walkOptions(w, o.options ?? []);
  }
}

test("명령 파일을 읽었다", () => {
  assert.ok(commands.length >= 20, `명령이 ${commands.length}개뿐입니다`);
});

test("모든 명령·옵션·선택지에 영어·일본어 이름과 설명이 있고 디스코드 규칙에 맞는다", () => {
  for (const c of commands) {
    checkLocales(`/${c.name} 이름`, c.name_localizations, 32, true);
    checkLocales(`/${c.name} 설명`, c.description_localizations, 100, false);
    walkOptions(`/${c.name}`, c.options ?? []);
  }
});

test("현지화한 명령 이름이 언어마다 겹치지 않는다", () => {
  const defaults = commands.map((c) => c.name);
  for (const loc of LOCALES) {
    const names = commands.map((c) => c.name_localizations[loc]);
    const dup = names.find((n, k) => names.indexOf(n) !== k);
    assert.equal(dup, undefined, `[${loc}] 명령 이름이 겹칩니다: ${dup}`);
    names.forEach((n, k) => assert.ok(!defaults.some((d, j) => j !== k && d === n), `[${loc}] "${n}" 이(가) 다른 명령의 기본 이름과 겹칩니다`));
  }
});

test("번역 표에 없는 명령·옵션·선택지가 남아 있지 않다(이름을 바꾸거나 지웠으면 표도 고칠 것)", () => {
  const byName = new Map(raw.map((j) => [j.name, j]));
  for (const [cmd, entry] of Object.entries(l10n.COMMAND_L10N)) {
    const json = byName.get(cmd);
    assert.ok(json, `없는 명령의 번역입니다: ${cmd}`);
    const walk = (where, table, opts) => {
      for (const [name, e] of Object.entries(table ?? {})) {
        const op = (opts ?? []).find((o) => o.name === name);
        assert.ok(op, `${where}: 없는 옵션의 번역입니다: ${name}`);
        for (const v of Object.keys(e.choices ?? {})) {
          assert.ok((op.choices ?? []).some((c) => String(c.value) === v), `${where} ${name}: 없는 선택지 값의 번역입니다: ${v}`);
        }
        walk(`${where} ${name}`, e.options, op.options);
      }
    };
    walk(`/${cmd}`, entry.options, json.options);
  }
});

test("메시지 컨텍스트 메뉴 명령에도 영어·일본어 이름이 있다", () => {
  const menus = modules.filter((m) => m.mod.contextData).map((m) => l10n.localizeMessageCommand(m.mod.contextData.toJSON()));
  assert.ok(menus.length >= 1);
  for (const m of menus) checkLocales(`메뉴 "${m.name}"`, m.name_localizations, 32, false);
  for (const name of Object.keys(l10n.MESSAGE_COMMAND_L10N)) assert.ok(menus.some((m) => m.name === name), `없는 메뉴의 번역입니다: ${name}`);
});

test("현지화는 코드 정의를 바꾸지 않고, 표에 없는 명령은 그대로 둔다", () => {
  const json = raw.find((j) => j.name === "검색");
  const before = JSON.stringify(json);
  const out = l10n.localizeCommand(json);
  assert.equal(JSON.stringify(json), before);
  assert.equal(out.name, "검색");
  assert.equal(out.name_localizations.ja, "検索");
  assert.deepEqual(out.options.map((o) => o.name), json.options.map((o) => o.name));
  const unknown = { name: "없는명령", description: "d", type: 1 };
  assert.equal(l10n.localizeCommand(unknown), unknown);
});

test("/관리 덮어쓰기는 한국어 기본값만 바꾸고 번역은 그대로 남긴다", () => {
  const json = l10n.localizeCommand(raw.find((j) => j.name === "프로필"));
  const out = co.applyOverride(json, { name: "내프로필", description: "새 설명", optionNames: { 형식: "보기" }, optionDescriptions: { 유저: "누구" } });
  assert.equal(out.name, "내프로필");
  assert.equal(out.description, "새 설명");
  assert.deepEqual(out.name_localizations, json.name_localizations);
  assert.deepEqual(out.description_localizations, json.description_localizations);
  const fmt = out.options.find((o) => o.name === "보기");
  assert.equal(fmt.name_localizations.ja, "形式");
  assert.equal(fmt.choices.find((c) => c.value === "image").name_localizations["en-US"], "Image");
  assert.equal(out.options.find((o) => o.name === "유저").description_localizations.ja, json.options.find((o) => o.name === "유저").description_localizations.ja);
});

test("/관리 덮어쓰기: 옵션 이름을 다른 옵션의 영어·일본어 이름으로 바꿀 수 없다", () => {
  const json = l10n.localizeCommand(raw.find((j) => j.name === "프로필"));
  co.setCommandDefinitions([{ key: "프로필", json }], async () => {});
  assert.equal(co.validateOverride("프로필", { optionNames: { 형식: "보기" } }), null);
  assert.equal(co.validateOverride("프로필", { optionNames: { 형식: "format" } }), null); // 자기 번역과 같은 이름은 괜찮다
  assert.ok(co.validateOverride("프로필", { optionNames: { 유저: "format" } }));
  assert.ok(co.validateOverride("프로필", { optionNames: { 형식: "ユーザー" } }));
});
