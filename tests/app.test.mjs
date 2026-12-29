import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createHarness } from './helpers/harness.mjs';

async function fresh(pre, options = {}) {
  const h = createHarness(options);
  if (pre) pre(localStorage);
  return h.load();
}
function start(env, index = 0) {
  const clock = env.now();
  env.app.startLevelNow(index);
  return { clock, chart: env.app.makeChart(env.app.levels[index]) };
}
function hitAt(env, clock, chart, i, offset = 0) {
  const elapsedTarget = chart[i].time + offset;
  const elapsed = env.now() - clock;
  if (elapsedTarget > elapsed) env.advance(elapsedTarget - elapsed);
  return env.app.inputHit(clock + elapsedTarget);
}
function failMiss(env, clock, chart, i = 0) {
  const target = chart[i].time + env.app.tierConfig[chart[i].tier].half_window_ms + 10;
  const elapsed = env.now() - clock;
  if (target > elapsed) env.advance(target - elapsed);
}
function songDuration(env, index = 0) {
  const chart = env.app.makeChart(env.app.levels[index]);
  const last = chart[chart.length - 1];
  return last.time + env.app.tierConfig[last.tier].half_window_ms + 1200;
}
function completionText(env) {
  return `${Math.floor(env.app.core.completion_percentage())}%`;
}
function advanceTo(env, elapsed) {
  const delta = elapsed - (env.now() - env._startClock);
  if (delta > 0) env.advance(delta);
}
function finishSong(env, clock, index = 0) {
  const target = songDuration(env, index) + 5;
  const delta = target - (env.now() - clock);
  if (delta > 0) env.advance(delta);
  env.app.checkMiss();
}

