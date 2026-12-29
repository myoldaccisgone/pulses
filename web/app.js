import * as corePkg from "./pkg/pulses_core.js";
import { createDiagnostics } from "./diagnostics.js";

const $ = (id) => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const SCREEN_IDS = ["bootScreen", "mainScreen", "levelsScreen", "settingsScreen", "splashScreen", "gameScreen", "resultScreen"];
const screens = {};
for (const id of SCREEN_IDS) screens[id] = $(id);

const HZ5 = 0, HZ15 = 1, HZ30 = 2, HZ45 = 3, HZ60 = 4;
const STATUS = { READY: 0, PLAYING: 1, PAUSED: 2, FAILED: 3, COMPLETED: 4 };
const RESULT = { IGNORED: 0, HIT: 1, TOO_EARLY: 2, TOO_LATE: 3, MISSED: 4 };
const NOTE_STATE = { UPCOMING: 0, ACTIVE: 1, HIT: 2, MISSED: 3 };
const GAME_STATE = Object.freeze({
  MENU: "MENU",
  LEVEL_SELECT: "LEVEL_SELECT",
  READY: "READY",
  PLAYING: "PLAYING",
  PAUSED: "PAUSED",
  FAILED: "FAILED",
  COMPLETED: "COMPLETED",
});
const TRANSITIONS = {
  [GAME_STATE.MENU]: new Set([GAME_STATE.MENU, GAME_STATE.LEVEL_SELECT, GAME_STATE.READY]),
  [GAME_STATE.LEVEL_SELECT]: new Set([GAME_STATE.MENU, GAME_STATE.LEVEL_SELECT, GAME_STATE.READY]),
  [GAME_STATE.READY]: new Set([GAME_STATE.READY, GAME_STATE.PLAYING, GAME_STATE.MENU, GAME_STATE.LEVEL_SELECT]),
  [GAME_STATE.PLAYING]: new Set([GAME_STATE.PAUSED, GAME_STATE.FAILED, GAME_STATE.COMPLETED]),
  [GAME_STATE.PAUSED]: new Set([GAME_STATE.PLAYING, GAME_STATE.READY, GAME_STATE.MENU, GAME_STATE.LEVEL_SELECT]),
  [GAME_STATE.FAILED]: new Set([GAME_STATE.READY, GAME_STATE.MENU, GAME_STATE.LEVEL_SELECT]),
  [GAME_STATE.COMPLETED]: new Set([GAME_STATE.READY, GAME_STATE.MENU, GAME_STATE.LEVEL_SELECT]),
};

let CoreClass = null;
let tierConfig = null;
let wasmReady = false;
let usingFallback = true;

function validTierConfig(config) {
  return Array.isArray(config) && config.length === 8 && config.every((t, i) =>
    t && t.id === i && typeof t.name === "string" && Number.isFinite(t.frequency) &&
    Number.isFinite(t.half_window_ms) && Number.isFinite(t.total_window_ms) &&
    typeof t.color === "string" && Number.isFinite(t.thickness));
}

async function loadCore() {
  let fallback = null;
  const useFallback = async (error) => {
    if (error) console.warn("PULSES: WASM core unavailable, using JS fallback.", error);
    fallback = await import("./core-fallback.js");
    CoreClass = fallback.GameCore;
    tierConfig = JSON.parse(fallback.tier_config_json());
    wasmReady = false;
    usingFallback = true;
  };

  if (corePkg.IS_WASM_FALLBACK === true) {
    await useFallback(null);
  } else {
    try {
      await corePkg.default();
      const config = JSON.parse(corePkg.tier_config_json());
      if (!validTierConfig(config)) throw new Error("Invalid Rust tier configuration");
      CoreClass = corePkg.GameCore;
      tierConfig = config;
      wasmReady = true;
      usingFallback = false;
    } catch (error) {
      await useFallback(error);
    }
  }
  if (!validTierConfig(tierConfig)) throw new Error("PULSES timing configuration failed validation");
}

await loadCore();
let core = new CoreClass();

const levels = [
  {
    id: 1, name: "FIRST CONTACT", bpm: 88, notes: 28, description: "White 5 Hz rings.",
    chart: "4W 6W 8W 11W 13W 16W 19W 21W 23W 26W 28W 31W 35W 37W 39W 42W 44W 47W 51W 53W 55W 58W 60W 63W 66W 68W 70W 72W",
    song: { name: "First Light", root: 57, scale: "minor", prog: [0, 5, 3, 4, 0, 5, 3, 4] },
  },
  {
    id: 2, name: "STEADY HAND", bpm: 104, notes: 36, description: "White 5 Hz and cyan 15 Hz rings.",
    chart: "4W 6C 8.5W 10.5W 13C 15W 17.5W 20.5W 24C 26.5W 28.5W 31C 33W 35W 38C 41W 44W 46C 48W 50.5W 53C 56W 58W 61C 64W 66.5W 68.5C 70.5W 73W 75.5W 78.5C 81W 84W 87C 90W 94C",
    song: { name: "Steady Current", root: 60, scale: "major", prog: [0, 3, 4, 5, 0, 3, 4, 0] },
  },
  {
    id: 3, name: "CROSS CURRENT", bpm: 122, notes: 48, description: "White, cyan, and violet 30 Hz rings.",
    chart: "4W 5.5W 7.5C 8.5W 10.5V 12C 14W 15.5W 17.5C 19W 21V 23W 25C 26.5W 28V 30C 31W 33W 34.5C 36.5W 38V 40W 42C 43.5W 45V 47C 48.5W 50.5W 51.5C 53.5W 55V 57W 58.5C 61W 63V 64C 65.5W 67.5W 69C 71W 72V 74.5W 76C 78W 80V 81.5C 83W 85V",
    song: { name: "Crosswinds", root: 62, scale: "dorian", prog: [0, 2, 3, 1, 0, 2, 3, 4] },
  },
  {
    id: 4, name: "REDLINE", bpm: 144, notes: 56, description: "All four campaign tiers through 45 Hz.",
    chart: "4W 5.5C 7W 8V 9.5W 11G 12.5W 14C 16V 17W 18.5C 20W 21.5V 23G 24.5W 26C 28W 29.5V 30.5W 32G 33.5W 35C 36.5V 38W 40C 41.5V 43W 44.5G 46W 47.5C 49V 50W 52G 53.5C 55W 56V 57.5C 59W 60.5G 62V 64W 65G 66.5W 68C 69.5W 71V 72.5W 74G 76W 77C 78V 79W 80.5C 81.5V 83W 84G",
    song: { name: "Redline", root: 52, scale: "minor", prog: [0, 5, 6, 4, 0, 5, 6, 4] },
  },
  {
    id: 5, name: "THE LIMIT", bpm: 166, notes: 64, description: "All five tiers. 60 Hz yellow at the limit.",
    chart: "4W 5C 6.5V 7.5W 9G 10C 11Y 12V 13W 14.5C 15.5G 16.5W 18V 19C 19.75Y 21Y 22W 23C 24.25V 25.5W 26.5G 28C 29Y 30V 31W 32.5C 33.5G 34.75W 35.75V 37C 38Y 39Y 40W 41C 42.5V 43.5W 45G 46C 47Y 48V 49W 50.5C 51.5G 52.5W 54V 55C 55.75Y 57Y 58W 59C 60.25V 61.5W 62.5G 64C 65Y 66V 67W 68.5C 70G 72W 74V 76C 78Y 80Y",
    song: { name: "Beyond the Limit", root: 57, scale: "minor", prog: [0, 5, 3, 4, 0, 6, 5, 4] },
  },
];

const SPLASH_MS = 1400;
const RING_TRAVEL_MS = 1800;
const TARGET_RADIUS_RATIO = 0.12;
const MAX_RADIUS_RATIO = 0.38;
const HIT_GLOW_MS = 190;
const SONG_VERSION = 2;
const CHART_TIER_IDS = Object.freeze({ W: HZ5, C: HZ15, V: HZ30, G: HZ45, Y: HZ60 });
const SCALES = { minor: [0, 2, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10] };
const PROGRESS_KEY = "pulses-progress-v2";
const LEGACY_KEYS = ["pulses-bests", "pulses-unlocked", "pulses-calibration"];

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    return fallback;
  }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (error) { return false; }
}
function readNumber(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  } catch (error) { return fallback; }
}
function writeNumber(key, value) {
  try { localStorage.setItem(key, String(value)); } catch (error) {}
}

