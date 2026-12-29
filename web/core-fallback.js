const RAW_TIERS = [
  [0, "WHITE", 5, "#FFFFFF", 22],
  [1, "CYAN", 15, "#42D6C5", 15],
  [2, "VIOLET", 30, "#A78BFA", 11],
  [3, "GREEN", 45, "#65D68A", 9],
  [4, "YELLOW", 60, "#E8C66A", 7],
  [5, "ORANGE", 90, "#F59A38", 5],
  [6, "PINK", 120, "#EC78B5", 3],
  [7, "RED", 240, "#FF5263", 2],
];

export const TIER_CONFIG = Object.freeze(
  RAW_TIERS.map(([id, name, frequency, color, thickness]) => {
    const total = 1000 / frequency;
    return Object.freeze({
      id,
      name,
      frequency,
      total_window_ms: total,
      half_window_ms: total / 2,
      color,
      thickness,
    });
  }),
);

export function tier_config_json() {
  return JSON.stringify(TIER_CONFIG);
}

export const RingTier = Object.freeze({
  Hz5: 0,
  Hz15: 1,
  Hz30: 2,
  Hz45: 3,
  Hz60: 4,
  Hz90: 5,
  Hz120: 6,
  Hz240: 7,
});

export const STATUS_READY = 0;
export const STATUS_PLAYING = 1;
export const STATUS_PAUSED = 2;
export const STATUS_FAILED = 3;
export const STATUS_COMPLETED = 4;

export const BOUNDARY_EPSILON_MS = 1e-9;

const NOTE_UPCOMING = 0;
export const NOTE_ACTIVE = 1;
export const NOTE_HIT = 2;
export const NOTE_MISSED = 3;

export const RESULT_IGNORED = 0;
export const RESULT_HIT = 1;
export const RESULT_FAIL_TOO_EARLY = 2;
export const RESULT_FAIL_TOO_LATE = 3;
export const RESULT_FAIL_MISSED = 4;
export const SONG_OUTRO_MS = 1200;

const STATUS_NAMES = ["READY", "PLAYING", "PAUSED", "FAILED", "COMPLETED"];
const FAILURE_REASONS = ["NONE", "MISSED", "TOO EARLY", "TOO LATE"];
const FEEDBACK_NAMES = ["", "EARLY", "LATE", "ON TIME"];

export class GameCore {
  constructor() {
    this.reset();
  }

  reset() {
    this._notes = [];
    this._status = STATUS_READY;
    this._current = 0;
    this._hits = 0;
    this._lastOffset = 0;
    this._lastFeedback = 0;
    this._lastResult = RESULT_IGNORED;
    this._failureReason = 0;
    this._failedIndex = -1;
    this._failedOffsetAvailable = false;
    this._failedOffset = 0;
    this._lastNow = 0;
    this._levelId = 0;
  }

  begin_attempt(level_id = 0) {
    this.reset();
    this._levelId = Number(level_id) >>> 0;
  }

  add_note(time_ms, tier) {
    if (
      this._status !== STATUS_READY ||
      !Number.isFinite(time_ms) ||
      !Number.isInteger(tier) ||
      tier < 0 ||
      tier > 7
    ) {
      return -1;
    }
    const index = this._notes.length;
    this._notes.push({ time_ms, tier, state: NOTE_UPCOMING });
    return index;
  }

  start_attempt(now_ms = 0) {
    if (this._status === STATUS_READY && this._notes.length > 0) {
      this._status = STATUS_PLAYING;
      this._lastNow = Number.isFinite(now_ms) ? now_ms : 0;
    }
    return this._status;
  }

  _fail(index, reason, offsetAvailable, offsetMs, result) {
    this._status = STATUS_FAILED;
    this._failureReason = reason;
    this._failedIndex = index;
    this._failedOffsetAvailable = offsetAvailable;
    this._failedOffset = offsetAvailable ? offsetMs : 0;
    this._lastResult = result;
  }