test('campaign charts and canonical gameplay flows', async () => {
// A. inclusive boundary in real app + miss handling
{
  const env = await fresh(); const app = env.app; const ids = env.ids;
  const { clock, chart } = start(env, 0);
  assert.equal(app.quality.scale, 1);
  assert.equal(ids.get('arena').width, 1600);
  assert.equal(ids.get('arena').height, 800);
  const half = app.tierConfig[0].half_window_ms;
  env.advance(chart[0].time + half);
  app.checkMiss();
  assert.equal(app.core.status_name(), 'PLAYING');
  assert.equal(app.core.note_state(0), 1);
  const res = app.inputHit(clock + chart[0].time + half);
  assert.equal(res, app.RESULT.HIT);
  assert.equal(ids.get('feedbackLabel').textContent, 'LATE');
  assert.match(ids.get('feedbackOffset').textContent, /^\+100\.0 ms$/);
  assert.equal(app.core.hits(), 1);
  // expiry just after inclusive window -> missed
  const env2 = await fresh(); const app2 = env2.app;
  const s2 = start(env2, 0);
  const half2 = app2.tierConfig[0].half_window_ms;
  env2.advance(s2.chart[0].time + half2 + 0.5);
  app2.checkMiss();
  assert.equal(app2.core.status_name(), 'FAILED');
  assert.equal(env2.ids.get('resultTitle').textContent, 'MISSED');
  assert.equal(env2.ids.get('resultTiming').textContent, '—');
  assert.equal(env2.ids.get('resultNotes').textContent, '0 / 28');
  assert.equal(env2.ids.get('resultCompletion').textContent, completionText(env2));
  assert.ok(env2.app.core.completion_percentage() > 0);
  assert.equal(env2.ids.get('nextButton').hidden, true);
  assert.equal(env2.ids.get('retryButton').textContent, 'RESTART');
  console.log('A boundary/miss passed');
}

// B. early/late tap failure + failure screen fields + immediate stop
{
  for (const mode of ['early', 'late']) {
    const env = await fresh(); const app = env.app; const ids = env.ids;
    const { clock, chart } = start(env, 0);
    const half = app.tierConfig[0].half_window_ms;
    const targetTime = chart[0].time + (mode === 'early' ? -(half + 10) : half + 1);
    const elapsed = env.now() - clock;
    if (targetTime > elapsed) env.advance(targetTime - elapsed);
    const res = app.inputHit(clock + targetTime);
    assert.equal(res, mode === 'early' ? app.RESULT.TOO_EARLY : app.RESULT.TOO_LATE);
    assert.equal(app.core.status_name(), 'FAILED');
    assert.equal(ids.get('resultScreen').classList.contains('active'), true);
    assert.equal(ids.get('gameScreen').classList.contains('active'), false);
    assert.equal(ids.get('resultTitle').textContent, mode === 'early' ? 'TOO EARLY' : 'TOO LATE');
    assert.equal(ids.get('resultNotes').textContent, '0 / 28');
    assert.equal(ids.get('resultCompletion').textContent, completionText(env));
    assert.ok(app.core.completion_percentage() > 0);
    if (mode === 'early') assert.equal(ids.get('resultTiming').textContent, '-110.0 ms');
    else assert.equal(ids.get('resultTiming').textContent, '+101.0 ms');
    assert.equal(ids.get('nextButton').hidden, true);
    // after failure, further input ignored & no progress
    assert.equal(app.inputHit(clock + chart[1].time), 0);
    assert.equal(app.core.hits(), 0);
  }
  console.log('B early/late passed');
}

// C. partial progress preserved on failure
{
  const env = await fresh(); const app = env.app; const ids = env.ids;
  const { clock, chart } = start(env, 0);
  for (let i = 0; i < 5; i++) {
    assert.equal(hitAt(env, clock, chart, i), app.RESULT.HIT);
  }
  assert.equal(app.core.hits(), 5);
  const progressBefore = app.core.completion_percentage();
  const displayBefore = ids.get('completionValue').textContent;
  assert.equal(displayBefore, String(Math.floor(progressBefore)));
  assert.ok(Math.abs(parseFloat(ids.get('progressFill').style.transform.slice(7)) - progressBefore / 100) < 0.01);
  // progress keeps moving over time even without a hit
  env.advance(100);
  app.checkMiss();
  assert.equal(app.core.hits(), 5);
  assert.ok(app.core.completion_percentage() > progressBefore);
  assert.ok(Number(ids.get('completionValue').textContent) >= Number(displayBefore));
  // early tap fails; failure screen shows continuous progress at that moment
  const i = 5;
  const half = app.tierConfig[chart[i].tier].half_window_ms;
  const elapsed = env.now() - clock;
  const earlyTime = chart[i].time - half - 25;
  if (earlyTime > elapsed) env.advance(earlyTime - elapsed);
  assert.equal(app.inputHit(clock + earlyTime), app.RESULT.TOO_EARLY);
  const failedProgress = app.core.completion_percentage();
  assert.equal(ids.get('resultTitle').textContent, 'TOO EARLY');
  assert.equal(ids.get('resultCompletion').textContent, `${Math.floor(failedProgress)}%`);
  assert.ok(failedProgress > progressBefore);
  assert.equal(ids.get('resultNotes').textContent, '5 / 28');
  assert.equal(app.core.hits(), 5);
  assert.ok(ids.get('resultTiming').textContent.startsWith('-125.'));
  console.log('C continuous partial progress passed');
}

// D. pause / background freeze / resume time shift
{
  const env = await fresh(); const app = env.app; const ids = env.ids;
  const { clock, chart } = start(env, 0);
  for (let i = 0; i < 3; i++) assert.equal(hitAt(env, clock, chart, i), app.RESULT.HIT);
  env.advance(10);
  app.pauseGame();
  assert.equal(app.GAME_STATE.PAUSED, app.GAME_STATE.PAUSED);
  assert.equal(ids.get('gameMenu').classList.contains('open'), true);
  assert.equal(app.core.status_name(), 'PAUSED');
  const pausedProgress = app.core.completion_percentage();
  env.advance(10000);
  assert.equal(app.core.status_name(), 'PAUSED');
  assert.equal(app.core.hits(), 3);
  assert.equal(app.core.completion_percentage(), pausedProgress);
  assert.equal(ids.get('resultScreen').classList.contains('active'), false);
  const pausedElapsed = chart[2].time + 10;
  app.resumeGame();
  assert.equal(ids.get('gameMenu').classList.contains('open'), false);
  assert.equal(app.core.status_name(), 'PLAYING');
  const resumeNow = env.now();
  const clock2 = resumeNow - pausedElapsed;
  // next note should not have expired during pause
  env.advance(chart[3].time - pausedElapsed);
  assert.equal(app.inputHit(clock2 + chart[3].time), app.RESULT.HIT);
  assert.equal(app.core.hits(), 4);
  // backgrounding pauses, no auto-resume
  env.document.hidden = true;
  env.fireDoc('visibilitychange');
  assert.equal(app.core.status_name(), 'PAUSED');
  env.advance(5000);
  assert.equal(app.core.hits(), 4);
  env.document.hidden = false;
  env.fireDoc('visibilitychange');
  assert.equal(app.core.status_name(), 'PAUSED');
  app.resumeGame();
  assert.equal(app.core.status_name(), 'PLAYING');
  // portrait orientation pauses on viewport change
  env.windowObj.innerHeight = 900; env.windowObj.innerWidth = 400;
  env.fireWindow('resize');
  env.frame();
  assert.equal(app.core.status_name(), 'PAUSED');
  env.windowObj.innerHeight = 400; env.windowObj.innerWidth = 800;
  app.resumeGame();
  assert.equal(app.core.status_name(), 'PLAYING');
  console.log('D pause/resume passed');
}

// E. completion, unlock, persistence, next/replay
{
  const env = await fresh(); const app = env.app; const ids = env.ids;
  const { clock, chart } = start(env, 0);
  for (let i = 0; i < chart.length; i++) {
    assert.equal(hitAt(env, clock, chart, i), app.RESULT.HIT);
  }
  // all notes hit, but progress is continuous and waits for the song to finish
  assert.equal(app.core.status_name(), 'PLAYING');
  assert.ok(app.core.completion_percentage() < 100);
  assert.equal(ids.get('resultScreen').classList.contains('active'), false);
  finishSong(env, clock);
  assert.equal(app.core.status_name(), 'COMPLETED');
  assert.equal(app.core.completion_percentage(), 100);
  assert.equal(ids.get('resultScreen').classList.contains('active'), true);
  assert.equal(ids.get('resultKicker').textContent, 'STAGE CLEARED');
  assert.equal(ids.get('resultTitle').textContent, 'CLEARED');
  assert.equal(ids.get('resultCompletion').textContent, '100%');
  assert.equal(ids.get('resultNotes').textContent, '28 / 28');
  assert.equal(ids.get('resultTiming').textContent, '0.0 ms');
  assert.equal(ids.get('nextButton').hidden, false);
  assert.equal(ids.get('retryButton').textContent, 'REPLAY');
  assert.equal(ids.get('campaignProgress').textContent, '1 / 5 CLEARED');
  assert.equal(ids.get('playButton').textContent, 'PLAY STAGE 02');
  const saved = JSON.parse(env.storage.get('pulses-progress-v2'));
  assert.equal(saved.version, 2);
  assert.deepEqual(saved.completed, [true, false, false, false, false]);
  assert.equal(saved.unlocked, 2);
  // levels list state
  app.quitToLevels();
  assert.equal(app.GAME_STATE.LEVEL_SELECT, 'LEVEL_SELECT');
  assert.equal(ids.get('levelsScreen').classList.contains('active'), true);
  assert.equal(ids.get('levelGrid').children.length, 5);
  assert.equal(ids.get('levelsProgress').textContent, '1 / 5 CLEARED');
  const cards = ids.get('levelGrid').children;
  assert.equal(cards[0].dataset.state, 'cleared');
  assert.equal(cards[0].disabled, false);
  assert.equal(cards[1].dataset.state, 'ready');
  assert.equal(cards[1].disabled, false);
  for (let i = 2; i < 5; i++) { assert.equal(cards[i].dataset.state, 'locked'); assert.equal(cards[i].disabled, true); }
  // launch cleared stage 2 through splash and check start
  cards[1].click();
  assert.equal(ids.get('splashScreen').classList.contains('active'), true);
  assert.equal(ids.get('splashName').textContent, 'STEADY HAND');
  env.advance(1400);
  assert.equal(app.core.status_name(), 'PLAYING');
  assert.equal(app.core.total_notes(), 36);
  // finish? leave
  // replay from completion path in fresh env
  const env2 = await fresh(); const app2 = env2.app;
  const s2 = start(env2, 0);
  for (let i = 0; i < s2.chart.length; i++) assert.equal(hitAt(env2, s2.clock, s2.chart, i), app2.RESULT.HIT);
  assert.equal(app2.core.status_name(), 'PLAYING');
  finishSong(env2, s2.clock);
  assert.equal(app2.core.status_name(), 'COMPLETED');
  env2.ids.get('retryButton').click();
  assert.equal(app2.core.status_name(), 'PLAYING');
  assert.equal(app2.core.hits(), 0);
  assert.equal(env2.ids.get('completionValue').textContent, '0');
  console.log('E completion/unlock passed');
}

// G. auto retry
{
  const env = await fresh(); const app = env.app; const ids = env.ids;
  app.settings.autoRetry = true; app.settings.retryCooldown = 0.5;
  const { clock, chart } = start(env, 0);
  failMiss(env, clock, chart, 0);
  assert.equal(app.core.status_name(), 'FAILED');
  assert.equal(ids.get('autoRetryNote').classList.contains('show'), true);
  assert.match(ids.get('autoRetryNote').textContent, /^AUTO-RETRY IN 0\.[0-5]s$/);
  env.advance(200);
  assert.equal(app.core.status_name(), 'FAILED');
  env.advance(450);
  assert.equal(app.core.status_name(), 'PLAYING');
  assert.equal(app.core.hits(), 0);
  assert.equal(ids.get('autoRetryNote').classList.contains('show'), false);
  assert.equal(env.ids.get('gameScreen').classList.contains('active'), true);
  // manual retry cancels pending auto
  const env2 = await fresh(); const app2 = env2.app;
  app2.settings.autoRetry = true; app2.settings.retryCooldown = 1;
  const s2 = start(env2, 0);
  failMiss(env2, s2.clock, s2.chart, 0);
  env2.advance(100);
  env2.ids.get('retryButton').click();
  assert.equal(app2.core.status_name(), 'PLAYING');
  assert.equal(env2.ids.get('autoRetryNote').classList.contains('show'), false);
  env2.advance(1500);
  assert.equal(app2.core.status_name(), 'PLAYING');
  assert.equal(app2.core.hits(), 0);
  console.log('G auto retry passed');
}

// H. persistence migration and normalization
{
  const env = await fresh((ls) => {
    ls.setItem('pulses-bests', JSON.stringify({ 1: 99 }));
    ls.setItem('pulses-unlocked', '5');
    ls.setItem('pulses-calibration', '25');
    ls.setItem('pulses-progress-v2', '{broken');
  });
  assert.equal(env.storage.get('pulses-bests'), undefined);
  assert.equal(env.storage.get('pulses-unlocked'), undefined);
  assert.equal(env.storage.get('pulses-calibration'), undefined);
  assert.equal(env.ids.get('campaignProgress').textContent, '0 / 5 CLEARED');
  assert.equal(env.ids.get('playButton').textContent, 'PLAY STAGE 01');
  const env2 = await fresh((ls) => {
    ls.setItem('pulses-progress-v2', JSON.stringify({ version: 2, completed: [true, false, true, false, false], unlocked: 5 }));
  });
  assert.equal(env2.ids.get('campaignProgress').textContent, '1 / 5 CLEARED');
  assert.equal(env2.ids.get('playButton').textContent, 'PLAY STAGE 02');
  const env3 = await fresh((ls) => {
    ls.setItem('pulses-progress-v2', JSON.stringify({ version: 2, completed: [true, true, true, true, true], unlocked: 99 }));
  });
  assert.equal(env3.ids.get('campaignProgress').textContent, '5 / 5 CLEARED');
  assert.equal(env3.ids.get('nextStageLabel').textContent, 'ALL STAGES CLEARED');
  assert.equal(env3.ids.get('playButton').textContent, 'REPLAY STAGE 01');
  console.log('H persistence migration passed');
}

// I. splash tap to skip + escape pause + splash cancel
{
  const env = await fresh(); const app = env.app; const ids = env.ids;
  env.advance(950);
  ids.get('playButton').click();
  assert.equal(ids.get('splashScreen').classList.contains('active'), true);
  ids.get('splashScreen').dispatch('pointerdown', { isPrimary: true });
  assert.equal(app.core.status_name(), 'PLAYING');
  env.advance(50);
  // Escape pauses
  env.fireDoc('keydown', { key: 'Escape', repeat: false, preventDefault() {} });
  assert.equal(app.core.status_name(), 'PAUSED');
  // Escape resumes
  env.fireDoc('keydown', { key: 'Escape', repeat: false, preventDefault() {} });
  assert.equal(app.core.status_name(), 'PLAYING');
  // space hits using event.timeStamp
  console.log('I splash/keyboard passed');
}
});

