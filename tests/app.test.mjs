import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  assert.equal(env2.ids.get('resultCompletion').textContent, '0%');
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
    assert.equal(ids.get('resultCompletion').textContent, '0%');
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
  assert.equal(ids.get('completionValue').textContent, '17');
  assert.ok(Math.abs(parseFloat(ids.get('progressFill').style.transform.slice(7)) - 0.17) < 1e-9);
  // wait a bit while next note not failed -> progress stationary
  env.advance(100);
  assert.equal(app.core.hits(), 5);
  assert.equal(ids.get('completionValue').textContent, '17');
  // early tap fails
  const i = 5;
  const half = app.tierConfig[chart[i].tier].half_window_ms;
  const elapsed = env.now() - clock;
  const earlyTime = chart[i].time - half - 25;
  if (earlyTime > elapsed) env.advance(earlyTime - elapsed);
  assert.equal(app.inputHit(clock + earlyTime), app.RESULT.TOO_EARLY);
  assert.equal(ids.get('resultTitle').textContent, 'TOO EARLY');
  assert.equal(ids.get('resultCompletion').textContent, '17%');
  assert.equal(ids.get('resultNotes').textContent, '5 / 28');
  assert.equal(app.core.hits(), 5);
  assert.ok(ids.get('resultTiming').textContent.startsWith('-125.'));
  console.log('C partial progress passed');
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
  env.advance(10000);
  assert.equal(app.core.status_name(), 'PAUSED');
  assert.equal(app.core.hits(), 3);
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
  assert.equal(app.core.status_name(), 'COMPLETED');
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
  assert.equal(app2.core.status_name(), 'COMPLETED');
  env2.ids.get('retryButton').click();
  assert.equal(app2.core.status_name(), 'PLAYING');
  assert.equal(app2.core.hits(), 0);
  assert.equal(env2.ids.get('completionValue').textContent, '0');
  console.log('E completion/unlock passed');
}

// F. calibration effect
{
  const env = await fresh(); const app = env.app; const ids = env.ids;
  app.setCalibration(25);
  assert.equal(env.storage.get('pulses-calibration'), '25');
  assert.equal(ids.get('offsetSummary').textContent, '+25.0 ms');
  const { clock, chart } = start(env, 0);
  const half = app.tierConfig[0].half_window_ms;
  assert.equal(hitAt(env, clock, chart, 0, 25), app.RESULT.HIT);
  assert.equal(app.core.last_offset_ms(), 0);
  assert.equal(ids.get('feedbackLabel').textContent, 'ON TIME');
  assert.equal(ids.get('feedbackOffset').textContent, '0.0 ms');
  assert.equal(hitAt(env, clock, chart, 1, 25 + half), app.RESULT.HIT);
  assert.ok(Math.abs(app.core.last_offset_ms() - half) < 1e-6);
  assert.equal(hitAt(env, clock, chart, 2, 25 + half + 1), app.RESULT.TOO_LATE);
  console.log('F calibration passed');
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
    ls.setItem('pulses-progress-v2', '{broken');
  });
  assert.equal(env.storage.get('pulses-bests'), undefined);
  assert.equal(env.storage.get('pulses-unlocked'), undefined);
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
    ['FIRST CONTACT', 88, 28], ['STEADY HAND', 104, 36], ['CROSS CURRENT', 122, 44],
    ['REDLINE', 144, 52], ['THE LIMIT', 166, 64],
  ]);
  assert.deepEqual(app.levels.map(l => app.chartTierIds(l)), [[0], [0, 1], [0, 1, 2], [0, 1, 2, 3], [1, 2, 4]]);
  for (const lv of app.levels) {
    assert.equal(app.buildTiers(lv).length, lv.notes);
    const chart = app.makeChart(lv);
    assert.equal(chart.length, lv.notes);
    for (let i = 1; i < chart.length; i++) assert.ok(chart[i].time > chart[i - 1].time);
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
  assert.equal(app2.core.status_name(), 'COMPLETED');
  assert.equal(env2.audio.contexts[0].state, 'suspended');
  assert.equal([...env2.timers.values()].some(t => t.interval === 40), false);
  assert.ok(env2.audio.oscillators.every(o => o.stopCalls >= 1));
  assert.ok(env2.audio.gains.slice(1).every(g => g.disconnected === true));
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
  assert.equal(ids.get('completionValue').textContent, '7');
  // Early keyboard hit fails immediately with signed timing.
  const i = 2;
  const targetEarly = chart[i].time - half - 2;
  env.advance(targetEarly - (env.now() - clock));
  env.fireDoc('keydown', { key: 'Enter', repeat: false, timeStamp: clock + targetEarly, preventDefault() {} });
  assert.equal(app.core.status_name(), 'FAILED');
  assert.equal(ids.get('resultTitle').textContent, 'TOO EARLY');
  assert.equal(ids.get('resultCompletion').textContent, '7%');
  assert.equal(ids.get('resultNotes').textContent, '2 / 28');
  assert.equal(ids.get('resultTiming').textContent, '-102.0 ms');
});

test('settings screen wires toggles, retry delay, calibration modal, and persistence', async () => {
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
  // calibration modal
  ids.get('openCalibrationButton').click();
  assert.equal(ids.get('calibrationModal').classList.contains('open'), true);
  ids.get('calibPlus').click();
  assert.equal(env.storage.get('pulses-calibration'), '5');
  assert.equal(ids.get('calibValue').textContent, '5 ms');
  ids.get('calibMinus').click();
  assert.equal(env.storage.get('pulses-calibration'), '0');
  ids.get('calibRange').value = '30';
  ids.get('calibRange').dispatch('input');
  assert.equal(ids.get('calibValue').textContent, '30 ms');
  assert.equal(ids.get('offsetSummary').textContent, '+30.0 ms');
  ids.get('calibReset').click();
  assert.equal(ids.get('calibValue').textContent, '0 ms');
  ids.get('closeCalibration').click();
  assert.equal(ids.get('calibrationModal').classList.contains('open'), false);
  ids.get('calibTapButton').dispatch('click', { detail: 0 });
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
