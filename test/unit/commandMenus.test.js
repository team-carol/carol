// 명령어 덮어쓰기(/관리 → 명령어)와 /곡추천·/랜덤 조건 인코딩(customId 에 담는 값).
const test = require("node:test");
const assert = require("node:assert/strict");
const co = require("../../dist/commandOverrides.js");
const songrec = require("../../dist/bot/commands/songrec.js");
const random = require("../../dist/bot/commands/random.js");

const DEF = {
  name: "곡추천", description: "기본 설명", type: 1,
  options: [
    { name: "레벨", description: "레벨 설명", type: 3 },
    { name: "필수", description: "필수 설명", type: 3, required: true },
    { name: "user", description: "유저", type: 6 },
  ],
};

test("applyOverride: 이름·설명·옵션 설명을 바꾸고, 순서를 바꿔도 필수 옵션은 앞에", () => {
  const out = co.applyOverride(DEF, { name: "추천", description: "새 설명", order: ["user", "레벨", "필수"], optionDescriptions: { user: "누구" } });
  assert.equal(out.name, "추천");
  assert.equal(out.description, "새 설명");
  assert.deepEqual(out.options.map((o) => o.name), ["필수", "user", "레벨"]);
  assert.equal(out.options[1].description, "누구");
  assert.equal(co.applyOverride(DEF, undefined), DEF);
});

test("validateOverride: 디스코드 이름 규칙·중복·옵션 순서를 검사한다", () => {
  co.setCommandDefinitions([{ key: "곡추천", json: DEF }, { key: "랜덤", json: { name: "랜덤", description: "d", type: 1 } }], async () => {});
  assert.equal(co.validateOverride("곡추천", { name: "추천" }), null);
  assert.ok(co.validateOverride("곡추천", { name: "Song" })); // 대문자
  assert.ok(co.validateOverride("곡추천", { name: "곡 추천" })); // 공백
  assert.ok(co.validateOverride("곡추천", { name: "랜덤" })); // 다른 명령 이름
  assert.ok(co.validateOverride("곡추천", { order: ["레벨", "user"] })); // 옵션 빠짐
  assert.ok(co.validateOverride("곡추천", { description: "" }));
  assert.ok(co.validateOverride("없는명령", {}));
});

test("곡추천 조건: customId 값으로 갔다가 그대로 돌아온다", () => {
  const s = { mode: "l", level: "14+", criterion: "ALL_PERFECT", category: "new", play: "unplayed", count: 3, target: "123456789012345678" };
  const code = songrec.encodeRecState(s);
  assert.deepEqual(songrec.decodeRecState(code), s);
  // 예전(2.4.1 까지) 조건 값의 난이도·타입 칸은 무시하고 나머지는 그대로 읽는다
  const old = code.split("."); old[3] = "3"; old[4] = "D"; // 예전 난이도(MASTER)·타입(DX) 칸을 채운 값
  assert.deepEqual(songrec.decodeRecState(old.join(".")), s);
  // 곡 수는 최대 3(예전 4·5 는 3으로)
  assert.equal(songrec.decodeRecState(code.replace(/.3.(d+)$/, ".5.$1")).count, 3);
  assert.ok(`rec:s:cr:${s.target}:${s.target}:${code}`.length <= 100);
  // 레벨이 없으면 레이팅 모드, 이상한 값은 버린다
  assert.equal(songrec.decodeRecState(`l........${s.target}`).mode, "r");
  assert.equal(songrec.decodeRecState("x.1.2.3"), null);
});

test("랜덤 조건: 36진수 사용자 id 와 함께 customId 100자 안에서 돌아온다", () => {
  const s = { min: 13.7, max: 14.5, kind: "ST", diff: "Re:MASTER", genre: "", version: "", plus: "", play: "N", count: 4, target: "987654321098765432", playlist: 1234567890, era: "dx" };
  const code = random.encodeRandomState(s);
  assert.deepEqual(random.decodeRandomState(code), s);
  assert.equal(random.fromB36(random.toB36(s.target)), s.target);
  const key = random.toB36(s.target);
  assert.ok(`rnd:s:mn:${key}:${key}:${code}`.length <= 100);
});

test("maishiftVersionId: 세대·PLUS → maishift 버전 번호", () => {
  const names = require("../../dist/constants.js").VERSION_NAMES;
  const id = (name, plus) => random.maishiftVersionId(names.indexOf(name), plus);
  assert.equal(id("maimai", false), 0);
  assert.equal(id("maimai", true), 1);
  assert.equal(id("FiNALE", false), 12);
  assert.equal(id("でらっくす", false), 13);
  assert.equal(id("でらっくす", true), 14);
  assert.equal(id("CiRCLE", true), 26);
  assert.equal(id("MAGiCAL", false), 27);
  assert.equal(id("MAGiCAL", true), 28);
});

test("targetLine: 공개 결과 맨 위 \"@대상 님의 기록\" 한 줄, 멘션 알림은 끈다", () => {
  const { withTarget, targetLine } = require("../../dist/bot/utils/targetLine.js");
  assert.deepEqual(withTarget("123"), { content: "-# <@123> 님의 기록", allowedMentions: { parse: [] } });
  assert.equal(withTarget("123", "안내").content, "-# <@123> 님의 기록\n안내");
  assert.equal(targetLine("9", "circle.targetLine"), "-# <@9> 님의 서클");
});