test('campaign chart definitions, tiers, and no-legacy-scoring markup', async () => {
  const env = await fresh();
  const app = env.app;
  assert.equal(app.levels.length, 5);
  assert.deepEqual(app.levels.map(l => [l.name, l.bpm, l.notes]), [
    ['FIRST CONTACT', 88, 28], ['STEADY HAND', 104, 36], ['CROSS CURRENT', 122, 48],
    ['REDLINE', 144, 56], ['THE LIMIT', 166, 64],
  ]);
  assert.deepEqual(app.levels.map(l => app.chartTierIds(l)), [[0], [0, 1], [0, 1, 2], [0, 1, 2, 3], [0, 1, 2, 3, 4]]);
  const durationRanges = [[50000, 55000], [53000, 58000], [42000, 45000], [35000, 38000], [28500, 32000]];
  for (let index = 0; index < app.levels.length; index++) {
    const lv = app.levels[index];
    assert.equal(app.buildTiers(lv).length, lv.notes);
    const chart = app.makeChart(lv);
    assert.equal(chart.length, lv.notes);
    const tiers = app.buildTiers(lv);
    const required = lv.id === 1 ? [0] : lv.id === 2 ? [0, 1] : lv.id === 3 ? [0, 1, 2] : lv.id === 4 ? [0, 1, 2, 3] : [0, 1, 2, 3, 4];
    assert.ok(tiers.every(t => t <= lv.id));
    for (const tier of required) assert.ok(tiers.includes(tier), `stage ${lv.id} must use tier ${tier}`);
    assert.equal(tiers[tiers.length - 1], lv.id === 1 ? 0 : lv.id - 1, 'stage closes on its highest local tier');
    const [minDuration, maxDuration] = durationRanges[index];
    const duration = app.chartDurationMs(lv);
    assert.ok(duration >= minDuration && duration <= maxDuration, `stage ${lv.id} duration ${duration}`);
    assert.ok(chart[0].time > 0, 'first ring needs anticipation');
    for (let i = 1; i < chart.length; i++) {
      const gap = chart[i].time - chart[i - 1].time;
      assert.ok(gap > 240, `stage ${lv.id} note gap ${gap}`);
    }
    assert.ok(chart.every(n => n.tier >= 0 && n.tier <= 4));
    assert.equal(app.getSong(lv).bars.length, 8);
  }
  for (const file of ['web/index.html', 'web/app.js', 'web/style.css']) {
    const text = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /resultScore|resultAccuracy|resultCombo|comboBadge|bestScore|bestAccuracy|totalScore|scoreDisplay|comboDisplay/i);
  }
  const html = fs.readFileSync('web/index.html', 'utf8');
  assert.match(html, /orientation-gate/);
  assert.match(html, /LANDSCAPE|ROTATE/i);
  assert.doesNotMatch(html, /calibrationModal|openCalibration|offsetSummary|INPUT OFFSET/i);
  const appSource = fs.readFileSync('web/app.js', 'utf8');
  assert.doesNotMatch(appSource, /calibrationModal|openCalibration|closeCalibration|setCalibration|calibrationTap|calibrationMs|calibValue/i);
});

