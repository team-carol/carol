const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { Client } = require("pg");

let temporaryPostgresSequence = 0;
async function temporaryPostgres() {
  if (process.env.TEST_DATABASE_URL) return { url: process.env.TEST_DATABASE_URL, stop: async () => {} };
  const name = `carol-pg-${process.pid}-${++temporaryPostgresSequence}`;
  // -v: postgres 이미지는 데이터 디렉터리를 익명 볼륨으로 만든다. 같이 지우지 않으면 실행마다 쌓여
  // Docker 디스크를 채운다(한 세션에 93개, 4.5GB).
  // A failed prior run must not make this test attach to an unrelated
  // container with the same deterministic name.
  try { execFileSync("docker", ["rm", "-f", "-v", name], { stdio: "ignore" }); } catch {}
  execFileSync("docker", ["run", "--rm", "-d", "--name", name, "-e", "POSTGRES_PASSWORD=test", "-e", "POSTGRES_DB=carol", "-p", "127.0.0.1::5432", "postgres:16"], { stdio: "ignore" });
  const port = execFileSync("docker", ["port", name, "5432/tcp"], { encoding: "utf8" }).trim().match(/:(\d+)$/)[1];
  const url = `postgres://postgres:test@127.0.0.1:${port}/carol`;
  // pg_isready inside the container also reports the short-lived initdb
  // server.  Verify a real host connection and retry until the final server
  // has survived a complete connect/query/close cycle.
  let connected = false;
  for (let i = 0; i < 90; i++) {
    const client = new Client({ connectionString: url });
    try { await client.connect(); await client.query("SELECT 1"); await client.end(); connected = true; break; }
    catch { try { await client.end(); } catch {} await new Promise((resolve) => setTimeout(resolve, 500)); }
  }
  if (!connected) {
    try { execFileSync("docker", ["rm", "-f", "-v", name], { stdio: "ignore" }); } catch {}
    throw new Error(`temporary postgres host connection failed after 90 retries (${url}, container ${name})`);
  }
  return { url, stop: async () => { try { execFileSync("docker", ["rm", "-f", "-v", name], { stdio: "ignore" }); } catch {} } };
}