test("headerWithTarget: 제목 머리글 첫 줄 오른쪽에 @대상만", () => {
  const { headerWithTarget } = require("../../dist/bot/utils/targetLine.js");
  assert.equal(headerWithTarget("## 곡 추천\n-# 설명", "7"), "## 곡 추천 <@7>\n-# 설명");
  assert.equal(headerWithTarget("## 랜덤", "7"), "## 랜덤 <@7>");
  assert.equal(headerWithTarget("## 랜덤", null), "## 랜덤");
});

test("곡추천 레벨 다음 곡 기준 PLAYED(60% 이상): 조건 값 왕복, 예전 기준 번호는 그대로", () => {
  const s = { mode: "l", level: "13+", criterion: "PLAYED", category: "", play: "", count: 2, target: "123456789012345678" };
  assert.deepEqual(songrec.decodeRecState(songrec.encodeRecState(s)), s);
  // SSS 는 예전처럼 4번(PLAYED 를 끝에 붙여 번호가 밀리지 않는다)
  assert.equal(songrec.encodeRecState({ ...s, criterion: "SSS" }).split(".")[2], "4");
  const r = (ach) => ({ title: "x", musicKind: "DX", diff: "MASTER", achievementVal: ach, fc: "", sync: "" });
  assert.equal(songrec.meetsCriterion(r(60), "PLAYED"), true);
  assert.equal(songrec.meetsCriterion(r(59.99), "PLAYED"), false);
});

test("옵션 이름 덮어쓰기: 순서는 원래 이름 기준, 디스코드에는 바뀐 이름, 들어오면 원래 이름으로", () => {
  co.setCommandDefinitions([{ key: "곡추천", json: DEF }], async () => {});
  const out = co.applyOverride(DEF, { order: ["user", "레벨", "필수"], optionNames: { 레벨: "단계", user: "유저" } });
  assert.deepEqual(out.options.map((o) => o.name), ["필수", "유저", "단계"]);
  assert.equal(co.validateOverride("곡추천", { optionNames: { 레벨: "단계" } }), null);
  assert.ok(co.validateOverride("곡추천", { optionNames: { 레벨: "Level" } })); // 대문자
  assert.ok(co.validateOverride("곡추천", { optionNames: { 레벨: "필수" } })); // 다른 옵션과 겹침
  assert.ok(co.validateOverride("곡추천", { optionNames: { 없는옵션: "x" } }));
});

test("옵션 이름을 바꿔 저장해도 관리 페이지 순서는 원래 이름이라 다음 저장이 통과한다", () => {
  co.setCommandDefinitions([{ key: "곡추천", json: DEF }], async () => {});
  const o = { optionNames: { user: "유저" } };
  // 관리 페이지에 넘기는 순서(원래 이름)
  const order = co.orderedOptions(DEF, o).map((x) => x.name);
  assert.deepEqual(order, ["필수", "레벨", "user"]);
  assert.equal(co.validateOverride("곡추천", { ...o, order }), null);
  // 다시 원래 이름으로 돌려 저장해도 통과
  assert.equal(co.validateOverride("곡추천", { order, optionNames: { user: "user" } }), null);
});

test("canonicalOrder: 예전 페이지가 바뀐 이름으로 보낸 순서를 원래 이름으로 되돌린다", () => {
  co.setCommandDefinitions([{ key: "곡추천", json: DEF }], async () => {});
  const o = { optionNames: { user: "유저" } };
  assert.deepEqual(co.canonicalOrder("곡추천", ["필수", "레벨", "유저"], o), ["필수", "레벨", "user"]);
  assert.deepEqual(co.canonicalOrder("곡추천", ["필수", "레벨", "user"], o), ["필수", "레벨", "user"]);
  // 두 옵션 이름을 맞바꾼 경우: 원래 이름과 같은 값은 그대로
  assert.deepEqual(co.canonicalOrder("곡추천", ["필수", "레벨", "user"], { optionNames: { 레벨: "user", user: "레벨" } }), ["필수", "레벨", "user"]);
});

test("옵션 이름 덮어쓰기를 코드 기본값으로 옮긴 뒤 남은 덮어쓰기(user → 유저)는 들어온 이름을 되돌리지 않는다", () => {
  const now = { ...DEF, options: DEF.options.map((o) => (o.name === "user" ? { ...o, name: "유저" } : o)) };
  const maps = co.liveOptionNameMaps({ 곡추천: { optionNames: { user: "유저", 레벨: "단계" } } }, [{ key: "곡추천", json: now }]);
  assert.deepEqual([...maps.get("곡추천")], [["단계", "레벨"]]);
  // 정의를 모르는 명령은 예전처럼 다 넣는다
  assert.deepEqual([...co.liveOptionNameMaps({ 랜덤: { optionNames: { user: "유저" } } }, []).get("랜덤")], [["유저", "user"]]);
  // 남은 게 없으면 그 명령은 빠진다
  assert.equal(co.liveOptionNameMaps({ 곡추천: { optionNames: { user: "유저" } } }, [{ key: "곡추천", json: now }]).has("곡추천"), false);
  // 디스코드에 올릴 모양에도 입히지 않는다
  assert.deepEqual(co.applyOverride(now, { optionNames: { user: "유저" } }).options.map((o) => o.name), ["필수", "레벨", "유저"]);
});