test('pre-rendered song assets are valid WAVs matching each chart duration', async () => {
  const env = await fresh();
  const app = env.app;
  const hashes = new Set();
  for (let i = 0; i < app.levels.length; i++) {
    const file = `web/audio/stage-${i + 1}.wav`;
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
    let offset = 12;
    let sampleRate = 0, channels = 0, bits = 0, dataSize = 0;
    while (offset + 8 <= bytes.length) {
      const id = bytes.toString('ascii', offset, offset + 4);
      const size = bytes.readUInt32LE(offset + 4);
      if (id === 'fmt ') {
        channels = bytes.readUInt16LE(offset + 10);
        sampleRate = bytes.readUInt32LE(offset + 12);
        bits = bytes.readUInt16LE(offset + 22);
      } else if (id === 'data') {
        dataSize = size;
        const left = bytes.subarray(offset + 8, offset + 8 + Math.min(size, 8192));
        assert.ok(left.some(b => b !== 0), 'song should contain audio');
        break;
      }
      offset += 8 + size + (size % 2);
    }
    assert.equal(channels, 1);
    assert.equal(sampleRate, 44100);
    assert.equal(bits, 16);
    const durationMs = dataSize / (sampleRate * channels * (bits / 8)) * 1000;
    assert.ok(Math.abs(durationMs - songDuration(env, i)) <= 1, `${file} duration ${durationMs} vs chart ${songDuration(env, i)}`);
    hashes.add(createHash('sha256').update(bytes).digest('hex'));
  }
  assert.equal(hashes.size, app.levels.length);
});