// 현행 성과 추적: 매 동기화마다 전체 클리어 스냅샷을 chart_clears 에 upsert하면서
// 직전 값과 원자적으로 비교(upsertChartClears) → 오른 채보만 achievement_play_event_log 에
// 이벤트로 기록 → getDailyAchievementSummaries 가 하루 창에서 채보별 dedup + 최소 달성률 필터.
test("chart_clears diff → 이벤트 로그 → 일일 성과 요약", async () => {
  const pg = await temporaryPostgres();
  process.env.DATABASE_URL = pg.url;
  const { PostgresStorage } = require("../dist/storage/postgres");
  const db = new PostgresStorage(pg.url);

  const KEY = "intl:diffuser";
  const DAY0 = Date.UTC(2026, 0, 1, 19); // 2026-01-02 04:00 KST
  const DAY = 24 * 60 * 60 * 1000;
  const cc = (chartKey, ach, fc = "", sync = "") => ({ chartKey, achievementVal: ach, fc, sync });
  const ev = (id, chartKey, ach, before, playedAt, extra = {}) => ({
    profileKey: extra.profileKey || KEY,
    sourcePlayId: id, chartKey, playedAt, sourceSequence: Number(id) || 1,
    recordJson: "{}", achievementVal: ach, achievementBefore: before,
    fc: extra.fc || "", sync: extra.sync || "", ratingUp: extra.ratingUp,
    title: chartKey, diff: "MASTER", level: "13+", musicKind: "DX", achievementText: `${ach}%`,
  });

  try {
    await db.initialize();

    // ── upsertChartClears: 직전 스냅샷이 없으면 (chart_clears 비어있음) 친 채보가 전부 "신규" ──
    const first = await db.upsertChartClears(KEY, [
      cc("A|DX|MASTER", 90),
      cc("B|DX|MASTER", 0),        // 클리어 안 한 채보 → diff 아님
      cc("C|DX|MASTER", 80, "FC"),
    ]);
    assert.deepEqual(first.map((d) => d.chartKey).sort(), ["A|DX|MASTER", "C|DX|MASTER"]);
    assert.equal(first.find((d) => d.chartKey === "A|DX|MASTER").achievementBefore, 0);

    // ── 2번째: 실제로 오른 것만 돌아온다 ──
    const second = await db.upsertChartClears(KEY, [
      cc("A|DX|MASTER", 95),              // 90 → 95 달성률 상승
      cc("B|DX|MASTER", 0),               // 여전히 0
      cc("C|DX|MASTER", 80, "AP"),        // 같은 %, FC → AP 콤보 등급 상승
      cc("E|DX|MASTER", 60, "", "FS"),    // 신규 채보 + FS(sync rank 2)
    ]);
    assert.deepEqual(second.map((d) => d.chartKey).sort(), ["A|DX|MASTER", "C|DX|MASTER", "E|DX|MASTER"]);
    assert.equal(second.find((d) => d.chartKey === "A|DX|MASTER").achievementBefore, 90);
    assert.equal(second.find((d) => d.chartKey === "C|DX|MASTER").achievementBefore, 80);

    // 변화 없으면 빈 배열
    assert.deepEqual(await db.upsertChartClears(KEY, [cc("A|DX|MASTER", 95), cc("C|DX|MASTER", 80, "AP")]), []);

    // ── 순수 SYNC(rank 1)는 성과 트리거 아님, FS(rank 2)로 올라가야 인정 ──
    assert.deepEqual((await db.upsertChartClears(KEY, [cc("D|DX|MASTER", 70)])).map((d) => d.chartKey), ["D|DX|MASTER"]);
    assert.deepEqual(await db.upsertChartClears(KEY, [cc("D|DX|MASTER", 70, "", "SYNC")]), []);
    assert.deepEqual((await db.upsertChartClears(KEY, [cc("D|DX|MASTER", 70, "", "FS")])).map((d) => d.chartKey), ["D|DX|MASTER"]);

    // ── achievement_play_event_log 기록 ──
    await db.saveAchievementPlayEventLogBatch([
      ev("1", "A|DX|MASTER", 95, 90, DAY0 + 1, { ratingUp: 12 }),
      ev("2", "C|DX|MASTER", 80, 80, DAY0 + 2, { fc: "AP" }), // 점수 상승 없음, 마크만
      ev("3", "E|DX|MASTER", 60, 0, DAY0 + 3, { sync: "FS" }),
      ev("4", "F|DX|MASTER", 50, 0, DAY0 + 4), // 임계 미만 + 마크 없음
      ev("5", "G|DX|MASTER", 99, 88, DAY0 + DAY + 5), // 다음 플레이데이
    ]);
    const raw = await db.getAchievementPlayEventLog(KEY);
    assert.equal(raw.length, 5);
    assert.equal(raw.every((x) => x.isBaseline === 0 && x.isMeaningful === 1), true);
    assert.equal(raw.every((x) => typeof x.playedAt === "number"), true);
    // 시간 창은 [from, to)
    assert.equal((await db.getAchievementPlayEventLog(KEY, DAY0, DAY0 + DAY)).length, 4);
    const e1 = raw.find((x) => x.sourcePlayId === "1");
    assert.equal(e1.scoreGain, 5);
    assert.equal(e1.achievementBefore, 90);
    assert.equal(e1.ratingGain, 12); // ratingUp 그대로
    assert.equal(raw.find((x) => x.sourcePlayId === "2").scoreGain, 0);

    // dedup: 같은 sourcePlayId 재전송 → 중복 안 됨. 이미 있는 rating_up 은 덮어쓰지 않음
    await db.saveAchievementPlayEventLogBatch([ev("1", "A|DX|MASTER", 95, 90, DAY0 + 1, { ratingUp: 999 })]);
    assert.equal((await db.getAchievementPlayEventLog(KEY)).length, 5);
    assert.equal((await db.getAchievementPlayEventLog(KEY)).find((x) => x.sourcePlayId === "1").ratingUp, 12);

    // ── getDailyAchievementSummaries: discord 유저 → 프로필 매핑에 sessions 행 필요 ──
    await db.pool.query("INSERT INTO sessions(discord_user_id,friend_code,default_server) VALUES ('disc-1','diffuser','intl')");
    await db.setAchievementMinimum("disc-1", 90);
    const day1 = await db.getDailyAchievementSummaries("disc-1", DAY0, DAY0 + DAY);
    // A(95≥90), C(AP 마크) 통과 · E(60, FS 는 /성과 에 적는 마크가 아니다)·F(50, 마크 없음) 탈락
    assert.deepEqual(day1.map((x) => x.chartKey).sort(), ["A|DX|MASTER", "C|DX|MASTER"]);
    assert.equal(day1.find((x) => x.chartKey === "A|DX|MASTER").achievementGain, 5);
    assert.equal(day1.find((x) => x.chartKey === "A|DX|MASTER").achievementAfter, 95);
    assert.equal(day1.find((x) => x.chartKey === "C|DX|MASTER").achievementGain, 0);

    // 다음 플레이데이엔 G 하나
    assert.deepEqual((await db.getDailyAchievementSummaries("disc-1", DAY0 + DAY, DAY0 + 2 * DAY)).map((x) => x.chartKey), ["G|DX|MASTER"]);

    // 임계값이 "순수 달성률" 항목을 거른다: 96으로 올리면 A(마크 없음)는 빠지고 C(AP)만 남음
    await db.setAchievementMinimum("disc-1", 96);
    assert.deepEqual((await db.getDailyAchievementSummaries("disc-1", DAY0, DAY0 + DAY)).map((x) => x.chartKey).sort(), ["C|DX|MASTER"]);

    // 채보별 dedup: played_at 가 가장 늦은 이벤트가 그 채보를 대표
    await db.saveAchievementPlayEventLogBatch([ev("6", "C|DX|MASTER", 82, 80, DAY0 + 100, { fc: "AP", sync: "FS+" })]);
    await db.setAchievementMinimum("disc-1", 90);
    const dedup = await db.getDailyAchievementSummaries("disc-1", DAY0, DAY0 + DAY);
    assert.equal(dedup.filter((x) => x.chartKey === "C|DX|MASTER").length, 1);
    // 나중 이벤트가 대표. 적는 마크는 AP·AP+·FDX·FDX+ 뿐이라 FS+ 는 빠진다.
    assert.equal(dedup.find((x) => x.chartKey === "C|DX|MASTER").fc, "AP");
    assert.equal(dedup.find((x) => x.chartKey === "C|DX|MASTER").sync, "");
    assert.equal(dedup.find((x) => x.chartKey === "C|DX|MASTER").achievementAfter, 82);
    assert.equal(dedup.find((x) => x.chartKey === "C|DX|MASTER").achievementGain, 2);

    // ── maishift 키와 캐롤봇 친구 코드 키를 같이 보기(추가 북마클릿 실행 전·후 성과를 합침) ──
    const MS = "ms:intl:diffuser";
    await db.saveAchievementPlayEventLogBatch([ev("ms1", "H|DX|MASTER", 99, 98, DAY0 + 50, { profileKey: MS })]);
    // 키를 주지 않으면 예전처럼 세션 친구 코드 키만 본다
    assert.equal((await db.getDailyAchievementSummaries("disc-1", DAY0, DAY0 + DAY)).some((x) => x.chartKey === "H|DX|MASTER"), false);
    const merged = await db.getDailyAchievementSummaries("disc-1", DAY0, DAY0 + DAY, [MS, KEY]);
    assert.ok(merged.some((x) => x.chartKey === "H|DX|MASTER"));
    assert.ok(merged.some((x) => x.chartKey === "A|DX|MASTER"));
    assert.deepEqual((await db.getDailyAchievementSummaries("disc-1", DAY0, DAY0 + DAY, [MS])).map((x) => x.chartKey), ["H|DX|MASTER"]);

    // ── copyChartClears: maishift 키의 비교 기준을 친구 코드 키로 옮긴다(있는 보면은 그대로) ──
    await db.upsertChartClears(MS, [cc("X|DX|MASTER", 97), cc("Y|DX|MASTER", 80)]);
    await db.upsertChartClears("intl:copied", [cc("Y|DX|MASTER", 85)]);
    assert.equal(await db.copyChartClears(MS, "intl:copied"), 1);
    const afterCopy = await db.upsertChartClears("intl:copied", [cc("X|DX|MASTER", 98), cc("Y|DX|MASTER", 85)]);
    assert.deepEqual(afterCopy.map((d) => [d.chartKey, d.achievementBefore]), [["X|DX|MASTER", 97]]);

    // ── 검증 & 원자성 ──
    await assert.rejects(() => db.saveAchievementPlayEventLogBatch([
      ev("x", "P|DX|MASTER", 1, 0, DAY0, { profileKey: "intl:conflict-a" }),
      ev("y", "Q|DX|MASTER", 2, 0, DAY0, { profileKey: "intl:conflict-b" }), // 배치 내 profileKey 혼재
    ]));
    await assert.rejects(() => db.saveAchievementPlayEventLogBatch([
      ev("dup", "P|DX|MASTER", 1, 0, DAY0, { profileKey: "intl:conflict-c" }),
      ev("dup", "Q|DX|MASTER", 2, 0, DAY0, { profileKey: "intl:conflict-c" }), // 같은 sourcePlayId, 다른 페이로드
    ]));
    assert.equal((await db.getAchievementPlayEventLog("intl:conflict-a")).length, 0); // 롤백, 부분 기록 없음
    assert.equal((await db.getAchievementPlayEventLog("intl:conflict-c")).length, 0);

    // 빈 배치는 그냥 ok
    assert.equal(await db.saveAchievementPlayEventLogBatch([]), "ok");

    // setAchievementMinimum 클램프 [0, 100], 미설정 유저 기본 95
    await db.setAchievementMinimum("disc-1", 250);
    assert.equal(await db.getAchievementMinimum("disc-1"), 100);
    await db.setAchievementMinimum("disc-1", -5);
    assert.equal(await db.getAchievementMinimum("disc-1"), 0);
    assert.equal(await db.getAchievementMinimum("never-set-user"), 95);

    // 프로필 캐시 왕복 + 숫자 타입
    await db.cacheProfile({ playerName: "numbers", rating: 1, ratingMax: 1, gradeImg: "", avatar: "", trophy: "", trophyClass: "", stars: "", playCount: 1, friendCode: "numbers" }, 1);
    assert.equal(typeof (await db.getCachedProfile("intl:numbers")).lastSyncedAt, "number");
    assert.equal(typeof (await db.getLastSyncTime()), "number");
    // 서클: 수집 전 '' → 저장 후 그대로, 다시 동기화(cacheProfile)해도 지워지지 않는다
    assert.equal((await db.getCachedProfile("intl:numbers")).circleJson, "");
    await db.saveProfileCircle("intl:numbers", '{"name":"ＺＵＮＤＡＭＯＮ"}');
    await db.cacheProfile({ playerName: "numbers", rating: 2, ratingMax: 2, gradeImg: "", avatar: "", trophy: "", trophyClass: "", stars: "", playCount: 2, friendCode: "numbers" }, 2);
    assert.equal((await db.getCachedProfile("intl:numbers")).circleJson, '{"name":"ＺＵＮＤＡＭＯＮ"}');
    // 서클 공개는 기본 공개
    assert.equal(await db.getCirclePublic("disc-1"), true);
    assert.equal(await db.getCirclePublic("nobody"), true);
    await db.setCirclePublic("disc-1", false);
    assert.equal(await db.getCirclePublic("disc-1"), false);
  } finally { await db.close(); await pg.stop(); }
});

