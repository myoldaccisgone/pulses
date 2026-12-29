
export function createHarness(options = {}) {
  let now = 1000;
  let nextTimer = 1;
  const timers = new Map();
  const rafQueue = [];
  const storage = new Map();
  const listeners = new Map();
  const elements = new Map();
  const winListeners = new Map();

  function makeClassList(el) {
    const set = new Set();
    return {
      add: (...c) => c.forEach(x => set.add(x)),
      remove: (...c) => c.forEach(x => set.delete(x)),
      contains: c => set.has(c),
      toggle: (c, force) => { const on = force === undefined ? !set.has(c) : !!force; if (on) set.add(c); else set.delete(c); return on; },
      _set: set,
    };
  }
  const ctxMethods = ['setTransform','clearRect','beginPath','arc','save','restore','stroke','fill','moveTo','lineTo','closePath','fillRect','strokeRect','ellipse','rect','translate','rotate','scale'];
  function makeElement(id = '', tag = 'div') {
    const el = {
      id, tagName: tag.toUpperCase(), innerHTML: '', hidden: false, disabled: false,
      checked: false, value: '', dataset: {}, children: [], style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      _listeners: new Map(),
      addEventListener(type, fn) { if (!this._listeners.has(type)) this._listeners.set(type, []); this._listeners.get(type).push(fn); },
      removeEventListener(type, fn) { const a = this._listeners.get(type) || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
      dispatch(type, event = {}) { event.type = type; event.target = event.target || this; event.preventDefault = event.preventDefault || (() => { event.defaultPrevented = true; }); for (const fn of [...(this._listeners.get(type) || [])]) fn(event); },
      click() { this.dispatch('click', { detail: 0 }); },
      setAttribute() {}, removeAttribute() {}, appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
      replaceWith(fresh) { const p = this.parentNode; if (p) { const i = p.children.indexOf(this); if (i >= 0) p.children[i] = fresh; } fresh.parentNode = p; },
      cloneNode() { return makeElement(this.id, this.tagName.toLowerCase()); },
      getBoundingClientRect() { return { width: 800, height: 400, left: 0, top: 0, right: 800, bottom: 400 }; },
      querySelector(sel) { return this._query ? this._query(sel) : null; },
      closest() { return null; },
      set className(v) { this._className = v; }, get className() { return this._className || ''; },
      animate() { return { cancel() {}, finished: Promise.resolve() }; },
      focus() {}, blur() {},
    };
    let text = '';
    Object.defineProperty(el, 'textContent', { get: () => text, set: (v) => { text = v == null ? '' : String(v); if (el.children) el.children.length = 0; } });
    el.classList = makeClassList(el);
    return el;
  }
  function makeFakeCanvas(id) {
    const el = makeElement(id, 'canvas');
    const ops = [];
    const ctx = { canvas: el, ops, strokeStyle: '', fillStyle: '', lineWidth: 1, globalAlpha: 1 };
    for (const m of ctxMethods) {
      ctx[m] = function (...args) {
        if (m === 'stroke') ops.push({ op: 'stroke', style: this.strokeStyle, lineWidth: this.lineWidth, radius: this._lastArcRadius, alpha: this.globalAlpha });
        if (m === 'fill') ops.push({ op: 'fill', style: this.fillStyle, alpha: this.globalAlpha });
        if (m === 'arc') this._lastArcRadius = args[2];
      };
    }
    el.getContext = () => ctx;
    el._ops = ops;
    el._ctx = ctx;
    return el;
  }
  const canvas = makeFakeCanvas('arena');
  const glowCanvas = makeFakeCanvas('glowLayer');

  const ids = ['bootScreen','mainScreen','levelsScreen','settingsScreen','splashScreen','gameScreen','resultScreen','playButton','levelsButton','settingsButton','campaignProgress','nextStageLabel','menuProgressFill','levelsBack','levelsProgress','levelGrid','settingsBack','autoRetryToggle','retryCooldown','retryCooldownValue','soundToggle','splashStage','splashName','splashRings','splashSong','splashBpm','splashHint','glowLayer','arena','gameStage','gameLevelName','completionValue','progressFill','tierDot','gameTierLabel','menuButton','feedback','feedbackLabel','feedbackOffset','resultKicker','resultTitle','resultMessage','resultCompletion','resultNotes','resultTiming','autoRetryNote','retryButton','nextButton','resultMenuButton','gameMenu','menuStageName','resumeButton','restartButton','quitButton'];
  for (const id of ids) elements.set(id, makeElement(id, id === 'arena' || id === 'glowLayer' ? 'canvas' : 'div'));
  elements.set('arena', canvas);
  elements.set('glowLayer', glowCanvas);
  const loaderSpan = makeElement('', 'span');
  loaderSpan.parentNode = elements.get('splashScreen');
  elements.get('splashScreen')._query = (sel) => sel === '.splash-loader span' ? loaderSpan : null;
  const orientationGate = makeElement('', 'div');

  const document = {
    hidden: false,
    fullscreenElement: null,
    documentElement: { requestFullscreen: () => Promise.resolve() },
    body: makeElement('body', 'body'),
    getElementById: id => elements.get(id) || null,
    querySelector: sel => sel === '.orientation-gate' ? orientationGate : null,
    querySelectorAll: () => [],
    createElement: tag => makeElement('', tag),
    createTextNode: text => ({ textContent: String(text) }),
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    removeEventListener() {},
  };

  function addWinListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, []); winListeners.get(type).push(fn); }
  const audioStats = { contexts: [], oscillators: [], gains: [], sources: [], decodes: [], suspends: 0, resumes: 0 };
  class FakeParam {
    constructor() { this.value = 0; }
    setValueAtTime(v) { this.value = v; return this; }
    exponentialRampToValueAtTime(v) { this.value = v; return this; }
    linearRampToValueAtTime(v) { this.value = v; return this; }
    setTargetAtTime(v) { this.value = v; return this; }
  }
  class FakeOscillator {
    constructor(ctx) { this.ctx = ctx; this.type = 'sine'; this.frequency = new FakeParam(); this.started = false; this.stopCalls = 0; this.onended = null; audioStats.oscillators.push(this); }
    connect() { return this; }
    start() { this.started = true; }
    stop() { this.stopCalls += 1; }
  }
  class FakeGain {
    constructor() { this.gain = new FakeParam(); this.disconnected = false; audioStats.gains.push(this); }
    connect() { return this; }
    disconnect() { this.disconnected = true; }
  }
  class FakeBufferSource {
    constructor(ctx) { this.ctx = ctx; this.buffer = null; this.started = false; this.startArgs = null; this.stopCalls = 0; this.disconnected = false; this.onended = null; audioStats.sources.push(this); }
    connect() { return this; }
    start(when = 0, offset = 0) { this.started = true; this.startArgs = [when, offset]; }
    stop() { this.stopCalls += 1; }
    disconnect() { this.disconnected = true; }
  }
  class FakeAudioContext {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; this.resumeCalls = 0; this.suspendCalls = 0; audioStats.contexts.push(this); if (options.songAudio) this.decodeAudioData = (bytes) => { audioStats.decodes.push(bytes); return Promise.resolve({ duration: 22, bytes }); }; }
    createGain() { return new FakeGain(); }
    createOscillator() { return new FakeOscillator(this); }
    createBufferSource() { return new FakeBufferSource(this); }
    resume() { this.state = 'running'; this.resumeCalls += 1; audioStats.resumes += 1; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; this.suspendCalls += 1; audioStats.suspends += 1; return Promise.resolve(); }
  }
  const windowObj = {
    document,
    devicePixelRatio: 2,
    innerWidth: 800,
    innerHeight: 400,
    AudioContext: options.audio ? FakeAudioContext : undefined,
    webkitAudioContext: options.audio ? FakeAudioContext : undefined,
    setTimeout: (fn, delay = 0) => { const id = nextTimer++; timers.set(id, { fn, due: now + Math.max(0, Number(delay) || 0), interval: null }); return id; },
    clearTimeout: id => { timers.delete(id); },
    setInterval: (fn, delay = 1) => { const id = nextTimer++; const d = Math.max(1, Number(delay) || 1); timers.set(id, { fn, due: now + d, interval: d }); return id; },
    clearInterval: id => { timers.delete(id); },
    addEventListener: addWinListener,
    removeEventListener() {},
    location: { search: '' },
    screen: { orientation: { lock: () => Promise.resolve() } },
  };

  globalThis.window = windowObj;
  globalThis.document = document;
  globalThis.screen = windowObj.screen;
  globalThis.location = windowObj.location;
  globalThis.localStorage = {
    getItem: k => storage.has(k) ? storage.get(k) : null,
    setItem: (k, v) => { storage.set(k, String(v)); },
    removeItem: k => { storage.delete(k); },
    clear: () => storage.clear(),
  };
  Object.defineProperty(globalThis.performance, 'now', { value: () => now, configurable: true });
  Object.defineProperty(globalThis.performance, 'timeOrigin', { value: 0, configurable: true });
  globalThis.requestAnimationFrame = fn => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.cancelAnimationFrame = () => {};

  function advance(ms) {
    const end = now + ms;
    let guard = 0;
    while (guard++ < 10000) {
      let bestId = null, bestDue = Infinity;
      for (const [id, t] of timers) if (t.due <= end && t.due < bestDue) { bestDue = t.due; bestId = id; }
      if (bestId === null) break;
      const t = timers.get(bestId);
      now = Math.max(now, t.due);
      if (t.interval != null) t.due = now + t.interval; else timers.delete(bestId);
      try { t.fn(); } catch (e) { console.error('timer error', e); throw e; }
    }
    now = end;
  }
  function frame(ts = now, ms = 16.7) {
    now = ts;
    const queue = rafQueue.splice(0, rafQueue.length);
    for (const fn of queue) fn(ts);
  }
  function tick(ms = 16.7) { const ts = now + ms; advance(ms); frame(ts, ms); }
  function fireWindow(type, ev = {}) { for (const fn of (winListeners.get(type) || [])) fn(ev); }
  function fireDoc(type, ev = {}) { for (const fn of (listeners.get(type) || [])) fn(ev); }

  const appUrl = (options.appUrl || new URL('../../web/app.js', import.meta.url).href) + '?h=' + Math.random();
  async function load() {
    const app = await import(appUrl);
    return {
      app,
      now: () => now,
      adv: advance,
      advance,
      tick,
      frame,
      nowNow: () => now,
      ids: elements,
      storage,
      fireWindow,
      fireDoc,
      windowObj,
      document,
      timers,
      audio: audioStats,
    };
  }
  return { load, elements, storage, advance, tick, frame, fireWindow, fireDoc, windowObj, document, audio: audioStats, nowNow: () => now };
}