test('audio voices and music timer stop immediately on failure, completion, and pause', async () => {
  const env = await fresh(null, { audio: true });
  const app = env.app;
  const { clock, chart } = start(env, 0);
  assert.equal(env.audio.contexts.length, 1);
  assert.equal(env.audio.contexts[0].state, 'running');
  env.advance(500);
  assert.ok(env.audio.oscillators.length > 0);
  assert.ok([...env.timers.values()].some(t => t.interval === 40));
  // Pause suspends and clears interval without misses
  app.pauseGame();
  assert.equal(env.audio.contexts[0].state, 'suspended');
  assert.equal([...env.timers.values()].some(t => t.interval === 40), false);
  assert.ok(env.audio.gains.slice(1).every(g => g.disconnected === true));
  env.advance(5000);
  assert.equal(app.core.status_name(), 'PAUSED');
  app.resumeGame();
  assert.equal(env.audio.contexts[0].state, 'running');
  assert.ok([...env.timers.values()].some(t => t.interval === 40));
  // Failure stops all voices and music
  let guard = 0;
  while (app.core.status_name() === 'PLAYING' && guard++ < 100) env.advance(50);
  assert.equal(app.core.status_name(), 'FAILED');
  assert.equal(env.audio.contexts[0].state, 'suspended');
  assert.equal([...env.timers.values()].some(t => t.interval === 40), false);
  assert.ok(env.audio.oscillators.every(o => o.stopCalls >= 1));
  assert.ok(env.audio.gains.slice(1).every(g => g.disconnected === true));
  // Completion stops audio too
  const env2 = await fresh(null, { audio: true });
  const app2 = env2.app;
  const s2 = start(env2, 0);
  for (let i = 0; i < s2.chart.length; i++) assert.equal(hitAt(env2, s2.clock, s2.chart, i), app2.RESULT.HIT);
  assert.equal(app2.core.status_name(), 'PLAYING');
  finishSong(env2, s2.clock);
  assert.equal(app2.core.status_name(), 'COMPLETED');
  assert.equal(env2.audio.contexts[0].state, 'suspended');
  assert.equal([...env2.timers.values()].some(t => t.interval === 40), false);
  assert.ok(env2.audio.oscillators.every(o => o.stopCalls >= 1));
  assert.ok(env2.audio.gains.slice(1).every(g => g.disconnected === true));
});