// 마이그레이션: v0.7.10 이전 DB(단일 스키마 체크섬을 v1으로 기록)를 깨지 않고 올린다.
test("legacy v1 마이그레이션 체크섬을 다시 쓰지 않는다 + 컬럼 백필", async () => {
  const pg = await temporaryPostgres();
  process.env.DATABASE_URL = pg.url;
  const legacyChecksum = "legacy-whole-schema-checksum";
  const client = new Client({ connectionString: pg.url });
  try {
    await client.connect();
    await client.query("CREATE TABLE storage_migrations (version integer PRIMARY KEY, applied_at bigint NOT NULL, checksum text NOT NULL)");
    await client.query("INSERT INTO storage_migrations VALUES (1, $1, $2)", [Date.now(), legacyChecksum]);
    // 마이그레이션 4/5/7 이전의 옛 achievement_play_event_log 스키마 (chart_key/score_gain 등 없음)
    await client.query(`CREATE TABLE achievement_play_event_log (event_key text PRIMARY KEY, profile_key text NOT NULL, source_play_id text NOT NULL, is_baseline integer NOT NULL, played_at bigint NOT NULL, source_sequence integer NOT NULL, captured_at bigint NOT NULL, source_kind text DEFAULT 'history', achievement_val double precision NOT NULL, fc text DEFAULT '', sync text DEFAULT '', rating_up double precision, title text DEFAULT '', diff text DEFAULT '', level text DEFAULT '', music_kind text DEFAULT '', achievement_text text DEFAULT '', record_json text NOT NULL, payload_hash text NOT NULL)`);
    await client.query(`INSERT INTO achievement_play_event_log VALUES ('legacy-event','upgrade-profile','old-play',0,1000,1,1000,'history',100,'AP','',NULL,'legacy-title','MASTER','13','DX','100%','{}','old-hash')`);

    const { PostgresStorage } = require("../dist/storage/postgres");
    const db = new PostgresStorage(pg.url);
    try {
      await db.initialize();

      // v1 체크섬은 그대로
      assert.equal((await client.query("SELECT checksum FROM storage_migrations WHERE version=1")).rows[0].checksum, legacyChecksum);

      // 마이그레이션이 만든 테이블/컬럼이 존재
      for (const t of ["profiles", "achievement_chart_best", "chart_clears", "user_goals"]) {
        assert.equal((await client.query("SELECT to_regclass($1) AS name", [t])).rows[0].name, t, `table ${t}`);
      }
      const cols = (await client.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name='achievement_play_event_log'",
      )).rows.map((r) => r.column_name);
      for (const col of ["chart_key", "score_gain", "is_meaningful", "level_constant", "achievement_before", "rating_gain"]) {
        assert.ok(cols.includes(col), `column ${col} backfilled`);
      }
      // 마이그레이션 4: 빈 chart_key 를 title|kind|diff 로 채움
      assert.equal(
        (await client.query("SELECT chart_key FROM achievement_play_event_log WHERE event_key='legacy-event'")).rows[0].chart_key,
        "legacy-title|DX|MASTER",
      );
      // 마이그레이션 6: 기존 행은 is_meaningful=0 → 요약에서 제외됨
      assert.equal(
        Number((await client.query("SELECT is_meaningful FROM achievement_play_event_log WHERE event_key='legacy-event'")).rows[0].is_meaningful),
        0,
      );

      // 업그레이드된 스키마에 새 이벤트 기록 가능
      await db.saveAchievementPlayEventLogBatch([{
        profileKey: "upgrade-profile", sourcePlayId: "new-play", chartKey: "legacy-title|DX|MASTER",
        playedAt: 2000, sourceSequence: 2, recordJson: "{}", achievementVal: 99, achievementBefore: 90,
        fc: "", sync: "", title: "legacy-title", diff: "MASTER", level: "13", musicKind: "DX", achievementText: "99%",
      }]);
      // 요약: 옛 행(is_meaningful=0)은 빠지고 새 행(99% ≥ 기본 임계 95%)만
      const summaries = await db.getDailyAchievementSummaries("upgrade-profile", 0, 3000);
      assert.deepEqual(summaries.map((x) => x.sourcePlayId), ["new-play"]);
      assert.equal(summaries[0].achievementAfter, 99);
      assert.equal(summaries[0].achievementGain, 9);
    } finally { await db.close(); }
  } finally { try { await client.end(); } catch {} await pg.stop(); }
});