function clampCooldown(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0.25, Math.min(3, Math.round(n * 100) / 100));
}
function saveSettings() { writeJSON("pulses-settings", settings); }

const rawSettings = readJSON("pulses-settings", {}) || {};
const settings = {
  autoRetry: rawSettings.autoRetry === true,
  retryCooldown: clampCooldown(rawSettings.retryCooldown),
  sound: rawSettings.sound !== false,
};
let soundOn = settings.sound;

function normalizeCompleted(input) {
  const result = new Array(levels.length).fill(false);
  if (!Array.isArray(input)) return result;
  let sequential = true;
  for (let i = 0; i < levels.length; i++) {
    if (sequential && input[i] === true) result[i] = true;
    else if (sequential && input[i] !== true) sequential = false;
  }
  return result;
}
function computeUnlocked(completed) {
  let count = 0;
  for (let i = 0; i < levels.length; i++) {
    if (completed[i] === true) count += 1;
    else break;
  }
  return Math.min(levels.length, count + 1);
}
function loadProgress() {
  for (const key of LEGACY_KEYS) {
    try { localStorage.removeItem(key); } catch (error) {}
  }
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && data.version === 2 && Array.isArray(data.completed)) {
        const completed = normalizeCompleted(data.completed);
        return { version: 2, completed, unlocked: computeUnlocked(completed) };
      }
    }
  } catch (error) {}
  return { version: 2, completed: new Array(levels.length).fill(false), unlocked: 1 };
}
let progress = loadProgress();
function saveProgress() {
  progress.unlocked = computeUnlocked(progress.completed);
  writeJSON(PROGRESS_KEY, { version: 2, completed: progress.completed, unlocked: progress.unlocked });
}
function clearedCount() { return progress.completed.filter((done) => done === true).length; }
function isLevelUnlocked(index) { return index >= 0 && index < levels.length && index < computeUnlocked(progress.completed); }
function nextStageIndex() {
  for (let i = 0; i < levels.length; i++) {
    if (!progress.completed[i] && isLevelUnlocked(i)) return i;
  }
  return 0;
}
function completeLevel(index) {
  if (index < 0 || index >= levels.length) return;
  const next = progress.completed.slice();
  next[index] = true;
  progress.completed = normalizeCompleted(next);
  saveProgress();
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function validSong(song) {
  if (!song || typeof song !== "object" || typeof song.name !== "string") return false;
  if (!Array.isArray(song.bars) || song.bars.length !== 8) return false;
  return song.bars.every((bar) => bar && ["kick", "snare", "hat", "bass", "melody"].every((k) => Array.isArray(bar[k]) && bar[k].length === 16) && Array.isArray(bar.chord));
}
function getSong(lv) {
  const key = `pulses-song-v${SONG_VERSION}-${lv.id}`;
  const cached = readJSON(key, null);
  if (validSong(cached)) return cached;
  const cfg = lv.song, scale = SCALES[cfg.scale] || SCALES.minor;
  const rng = mulberry32(((lv.id * 2654435761) >>> 0) ^ 0x9e3779b9);
  const note = (deg, oct = 0) => {
    const i = ((deg % 7) + 7) % 7;
    const o = oct + Math.floor(deg / 7);
    return cfg.root + o * 12 + scale[i];
  };
  const bars = [];
  for (let b = 0; b < 8; b++) {
    const deg = cfg.prog[b % cfg.prog.length];
    const kick = new Array(16).fill(0), snare = new Array(16).fill(0), hat = new Array(16).fill(0);
    const bass = new Array(16).fill(null), melody = new Array(16).fill(null);
    for (let s = 0; s < 16; s++) {
      if (s % 4 === 0) kick[s] = 1;
      if (lv.bpm >= 120 && (s === 6 || s === 14) && rng() < 0.5) kick[s] = 1;
      if (s === 4 || s === 12) snare[s] = 1;
      if (s % 2 === 0) hat[s] = 1;
      if (s % 4 === 3 && rng() < 0.35) hat[s] = 1;
    }
    for (const s of [0, 3, 6, 8, 11, 14]) if (rng() < 0.78) bass[s] = note(deg) - 12;
    const picks = [0, 2, 4, 6, 1, 3, 5];
    for (let s = 0; s < 16; s++) {
      const density = s % 4 === 0 ? 0.55 : 0.26;
      if (rng() < density) {
        const pick = picks[Math.floor(rng() * picks.length)];
        melody[s] = note(deg + pick, 0) + 12;
      }
    }
    bars.push({ bass, chord: [note(deg), note(deg + 2), note(deg + 4)], melody, kick, snare, hat });
  }
  const built = { version: SONG_VERSION, id: lv.id, name: cfg.name, bpm: lv.bpm, root: cfg.root, prog: cfg.prog, bars };
  writeJSON(key, built);
  return built;
}
function parseChart(lv) {
  if (lv._parsedChart) return lv._parsedChart;
  const beat = 60000 / lv.bpm;
  const tokens = String(lv.chart || "").trim().split(/\s+/).filter(Boolean);
  const parsed = tokens.map((token) => {
    const match = /^(\d+(?:\.\d+)?)([WCVGY])$/.exec(token);
    if (!match || CHART_TIER_IDS[match[2]] === undefined) throw new Error(`PULSES: invalid chart token ${token}`);
    const beatPos = Number(match[1]);
    if (!Number.isFinite(beatPos) || beatPos < 0) throw new Error(`PULSES: invalid chart beat ${token}`);
    return { beat: beatPos, time: beatPos * beat, tier: CHART_TIER_IDS[match[2]] };
  });
  for (let i = 1; i < parsed.length; i++) {
    if (parsed[i].beat <= parsed[i - 1].beat) throw new Error(`PULSES: chart beats must increase at ${tokens[i]}`);
  }
  if (parsed.length !== lv.notes) throw new Error(`PULSES: chart count mismatch for stage ${lv.id}`);
  lv._parsedChart = parsed;
  return parsed;
}
function buildTiers(lv) {
  return parseChart(lv).map((note) => note.tier);
}
function makeChart(lv) {
  return parseChart(lv).map(({ time, tier }) => ({ time, tier }));
}
function chartDurationMs(lv) {
  const notes = parseChart(lv);
  const last = notes[notes.length - 1];
  if (!last) return 0;
  const tier = tierConfig ? tierConfig[last.tier] : null;
  return last.time + (tier ? tier.half_window_ms : 0) + 1200;
}
function chartTierIds(lv) {
  return [...new Set(makeChart(lv).map((note) => note.tier))].sort((a, b) => a - b);
}

const dom = {
  orientationGate: document.querySelector(".orientation-gate"),
  boot: $("bootScreen"), main: $("mainScreen"), levels: $("levelsScreen"), settings: $("settingsScreen"),
  splash: $("splashScreen"), game: $("gameScreen"), result: $("resultScreen"),
  playButton: $("playButton"), levelsButton: $("levelsButton"), settingsButton: $("settingsButton"),
  campaignProgress: $("campaignProgress"), nextStageLabel: $("nextStageLabel"), menuProgressFill: $("menuProgressFill"),
  levelsBack: $("levelsBack"), levelsProgress: $("levelsProgress"), levelGrid: $("levelGrid"),
  settingsBack: $("settingsBack"), autoRetryToggle: $("autoRetryToggle"), retryCooldown: $("retryCooldown"),
  retryCooldownValue: $("retryCooldownValue"), soundToggle: $("soundToggle"),
  splashStage: $("splashStage"), splashName: $("splashName"), splashRings: $("splashRings"),
  splashSong: $("splashSong"), splashBpm: $("splashBpm"), splashHint: $("splashHint"),
  arena: $("arena"), glowLayer: $("glowLayer"), gameStage: $("gameStage"), gameLevelName: $("gameLevelName"),
  completionValue: $("completionValue"), progressFill: $("progressFill"),
  tierDot: $("tierDot"), gameTierLabel: $("gameTierLabel"), menuButton: $("menuButton"),
  feedback: $("feedback"), feedbackLabel: $("feedbackLabel"), feedbackOffset: $("feedbackOffset"),
  resultKicker: $("resultKicker"), resultTitle: $("resultTitle"), resultMessage: $("resultMessage"),
  resultCompletion: $("resultCompletion"), resultNotes: $("resultNotes"), resultTiming: $("resultTiming"),
  autoRetryNote: $("autoRetryNote"), retryButton: $("retryButton"), nextButton: $("nextButton"),
  resultMenuButton: $("resultMenuButton"),
  gameMenu: $("gameMenu"), menuStageName: $("menuStageName"), resumeButton: $("resumeButton"),
  restartButton: $("restartButton"), quitButton: $("quitButton"),
};

let gameState = GAME_STATE.MENU;
let currentLevelIndex = 0;
let currentChart = [];
let levelStartClockMs = 0;
let pausedGameMs = 0;
let pauseStartedAtMs = 0;
let resultTimer = 0;
let countdownTimer = 0;
let missTimer = 0;
let splashTimer = 0;
let splashCard = null;
let bootTimer = 0;
let currentResult = null;
let feedbackVersion = 0;
let lastTierShown = -1;
let lastHudSignature = "";
let autoRetryRemaining = 0;
let autoRetryTicker = 0;

const canvasState = { width: 0, height: 0, dpr: 0, scale: 1, targetScale: 1, ctx: null, lastResizeCheck: 0 };
const glowState = { width: 0, height: 0, scale: 1, logicalWidth: 0, logicalHeight: 0, ctx: null };
const hitGlow = { startedAt: -Infinity, until: -Infinity, tier: HZ5 };
const quality = { scale: 1, samples: [], lastDown: 0, lastUp: 0, slowWindows: 0, fastWindows: 0, windowStart: 0, windowFrames: 0, windowSum: 0, lastAdapt: 0 };
const diag = { frameMs: 0, inputMs: 0, voices: 0, audio: "idle" };

function allowTransition(next) {
  return !!TRANSITIONS[gameState] && TRANSITIONS[gameState].has(next);
}
function setGameState(next) {
  if (!allowTransition(next)) {
    console.warn(`PULSES: blocked transition ${gameState} -> ${next}`);
    return false;
  }
  gameState = next;
  return true;
}
function showScreen(id) {
  for (const [key, el] of Object.entries(screens)) {
    if (!el) continue;
    el.classList.toggle("active", key === id);
  }
}
function hideAllScreens() { showScreen(""); }
function currentLevel() { return levels[currentLevelIndex]; }
function currentSong() { return getSong(currentLevel()); }
function gameElapsedMs() { return performance.now() - levelStartClockMs; }
function formatPercent(value) {
  if (!Number.isFinite(value)) return "0%";
  return `${Math.floor(clamp(value, 0, 100))}%`;
}
function signedMs(value) {
  if (!Number.isFinite(value)) return "—";
  const rounded = Math.abs(value) < 0.05 ? 0 : value;
  if (Math.abs(rounded) < 0.05) return "0.0 ms";
  return `${rounded > 0 ? "+" : "-"}${Math.abs(rounded).toFixed(1)} ms`;
}
function offsetText(value) { return Number.isFinite(value) ? `${signedMs(value)}` : "—"; }

let audioCtx = null;
let masterGain = null;
let audioStartCtxSec = 0;
let nextStep = 0;
let musicTimer = 0;
let audioStepMs = 0;
let audioSong = null;
let musicSource = null;
const activeVoices = new Set();
const songBuffers = new Map();
const songBufferLoads = new Map();

function ensureAudio() {
  if (audioCtx) return audioCtx;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = soundOn ? 0.75 : 0;
    masterGain.connect(audioCtx.destination);
  } catch (error) {
    console.warn("PULSES: audio unavailable.", error);
    audioCtx = null;
    masterGain = null;
  }
  return audioCtx;
}
function setMasterGain() {
  if (masterGain && audioCtx) masterGain.gain.setTargetAtTime(soundOn ? 0.75 : 0, audioCtx.currentTime, 0.015);
}
function unlockAudio() {
  const ctx = ensureAudio();
  if (!ctx) return;
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  diag.audio = ctx.state;
}
function midiToFreq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }
function stopVoice(voice) {
  if (!voice || voice.stopped) return;
  voice.stopped = true;
  activeVoices.delete(voice);
  try { if (voice.osc) voice.osc.stop(); } catch (error) {}
  try { if (voice.osc2) voice.osc2.stop(); } catch (error) {}
  try { if (voice.gain) voice.gain.disconnect(); } catch (error) {}
  voice.osc = null; voice.osc2 = null; voice.gain = null;
}
function stopAllVoices() {
  for (const voice of [...activeVoices]) stopVoice(voice);
  activeVoices.clear();
  diag.voices = 0;
}
function pruneVoices() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  for (const voice of [...activeVoices]) {
    if (voice.endAt <= now) stopVoice(voice);
  }
  diag.voices = activeVoices.size;
}
function makeTone(when, freq, duration, gain, type = "sine", slideTo = 0, attack = 0.004) {
  if (!soundOn || !audioCtx || !masterGain) return null;
  if (activeVoices.size >= 20) {
    const oldest = activeVoices.values().next().value;
    stopVoice(oldest);
  }
  const osc = audioCtx.createOscillator();
  const env = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, when);
  if (slideTo > 0 && slideTo !== freq) osc.frequency.exponentialRampToValueAtTime(slideTo, when + duration);
  env.gain.setValueAtTime(0.0001, when);
  env.gain.linearRampToValueAtTime(Math.max(0.0002, gain), when + Math.min(attack, duration / 2));
  env.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  osc.connect(env);
  env.connect(masterGain);
  osc.start(when);
  osc.stop(when + duration + 0.03);
  const voice = { osc, osc2: null, gain: env, endAt: when + duration + 0.05, stopped: false };
  osc.onended = () => { voice.endAt = Math.min(voice.endAt, audioCtx ? audioCtx.currentTime : 0); stopVoice(voice); };
  activeVoices.add(voice);
  diag.voices = activeVoices.size;
  return voice;
}
function playEffect(name) {
  if (!soundOn) return;
  unlockAudio();
  if (!audioCtx) return;
  const now = audioCtx.currentTime + 0.008;
  if (name === "ui") makeTone(now, 620, 0.06, 0.12, "sine", 760);
  else if (name === "hit") { makeTone(now, 880, 0.09, 0.16, "triangle", 1320); makeTone(now + 0.02, 440, 0.11, 0.07, "sine"); }
  else if (name === "fail") { makeTone(now, 180, 0.34, 0.2, "sawtooth", 70, 0.008); makeTone(now + 0.02, 120, 0.26, 0.12, "triangle", 60); }
  else if (name === "clear") {
    const root = 64;
    [0, 4, 7, 12, 16].forEach((semi, i) => makeTone(now + i * 0.09, midiToFreq(root + semi), 0.32, 0.12, "triangle"));
  } else if (name === "count") makeTone(now, 520, 0.07, 0.1, "sine");
}
function scheduleStep(stepIndex, when) {
  const song = audioSong;
  if (!song || !song.bars || !audioCtx) return;
  const totalSteps = song.bars.length * 16;
  const step = ((stepIndex % totalSteps) + totalSteps) % totalSteps;
  const bar = song.bars[Math.floor(step / 16)];
  const s = step % 16;
  if (!bar) return;
  if (bar.kick[s]) makeTone(when, 128, 0.16, 0.26, "sine", 44, 0.003);
  if (bar.snare[s]) makeTone(when, 190, 0.1, 0.12, "triangle", 120, 0.002);
  if (bar.hat[s]) makeTone(when, 7400, 0.035, 0.035, "square", 0, 0.001);
  if (bar.bass[s] != null) makeTone(when, midiToFreq(bar.bass[s]), 0.22, 0.16, "triangle", 0, 0.005);
  if (bar.melody[s] != null) makeTone(when, midiToFreq(bar.melody[s]), 0.17, 0.09, "sine", 0, 0.006);
  if (s === 0 && bar.chord) for (const m of bar.chord) makeTone(when, midiToFreq(m + 12), 0.45, 0.045, "sine", 0, 0.03);
}
function scheduleMusicTick() {
  if (!audioCtx || !audioSong || !audioSong.stepMs || gameState !== GAME_STATE.PLAYING) return;
  const horizon = audioCtx.currentTime + 0.12;
  const totalSteps = audioSong.bars.length * 16;
  let guard = 0;
  while (guard < 8) {
    const stepTime = audioStartCtxSec + nextStep * audioSong.stepMs;
    if (stepTime >= horizon) break;
    if (stepTime >= audioCtx.currentTime - 0.06) scheduleStep(nextStep, Math.max(stepTime, audioCtx.currentTime + 0.005));
    nextStep = (nextStep + 1) % totalSteps;
    guard += 1;
  }
  pruneVoices();
}
function songAudioUrl(level) {
  return new URL(`./audio/stage-${level.id}.wav`, import.meta.url).href;
}
function loadSongBuffer(level) {
  const id = level.id;
  if (songBuffers.has(id)) return Promise.resolve(songBuffers.get(id));
  if (songBufferLoads.has(id)) return songBufferLoads.get(id);
  const ctx = ensureAudio();
  if (!ctx || typeof ctx.decodeAudioData !== "function" || typeof fetch !== "function") {
    return Promise.resolve(null);
  }
  const request = fetch(songAudioUrl(level))
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.arrayBuffer();
    })
    .then((bytes) => ctx.decodeAudioData(bytes))
    .then((buffer) => {
      songBuffers.set(id, buffer);
      return buffer;
    })
    .catch((error) => {
      console.warn(`PULSES: could not load song ${level.id}; using live fallback.`, error);
      return null;
    })
    .finally(() => { songBufferLoads.delete(id); });
  songBufferLoads.set(id, request);
  return request;
}
function stopMusicSource() {
  if (!musicSource) return;
  const source = musicSource;
  musicSource = null;
  source.onended = null;
  try { source.stop(); } catch (error) {}
  try { source.disconnect(); } catch (error) {}
}
function playSongBuffer(buffer) {
  if (!soundOn || !audioCtx || !masterGain || !buffer) return;
  stopMusicTimer();
  stopAllVoices();
  stopMusicSource();
  audioSong = null;
  const offsetSec = Math.max(0, gameElapsedMs() / 1000);
  if (offsetSec >= buffer.duration) return;
  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(masterGain);
  source.onended = () => {
    if (musicSource === source) {
      musicSource = null;
      try { source.disconnect(); } catch (error) {}
    }
  };
  try {
    source.start(0, offsetSec);
  } catch (error) {
    console.warn("PULSES: song playback failed; using live fallback.", error);
    try { source.disconnect(); } catch (disconnectError) {}
    startSynthMusic();
    return;
  }
  musicSource = source;
  audioStartCtxSec = audioCtx.currentTime - offsetSec;
  diag.audio = audioCtx.state;
}
function startSynthMusic() {
  if (!soundOn) return;
  unlockAudio();
  if (!audioCtx) return;
  stopMusicSource();
  const song = currentSong();
  audioSong = { bars: song.bars, stepMs: 60000 / song.bpm / 4 };
  audioStepMs = audioSong.stepMs;
  audioStartCtxSec = audioCtx.currentTime - gameElapsedMs() / 1000;
  nextStep = Math.max(0, Math.ceil(gameElapsedMs() / audioStepMs));
  const totalSteps = audioSong.bars.length * 16;
  nextStep = ((nextStep % totalSteps) + totalSteps) % totalSteps;
  stopMusicTimer();
  scheduleMusicTick();
  musicTimer = window.setInterval(scheduleMusicTick, 40);
}
function startMusic() {
  if (!soundOn) return;
  unlockAudio();
  const ctx = audioCtx;
  if (!ctx) return;
  const lv = currentLevel();
  const cached = songBuffers.get(lv.id);
  if (cached) { playSongBuffer(cached); return; }
  if (typeof ctx.decodeAudioData !== "function" || typeof fetch !== "function") {
    startSynthMusic();
    return;
  }
  stopMusicSource();
  loadSongBuffer(lv).then((buffer) => {
    if (!soundOn || gameState !== GAME_STATE.PLAYING || musicSource) return;
    if (buffer) playSongBuffer(buffer);
    else startSynthMusic();
  });
}
function stopMusicTimer() {
  if (musicTimer) { window.clearInterval(musicTimer); musicTimer = 0; }
}
function stopAudio(clearSong = true) {
  stopMusicSource();
  stopMusicTimer();
  stopAllVoices();
  if (clearSong) audioSong = null;
  if (audioCtx && audioCtx.state === "running") {
    try { audioCtx.suspend().catch(() => {}); } catch (error) {}
  }
  diag.audio = audioCtx ? audioCtx.state : "none";
}
function syncMusicToClock() {
  if (!soundOn || gameState !== GAME_STATE.PLAYING) return;
  startMusic();
}