  tick(now_ms) {
    if (this._status !== STATUS_PLAYING) return this._status;
    if (Number.isFinite(now_ms) && now_ms > this._lastNow) this._lastNow = now_ms;
    const now = this._lastNow;
    if (this._current < this._notes.length) {
      const note = this._notes[this._current];
      const half = TIER_CONFIG[note.tier].half_window_ms;
      if (note.state === NOTE_UPCOMING && now >= note.time_ms - half - BOUNDARY_EPSILON_MS) {
        note.state = NOTE_ACTIVE;
      }
      if (now > note.time_ms + half + BOUNDARY_EPSILON_MS) {
        note.state = NOTE_MISSED;
        this._fail(this._current, 1, false, 0, RESULT_FAIL_MISSED);
        return this._status;
      }
    }
    if (this._current >= this._notes.length && now >= this.song_duration_ms()) {
      this._status = STATUS_COMPLETED;
    }
    return this._status;
  }

  hit(timestamp_ms) {
    if (this._status !== STATUS_PLAYING || !Number.isFinite(timestamp_ms)) {
      return RESULT_IGNORED;
    }
    if (this._current >= this._notes.length) return RESULT_IGNORED;
    if (timestamp_ms > this._lastNow) this._lastNow = timestamp_ms;
    const index = this._current;
    const note = this._notes[index];
    const half = TIER_CONFIG[note.tier].half_window_ms;
    const offsetMs = timestamp_ms - note.time_ms;

    if (offsetMs < -half - BOUNDARY_EPSILON_MS) {
      this._fail(index, 2, true, offsetMs, RESULT_FAIL_TOO_EARLY);
      return RESULT_FAIL_TOO_EARLY;
    }
    if (offsetMs > half + BOUNDARY_EPSILON_MS) {
      note.state = NOTE_MISSED;
      this._fail(index, 3, true, offsetMs, RESULT_FAIL_TOO_LATE);
      return RESULT_FAIL_TOO_LATE;
    }

    note.state = NOTE_HIT;
    this._hits += 1;
    this._lastOffset = offsetMs;
    this._lastFeedback = offsetMs < 0 ? 1 : offsetMs > 0 ? 2 : 3;
    this._lastResult = RESULT_HIT;
    this._current += 1;
    return RESULT_HIT;
  }

  pause() {
    if (this._status === STATUS_PLAYING) this._status = STATUS_PAUSED;
    return this._status;
  }

  resume() {
    if (this._status === STATUS_PAUSED) this._status = STATUS_PLAYING;
    return this._status;
  }

  status() {
    return this._status;
  }

  status_name() {
    return STATUS_NAMES[this._status] || "UNKNOWN";
  }

  hits() {
    return this._hits;
  }

  total_notes() {
    return this._notes.length;
  }

  remaining_notes() {
    return Math.max(0, this._notes.length - this._hits);
  }

  current_index() {
    return Math.min(this._current, this._notes.length);
  }

  song_duration_ms() {
    if (this._notes.length === 0) return 0;
    let lastNoteEnd = 0;
    for (const note of this._notes) {
      const end = note.time_ms + TIER_CONFIG[note.tier].half_window_ms;
      if (end > lastNoteEnd) lastNoteEnd = end;
    }
    return lastNoteEnd + SONG_OUTRO_MS;
  }

  completion_percentage() {
    const duration = this.song_duration_ms();
    if (duration <= 0) return 0;
    let elapsed = this._lastNow;
    if (this._status === STATUS_READY) elapsed = 0;
    else if (this._status === STATUS_COMPLETED) elapsed = duration;
    return Math.min(100, Math.max(0, (elapsed / duration) * 100));
  }

  last_offset_ms() {
    return this._lastOffset;
  }

  last_feedback() {
    return FEEDBACK_NAMES[this._lastFeedback];
  }

  last_result() {
    return this._lastResult;
  }

  failure_reason() {
    return FAILURE_REASONS[this._failureReason];
  }

  failed_index() {
    return this._failedIndex;
  }

  failed_offset_available() {
    return this._failedOffsetAvailable;
  }

  failed_offset_ms() {
    return this._failedOffset;
  }

  note_state(index) {
    const note = this._notes[index];
    return note ? note.state : 4;
  }

  note_time_ms(index) {
    const note = this._notes[index];
    return note ? note.time_ms : Number.NaN;
  }

  note_tier(index) {
    const note = this._notes[index];
    return note ? note.tier : 255;
  }

  level_id() {
    return this._levelId;
  }
}

export default async function init() {}