// 게임 옵션 프리셋: 이름 기준 덮어쓰기·개수 제한, id 기준 수정·이름 중복, 스냅샷 upsert.
test("option_presets 저장/수정/제한 + user_options 스냅샷", async () => {
  const pg = await temporaryPostgres();
  try {
    const { PostgresStorage } = require("../dist/storage/postgres");
    const db = new PostgresStorage(pg.url);
    try {
      await db.initialize();
      const p = (name, v = "1") => ({ name, server: "intl", values: { noteSpeed: v }, labels: { noteSpeed: ["TAP SPEED", v] } });
      const a = await db.saveOptionPreset("u1", p("a"), 2);
      const b = await db.saveOptionPreset("u1", p("b"), 2);
      assert.equal(typeof a, "object");
      assert.equal(await db.saveOptionPreset("u1", p("c"), 2), "limit");
      // 같은 이름은 제한에 걸리지 않고 덮어쓴다
      const a2 = await db.saveOptionPreset("u1", p("a", "5"), 2);
      assert.equal(a2.id, a.id);
      // id 수정: 이름 변경 OK, 다른 프리셋과 이름이 겹치면 duplicate, 남의 id 는 not_found
      assert.equal((await db.saveOptionPreset("u1", p("a-renamed", "7"), 2, a.id)).name, "a-renamed");
      assert.equal(await db.saveOptionPreset("u1", p("b"), 2, a.id), "duplicate");
      assert.equal(await db.saveOptionPreset("u2", p("x"), 2, a.id), "not_found");
      const list = await db.listOptionPresets("u1");
      assert.deepEqual(list.map((x) => [x.name, x.values.noteSpeed]), [["a-renamed", "7"], ["b", "1"]]);
      assert.equal(await db.deleteOptionPreset("u2", b.id), false);
      assert.equal(await db.deleteOptionPreset("u1", b.id), true);

      const f = (v) => [{ name: "noteSpeed", label: "TAP SPEED", desc: "", value: v, options: [["0", "1.00"], ["1", "1.25"]] }];
      await db.saveOptionSnapshot("u1", "intl", f("0"));
      await db.saveOptionSnapshot("u1", "intl", f("1"));
      await db.saveOptionSnapshot("u1", "jp", f("0"));
      const snaps = await db.getOptionSnapshots("u1");
      assert.equal(snaps.length, 2);
      assert.equal(snaps.find((x) => x.server === "intl").fields[0].value, "1");
    } finally { await db.close(); }
  } finally { await pg.stop(); }
});