const ringChips = (container, tierIds, labels = true) => {
  if (!container) return;
  container.textContent = "";
  for (const tierId of tierIds) {
    const tier = tierConfig[tierId];
    if (!tier) continue;
    const chip = document.createElement("span");
    chip.className = "ring-chip";
    const dot = document.createElement("i");
    dot.style.setProperty("--ring", tier.color);
    dot.style.background = tier.color;
    chip.appendChild(dot);
    chip.appendChild(document.createTextNode(labels ? `${tier.name} · ${tier.frequency} HZ` : `${tier.frequency} HZ`));
    container.appendChild(chip);
  }
};

function renderMenuProgress() {
  const cleared = clearedCount();
  const allCleared = cleared === levels.length;
  const next = allCleared ? 0 : nextStageIndex();
  if (dom.campaignProgress) dom.campaignProgress.textContent = `${cleared} / ${levels.length} CLEARED`;
  if (dom.levelsProgress) dom.levelsProgress.textContent = `${cleared} / ${levels.length} CLEARED`;
  if (dom.nextStageLabel) dom.nextStageLabel.textContent = allCleared ? "ALL STAGES CLEARED" : `NEXT · STAGE ${String(next + 1).padStart(2, "0")}`;
  if (dom.menuProgressFill) dom.menuProgressFill.style.transform = `scaleX(${cleared / levels.length})`;
  if (dom.playButton) dom.playButton.textContent = allCleared ? "REPLAY STAGE 01" : `PLAY STAGE ${String(next + 1).padStart(2, "0")}`;
}

