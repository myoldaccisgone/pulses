import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as fb from '../web/core-fallback.js';
import * as wasmPkg from '../web/pkg/pulses_core.js';

const wasmPath = fileURLToPath(new URL('../web/pkg/pulses_core_bg.wasm', import.meta.url));
const wasmBytes = fs.readFileSync(wasmPath);
await wasmPkg.default({ module_or_path: wasmBytes });

const near = (a, b) => Math.abs(a - b) < 1e-9;

function snapshot(core, result = null) {
  const total = core.total_notes();
  const notes = [];
  for (let i = 0; i < total; i++) {
    notes.push({ state: core.note_state(i), time: core.note_time_ms(i), tier: core.note_tier(i) });
  }
  return {
    result,
    status: core.status(),
    statusName: core.status_name(),
    hits: core.hits(),
    total,
    remaining: core.remaining_notes(),
    current: core.current_index(),
    completion: core.completion_percentage(),
    lastOffset: core.last_offset_ms(),
    lastFeedback: core.last_feedback(),
    lastResult: core.last_result(),
    failureReason: core.failure_reason(),
    failedIndex: core.failed_index(),
    failedOffsetAvailable: core.failed_offset_available(),
    failedOffset: core.failed_offset_ms(),
    notes,
  };
}

function compare(label, a, b) {
  try {
    assert.equal(a.result, b.result);
    assert.equal(a.status, b.status);
    assert.equal(a.statusName, b.statusName);
    assert.equal(a.hits, b.hits);
    assert.equal(a.total, b.total);
    assert.equal(a.remaining, b.remaining);
    assert.equal(a.current, b.current);
    assert.ok(near(a.completion, b.completion), `completion ${a.completion} vs ${b.completion}`);
    assert.ok(a.lastOffset === b.lastOffset || near(a.lastOffset, b.lastOffset), `lastOffset ${a.lastOffset} vs ${b.lastOffset}`);
    assert.equal(a.lastFeedback, b.lastFeedback);
    assert.equal(a.lastResult, b.lastResult);
    assert.equal(a.failureReason, b.failureReason);
    assert.equal(a.failedIndex, b.failedIndex);
    assert.equal(a.failedOffsetAvailable, b.failedOffsetAvailable);
    assert.ok(a.failedOffset === b.failedOffset || near(a.failedOffset, b.failedOffset), `failedOffset ${a.failedOffset} vs ${b.failedOffset}`);
    assert.equal(a.notes.length, b.notes.length);
    for (let i = 0; i < a.notes.length; i++) {
      assert.equal(a.notes[i].state, b.notes[i].state, `note ${i} state`);
      assert.equal(a.notes[i].tier, b.notes[i].tier, `note ${i} tier`);
      assert.ok(a.notes[i].time === b.notes[i].time || near(a.notes[i].time, b.notes[i].time), `note ${i} time`);
    }
  } catch (error) {
    error.message = `[${label}] ${error.message}`;
    throw error;
  }
}

const fbJson = JSON.parse(fb.tier_config_json());
const wasmJson = JSON.parse(wasmPkg.tier_config_json());
assert.deepEqual(wasmJson, fbJson);
console.log('wasm parity: tier_config_json exact match');

for (let tier = 0; tier < 8; tier++) {
  const half = fbJson[tier].half_window_ms;
  for (const time of [0, 1000, 2181.818181818182]) {
    for (const offset of [0, half, -half, half - 1e-6, -half + 1e-6, half + 1e-6, -half - 1e-6, 5, -7.25]) {
      const label = `hit tier=${tier} time=${time} offset=${offset}`;
      const run = (Core) => {
        const c = new Core();
        c.begin_attempt(1);
        const add = c.add_note(time, tier);
        const start = c.start_attempt(0);
        assert.equal(add, 0);
        assert.equal(start, 1);
        const res = c.hit(time + offset);
        return snapshot(c, res);
      };
      compare(label, run(fb.GameCore), run(wasmPkg.GameCore));
    }
    // tick at active boundary, inclusive miss boundary, after miss, and song end
    const duration = time + half + 1200;
    for (const now of [time - half - 1e-4, time - half, time + half, time + half + 1e-4, duration - 1, duration, duration + 1]) {
      const label = `tick tier=${tier} time=${time} now=${now}`;
      const run = (Core) => {
        const c = new Core();
        c.begin_attempt(1);
        c.add_note(time, tier);
        c.start_attempt(0);
        if (now > time + half) c.hit(time);
        const res = c.tick(now);
        return snapshot(c, res);
      };
      compare(label, run(fb.GameCore), run(wasmPkg.GameCore));
    }
  }
}
console.log('wasm parity: every tier hit/tick boundary matrix matches');