// 패치노트: 게시 시각 기준으로, 세션이 있는 사용자에게 안 본 것만 최신순. 새 세션은 가입 전 노트를 보지 않는다.
test("patch_notes 게시·미확인 조회·ack", async () => {
  const pg = await temporaryPostgres();
  const client = new Client({ connectionString: pg.url });
  try {
    await client.connect();
    const { PostgresStorage } = require("../dist/storage/postgres");
    const db = new PostgresStorage(pg.url);
    try {
      // 마이그레이션 전부터 있던 사용자 흉내: patch_ack 컬럼이 생기기 전 행은 0 이어야 한다.
      await db.initialize();
      await client.query("INSERT INTO sessions(discord_user_id, patch_ack) VALUES('old', 0)");
      const draft = await db.savePatchNote({ version: "1.0.0", title: "", body: "초안" });
      assert.deepEqual(await db.getUnseenPatchNotes("old", 0, 3), []); // 초안은 안 보인다
      assert.equal(await db.getUnseenPatchNotes("nobody", 0, 3), null); // 세션 없음
      await db.setPatchNotePublished(draft.id, true);
      const [seen] = await db.getUnseenPatchNotes("old", 0, 3);
      assert.equal(seen.body, "초안");
      // 가입(세션 생성)이 게시보다 나중이면 보지 않는다
      await new Promise((r) => setTimeout(r, 5));
      await client.query("INSERT INTO sessions(discord_user_id) VALUES('new')");
      assert.deepEqual(await db.getUnseenPatchNotes("new", 0, 3), []);
      // 보여 준 뒤 ack(보여 준 노트의 게시 시각) → 다시 안 보인다. 다시 게시하면 또 보인다.
      await db.setPatchAck("old", seen.publishedAt);
      assert.deepEqual(await db.getUnseenPatchNotes("old", 0, 3), []);
      await new Promise((r) => setTimeout(r, 5));
      await db.setPatchNotePublished(draft.id, true);
      assert.equal((await db.getUnseenPatchNotes("old", 0, 3)).length, 1);
      // since(표시 기간) 이전 게시분은 제외
      const [again] = await db.getUnseenPatchNotes("old", 0, 3);
      assert.deepEqual(await db.getUnseenPatchNotes("old", again.publishedAt, 3), []);
      // 수정·게시 취소·삭제
      const edited = await db.savePatchNote({ version: "1.0.1", title: "제목", body: "수정" }, draft.id);
      assert.equal(edited.version, "1.0.1");
      await db.setPatchNotePublished(draft.id, false);
      assert.deepEqual(await db.getUnseenPatchNotes("old", 0, 3), []);
      assert.equal(await db.deletePatchNote(draft.id), true);
      assert.equal(await db.savePatchNote({ version: "", title: "", body: "x" }, draft.id), null);
    } finally { await db.close(); }
  } finally { try { await client.end(); } catch {} await pg.stop(); }
});