function renderLevels() {
  if (!dom.levelGrid) return;
  dom.levelGrid.textContent = "";
  levels.forEach((lv, index) => {
    const cleared = progress.completed[index] === true;
    const unlocked = isLevelUnlocked(index);
    const card = document.createElement("button");
    card.type = "button";
    card.className = "level-card";
    card.dataset.state = cleared ? "cleared" : unlocked ? "ready" : "locked";
    card.disabled = !unlocked;
    card.setAttribute("aria-label", `Stage ${lv.id} ${lv.name}${cleared ? ", cleared" : unlocked ? ", ready" : ", locked"}`);

    const number = document.createElement("span");
    number.className = "level-number";
    number.textContent = `STAGE ${String(lv.id).padStart(2, "0")}`;
    card.appendChild(number);

    const name = document.createElement("h3");
    name.className = "level-name";
    name.textContent = lv.name;
    card.appendChild(name);

    const desc = document.createElement("p");
    desc.className = "level-desc";
    desc.textContent = lv.description;
    card.appendChild(desc);

    const chips = document.createElement("div");
    chips.className = "ring-indicators";
    ringChips(chips, chartTierIds(lv), false);
    card.appendChild(chips);

    const meta = document.createElement("div");
    meta.className = "level-meta";
    const bpm = document.createElement("span");
    bpm.textContent = `${lv.bpm} BPM`;
    const notes = document.createElement("span");
    notes.textContent = `${lv.notes} NOTES`;
    const duration = document.createElement("span");
    duration.textContent = `${(chartDurationMs(lv) / 1000).toFixed(1)} S`;
    meta.appendChild(bpm);
    meta.appendChild(notes);
    meta.appendChild(duration);
    card.appendChild(meta);

    const status = document.createElement("span");
    status.className = "level-status";
    status.textContent = cleared ? "CLEARED" : unlocked ? "READY" : "LOCKED";
    card.appendChild(status);

    card.addEventListener("click", () => {
      unlockAudio();
      playEffect("ui");
      startSplash(index);
    });
    dom.levelGrid.appendChild(card);
  });
}