test('target ring stays fixed in size and color while notes travel and become active', async () => {
  const env = await fresh();
  const app = env.app;
  const { chart } = start(env, 0);
  const ops = env.ids.get('arena')._ops;
  const targetRadius = Math.min(800, 400) * 0.14;
  const maxRadius = Math.min(800, 400) * 0.42;
  const targetStroke = () => {
    ops.length = 0;
    env.frame();
    const strokes = ops.filter(o => o.op === 'stroke');
    return strokes[strokes.length - 1];
  };
  const before = targetStroke();
  assert.equal(before.style, '#2563EB');
  assert.equal(before.radius, targetRadius);
  assert.equal(before.lineWidth, 1.5);
  assert.equal(ops.filter(o => o.op === 'stroke').length, 1, 'only the blue target ring is drawn at rest');
  assert.equal(ops.filter(o => o.op === 'stroke' && o.style === '#C6D0DA').length, 0, 'no guide ring around the target');
  assert.equal(ops.filter(o => o.op === 'fill').length, 0, 'no extra marks inside the target ring');
  // Outer ring at full travel stays within the arena and is not clipped.
  env.advance(chart[0].time - 1800);
  const outer = targetStroke();
  assert.equal(outer.style, before.style);
  assert.equal(outer.radius, targetRadius);
  assert.equal(outer.lineWidth, before.lineWidth);
  const noteRadii = ops.filter(o => o.op === 'stroke' && o.style !== '#2563EB').map(o => o.radius);
  assert.ok(noteRadii.some(r => Math.abs(r - maxRadius) < 0.001), 'outer ring should begin at 42% of min dimension');
  assert.ok(noteRadii.every(r => r <= maxRadius && r + 12 < Math.min(800, 400) / 2), 'rings must stay inside the arena');
  // Move to the first note's active window: the note ring overlaps the target.
  env.advance((chart[0].time - app.tierConfig[chart[0].tier].half_window_ms + 5) - (env.now() - env._startClock));
  const active = targetStroke();
  assert.equal(active.style, before.style);
  assert.equal(active.radius, before.radius);
  assert.equal(active.lineWidth, before.lineWidth);
  assert.ok(ops.some(o => o.op === 'stroke' && o.style !== '#2563EB'));
  // Hit it; the target remains drawn last and unchanged.
  app.inputHit(env.now());
  const afterHit = targetStroke();
  assert.equal(afterHit.style, before.style);
  assert.equal(afterHit.radius, before.radius);
  assert.equal(afterHit.lineWidth, before.lineWidth);
});

test('accepted-hit glow uses a separate layer and never changes target geometry', async () => {
  const env = await fresh();
  const app = env.app;
  const { clock, chart } = start(env, 0);
  const arenaOps = env.ids.get('arena')._ops;
  const glowOps = env.ids.get('glowLayer')._ops;
  const draw = () => {
    arenaOps.length = 0;
    glowOps.length = 0;
    env.frame();
    return {
      target: arenaOps.filter(o => o.op === 'stroke').at(-1),
      glow: glowOps.filter(o => o.op === 'stroke'),
    };
  };
  const initial = draw();
  assert.equal(initial.target.style, '#2563EB');
  assert.equal(initial.glow.length, 0, 'alignment alone must not trigger glow');
  const targetTime = chart[0].time;
  env.advance(targetTime - (env.now() - clock));
  assert.equal(app.core.status_name(), 'PLAYING');
  const aligned = draw();
  assert.equal(aligned.glow.length, 0, 'being in the active window must not trigger glow');
  assert.ok(Math.abs(aligned.target.radius - 56) < 1e-9);
  const res = app.inputHit(clock + targetTime);
  assert.equal(res, app.RESULT.HIT);
  assert.equal(app.hitGlowActive(), true);
  const hit = draw();
  assert.equal(hit.target.style, '#2563EB');
  assert.ok(Math.abs(hit.target.radius - 56) < 1e-9);
  assert.equal(hit.target.lineWidth, 1.5);
  assert.ok(hit.glow.length >= 1, 'accepted hit should draw glow');
  assert.ok(hit.glow.every(o => o.style === app.tierConfig[0].color));
  assert.ok(hit.glow.some(o => o.alpha > 0 && o.alpha <= 1));
  env.advance(260);
  assert.equal(app.hitGlowActive(), false);
  const faded = draw();
  assert.equal(faded.glow.length, 0, 'glow fades after its short lifetime');
  assert.equal(faded.target.style, '#2563EB');
  assert.ok(Math.abs(faded.target.radius - 56) < 1e-9);
});