{
  const run = (Core) => {
    const c = new Core();
    c.begin_attempt(2);
    for (let i = 0; i < 10; i++) assert.equal(c.add_note(1000 + i * 250, i % 5), i);
    assert.equal(c.start_attempt(0), 1);
    const results = [];
    results.push(c.tick(900));
    results.push(c.hit(1000 + 10));
    results.push(c.hit(1250));
    results.push(c.hit(1500 - 16.666666666666668));
    results.push(c.hit(1750 + 11.11111111111));
    results.push(c.tick(1900));
    results.push(c.hit(2000 + 8.33333333333));
    results.push(c.pause(2050));
    results.push(c.tick(999999));
    results.push(c.resume(2050));
    results.push(c.tick(1900));
    results.push(c.hit(2250));
    results.push(c.tick(2500 + 100 + 1));
    return { results, snap: snapshot(c) };
  };
  const a = run(fb.GameCore);
  const b = run(wasmPkg.GameCore);
  assert.deepEqual(b.results, a.results);
  compare('multi-note progress/pause/miss', a.snap, b.snap);
  assert.equal(a.snap.status, 3);
  assert.equal(a.snap.failureReason, 'MISSED');
  assert.equal(a.snap.hits, 6);
  console.log('wasm parity: multi-note progress/pause/miss matches');
}

{
  const run = (Core) => {
    const c = new Core();
    c.begin_attempt(3);
    for (let i = 0; i < 5; i++) c.add_note(500 + i * 500, i);
    c.start_attempt(0);
    for (let i = 0; i < 4; i++) assert.equal(c.hit(500 + i * 500), 1);
    const before = snapshot(c);
    assert.equal(c.hit(500 + 4 * 500), 1);
    const afterLastHit = snapshot(c);
    const duration = 2500 + 1000 / 60 / 2 + 1200;
    assert.equal(c.tick(duration - 1), 1);
    assert.equal(c.tick(duration), 4);
    const completed = snapshot(c);
    const duplicate = c.hit(duration);
    return { before, afterLastHit, completed, duplicate, after: snapshot(c) };
  };
  const a = run(fb.GameCore);
  const b = run(wasmPkg.GameCore);
  compare('completion before', a.before, b.before);
  compare('completion after last hit', a.afterLastHit, b.afterLastHit);
  compare('completion at song end', a.completed, b.completed);
  compare('completion duplicate', a.after, b.after);
  assert.equal(b.afterLastHit.status, 1);
  assert.equal(b.duplicate, 0);
  assert.equal(b.after.status, 4);
  assert.equal(b.after.completion, 100);
  console.log('wasm parity: completion and duplicate hit matches');
}

{
  const run = (Core) => {
    const c = new Core();
    c.begin_attempt(1);
    const badTime = c.add_note(Number.NaN, 0);
    const badTier = c.add_note(1000, 8);
    const good = c.add_note(1000, 0);
    const startBefore = c.start_attempt(0);
    const addAfter = c.add_note(2000, 0);
    const res = c.hit(1000);
    return { badTime, badTier, good, startBefore, addAfter, res, snap: snapshot(c) };
  };
  const a = run(fb.GameCore);
  const b = run(wasmPkg.GameCore);
  assert.deepEqual([b.badTime, b.badTier, b.good, b.startBefore, b.addAfter, b.res], [a.badTime, a.badTier, a.good, a.startBefore, a.addAfter, a.res]);
  compare('invalid input handling', a.snap, b.snap);
  console.log('wasm parity: invalid input handling matches');
}

console.log('WASM↔JS parity passed');