function syncSettingsUi() {
  if (dom.autoRetryToggle) dom.autoRetryToggle.checked = settings.autoRetry;
  if (dom.retryCooldown) dom.retryCooldown.value = String(settings.retryCooldown);
  if (dom.retryCooldownValue) dom.retryCooldownValue.textContent = `${Number(settings.retryCooldown.toFixed(2))}s`;
  if (dom.soundToggle) dom.soundToggle.checked = soundOn;
}

function sizeLayer(canvas, state, rect, dpr, force) {
  if (!canvas) { state.ctx = null; return; }
  const width = Math.round(rect.width * dpr);
  const height = Math.round(rect.height * dpr);
  if (!force && state.width === width && state.height === height && state.ctx) return;
  canvas.width = width;
  canvas.height = height;
  state.width = width;
  state.height = height;
  state.scale = dpr;
  state.logicalWidth = rect.width;
  state.logicalHeight = rect.height;
  state.ctx = canvas.getContext("2d", { alpha: true });
}

function resizeCanvas(force = false) {
  const canvas = dom.arena;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const dpr = clamp(window.devicePixelRatio || 1, 1, 2) * quality.scale;
  sizeLayer(canvas, canvasState, rect, dpr, force);
  sizeLayer(dom.glowLayer, glowState, rect, dpr, force);
}

function clearHitGlow() {
  hitGlow.startedAt = -Infinity;
  hitGlow.until = -Infinity;
  const ctx = glowState.ctx;
  if (ctx && glowState.logicalWidth > 0 && glowState.logicalHeight > 0) {
    ctx.setTransform(glowState.scale, 0, 0, glowState.scale, 0, 0);
    ctx.clearRect(0, 0, glowState.logicalWidth, glowState.logicalHeight);
  }
}

function triggerHitGlow(tierId, now = performance.now()) {
  if (!tierConfig || !tierConfig[tierId]) return;
  hitGlow.tier = tierId;
  hitGlow.startedAt = now;
  hitGlow.until = now + HIT_GLOW_MS;
}

function hitGlowActive(now = performance.now()) {
  return now >= hitGlow.startedAt && now < hitGlow.until;
}