test('COOL MIST game HUD, feedback placement, and safe-area presentation', async () => {
  const css = fs.readFileSync('web/style.css', 'utf8');
  const html = fs.readFileSync('web/index.html', 'utf8');
  for (const token of ['#E9EEF3', '#F7F9FC', '#E1E7ED', '#202B36', '#687684', '#C6D0DA', '#2563EB', '#22C55E', '#FACC15', '#E05252']) {
    assert.ok(css.toLowerCase().includes(token.toLowerCase()), `missing COOL MIST token ${token}`);
  }
  assert.match(html, /<canvas id="glowLayer"/);
  assert.match(html, /<canvas id="arena"/);
  assert.match(css, /#glowLayer\s*\{[^}]*pointer-events:\s*none/);
  assert.match(css, /\.feedback\s*\{[^}]*top:/);
  assert.doesNotMatch(css, /\.feedback\s*\{[^}]*bottom:/);
  assert.match(css, /\.game-hud\s*\{[^}]*padding:\s*var\(--pad-t\)/);
  assert.match(css, /var\(--surface\)/);
  assert.match(css, /\.hud-progress\s*\{[^}]*background:/);
  assert.match(css, /\.tier-readout\s*\{[^}]*border:/);
  assert.match(html, /class="run-percent"/);
  assert.equal((html.match(/id="completionValue"/g) || []).length, 1, 'percentage readout lives once on the right');
  assert.match(css, /\.run-percent\s*\{[^}]*right:\s*var\(--pad-r\)/);
  assert.match(css, /\.run-percent\s*\{[^}]*top:\s*50%/);
});

test('pre-rendered song loads once and starts, pauses, resumes, and stops with the game clock', async () => {
  const previousFetch = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url, ...rest) => {
    if (!String(url).includes('/audio/')) return previousFetch(url, ...rest);
    fetched.push(String(url));
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(32) };
  };
  try {
    const env = await fresh(null, { audio: true, songAudio: true });
    const app = env.app;
    const ids = env.ids;
    env.advance(950);
    ids.get('playButton').click();
    await new Promise(r => setTimeout(r, 0));
    for (let i = 0; i < 4; i++) await Promise.resolve();
    assert.equal(fetched.length, 1);
    assert.match(fetched[0], /audio\/stage-1\.wav$/);
    assert.equal(env.audio.decodes.length, 1);
    assert.equal(env.audio.sources.length, 0);
    env.advance(1400);
    assert.equal(app.core.status_name(), 'PLAYING');
    assert.equal(env.audio.sources.length, 1);
    assert.equal(env.audio.sources[0].started, true);
    assert.ok(Math.abs(env.audio.sources[0].startArgs[1]) < 0.01);
    assert.equal([...env.timers.values()].some(t => t.interval === 40), false);
    // Pause stops the source; resume starts from the paused game offset.
    env.advance(500);
    app.pauseGame();
    assert.equal(env.audio.sources[0].stopCalls, 1);
    env.advance(2000);
    app.resumeGame();
    assert.equal(env.audio.sources.length, 2);
    assert.equal(env.audio.sources[1].started, true);
    assert.ok(Math.abs(env.audio.sources[1].startArgs[1] - 0.5) < 0.03);
    // Failure stops playback, and no live synth timer was started.
    assert.equal(app.inputHit(env.now()), app.RESULT.TOO_EARLY);
    assert.equal(app.core.status_name(), 'FAILED');
    assert.equal(env.audio.sources[1].stopCalls, 1);
    assert.equal([...env.timers.values()].some(t => t.interval === 40), false);
    assert.equal(fetched.length, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('gameplay input uses original event timeStamp and ignores buttons/duplicate legacy events', async () => {
  const env = await fresh(); const app = env.app; const ids = env.ids;
  const { clock, chart } = start(env, 0);
  const half = app.tierConfig[0].half_window_ms;
  // Advance to close to the note time; don't tick so note is still upcoming in state, hit uses timestamp.
  env.advance(chart[0].time - 5);
  let prevented = false;
  ids.get('gameScreen').dispatch('pointerdown', {
    timeStamp: clock + chart[0].time, isPrimary: true, pointerType: 'touch', button: 0,
    target: ids.get('arena'), preventDefault() { prevented = true; },
  });
  assert.equal(prevented, true);
  assert.equal(app.core.hits(), 1);
  assert.equal(ids.get('feedbackLabel').textContent, 'ON TIME');
  assert.match(ids.get('feedbackOffset').textContent, /^0\.0 ms$/);
  // Duplicate legacy mouse/touch events do nothing (only pointerdown is wired).
  ids.get('gameScreen').dispatch('mousedown', { timeStamp: clock + chart[1].time, button: 0 });
  ids.get('gameScreen').dispatch('touchstart', { timeStamp: clock + chart[1].time });
  assert.equal(app.core.hits(), 1);
  assert.equal(ids.get('resultScreen').classList.contains('active'), false);
  // Pointer events targeting a button are ignored as gameplay input.
  env.advance(chart[1].time - 5 - (env.now() - clock));
  ids.get('gameScreen').dispatch('pointerdown', {
    timeStamp: clock + chart[1].time, isPrimary: true, pointerType: 'touch', button: 0,
    target: { closest: () => ids.get('menuButton') }, preventDefault() {},
  });
  assert.equal(app.core.hits(), 1);
  assert.equal(app.core.status_name(), 'PLAYING');
  // Keyboard Space uses event.timeStamp too.
  let keyPrevented = false;
  env.fireDoc('keydown', { key: ' ', repeat: false, timeStamp: clock + chart[1].time, preventDefault() { keyPrevented = true; } });
  assert.equal(keyPrevented, true);
  assert.equal(app.core.hits(), 2);
  assert.equal(ids.get('completionValue').textContent, String(Math.floor(app.core.completion_percentage())));
  // Early keyboard hit fails immediately with signed timing.
  const i = 2;
  const targetEarly = chart[i].time - half - 2;
  env.advance(targetEarly - (env.now() - clock));
  env.fireDoc('keydown', { key: 'Enter', repeat: false, timeStamp: clock + targetEarly, preventDefault() {} });
  assert.equal(app.core.status_name(), 'FAILED');
  assert.equal(ids.get('resultTitle').textContent, 'TOO EARLY');
  assert.equal(ids.get('resultCompletion').textContent, completionText(env));
  assert.equal(ids.get('resultNotes').textContent, '2 / 28');
  assert.equal(ids.get('resultTiming').textContent, '-102.0 ms');
});

test('settings screen wires toggles, retry delay, and persistence', async () => {
  const env = await fresh(); const app = env.app; const ids = env.ids;
  env.advance(950);
  ids.get('settingsButton').click();
  assert.equal(ids.get('settingsScreen').classList.contains('active'), true);
  assert.equal(ids.get('autoRetryToggle').checked, false);
  assert.equal(ids.get('soundToggle').checked, true);
  assert.equal(ids.get('retryCooldownValue').textContent, '0.5s');
  ids.get('autoRetryToggle').checked = true;
  ids.get('autoRetryToggle').dispatch('change');
  assert.equal(app.settings.autoRetry, true);
  ids.get('retryCooldown').value = '1.25';
  ids.get('retryCooldown').dispatch('input');
  assert.equal(app.settings.retryCooldown, 1.25);
  assert.equal(ids.get('retryCooldownValue').textContent, '1.25s');
  ids.get('soundToggle').checked = false;
  ids.get('soundToggle').dispatch('change');
  assert.equal(app.settings.sound, false);
  assert.equal(JSON.parse(env.storage.get('pulses-settings')).autoRetry, true);
  assert.equal(JSON.parse(env.storage.get('pulses-settings')).sound, false);
  // back to menu
  ids.get('settingsBack').click();
  assert.equal(ids.get('mainScreen').classList.contains('active'), true);
});

test('diagnostics overlay is opt-in only', async () => {
  const env = await fresh();
  assert.equal(env.document.body.children.length, 0);
  globalThis.__PULSES_DIAG__ = true;
  try {
    const envDiag = await fresh();
    assert.equal(envDiag.document.body.children.length, 1);
    assert.equal(envDiag.document.body.children[0].id, 'pulsesDiagnostics');
  } finally {
    delete globalThis.__PULSES_DIAG__;
  }
});