// 처음 추가했을 때 인사(src/bot/welcome.ts): 서버·사람마다 한 번만 자리를 잡는다(다시 추가해도 다시 보내지 않게).
test("guild_welcomes·user_welcomes: 서버·사람마다 한 번", async () => {
  const pg = await temporaryPostgres();
  try {
    const { PostgresStorage } = require("../dist/storage/postgres");
    const db = new PostgresStorage(pg.url);
    try {
      await db.initialize();
      const g = `g-${process.pid}-${Date.now()}`;
      assert.equal(await db.getGuildWelcome(g), null);
      assert.equal(await db.claimGuildWelcome(g), true);
      assert.equal(await db.claimGuildWelcome(g), false, "다시 들어와도 자리를 다시 잡지 않는다");
      const fresh = await db.getGuildWelcome(g);
      assert.equal(fresh.channelId, "");
      assert.ok(fresh.welcomedAt > 0);
      await db.updateGuildWelcome(g, { channelId: "c1", messageId: "m1" });
      const row = await db.getGuildWelcome(g);
      assert.deepEqual([row.channelId, row.messageId], ["c1", "m1"]);
      await db.updateGuildWelcome("없는서버", { channelId: "x", messageId: "y" });
      assert.equal(await db.getGuildWelcome("없는서버"), null, "행이 없으면 만들지 않는다");
      // 공지 연결용 칸은 39 에서 지웠다
      const cols = (await db.pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='guild_welcomes'")).rows.map((r) => r.column_name).sort();
      assert.deepEqual(cols, ["channel_id", "guild_id", "message_id", "welcomed_at"]);

      const u = `u-${process.pid}-${Date.now()}`;
      assert.equal(await db.getUserWelcome(u), null);
      assert.equal(await db.claimUserWelcome(u), true);
      assert.equal(await db.claimUserWelcome(u), false, "앱을 다시 추가해도 DM 을 다시 보내지 않는다");
      assert.equal((await db.getUserWelcome(u)).dmSent, false);
      await db.markUserWelcomeSent(u);
      assert.equal((await db.getUserWelcome(u)).dmSent, true);
      await db.pool.query("DELETE FROM guild_welcomes WHERE guild_id=$1", [g]);
      await db.pool.query("DELETE FROM user_welcomes WHERE discord_user_id=$1", [u]);
    } finally { await db.close(); }
  } finally { await pg.stop(); }
});

// maishift 연동 해제: maishift 에서 받아 만든 데이터만 지운다(maishift 개발자 약관).
// maishift 키는 같은 아이디를 연동한 사람이 남아 있으면 남기고, 캐롤봇 북마클릿으로 만든 성과는 지우지 않는다.
test("unlinkMaishift: maishift 파생 데이터만, 공유 키는 마지막 연동자가 해제할 때", async () => {
  const pg = await temporaryPostgres();
  const client = new Client({ connectionString: pg.url });
  try {
    const { PostgresStorage } = require("../dist/storage/postgres");
    const db = new PostgresStorage(pg.url);
    try {
      await db.initialize();
      await client.connect();
      const MS = "ms:intl:Alice", FC = "intl:111";
      await client.query("INSERT INTO sessions(discord_user_id,friend_code_intl) VALUES('u1',$1)", [FC]);
      await db.setMaishiftHandle("u1", "Alice");
      await db.setMaishiftHandle("u2", "Alice");
      const cc = (chartKey) => ({ chartKey, achievementVal: 99, fc: "", sync: "" });
      await db.upsertChartClears(MS, [cc("A|DX|MASTER")]);
      await db.upsertChartClears(FC, [cc("A|DX|MASTER")]);
      const ev = (profileKey, id, sourceKind) => ({
        profileKey, sourcePlayId: id, chartKey: "A|DX|MASTER", playedAt: Date.now(), sourceSequence: 1, recordJson: "{}",
        achievementVal: 99, achievementBefore: 98, fc: "", sync: "", title: "A", diff: "MASTER", level: "13", musicKind: "DX", achievementText: "99%", sourceKind,
      });
      await db.saveAchievementPlayEventLogBatch([ev(MS, "m1", "maishift")]);
      await db.saveAchievementPlayEventLogBatch([ev(FC, "f1", "maishift"), ev(FC, "f2")]);
      const goal = await db.addGoal("u1", "rating", "{}", "goal");
      // 달성 시각은 밀리초라 int4 범위를 넘는다($4 가 0 과 비교돼 int4 로 추론되면 저장이 통째로 실패했다).
      const doneAt = 1795944774361;
      await db.updateGoalProgress(goal, 0.5, "{\"x\":1}", doneAt);
      assert.equal(Number((await client.query("SELECT completed_at FROM user_goals WHERE id=$1", [goal])).rows[0].completed_at), doneAt);

      const count = async (table, key) => Number((await client.query(`SELECT count(*) n FROM ${table} WHERE profile_key=$1`, [key])).rows[0].n);
      await db.unlinkMaishift("u1", { handle: "Alice", server: "intl" });
      assert.equal(await db.getMaishiftLink("u1"), null);
      // u2 가 같은 아이디를 아직 연동하고 있으므로 maishift 키는 남는다.
      assert.equal(await count("chart_clears", MS), 1);
      assert.equal(await count("achievement_play_event_log", MS), 1);
      // 친구 코드 키: maishift 로 만든 성과·비교 기준만 지운다.
      assert.equal(await count("chart_clears", FC), 0);
      assert.deepEqual((await client.query("SELECT source_play_id FROM achievement_play_event_log WHERE profile_key=$1", [FC])).rows.map((r) => r.source_play_id), ["f2"]);
      const g = (await client.query("SELECT progress,current_json,completed_at FROM user_goals WHERE id=$1", [goal])).rows[0];
      assert.deepEqual([g.progress, g.current_json, Number(g.completed_at)], [0, "{}", 0]);

      await db.unlinkMaishift("u2", { handle: "Alice", server: "intl" });
      assert.equal(await count("chart_clears", MS), 0);
      assert.equal(await count("achievement_play_event_log", MS), 0);
    } finally { await db.close(); }
  } finally { try { await client.end(); } catch {} await pg.stop(); }
});

// /상태·/api/stats 의 등록 유저: 캐롤봇 북마클릿(친구 코드)이나 maishift 연동 중 하나라도 있으면 센다.
// 2.0.0 부터 프로필은 maishift 에서 오므로 maishift 만 연동한 사람도 등록 유저다.
test("getRegisteredUserCount: 친구 코드나 maishift 연동이 있는 사용자", async () => {
  const pg = await temporaryPostgres();
  const client = new Client({ connectionString: pg.url });
  try {
    const { PostgresStorage } = require("../dist/storage/postgres");
    const db = new PostgresStorage(pg.url);
    try {
      await db.initialize();
      await client.connect();
      assert.equal(await db.getRegisteredUserCount(), 0);
      await client.query("INSERT INTO sessions(discord_user_id,friend_code) VALUES('fc-only','intl:111'),('both','intl:222'),('none','')");
      await db.setMaishiftHandle("ms-only", "Alice");
      await db.setMaishiftHandle("both", "Bob");
      // 둘 다 있는 사람은 한 번만, 아무것도 없는 세션(설정만 바꾼 사람)은 세지 않는다.
      assert.equal(await db.getRegisteredUserCount(), 3);
      await db.unlinkMaishift("ms-only", { handle: "Alice", server: "intl" });
      assert.equal(await db.getRegisteredUserCount(), 2);
    } finally { await db.close(); }
  } finally { try { await client.end(); } catch {} await pg.stop(); }
});

// 레이팅표 PNG 캐시: maishift 만 연동한 사용자(ms: 키)는 profiles 행이 없어 maishift_rating_cards 에 둔다.
// 같은 아이디의 마지막 연동자가 해제할 때와 비활성 GC 때 지운다. 친구 코드 키는 예전처럼 profiles 에 둔다.
test("rating card cache: ms: 키는 maishift_rating_cards, 해제·GC 때 지움", async () => {
  const pg = await temporaryPostgres();
  const client = new Client({ connectionString: pg.url });
  try {
    const { PostgresStorage } = require("../dist/storage/postgres");
    const db = new PostgresStorage(pg.url);
    try {
      await db.initialize();
      await client.connect();
      const MS = "ms:intl:Alice", FC = "intl:111";
      const png = Buffer.from("png-1");
      assert.equal(await db.getRatingCardCache(MS), null);
      await db.saveRatingCardCache(MS, png, 1000, 7);
      const got = await db.getRatingCardCache(MS);
      assert.deepEqual([Buffer.from(got.blob).toString(), got.syncedAt, got.version], ["png-1", 1000, 7]);
      // 다시 그리면 덮어쓴다.
      await db.saveRatingCardCache(MS, Buffer.from("png-2"), 2000, 7);
      assert.equal((await db.getRatingCardCache(MS)).syncedAt, 2000);

      // 친구 코드 키는 profiles 행에 둔다.
      await client.query("INSERT INTO profiles(friend_code,player_name) VALUES($1,'')", [FC]);
      await db.saveRatingCardCache(FC, png, 1000, 7);
      assert.equal((await db.getRatingCardCache(FC)).syncedAt, 1000);
      assert.equal(Number((await client.query("SELECT count(*) n FROM maishift_rating_cards")).rows[0].n), 1);

      // 같은 아이디를 연동한 사람이 남아 있으면 ms: 캐시는 남고, 마지막 연동자가 해제하면 지운다.
      await db.setMaishiftHandle("u1", "Alice");
      await db.setMaishiftHandle("u2", "Alice");
      await db.unlinkMaishift("u1", { handle: "Alice", server: "intl" });
      assert.notEqual(await db.getRatingCardCache(MS), null);
      await db.unlinkMaishift("u2", { handle: "Alice", server: "intl" });
      assert.equal(await db.getRatingCardCache(MS), null);

      // 비활성 GC: 업로드 시각(synced_at)이 기준보다 오래된 것만.
      const now = Date.now(), DAY = 24 * 60 * 60 * 1000;
      await db.saveRatingCardCache("ms:intl:Old", png, now - 8 * DAY, 7);
      await db.saveRatingCardCache("ms:intl:New", png, now - DAY, 7);
      await db.clearRatingCardCacheForInactive(7 * DAY);
      assert.equal(await db.getRatingCardCache("ms:intl:Old"), null);
      assert.notEqual(await db.getRatingCardCache("ms:intl:New"), null);
    } finally { await db.close(); }
  } finally { try { await client.end(); } catch {} await pg.stop(); }
});

// 서클 공유: 같은 서클(서버·코드)은 circles 한 행. 서클원 동기화를 합치고(멤버를 못 받은 동기화는 받아 둔 멤버를 남김),
// 내 서클 포인트는 공유하지 않는다. 공유 이전 데이터(profiles.circle_json)로는 빈 서클만 채운다.
test("circles: 서클원 동기화를 합치고, 공유 이전 데이터로 빈 서클만 채운다", async () => {
  const pg = await temporaryPostgres();
  const client = new Client({ connectionString: pg.url });
  try {
    const { PostgresStorage } = require("../dist/storage/postgres");
    const db = new PostgresStorage(pg.url);
    try {
      await db.initialize();
      await client.connect();
      const member = (name, points) => ({ name, rating: 15000, trophy: "", trophyClass: "normal", points, leader: false });
      const circle = (over = {}) => ({ name: "CIRCLE", code: "123", comment: "", monthPoints: 100, daysToReset: 10, rank: 3, rankUpdatedAt: "", nextRewardPoints: 50, challenge: null, memberCount: 2, memberMax: 30, members: [member("A", 60), member("B", 40)], myPoints: 60, ...over });

      assert.equal(await db.getSharedCircle("intl", "123"), null);
      await db.saveSharedCircle("intl", circle());
      let s = await db.getSharedCircle("intl", "123");
      assert.deepEqual([s.data.myPoints, s.data.members.length, s.membersAt > 0], [undefined, 2, true]);

      // 다른 서클원이 멤버 목록 없이 동기화: 홈 정보만 바꾸고 멤버는 남긴다.
      await db.saveSharedCircle("intl", circle({ monthPoints: 200, members: [], memberCount: null, memberMax: null, myPoints: 10 }));
      s = await db.getSharedCircle("intl", "123");
      assert.deepEqual([s.data.monthPoints, s.data.members.length, s.data.memberCount, s.data.myPoints], [200, 2, 2, undefined]);
      // 코드를 못 읽은 서클은 공유하지 않는다. 지역이 다르면 다른 서클이다.
      await db.saveSharedCircle("intl", circle({ code: "" }));
      await db.saveSharedCircle("jp", circle({ monthPoints: 999 }));
      assert.equal((await db.getSharedCircle("intl", "123")).data.monthPoints, 200);
      assert.equal(Number((await client.query("SELECT count(*) n FROM circles")).rows[0].n), 2);

      // 공유 이전 데이터: 새 서클 999 는 채우고, 이미 있는 123 은 건드리지 않는다. 깨진 JSON 은 건너뛴다.
      await client.query("INSERT INTO profiles(friend_code,player_name,server_region,circle_json,last_synced_at) VALUES('intl:1','','intl',$1,1000),('intl:2','','intl',$2,2000),('intl:3','','intl','{broken',3000),('intl:4','','intl','null',4000)",
        [JSON.stringify(circle({ code: "999", name: "OTHER" })), JSON.stringify(circle({ monthPoints: 1 }))]);
      assert.equal(await db.backfillSharedCircles(), 1);
      assert.equal((await db.getSharedCircle("intl", "999")).data.name, "OTHER");
      assert.equal((await db.getSharedCircle("intl", "123")).data.monthPoints, 200);
      assert.equal(await db.backfillSharedCircles(), 0, "다시 돌려도 채울 것이 없다");
    } finally { await db.close(); }
  } finally { try { await client.end(); } catch {} await pg.stop(); }
});

// 재AP(ap_repeat) 성과는 하루 보면별 중복 제거에서 기록 갱신 성과와 따로 센다(같은 날 둘 다 보인다).
// getChartClears 는 비교 기준을 돌려주고, upsertChartClears 는 직전 FC 표시(fcBefore)를 함께 돌려준다.
test("ap_repeat: 같은 날 같은 보면의 기록 갱신 성과와 재AP 가 함께 보이고, 재AP 끼리는 하나", async () => {
  const pg = await temporaryPostgres();
  try {
    const { PostgresStorage } = require("../dist/storage/postgres");
    const db = new PostgresStorage(pg.url);
    try {
      await db.initialize();
      const KEY = "intl:aprepeat";
      const first = await db.upsertChartClears(KEY, [{ chartKey: "A|DX|MASTER", achievementVal: 100.5, fc: "FC+", sync: "" }]);
      assert.equal(first[0].fcBefore, "");
      const up = await db.upsertChartClears(KEY, [{ chartKey: "A|DX|MASTER", achievementVal: 100.9, fc: "AP", sync: "" }]);
      assert.deepEqual([up[0].achievementBefore, up[0].fcBefore, up[0].fc], [100.5, "FC+", "AP"]);
      assert.deepEqual(await db.getChartClears(KEY), [{ chartKey: "A|DX|MASTER", achievementVal: 100.9, fc: "AP" }]);

      const DAY0 = Date.UTC(2026, 10, 3, 19); // 2026-11-04 04:00 KST
      const ev = (id, at, ach, kind, extra = {}) => ({
        profileKey: KEY, sourcePlayId: id, chartKey: "A|DX|MASTER", playedAt: DAY0 + at, sourceSequence: 1, recordJson: "{}",
        achievementVal: ach, achievementBefore: extra.before ?? ach, fc: "AP", sync: "", ratingUp: extra.ratingUp ?? 0,
        title: "A", diff: "MASTER", level: "14", musicKind: "DX", achievementText: `${ach}%`, sourceKind: kind,
      });
      await db.saveAchievementPlayEventLogBatch([
        ev("improve", 1000, 100.9, "maishift", { before: 100.5, ratingUp: 3 }),
        ev("re1", 2000, 100.6, "ap_repeat"),
        ev("re2", 3000, 100.7, "ap_repeat"),
      ]);
      const s = await db.getDailyAchievementSummaries("nobody", DAY0, DAY0 + 24 * 60 * 60 * 1000, [KEY]);
      assert.deepEqual(s.map((x) => [x.sourcePlayId, x.sourceKind]).sort(), [["improve", "maishift"], ["re2", "ap_repeat"]]);
      assert.equal(s.find((x) => x.sourcePlayId === "improve").ratingGain, 3);
    } finally { await db.close(); }
  } finally { await pg.stop(); }
});