function drawHitGlow(now) {
  const ctx = glowState.ctx;
  const w = glowState.logicalWidth || 0;
  const h = glowState.logicalHeight || 0;
  if (!ctx || w < 2 || h < 2) return;
  ctx.setTransform(glowState.scale, 0, 0, glowState.scale, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const age = now - hitGlow.startedAt;
  if (!(age >= 0 && age < HIT_GLOW_MS)) return;
  const tier = tierConfig[hitGlow.tier] || tierConfig[HZ5];
  if (!tier) return;
  const life = 1 - clamp(age / HIT_GLOW_MS, 0, 1);
  const radius = Math.min(w, h) * TARGET_RADIUS_RATIO;
  ctx.save();
  ctx.strokeStyle = tier.color;
  ctx.globalAlpha = 0.34 * life;
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.72 * life;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawTarget(ctx, w, h, targetRadius) {
  ctx.save();
  ctx.strokeStyle = "#C6D0DA";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, targetRadius + 7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#2563EB";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, targetRadius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#2563EB";
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawArena(now) {
  const ctx = canvasState.ctx;
  const w = canvasState.logicalWidth || 0;
  const h = canvasState.logicalHeight || 0;
  if (!ctx || w < 2 || h < 2) return;
  ctx.setTransform(canvasState.scale, 0, 0, canvasState.scale, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const minDim = Math.min(w, h);
  const targetRadius = minDim * TARGET_RADIUS_RATIO;
  const maxRadius = minDim * MAX_RADIUS_RATIO;
  const thicknessScale = clamp(minDim / 430, 0.62, 1.15);

  const status = core.status();
  if (status === STATUS.PLAYING || status === STATUS.PAUSED || status === STATUS.FAILED) {
    const gameMs = status === STATUS.PAUSED ? pausedGameMs : gameElapsedMs();
    const total = core.total_notes();
    let start = core.current_index();
    if (start < 0) start = 0;
    let drawn = 0;
    for (let i = start; i < total && drawn < 6; i++) {
      const state = core.note_state(i);
      if (state === NOTE_STATE.HIT || state === NOTE_STATE.MISSED) continue;
      const noteTime = core.note_time_ms(i);
      const delta = noteTime - gameMs;
      if (state === NOTE_STATE.UPCOMING && delta > RING_TRAVEL_MS) continue;
      const tierId = core.note_tier(i);
      const tier = tierConfig[tierId];
      if (!tier) continue;
      const progress = clamp(delta / RING_TRAVEL_MS, 0, 1);
      const radius = state === NOTE_STATE.ACTIVE ? targetRadius : targetRadius + (maxRadius - targetRadius) * progress;
      const lineWidth = Math.max(1.6, tier.thickness * thicknessScale);
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, radius, 0, Math.PI * 2);
      if (tierId === HZ5) {
        ctx.strokeStyle = "rgba(32, 43, 54, 0.28)";
        ctx.lineWidth = lineWidth + 2;
        ctx.stroke();
      }
      ctx.strokeStyle = tier.color;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
      ctx.restore();
      drawn += 1;
    }
  }
  drawTarget(ctx, w, h, targetRadius);
}

function adaptQuality(timestamp) {
  const q = quality;
  if (!q.windowStart) q.windowStart = timestamp;
  if (q.lastFrame && timestamp - q.lastFrame > 0 && timestamp - q.lastFrame < 180) {
    const dt = timestamp - q.lastFrame;
    q.windowFrames += 1;
    q.windowSum += dt;
  }
  q.lastFrame = timestamp;
  const elapsed = timestamp - q.windowStart;
  if (elapsed < 900) return;
  const avg = q.windowFrames > 0 ? q.windowSum / q.windowFrames : 16.7;
  diag.frameMs = avg;
  q.windowStart = timestamp;
  q.windowFrames = 0;
  q.windowSum = 0;
  if (avg > 21 && q.scale > 0.66 && timestamp - q.lastDown > 2500) {
    q.scale = Math.max(0.65, q.scale - 0.1);
    q.lastDown = timestamp;
    q.lastUp = timestamp;
    resizeCanvas(true);
  } else if (avg <= 14 && q.scale < 0.99 && timestamp - q.lastUp > 6000 && timestamp - q.lastDown > 2500) {
    q.scale = Math.min(1, q.scale + 0.05);
    q.lastUp = timestamp;
    resizeCanvas(true);
  }
}

function renderLoop(timestamp) {
  requestAnimationFrame(renderLoop);
  const renderStart = performance.now();
  if (gameState === GAME_STATE.PLAYING) {
    checkMiss();
    if (gameState !== GAME_STATE.PLAYING) {
      diagnostics.frame(timestamp, performance.now() - renderStart);
      return;
    }
    adaptQuality(timestamp);
  }
  if (gameState === GAME_STATE.PLAYING || gameState === GAME_STATE.PAUSED || gameState === GAME_STATE.FAILED || gameState === GAME_STATE.COMPLETED) {
    if (gameState !== GAME_STATE.READY) {
      drawHitGlow(timestamp);
      drawArena(timestamp);
    }
  }
  diagnostics.frame(timestamp, performance.now() - renderStart);
}

function updateHUD(force = false) {
  const pct = clamp(core.completion_percentage(), 0, 100);
  const display = Math.floor(pct);
  const signature = `${display}|${pct.toFixed(2)}`;
  if (!force && signature === lastHudSignature) return;
  lastHudSignature = signature;
  if (dom.completionValue) dom.completionValue.textContent = String(display);
  if (dom.progressFill) dom.progressFill.style.transform = `scaleX(${clamp(pct / 100, 0, 1)})`;
}

function updateTierReadout(tierId) {
  const tier = tierConfig[tierId];
  if (!tier || tierId === lastTierShown) return;
  lastTierShown = tierId;
  if (dom.tierDot) {
    dom.tierDot.style.background = tier.color;
    dom.tierDot.style.setProperty("--tier-color", tier.color);
  }
  if (dom.gameTierLabel) dom.gameTierLabel.textContent = `${tier.frequency} HZ · ${tier.name.toUpperCase()}`;
}

function showFeedback(result, offset, feedbackLabel = "") {
  if (!dom.feedback) return;
  const label = feedbackLabel || (result === RESULT.TOO_EARLY ? "EARLY" : result === RESULT.TOO_LATE ? "LATE" : offset < 0 ? "EARLY" : offset > 0 ? "LATE" : "ON TIME");
  if (dom.feedbackLabel) dom.feedbackLabel.textContent = label;
  if (dom.feedbackOffset) dom.feedbackOffset.textContent = offsetText(offset);
  const version = ++feedbackVersion;
  const el = dom.feedback;
  el.style.opacity = "1";
  el.style.transform = "translateY(0)";
  if (typeof el.animate === "function") {
    try {
      el.animate([
        { opacity: 0, transform: "translateY(6px)" },
        { opacity: 1, transform: "translateY(0)", offset: 0.14 },
        { opacity: 1, transform: "translateY(0)", offset: 0.72 },
        { opacity: 0, transform: "translateY(-4px)" },
      ], { duration: 900, easing: "ease-out" });
    } catch (error) {}
  }
  window.setTimeout(() => { if (feedbackVersion === version && dom.feedback) dom.feedback.style.opacity = "0"; }, 920);
}

function clearRunTimers() {
  if (missTimer) { window.clearTimeout(missTimer); missTimer = 0; }
  if (resultTimer) { window.clearTimeout(resultTimer); resultTimer = 0; }
  if (countdownTimer) { window.clearTimeout(countdownTimer); countdownTimer = 0; }
}
function clearSplashTimer() {
  if (splashTimer) { window.clearTimeout(splashTimer); splashTimer = 0; }
}
function clearAutoRetry() {
  if (autoRetryTicker) { window.clearInterval(autoRetryTicker); autoRetryTicker = 0; }
  autoRetryRemaining = 0;
  if (dom.autoRetryNote) {
    dom.autoRetryNote.classList.remove("show");
    dom.autoRetryNote.textContent = "";
  }
}
function closeModals() {
  if (dom.gameMenu) dom.gameMenu.classList.remove("open");
}

function scheduleMissTimer() {
  if (missTimer) { window.clearTimeout(missTimer); missTimer = 0; }
  if (gameState !== GAME_STATE.PLAYING || core.status() !== STATUS.PLAYING) return;
  const index = core.current_index();
  const total = core.total_notes();
  if (index >= total) return;
  const tier = tierConfig[core.note_tier(index)] || tierConfig[0];
  const deadline = core.note_time_ms(index) + tier.half_window_ms;
  const delay = Math.max(0, deadline - gameElapsedMs()) + 3;
  missTimer = window.setTimeout(() => {
    missTimer = 0;
    if (gameState !== GAME_STATE.PLAYING) return;
    checkMiss();
    if (gameState === GAME_STATE.PLAYING) scheduleMissTimer();
  }, delay);
}
function checkMiss() {
  if (gameState !== GAME_STATE.PLAYING) return;
  const status = core.tick(gameElapsedMs());
  if (status === STATUS.FAILED) handleFailure();
  else if (status === STATUS.COMPLETED) handleCompletion();
  else updateHUD();
}

function setHudForLevel(index) {
  const lv = levels[index];
  if (dom.gameStage) dom.gameStage.textContent = `STAGE ${String(lv.id).padStart(2, "0")}`;
  if (dom.gameLevelName) dom.gameLevelName.textContent = lv.name;
  if (dom.menuStageName) dom.menuStageName.textContent = `STAGE ${String(lv.id).padStart(2, "0")} · ${lv.name}`;
}

function startSplash(index) {
  if (index < 0 || index >= levels.length || !isLevelUnlocked(index)) return;
  if (gameState === GAME_STATE.PLAYING) return;
  clearRunTimers();
  clearAutoRetry();
  clearSplashTimer();
  stopAudio();
  unlockAudio();
  closeModals();
  currentLevelIndex = index;
  setGameState(GAME_STATE.READY);
  core = new CoreClass();
  core.reset();
  updateTierReadout(chartTierIds(levels[index])[0]);
  const lv = levels[index];
  if (dom.splashStage) dom.splashStage.textContent = `STAGE ${String(lv.id).padStart(2, "0")}`;
  if (dom.splashName) dom.splashName.textContent = lv.name;
  if (dom.splashSong) dom.splashSong.textContent = getSong(lv).name;
  if (dom.splashBpm) dom.splashBpm.textContent = `${lv.bpm} BPM`;
  ringChips(dom.splashRings, chartTierIds(lv), true);
  const loader = dom.splash ? dom.splash.querySelector(".splash-loader span") : null;
  if (loader) {
    const fresh = loader.cloneNode(false);
    fresh.style.setProperty("--splash-ms", `${SPLASH_MS}ms`);
    loader.replaceWith(fresh);
  }
  showScreen("splashScreen");
  if (soundOn) loadSongBuffer(lv);
  splashTimer = window.setTimeout(() => {
    splashTimer = 0;
    if (gameState === GAME_STATE.READY) beginFromSplash();
  }, SPLASH_MS);
}
function beginFromSplash() {
  if (gameState !== GAME_STATE.READY) return;
  clearSplashTimer();
  unlockAudio();
  startLevelNow(currentLevelIndex);
}

function startLevelNow(index) {
  const lv = levels[index];
  if (!lv) return;
  clearRunTimers();
  clearAutoRetry();
  clearSplashTimer();
  stopAudio();
  closeModals();
  currentLevelIndex = index;
  if (gameState === GAME_STATE.PLAYING) return;
  if (gameState !== GAME_STATE.READY) {
    if (!setGameState(GAME_STATE.READY)) return;
  }
  clearHitGlow();
  core = new CoreClass();
  core.reset();
  core.begin_attempt(lv.id);
  currentChart = makeChart(lv);
  for (const note of currentChart) core.add_note(note.time, note.tier);
  if (core.total_notes() !== currentChart.length) {
    console.error("PULSES: chart note count mismatch");
    return;
  }
  if (!setGameState(GAME_STATE.PLAYING)) return;
  levelStartClockMs = performance.now();
  pausedGameMs = 0;
  core.start_attempt(0);
  setHudForLevel(index);
  showScreen("gameScreen");
  lastHudSignature = "";
  lastTierShown = -1;
  updateHUD(true);
  updateTierReadout(currentChart[0] ? currentChart[0].tier : HZ5);
  quality.windowStart = 0;
  quality.windowFrames = 0;
  quality.windowSum = 0;
  quality.lastFrame = 0;
  feedbackVersion += 1;
  if (dom.feedback) dom.feedback.style.opacity = "0";
  resizeCanvas(true);
  drawArena(performance.now());
  scheduleMissTimer();
  unlockAudio();
  if (soundOn) startMusic();
}

function eventTimestampMs(event, now) {
  const ts = event && typeof event.timeStamp === "number" ? event.timeStamp : NaN;
  if (!Number.isFinite(ts) || ts <= 0) return now;
  if (ts > 1e11) {
    const origin = Number.isFinite(performance.timeOrigin) ? performance.timeOrigin : Date.now() - now;
    const relative = ts - origin;
    return relative > -2000 && relative < now + 2000 ? relative : now;
  }
  if (ts > now + 1000) return now;
  if (ts < now - 4000) return now;
  return ts;
}

function inputHit(timestampMs, source = "pointer") {
  if (gameState !== GAME_STATE.PLAYING) return RESULT.IGNORED;
  if (core.status() !== STATUS.PLAYING) return RESULT.IGNORED;
  const received = performance.now();
  const now = Number.isFinite(timestampMs) ? timestampMs : received;
  const gameMs = now - levelStartClockMs;
  if (gameMs < -25) return RESULT.IGNORED;
  diag.inputMs = Math.max(0, received - now);
  const pendingIndex = core.current_index();
  const pendingTier = pendingIndex >= 0 && pendingIndex < core.total_notes() ? core.note_tier(pendingIndex) : HZ5;
  const result = core.hit(Math.max(0, gameMs));
  if (result === RESULT.IGNORED) return result;
  updateHUD();
  if (result === RESULT.HIT) {
    triggerHitGlow(pendingTier, received);
    showFeedback(RESULT.HIT, core.last_offset_ms(), core.last_feedback());
    playEffect("hit");
    const next = core.current_index();
    if (next < core.total_notes()) {
      updateTierReadout(core.note_tier(next));
      scheduleMissTimer();
    }
    return result;
  }
  showFeedback(result, core.failed_offset_ms(), result === RESULT.TOO_EARLY ? "EARLY" : "LATE");
  handleFailure();
  return result;
}

function handleFailure() {
  if (gameState !== GAME_STATE.PLAYING) return;
  clearRunTimers();
  clearAutoRetry();
  const hits = core.hits();
  const total = core.total_notes();
  const reason = core.failure_reason();
  const offsetAvailable = core.failed_offset_available();
  const offset = core.failed_offset_ms();
  stopAudio();
  clearHitGlow();
  if (!setGameState(GAME_STATE.FAILED)) return;
  updateHUD(true);
  drawArena(performance.now());
  const messages = {
    MISSED: "A ring passed the target without a tap. Every note must land inside its timing window.",
    "TOO EARLY": "That tap landed before the timing window opened. Precision is the whole game.",
    "TOO LATE": "That tap landed after the timing window closed. Precision is the whole game.",
  };
  if (dom.resultKicker) dom.resultKicker.textContent = "ATTEMPT FAILED";
  if (dom.resultTitle) dom.resultTitle.textContent = reason;
  if (dom.resultMessage) dom.resultMessage.textContent = messages[reason] || "The attempt ended. Try again.";
  if (dom.resultCompletion) dom.resultCompletion.textContent = formatPercent(core.completion_percentage());
  if (dom.resultNotes) dom.resultNotes.textContent = `${hits} / ${total}`;
  if (dom.resultTiming) dom.resultTiming.textContent = offsetAvailable ? signedMs(offset) : "—";
  if (dom.nextButton) dom.nextButton.hidden = true;
  if (dom.retryButton) dom.retryButton.textContent = "RESTART";
  if (dom.resultMenuButton) dom.resultMenuButton.textContent = "LEVELS";
  if (dom.autoRetryNote) dom.autoRetryNote.classList.remove("show");
  showScreen("resultScreen");
  if (settings.autoRetry) startAutoRetry();
}

function handleCompletion() {
  if (gameState !== GAME_STATE.PLAYING) return;
  if (core.completion_percentage() < 100 || core.hits() !== core.total_notes()) return;
  clearRunTimers();
  clearAutoRetry();
  stopAudio();
  clearHitGlow();
  if (!setGameState(GAME_STATE.COMPLETED)) return;
  completeLevel(currentLevelIndex);
  renderMenuProgress();
  updateHUD(true);
  drawArena(performance.now());
  const total = core.total_notes();
  if (dom.resultKicker) dom.resultKicker.textContent = "STAGE CLEARED";
  if (dom.resultTitle) dom.resultTitle.textContent = "CLEARED";
  if (dom.resultMessage) dom.resultMessage.textContent = "Every ring landed inside its timing window.";
  if (dom.resultCompletion) dom.resultCompletion.textContent = "100%";
  if (dom.resultNotes) dom.resultNotes.textContent = `${total} / ${total}`;
  if (dom.resultTiming) dom.resultTiming.textContent = offsetText(core.last_offset_ms());
  if (dom.retryButton) dom.retryButton.textContent = "REPLAY";
  if (dom.resultMenuButton) dom.resultMenuButton.textContent = "LEVELS";
  const nextIndex = currentLevelIndex + 1;
  if (dom.nextButton) dom.nextButton.hidden = !(nextIndex < levels.length && isLevelUnlocked(nextIndex));
  if (dom.autoRetryNote) dom.autoRetryNote.classList.remove("show");
  showScreen("resultScreen");
}

function startAutoRetry() {
  if (!settings.autoRetry || gameState !== GAME_STATE.FAILED) return;
  clearAutoRetry();
  const endAt = performance.now() + settings.retryCooldown * 1000;
  const note = dom.autoRetryNote;
  if (note) note.classList.add("show");
  const render = () => {
    const remaining = Math.max(0, (endAt - performance.now()) / 1000);
    if (note) note.textContent = `AUTO-RETRY IN ${remaining.toFixed(1)}s`;
  };
  render();
  autoRetryTicker = window.setInterval(() => {
    if (gameState !== GAME_STATE.FAILED) { clearAutoRetry(); return; }
    if (performance.now() >= endAt) {
      clearAutoRetry();
      startLevelNow(currentLevelIndex);
      return;
    }
    render();
  }, 100);
}

function pauseGame() {
  if (gameState !== GAME_STATE.PLAYING) return;
  if (core.status() !== STATUS.PLAYING) return;
  const now = performance.now();
  pausedGameMs = Math.max(0, now - levelStartClockMs);
  clearRunTimers();
  clearAutoRetry();
  core.pause(pausedGameMs);
  if (!setGameState(GAME_STATE.PAUSED)) return;
  stopAudio(false);
  clearHitGlow();
  if (dom.feedback) dom.feedback.style.opacity = "0";
  if (dom.menuStageName) dom.menuStageName.textContent = `STAGE ${String(currentLevel().id).padStart(2, "0")} · ${currentLevel().name}`;
  if (dom.gameMenu) dom.gameMenu.classList.add("open");
}

function resumeGame() {
  if (gameState !== GAME_STATE.PAUSED) return;
  clearAutoRetry();
  if (core.status() !== STATUS.PAUSED) return;
  core.resume(pausedGameMs);
  if (!setGameState(GAME_STATE.PLAYING)) return;
  levelStartClockMs = performance.now() - pausedGameMs;
  if (dom.gameMenu) dom.gameMenu.classList.remove("open");
  quality.windowStart = 0;
  quality.windowFrames = 0;
  quality.windowSum = 0;
  quality.lastFrame = 0;
  unlockAudio();
  if (soundOn) startMusic();
  scheduleMissTimer();
}

function restartLevel() {
  clearAutoRetry();
  if (gameState === GAME_STATE.PLAYING) return;
  startLevelNow(currentLevelIndex);
}

function quitToLevels() {
  if (gameState === GAME_STATE.PLAYING) return;
  clearRunTimers();
  clearSplashTimer();
  clearAutoRetry();
  stopAudio();
  closeModals();
  if (gameState !== GAME_STATE.LEVEL_SELECT) {
    if (!setGameState(GAME_STATE.LEVEL_SELECT)) return;
  }
  core = new CoreClass();
  renderLevels();
  renderMenuProgress();
  showScreen("levelsScreen");
}

function openLevels() {
  if (gameState !== GAME_STATE.MENU) return;
  clearAutoRetry();
  stopAudio();
  if (!setGameState(GAME_STATE.LEVEL_SELECT)) return;
  renderLevels();
  renderMenuProgress();
  showScreen("levelsScreen");
}

function openMenu() {
  clearAutoRetry();
  stopAudio();
  closeModals();
  if (gameState !== GAME_STATE.MENU) {
    if (!setGameState(GAME_STATE.MENU)) return;
  }
  renderMenuProgress();
  showScreen("mainScreen");
}

function openSettings() {
  clearAutoRetry();
  stopAudio();
  syncSettingsUi();
  showScreen("settingsScreen");
}

function goBackFromSettings() {
  syncSettingsUi();
  showScreen("mainScreen");
}

function cancelSplash() {
  if (gameState !== GAME_STATE.READY) return;
  clearSplashTimer();
  if (!setGameState(GAME_STATE.LEVEL_SELECT)) return;
  stopAudio();
  renderLevels();
  renderMenuProgress();
  showScreen("levelsScreen");
}

let orientationLockAttempted = false;
function isPortraitViewport() {
  return window.innerHeight > window.innerWidth;
}
async function forceLandscape() {
  if (orientationLockAttempted) return;
  orientationLockAttempted = true;
  try {
    if (!document.fullscreenElement && document.documentElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    }
  } catch (error) {}
  try {
    if (screen.orientation && typeof screen.orientation.lock === "function") {
      await screen.orientation.lock("landscape");
    }
  } catch (error) {}
}

let diagnostics = { frame() {}, input() {}, destroy() {} };
function initDiagnostics() {
  const params = typeof location !== "undefined" && location.search ? new URLSearchParams(location.search) : null;
  const enabled = (params && params.has("diag")) || globalThis.__PULSES_DIAG__ === true;
  diagnostics = createDiagnostics(enabled, () => ({
    frameMs: diag.frameMs,
    renderScale: quality.scale,
    wasmReady,
    usingFallback,
    statusName: core ? core.status_name() : "READY",
    audioState: audioCtx ? audioCtx.state : "none",
    audioVoices: activeVoices.size,
    activeNotes: core ? Math.max(0, core.total_notes() - core.hits()) : 0,
    lastOffset: core ? core.last_offset_ms() : 0,
    inputMs: diag.inputMs,
  }));
}
function handleDocumentPointerDownCapture() {
  forceLandscape();
}
function handleDocumentKeyDownCapture() {
  forceLandscape();
}

function handleGamePointerDown(event) {
  if (gameState !== GAME_STATE.PLAYING) return;
  if (event.isPrimary === false) return;
  if (event.pointerType === "mouse" && typeof event.button === "number" && event.button !== 0) return;
  const target = event.target;
  if (target && typeof target.closest === "function" && target.closest("button")) return;
  if (typeof event.preventDefault === "function") event.preventDefault();
  const now = performance.now();
  const ts = eventTimestampMs(event, now);
  diag.inputMs = Math.max(0, performance.now() - now);
  diagnostics.input(diag.inputMs);
  inputHit(ts, "pointer");
}

function handleSplashPointerDown(event) {
  if (gameState !== GAME_STATE.READY) return;
  if (typeof event.preventDefault === "function") event.preventDefault();
  unlockAudio();
  playEffect("ui");
  beginFromSplash();
}


function handleKeyDown(event) {
  if (event.repeat) return;
  const key = event.key;
  const gameMenuOpen = !!(dom.gameMenu && dom.gameMenu.classList.contains("open"));
  if (gameMenuOpen) {
    if (key === "Escape") { event.preventDefault(); unlockAudio(); resumeGame(); }
    return;
  }
  if (gameState === GAME_STATE.READY) {
    if (key === " " || key === "Enter") {
      if (typeof event.preventDefault === "function") event.preventDefault();
      unlockAudio();
      playEffect("ui");
      beginFromSplash();
    } else if (key === "Escape") {
      if (typeof event.preventDefault === "function") event.preventDefault();
      cancelSplash();
    }
    return;
  }
  if (gameState === GAME_STATE.PLAYING) {
    if (key === " " || key === "Enter") {
      if (typeof event.preventDefault === "function") event.preventDefault();
      const now = performance.now();
      const ts = eventTimestampMs(event, now);
      diag.inputMs = Math.max(0, performance.now() - now);
      diagnostics.input(diag.inputMs);
      inputHit(ts, "key");
    } else if (key === "Escape") {
      if (typeof event.preventDefault === "function") event.preventDefault();
      pauseGame();
    }
  }
}

function handleViewportChange() {
  const update = () => {
    if ((gameState === GAME_STATE.PLAYING || gameState === GAME_STATE.PAUSED) && isPortraitViewport()) {
      if (gameState === GAME_STATE.PLAYING) pauseGame();
    }
    if (gameState === GAME_STATE.PLAYING || gameState === GAME_STATE.PAUSED || gameState === GAME_STATE.FAILED || gameState === GAME_STATE.COMPLETED) {
      resizeCanvas();
    }
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(update);
  else update();
}

function bindUi() {
  dom.playButton && dom.playButton.addEventListener("click", () => {
    unlockAudio();
    playEffect("ui");
    startSplash(nextStageIndex());
  });
  dom.levelsButton && dom.levelsButton.addEventListener("click", () => { unlockAudio(); playEffect("ui"); openLevels(); });
  dom.settingsButton && dom.settingsButton.addEventListener("click", () => { playEffect("ui"); openSettings(); });
  dom.levelsBack && dom.levelsBack.addEventListener("click", () => { playEffect("ui"); openMenu(); });
  dom.settingsBack && dom.settingsBack.addEventListener("click", () => { playEffect("ui"); goBackFromSettings(); });
  dom.levelsProgress && (dom.levelsProgress.textContent = `${clearedCount()} / ${levels.length} CLEARED`);

  dom.autoRetryToggle && dom.autoRetryToggle.addEventListener("change", () => {
    settings.autoRetry = dom.autoRetryToggle.checked === true;
    saveSettings();
    syncSettingsUi();
  });
  dom.retryCooldown && dom.retryCooldown.addEventListener("input", () => {
    settings.retryCooldown = clampCooldown(dom.retryCooldown.value);
    saveSettings();
    syncSettingsUi();
  });
  dom.soundToggle && dom.soundToggle.addEventListener("change", () => {
    soundOn = dom.soundToggle.checked === true;
    settings.sound = soundOn;
    saveSettings();
    setMasterGain();
    if (!soundOn) {
      stopMusicSource();
      stopMusicTimer();
      stopAllVoices();
      audioSong = null;
    } else if (gameState === GAME_STATE.PLAYING) {
      unlockAudio();
      startMusic();
    }
    syncSettingsUi();
  });
  dom.menuButton && dom.menuButton.addEventListener("click", () => { pauseGame(); });
  dom.resumeButton && dom.resumeButton.addEventListener("click", () => { unlockAudio(); playEffect("ui"); resumeGame(); });
  dom.restartButton && dom.restartButton.addEventListener("click", () => { playEffect("ui"); restartLevel(); });
  dom.quitButton && dom.quitButton.addEventListener("click", () => { playEffect("ui"); quitToLevels(); });
  dom.retryButton && dom.retryButton.addEventListener("click", () => {
    playEffect("ui");
    clearAutoRetry();
    if (gameState === GAME_STATE.FAILED || gameState === GAME_STATE.COMPLETED) startLevelNow(currentLevelIndex);
  });
  dom.nextButton && dom.nextButton.addEventListener("click", () => {
    playEffect("ui");
    const next = currentLevelIndex + 1;
    if (gameState === GAME_STATE.COMPLETED && next < levels.length && isLevelUnlocked(next)) startSplash(next);
  });
  dom.resultMenuButton && dom.resultMenuButton.addEventListener("click", () => { playEffect("ui"); quitToLevels(); });

  dom.splash && dom.splash.addEventListener("pointerdown", handleSplashPointerDown);
  dom.game && dom.game.addEventListener("pointerdown", handleGamePointerDown);

  document.addEventListener("pointerdown", handleDocumentPointerDownCapture, { capture: true, passive: true });
  document.addEventListener("keydown", handleDocumentKeyDownCapture, { capture: true });
  document.addEventListener("keydown", handleKeyDown);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && gameState === GAME_STATE.PLAYING) pauseGame();
  });
  window.addEventListener("pagehide", () => {
    if (gameState === GAME_STATE.PLAYING) pauseGame();
  });
  window.addEventListener("resize", handleViewportChange);
  window.addEventListener("orientationchange", handleViewportChange);
}

function init() {
  showScreen("bootScreen");
  initDiagnostics();
  bindUi();
  syncSettingsUi();
  renderMenuProgress();
  renderLevels();
  if (bootTimer) window.clearTimeout(bootTimer);
  bootTimer = window.setTimeout(() => {
    bootTimer = 0;
    if (gameState === GAME_STATE.MENU) openMenu();
  }, 900);
  requestAnimationFrame(renderLoop);
}

if (typeof document !== "undefined") init();

export {
  core,
  levels,
  tierConfig,
  settings,
  quality,
  GAME_STATE,
  STATUS,
  RESULT,
  NOTE_STATE,
  loadCore,
  makeChart,
  buildTiers,
  chartDurationMs,
  getSong,
  chartTierIds,
  hitGlowActive,
  renderMenuProgress,
  renderLevels,
  startSplash,
  beginFromSplash,
  startLevelNow,
  inputHit,
  checkMiss,
  eventTimestampMs,
  pauseGame,
  resumeGame,
  restartLevel,
  quitToLevels,
  openLevels,
  openMenu,
  openSettings,
  handleFailure,
  handleCompletion,
  startAutoRetry,
  forceLandscape,
  showFeedback,
  updateHUD,
  resizeCanvas,
  adaptQuality,
  formatPercent,
  signedMs,
};
