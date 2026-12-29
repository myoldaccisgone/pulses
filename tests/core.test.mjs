import test from 'node:test';
import assert from 'node:assert/strict';
import { GameCore, tier_config_json } from '../web/core-fallback.js';

const RES = { IGNORED: 0, HIT: 1, TOO_EARLY: 2, TOO_LATE: 3, MISSED: 4 };
const STATUS = { READY: 0, PLAYING: 1, PAUSED: 2, FAILED: 3, COMPLETED: 4 };
const EXPECTED = [
  [0, 'WHITE', 5, 200, 100, '#FFFFFF', 22],
  [1, 'CYAN', 15, 66.66666666666667, 33.333333333333336, '#42D6C5', 15],
  [2, 'VIOLET', 30, 33.333333333333336, 16.666666666666668, '#A78BFA', 11],
  [3, 'GREEN', 45, 22.222222222222221, 11.11111111111111, '#65D68A', 9],
  [4, 'YELLOW', 60, 16.666666666666668, 8.333333333333334, '#E8C66A', 7],
  [5, 'ORANGE', 90, 11.11111111111111, 5.555555555555555, '#F59A38', 5],
  [6, 'PINK', 120, 8.333333333333334, 4.166666666666667, '#EC78B5', 3],
  [7, 'RED', 240, 4.166666666666667, 2.0833333333333335, '#FF5263', 2],
];
const near = (a, b) => Math.abs(a - b) < 1e-9;

function single(time, tier) {
  const c = new GameCore();
  c.begin_attempt(1);
  c.add_note(time, tier);
  c.start_attempt(0);
  return c;
}

test('tier table and exported JSON are exact canonical configuration', () => {
  const config = JSON.parse(tier_config_json());
  assert.equal(config.length, 8);
  for (const [i, name, freq, total, half, color, thick] of EXPECTED) {
    const t = config[i];
    assert.equal(t.id, i);
    assert.equal(t.name, name);
    assert.equal(t.frequency, freq);
    assert.equal(t.color, color);
    assert.equal(t.thickness, thick);
    assert.ok(near(t.total_window_ms, total));
    assert.ok(near(t.half_window_ms, half));
  }
});

test('boundaries are inclusive for every tier, including non-round note times', () => {
  for (let tier = 0; tier < 8; tier++) {
    const half = JSON.parse(tier_config_json())[tier].half_window_ms;
    for (const time of [0, 1000, 2181.818181818182]) {
      let c = single(time, tier);
      assert.equal(c.hit(time), RES.HIT);
      assert.equal(c.last_feedback(), 'ON TIME');
      assert.equal(c.status(), STATUS.PLAYING);

      c = single(time, tier);
      assert.equal(c.hit(time - half), RES.HIT);
      assert.equal(c.last_feedback(), 'EARLY');
      assert.ok(near(c.last_offset_ms(), -half));

      c = single(time, tier);
      assert.equal(c.hit(time + half), RES.HIT);
      assert.equal(c.last_feedback(), 'LATE');
      assert.ok(near(c.last_offset_ms(), half));

      c = single(time, tier);
      assert.equal(c.hit(time - half - 1e-6), RES.TOO_EARLY);
      assert.equal(c.status(), STATUS.FAILED);
      assert.equal(c.hits(), 0);

      c = single(time, tier);
      assert.equal(c.hit(time + half + 1e-6), RES.TOO_LATE);
      assert.equal(c.status(), STATUS.FAILED);
      assert.equal(c.hits(), 0);
    }
  }
});

test('miss detection starts active at window open and expires only after inclusive end', () => {
  for (let tier = 0; tier < 8; tier++) {
    const half = JSON.parse(tier_config_json())[tier].half_window_ms;
    const c = single(1000, tier);
    c.tick(1000 - half - 1e-4);
    assert.equal(c.note_state(0), 0);
    c.tick(1000 - half);
    assert.equal(c.note_state(0), 1);
    c.tick(1000 + half);
    assert.equal(c.status(), STATUS.PLAYING);
    c.tick(1000 + half + 1e-4);
    assert.equal(c.status(), STATUS.FAILED);
    assert.equal(c.failure_reason(), 'MISSED');
    assert.equal(c.hits(), 0);
    assert.equal(c.failed_offset_available(), false);
  }
});

test('progress runs continuously with elapsed song time and does not wait for hits', () => {
  const c = new GameCore();
  c.begin_attempt(1);
  for (let i = 0; i < 10; i++) c.add_note(1000 + i * 1000, 0);
  c.start_attempt(0);
  const duration = 10_000 + 100 + 1200;
  assert.ok(near(c.song_duration_ms(), duration));
  assert.equal(c.completion_percentage(), 0);
  c.tick(950);
  assert.ok(near(c.completion_percentage(), 950 / duration * 100));
  c.tick(1000);
  assert.equal(c.note_state(0), 1);
  assert.equal(c.hits(), 0);
  const beforeHit = c.completion_percentage();
  assert.equal(c.hit(1000), RES.HIT);
  assert.ok(near(c.completion_percentage(), beforeHit));
  c.tick(1400);
  assert.equal(c.hits(), 1);
  assert.ok(near(c.completion_percentage(), 1400 / duration * 100));
  assert.equal(c.hit(2000), RES.HIT);
  assert.ok(near(c.completion_percentage(), 2000 / duration * 100));
  c.tick(3100);
  assert.equal(c.status(), STATUS.PLAYING);
  c.tick(3100.001);
  assert.equal(c.hits(), 2);
  assert.equal(c.status(), STATUS.FAILED);
  assert.equal(c.failure_reason(), 'MISSED');
  assert.ok(near(c.completion_percentage(), 3100.001 / duration * 100));
  const frozen = c.completion_percentage();
  c.tick(999999);
  assert.equal(c.completion_percentage(), frozen);
});

