// 레이팅표 섹션의 평균과 그 옆 환산값(src/bot/utils/ratingCard.ts sectionStats).
// maishift 프로필 화면과 같은 값이어야 한다: 평균 = 합 ÷ 정해진 곡 수, 환산값 = floor(합 ÷ 곡 수 × 50).
process.env.DATABASE_URL ||= "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder";

const test = require("node:test");
const assert = require("node:assert/strict");
const { sectionStats } = require("../../dist/bot/utils/ratingCard");

const songs = (...rs) => rs.map((v) => ({ rs: v }));
const repeat = (v, n) => Array.from({ length: n }, () => ({ rs: v }));

test("sectionStats: maishift 화면에서 본 값과 같다(2026-12-28: Σ 4905 μ 327.0 [~16350], Σ 11495 μ 328.4 [~16421])", () => {
  const news = sectionStats([...repeat(333, 3), ...repeat(330, 3), ...repeat(328, 2), ...repeat(326, 2), ...songs(324), ...repeat(321, 4)], 15);
  assert.equal(news.sum, 4905);
  assert.equal(news.mean.toFixed(1), "327.0");
  assert.equal(news.scaled, 16350);
  // 합만 맞으면 되므로 35곡을 고르게 채운다: 11495 = 328 × 35 + 15
  const olds = sectionStats([...repeat(329, 15), ...repeat(328, 20)], 35);
  assert.equal(olds.sum, 11495);
  assert.equal(olds.mean.toFixed(1), "328.4");
  assert.equal(olds.scaled, 16421);
});

test("sectionStats: 환산값은 반올림이 아니라 내림이다", () => {
  // 11496 ÷ 35 × 50 = 16422.857… → 16422 (반올림이면 16423)
  assert.equal(sectionStats([...repeat(329, 16), ...repeat(328, 19)], 35).scaled, 16422);
  // 사용자가 든 예: 평균 306.7 [~15333] — 합 4600 ÷ 15 × 50 = 15333.33…
  const example = sectionStats([...repeat(307, 10), ...repeat(306, 5)], 15);
  assert.equal(example.mean.toFixed(1), "306.7");
  assert.equal(example.scaled, 15333);
});

test("sectionStats: 곡이 모자라도 정해진 곡 수로 나눈다(maishift 와 같게)", () => {
  const s = sectionStats(repeat(300, 10), 15);
  assert.equal(s.mean, 200);
  assert.equal(s.scaled, 10000);
  assert.deepEqual(sectionStats([], 35), { sum: 0, mean: 0, scaled: 0 });
});