test('progress crosses 50, 99, and completes at 100 only when the song time ends', () => {
  const c = single(10_000, 0);
  const duration = 10_000 + 100 + 1200;
  assert.ok(near(c.song_duration_ms(), duration));
  assert.equal(c.tick(5650), STATUS.PLAYING);
  assert.ok(near(c.completion_percentage(), 50));
  assert.equal(c.hit(10_000), RES.HIT);
  assert.equal(c.status(), STATUS.PLAYING);
  assert.ok(near(c.completion_percentage(), 10_000 / duration * 100));
  assert.equal(c.tick(11_187), STATUS.PLAYING);
  assert.ok(near(c.completion_percentage(), 99));
  assert.equal(c.tick(11_299), STATUS.PLAYING);
  assert.equal(c.tick(11_300), STATUS.COMPLETED);
  assert.ok(near(c.completion_percentage(), 100));
  assert.equal(c.hits(), 1);
  assert.equal(c.hit(11_300), RES.IGNORED);
  assert.equal(c.hits(), 1);
});

test('one miss mid-attempt fails immediately and preserves prior hits', () => {
  const c = new GameCore();
  c.begin_attempt(1);
  for (let i = 0; i < 28; i++) c.add_note(1000 + i * 500, 0);
  c.start_attempt(0);
  for (let i = 0; i < 5; i++) assert.equal(c.hit(1000 + i * 500), RES.HIT);
  const before = c.completion_percentage();
  assert.ok(before > 0);
  c.tick(1000 + 5 * 500 + 101);
  assert.equal(c.status(), STATUS.FAILED);
  assert.equal(c.failure_reason(), 'MISSED');
  assert.equal(c.hits(), 5);
  const frozen = c.completion_percentage();
  assert.ok(frozen > before);
  c.tick(999999);
  assert.equal(c.completion_percentage(), frozen);
  assert.equal(c.hit(1000 + 6 * 500), RES.IGNORED);
  assert.equal(c.hits(), 5);
});

test('out-of-window taps fail with offset available and no hit counted', () => {
  let c = single(1000, 0);
  assert.equal(c.hit(899.999), RES.TOO_EARLY);
  assert.equal(c.status(), STATUS.FAILED);
  assert.equal(c.failure_reason(), 'TOO EARLY');
  assert.equal(c.failed_offset_available(), true);
  assert.ok(near(c.failed_offset_ms(), -100.001));
  assert.equal(c.hits(), 0);
  c = single(1000, 0);
  assert.equal(c.hit(1100.001), RES.TOO_LATE);
  assert.equal(c.status(), STATUS.FAILED);
  assert.equal(c.failure_reason(), 'TOO LATE');
  assert.equal(c.note_state(0), 3);
  assert.ok(near(c.failed_offset_ms(), 100.001));
  assert.equal(c.hits(), 0);
});

test('pause and resume freeze progress and the active attempt', () => {
  const c = new GameCore();
  c.begin_attempt(1);
  for (let i = 0; i < 3; i++) c.add_note(1000 + i * 1000, 0);
  c.start_attempt(0);
  c.tick(1050);
  c.hit(1000);
  const pausedProgress = c.completion_percentage();
  c.pause(1200);
  assert.equal(c.status(), STATUS.PAUSED);
  c.tick(999999);
  assert.equal(c.status(), STATUS.PAUSED);
  assert.equal(c.hits(), 1);
  assert.equal(c.completion_percentage(), pausedProgress);
  c.resume(1200);
  assert.equal(c.status(), STATUS.PLAYING);
  c.tick(1300);
  assert.equal(c.status(), STATUS.PLAYING);
  assert.ok(c.completion_percentage() > pausedProgress);
  c.hit(2000);
  assert.equal(c.hits(), 2);
});

test('note editor rejects invalid data and duplicate completion hits are ignored', () => {
  const c = new GameCore();
  c.begin_attempt(1);
  assert.equal(c.add_note(1000, 0), 0);
  assert.equal(c.add_note(NaN, 0), -1);
  assert.equal(c.add_note(1000, 8), -1);
  assert.equal(c.start_attempt(0), STATUS.PLAYING);
  assert.equal(c.add_note(2000, 0), -1);
  assert.equal(c.hit(1000), RES.HIT);
  assert.equal(c.status(), STATUS.PLAYING);
  assert.equal(c.hit(1000), RES.IGNORED);
  assert.equal(c.hits(), 1);
  c.tick(2100);
  assert.equal(c.status(), STATUS.PLAYING);
  assert.equal(c.tick(2300), STATUS.COMPLETED);
  assert.equal(c.hit(2300), RES.IGNORED);
  assert.equal(c.hits(), 1);
});
