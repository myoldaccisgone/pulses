use std::fmt::Write as _;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RingTier {
    Hz5 = 0,
    Hz15 = 1,
    Hz30 = 2,
    Hz45 = 3,
    Hz60 = 4,
    Hz90 = 5,
    Hz120 = 6,
    Hz240 = 7,
}

impl RingTier {
    pub const ALL: [RingTier; 8] = [
        RingTier::Hz5,
        RingTier::Hz15,
        RingTier::Hz30,
        RingTier::Hz45,
        RingTier::Hz60,
        RingTier::Hz90,
        RingTier::Hz120,
        RingTier::Hz240,
    ];

    pub fn from_index(index: u32) -> Option<Self> {
        match index {
            0 => Some(RingTier::Hz5),
            1 => Some(RingTier::Hz15),
            2 => Some(RingTier::Hz30),
            3 => Some(RingTier::Hz45),
            4 => Some(RingTier::Hz60),
            5 => Some(RingTier::Hz90),
            6 => Some(RingTier::Hz120),
            7 => Some(RingTier::Hz240),
            _ => None,
        }
    }

    pub fn index(self) -> u32 {
        self as u32
    }

    pub fn name(self) -> &'static str {
        match self {
            RingTier::Hz5 => "WHITE",
            RingTier::Hz15 => "CYAN",
            RingTier::Hz30 => "VIOLET",
            RingTier::Hz45 => "GREEN",
            RingTier::Hz60 => "YELLOW",
            RingTier::Hz90 => "ORANGE",
            RingTier::Hz120 => "PINK",
            RingTier::Hz240 => "RED",
        }
    }

    pub fn frequency(self) -> f64 {
        match self {
            RingTier::Hz5 => 5.0,
            RingTier::Hz15 => 15.0,
            RingTier::Hz30 => 30.0,
            RingTier::Hz45 => 45.0,
            RingTier::Hz60 => 60.0,
            RingTier::Hz90 => 90.0,
            RingTier::Hz120 => 120.0,
            RingTier::Hz240 => 240.0,
        }
    }

    pub fn total_window_ms(self) -> f64 {
        1000.0 / self.frequency()
    }

    pub fn half_window_ms(self) -> f64 {
        self.total_window_ms() / 2.0
    }

    pub fn color(self) -> &'static str {
        match self {
            RingTier::Hz5 => "#FFFFFF",
            RingTier::Hz15 => "#42D6C5",
            RingTier::Hz30 => "#A78BFA",
            RingTier::Hz45 => "#65D68A",
            RingTier::Hz60 => "#E8C66A",
            RingTier::Hz90 => "#F59A38",
            RingTier::Hz120 => "#EC78B5",
            RingTier::Hz240 => "#FF5263",
        }
    }

    pub fn thickness_px(self) -> f64 {
        match self {
            RingTier::Hz5 => 22.0,
            RingTier::Hz15 => 15.0,
            RingTier::Hz30 => 11.0,
            RingTier::Hz45 => 9.0,
            RingTier::Hz60 => 7.0,
            RingTier::Hz90 => 5.0,
            RingTier::Hz120 => 3.0,
            RingTier::Hz240 => 2.0,
        }
    }
}

#[wasm_bindgen]
pub fn tier_config_json() -> String {
    let mut out = String::from("[");
    for (i, tier) in RingTier::ALL.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        let _ = write!(
            out,
            "{{\"id\":{},\"name\":\"{}\",\"frequency\":{},\"total_window_ms\":{},\"half_window_ms\":{},\"color\":\"{}\",\"thickness\":{}}}",
            tier.index(),
            tier.name(),
            tier.frequency(),
            tier.total_window_ms(),
            tier.half_window_ms(),
            tier.color(),
            tier.thickness_px()
        );
    }
    out.push(']');
    out
}

const STATUS_READY: u32 = 0;
const STATUS_PLAYING: u32 = 1;
const STATUS_PAUSED: u32 = 2;
const STATUS_FAILED: u32 = 3;
const STATUS_COMPLETED: u32 = 4;

const NOTE_UPCOMING: u32 = 0;
const NOTE_ACTIVE: u32 = 1;
const NOTE_HIT: u32 = 2;
const NOTE_MISSED: u32 = 3;

const RESULT_IGNORED: i32 = 0;
const RESULT_HIT: i32 = 1;
const RESULT_FAIL_TOO_EARLY: i32 = 2;
const RESULT_FAIL_TOO_LATE: i32 = 3;
const RESULT_FAIL_MISSED: i32 = 4;

const REASON_NONE: u32 = 0;
const REASON_MISSED: u32 = 1;
const BOUNDARY_EPSILON_MS: f64 = 1e-9;
const REASON_TOO_EARLY: u32 = 2;
const REASON_TOO_LATE: u32 = 3;

const FEEDBACK_NONE: u32 = 0;
const FEEDBACK_EARLY: u32 = 1;
const FEEDBACK_LATE: u32 = 2;
const FEEDBACK_ON_TIME: u32 = 3;

#[derive(Clone, Copy, Debug)]
struct Note {
    time_ms: f64,
    tier: u32,
    state: u32,
}

impl Note {
    fn half_window_ms(&self) -> f64 {
        RingTier::from_index(self.tier)
            .map(RingTier::half_window_ms)
            .unwrap_or(100.0)
    }
}

#[wasm_bindgen]
#[derive(Clone, Debug)]
pub struct GameCore {
    notes: Vec<Note>,
    status: u32,
    current: usize,
    hits: u32,
    calibration_ms: f64,
    last_offset_ms: f64,
    last_feedback: u32,
    last_result: i32,
    failure_reason: u32,
    failed_index: i32,
    failed_offset_available: bool,
    failed_offset_ms: f64,
    last_now_ms: f64,
    attempts_started: u32,
}

impl GameCore {
    fn fresh() -> Self {
        Self {
            notes: Vec::new(),
            status: STATUS_READY,
            current: 0,
            hits: 0,
            calibration_ms: 0.0,
            last_offset_ms: 0.0,
            last_feedback: FEEDBACK_NONE,
            last_result: RESULT_IGNORED,
            failure_reason: REASON_NONE,
            failed_index: -1,
            failed_offset_available: false,
            failed_offset_ms: 0.0,
            last_now_ms: 0.0,
            attempts_started: 0,
        }
    }

    fn set_failure(&mut self, index: usize, reason: u32, offset_available: bool, offset_ms: f64, result: i32) {
        self.status = STATUS_FAILED;
        self.failure_reason = reason;
        self.failed_index = index as i32;
        self.failed_offset_available = offset_available;
        self.failed_offset_ms = if offset_available { offset_ms } else { 0.0 };
        self.last_result = result;
    }
}

#[wasm_bindgen]
impl GameCore {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::fresh()
    }

    pub fn reset(&mut self) {
        *self = Self::fresh();
    }

    pub fn begin_attempt(&mut self, level_id: u32) {
        let calibration = self.calibration_ms;
        *self = Self::fresh();
        self.calibration_ms = calibration;
        self.attempts_started = level_id;
    }

    pub fn set_calibration_ms(&mut self, calibration_ms: f64) {
        if calibration_ms.is_finite() {
            self.calibration_ms = calibration_ms;
        }
    }

    pub fn calibration_ms(&self) -> f64 {
        self.calibration_ms
    }

    pub fn add_note(&mut self, time_ms: f64, tier: u32) -> i32 {
        if self.status != STATUS_READY || !time_ms.is_finite() || RingTier::from_index(tier).is_none() {
            return -1;
        }
        let index = self.notes.len() as i32;
        self.notes.push(Note {
            time_ms,
            tier,
            state: NOTE_UPCOMING,
        });
        index
    }

    pub fn start_attempt(&mut self, now_ms: f64) -> u32 {
        if self.status == STATUS_READY && !self.notes.is_empty() {
            self.status = STATUS_PLAYING;
            self.last_now_ms = if now_ms.is_finite() { now_ms } else { 0.0 };
        }
        self.status
    }

    pub fn tick(&mut self, now_ms: f64) -> u32 {
        if self.status != STATUS_PLAYING {
            return self.status;
        }
        if now_ms.is_finite() && now_ms > self.last_now_ms {
            self.last_now_ms = now_ms;
        }
        let now = self.last_now_ms - self.calibration_ms;
        if self.current >= self.notes.len() {
            self.status = STATUS_COMPLETED;
            return self.status;
        }
        let note = self.notes[self.current];
        let half = note.half_window_ms();
        if note.state == NOTE_UPCOMING && now >= note.time_ms - half - BOUNDARY_EPSILON_MS {
            self.notes[self.current].state = NOTE_ACTIVE;
        }
        if now > note.time_ms + half + BOUNDARY_EPSILON_MS {
            self.notes[self.current].state = NOTE_MISSED;
            self.set_failure(self.current, REASON_MISSED, false, 0.0, RESULT_FAIL_MISSED);
        }
        self.status
    }

    pub fn hit(&mut self, timestamp_ms: f64) -> i32 {
        if self.status != STATUS_PLAYING || !timestamp_ms.is_finite() {
            return RESULT_IGNORED;
        }
        if self.current >= self.notes.len() {
            self.status = STATUS_COMPLETED;
            return RESULT_IGNORED;
        }
        let index = self.current;
        let note = self.notes[index];
        let half = note.half_window_ms();
        let actual_hit_ms = timestamp_ms - self.calibration_ms;
        let offset_ms = actual_hit_ms - note.time_ms;

        if offset_ms < -half - BOUNDARY_EPSILON_MS {
            self.set_failure(index, REASON_TOO_EARLY, true, offset_ms, RESULT_FAIL_TOO_EARLY);
            return RESULT_FAIL_TOO_EARLY;
        }
        if offset_ms > half + BOUNDARY_EPSILON_MS {
            self.notes[index].state = NOTE_MISSED;
            self.set_failure(index, REASON_TOO_LATE, true, offset_ms, RESULT_FAIL_TOO_LATE);
            return RESULT_FAIL_TOO_LATE;
        }

        self.notes[index].state = NOTE_HIT;
        self.hits += 1;
        self.last_offset_ms = offset_ms;
        self.last_feedback = if offset_ms < 0.0 {
            FEEDBACK_EARLY
        } else if offset_ms > 0.0 {
            FEEDBACK_LATE
        } else {
            FEEDBACK_ON_TIME
        };
        self.last_result = RESULT_HIT;
        self.current += 1;
        if self.hits as usize == self.notes.len() {
            self.status = STATUS_COMPLETED;
        }
        RESULT_HIT
    }

    pub fn pause(&mut self, _now_ms: f64) -> u32 {
        if self.status == STATUS_PLAYING {
            self.status = STATUS_PAUSED;
        }
        self.status
    }

    pub fn resume(&mut self, _now_ms: f64) -> u32 {
        if self.status == STATUS_PAUSED {
            self.status = STATUS_PLAYING;
        }
        self.status
    }

    pub fn status(&self) -> u32 {
        self.status
    }

    pub fn status_name(&self) -> String {
        match self.status {
            STATUS_READY => "READY",
            STATUS_PLAYING => "PLAYING",
            STATUS_PAUSED => "PAUSED",
            STATUS_FAILED => "FAILED",
            STATUS_COMPLETED => "COMPLETED",
            _ => "UNKNOWN",
        }
        .to_string()
    }

    pub fn hits(&self) -> u32 {
        self.hits
    }

    pub fn total_notes(&self) -> u32 {
        self.notes.len() as u32
    }

    pub fn remaining_notes(&self) -> u32 {
        self.notes.len().saturating_sub(self.hits as usize) as u32
    }

    pub fn current_index(&self) -> u32 {
        self.current.min(self.notes.len()) as u32
    }

    pub fn completion_percentage(&self) -> f64 {
        if self.notes.is_empty() {
            0.0
        } else {
            self.hits as f64 / self.notes.len() as f64 * 100.0
        }
    }

    pub fn last_offset_ms(&self) -> f64 {
        self.last_offset_ms
    }

    pub fn last_feedback(&self) -> String {
        match self.last_feedback {
            FEEDBACK_EARLY => "EARLY",
            FEEDBACK_LATE => "LATE",
            FEEDBACK_ON_TIME => "ON TIME",
            _ => "",
        }
        .to_string()
    }

    pub fn last_result(&self) -> i32 {
        self.last_result
    }

    pub fn failure_reason(&self) -> String {
        match self.failure_reason {
            REASON_MISSED => "MISSED",
            REASON_TOO_EARLY => "TOO EARLY",
            REASON_TOO_LATE => "TOO LATE",
            _ => "NONE",
        }
        .to_string()
    }

    pub fn failed_index(&self) -> i32 {
        self.failed_index
    }

    pub fn failed_offset_available(&self) -> bool {
        self.failed_offset_available
    }

    pub fn failed_offset_ms(&self) -> f64 {
        self.failed_offset_ms
    }

    pub fn note_state(&self, index: u32) -> u32 {
        self.notes
            .get(index as usize)
            .map(|note| note.state)
            .unwrap_or(4)
    }

    pub fn note_time_ms(&self, index: u32) -> f64 {
        self.notes
            .get(index as usize)
            .map(|note| note.time_ms)
            .unwrap_or(f64::NAN)
    }

    pub fn note_tier(&self, index: u32) -> u32 {
        self.notes
            .get(index as usize)
            .map(|note| note.tier)
            .unwrap_or(255)
    }

    pub fn level_id(&self) -> u32 {
        self.attempts_started
    }
}

impl Default for GameCore {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn approx(a: f64, b: f64) {
        assert!((a - b).abs() < 1e-9, "expected {b}, got {a}");
    }

    fn single(time_ms: f64, tier: u32) -> GameCore {
        let mut core = GameCore::new();
        core.begin_attempt(0);
        assert_eq!(core.add_note(time_ms, tier), 0);
        assert_eq!(core.start_attempt(0.0), STATUS_PLAYING);
        core
    }

    fn scripted(notes: &[(f64, u32)]) -> GameCore {
        let mut core = GameCore::new();
        core.begin_attempt(0);
        for (i, &(time, tier)) in notes.iter().enumerate() {
            assert_eq!(core.add_note(time, tier), i as i32);
        }
        assert_eq!(core.start_attempt(-500.0), STATUS_PLAYING);
        core
    }

    #[test]
    fn tier_table_is_exact() {
        let expected = [
            (RingTier::Hz5, "WHITE", 5.0, 200.0, 100.0, "#FFFFFF", 22.0),
            (RingTier::Hz15, "CYAN", 15.0, 66.66666666666667, 33.333333333333336, "#42D6C5", 15.0),
            (RingTier::Hz30, "VIOLET", 30.0, 33.333333333333336, 16.666666666666668, "#A78BFA", 11.0),
            (RingTier::Hz45, "GREEN", 45.0, 22.222222222222221, 11.11111111111111, "#65D68A", 9.0),
            (RingTier::Hz60, "YELLOW", 60.0, 16.666666666666668, 8.333333333333334, "#E8C66A", 7.0),
            (RingTier::Hz90, "ORANGE", 90.0, 11.11111111111111, 5.555555555555555, "#F59A38", 5.0),
            (RingTier::Hz120, "PINK", 120.0, 8.333333333333334, 4.166666666666667, "#EC78B5", 3.0),
            (RingTier::Hz240, "RED", 240.0, 4.166666666666667, 2.0833333333333335, "#FF5263", 2.0),
        ];
        assert_eq!(RingTier::ALL.len(), 8);
        for (i, &(tier, name, freq, total, half, color, thick)) in expected.iter().enumerate() {
            assert_eq!(tier.index(), i as u32);
            assert_eq!(RingTier::from_index(i as u32), Some(tier));
            assert_eq!(tier.name(), name);
            approx(tier.frequency(), freq);
            approx(tier.total_window_ms(), total);
            approx(tier.half_window_ms(), half);
            approx(tier.half_window_ms(), 1000.0 / freq / 2.0);
            assert_eq!(tier.color(), color);
            approx(tier.thickness_px(), thick);
        }
        assert_eq!(RingTier::from_index(8), None);
        let json = tier_config_json();
        for tier in RingTier::ALL {
            assert!(json.contains(tier.name()));
            assert!(json.contains(tier.color()));
        }
        assert!(json.contains("\"half_window_ms\":33.333333333333336"));
    }

    #[test]
    fn boundaries_are_inclusive_for_every_tier() {
        for tier in RingTier::ALL {
            let half = tier.half_window_ms();
            let t = tier.index();

            let mut core = single(0.0, t);
            assert_eq!(core.hit(0.0), RESULT_HIT);
            assert_eq!(core.status(), STATUS_COMPLETED);
            assert_eq!(core.last_feedback(), "ON TIME");

            let mut core = single(0.0, t);
            assert_eq!(core.hit(-half), RESULT_HIT);
            assert_eq!(core.last_feedback(), "EARLY");
            approx(core.last_offset_ms(), -half);

            let mut core = single(0.0, t);
            assert_eq!(core.hit(half), RESULT_HIT);
            assert_eq!(core.last_feedback(), "LATE");
            approx(core.last_offset_ms(), half);

            let mut core = single(0.0, t);
            assert_eq!(core.hit(-(half - 1e-6)), RESULT_HIT);
            let mut core = single(0.0, t);
            assert_eq!(core.hit(half - 1e-6), RESULT_HIT);

            let mut core = single(0.0, t);
            assert_eq!(core.hit(-(half + 1e-6)), RESULT_FAIL_TOO_EARLY);
            assert_eq!(core.status(), STATUS_FAILED);
            assert_eq!(core.hits(), 0);
            assert_eq!(core.failure_reason(), "TOO EARLY");
            assert!(core.failed_offset_available());
            approx(core.failed_offset_ms(), -(half + 1e-6));

            let mut core = single(0.0, t);
            assert_eq!(core.hit(half + 1e-6), RESULT_FAIL_TOO_LATE);
            assert_eq!(core.status(), STATUS_FAILED);
            assert_eq!(core.hits(), 0);
            assert_eq!(core.failure_reason(), "TOO LATE");
            assert!(core.failed_offset_available());
            approx(core.failed_offset_ms(), half + 1e-6);
            assert_eq!(core.note_state(0), NOTE_MISSED);
        }
    }

    #[test]
    fn non_round_note_times_respect_inclusive_boundaries() {
        for tier in RingTier::ALL {
            let half = tier.half_window_ms();
            let t = tier.index();
            for &time in &[1000.0, 2181.818181818182] {
                let mut core = single(time, t);
                assert_eq!(core.hit(time - half), RESULT_HIT, "tier {t} time {time}");
                let mut core = single(time, t);
                assert_eq!(core.hit(time + half), RESULT_HIT, "tier {t} time {time}");
                let mut core = single(time, t);
                assert_eq!(core.hit(time - half - 1e-6), RESULT_FAIL_TOO_EARLY);
                let mut core = single(time, t);
                assert_eq!(core.hit(time + half + 1e-6), RESULT_FAIL_TOO_LATE);
                let mut core = single(time, t);
                core.tick(time + half);
                assert_eq!(core.status(), STATUS_PLAYING);
                core.tick(time + half + 1e-4);
                assert_eq!(core.status(), STATUS_FAILED);
                assert_eq!(core.failure_reason(), "MISSED");
            }
        }
    }

    #[test]
    fn progress_only_advances_on_successful_hits() {
        let notes: Vec<(f64, u32)> = (1..=28).map(|i| (i as f64 * 1000.0, 0)).collect();
        let mut core = scripted(&notes);
        assert_eq!(core.completion_percentage(), 0.0);
        assert_eq!(core.hits(), 0);

        assert_eq!(core.tick(1000.0), STATUS_PLAYING);
        assert_eq!(core.note_state(0), NOTE_ACTIVE);
        assert_eq!(core.completion_percentage(), 0.0);

        assert_eq!(core.tick(1099.0), STATUS_PLAYING);
        assert_eq!(core.completion_percentage(), 0.0);
        assert_eq!(core.hits(), 0);

        assert_eq!(core.hit(1000.0), RESULT_HIT);
        approx(core.completion_percentage(), 100.0 / 28.0);
        assert_eq!(core.note_state(0), NOTE_HIT);
        assert_eq!(core.current_index(), 1);

        assert_eq!(core.tick(1899.0), STATUS_PLAYING);
        assert_eq!(core.note_state(1), NOTE_UPCOMING);
        approx(core.completion_percentage(), 100.0 / 28.0);
        assert_eq!(core.tick(1900.0), STATUS_PLAYING);
        assert_eq!(core.note_state(1), NOTE_ACTIVE);
        approx(core.completion_percentage(), 100.0 / 28.0);

        assert_eq!(core.hit(2000.0), RESULT_HIT);
        approx(core.completion_percentage(), 200.0 / 28.0);
        assert_eq!(core.hits(), 2);

        assert_eq!(core.tick(2899.0), STATUS_PLAYING);
        approx(core.completion_percentage(), 200.0 / 28.0);
        assert_eq!(core.tick(3100.001), STATUS_FAILED);
        assert_eq!(core.hits(), 2);
        assert_eq!(core.failed_index(), 2);
        approx(core.completion_percentage(), 200.0 / 28.0);
        assert_eq!(core.failure_reason(), "MISSED");
        assert!(!core.failed_offset_available());
        assert_eq!(core.note_state(2), NOTE_MISSED);

        let frozen = core.completion_percentage();
        assert_eq!(core.tick(99999.0), STATUS_FAILED);
        assert_eq!(core.hit(3000.0), RESULT_IGNORED);
        assert_eq!(core.hits(), 2);
        assert_eq!(core.completion_percentage(), frozen);
    }

    #[test]
    fn miss_expires_only_after_inclusive_window() {
        let mut core = single(1000.0, 0);
        assert_eq!(core.tick(1100.0), STATUS_PLAYING);
        assert_eq!(core.note_state(0), NOTE_ACTIVE);
        assert_eq!(core.tick(1100.001), STATUS_FAILED);
        assert_eq!(core.hit(1100.001), RESULT_IGNORED);
        assert_eq!(core.hits(), 0);
    }

    #[test]
    fn early_and_late_out_of_window_taps_fail_immediately() {
        let mut core = single(1000.0, 0);
        assert_eq!(core.hit(899.999), RESULT_FAIL_TOO_EARLY);
        assert_eq!(core.status(), STATUS_FAILED);
        assert_eq!(core.note_state(0), NOTE_UPCOMING);
        assert_eq!(core.tick(1000.0), STATUS_FAILED);
        assert_eq!(core.hits(), 0);

        let mut core = single(1000.0, 0);
        assert_eq!(core.hit(1100.001), RESULT_FAIL_TOO_LATE);
        assert_eq!(core.status(), STATUS_FAILED);
        assert_eq!(core.note_state(0), NOTE_MISSED);
        assert_eq!(core.current_index(), 0);
    }

    #[test]
    fn fifty_ninety_nine_and_hundred_percent_progress() {
        let notes: Vec<(f64, u32)> = (0..100).map(|i| (i as f64 * 10.0, 0)).collect();
        let mut core = scripted(&notes);
        for i in 0..50 {
            assert_eq!(core.hit(i as f64 * 10.0), RESULT_HIT);
        }
        approx(core.completion_percentage(), 50.0);
        assert_eq!(core.status(), STATUS_PLAYING);
        for i in 50..99 {
            assert_eq!(core.hit(i as f64 * 10.0), RESULT_HIT);
        }
        approx(core.completion_percentage(), 99.0);
        assert_eq!(core.status(), STATUS_PLAYING);
        assert_eq!(core.hit(990.0), RESULT_HIT);
        approx(core.completion_percentage(), 100.0);
        assert_eq!(core.status(), STATUS_COMPLETED);
        assert_eq!(core.hits(), 100);
        assert_eq!(core.current_index(), 100);
        assert_eq!(core.hit(990.0), RESULT_IGNORED);
        assert_eq!(core.hits(), 100);
    }

    #[test]
    fn calibration_shifts_hit_and_miss_boundaries() {
        for &cal in &[-40.0, 25.0] {
            let mut core = GameCore::new();
            core.begin_attempt(1);
            core.set_calibration_ms(cal);
            core.add_note(1000.0, RingTier::Hz5.index());
            core.start_attempt(0.0);
            assert_eq!(core.hit(1000.0 + cal), RESULT_HIT);
            approx(core.last_offset_ms(), 0.0);

            let mut core = GameCore::new();
            core.begin_attempt(1);
            core.set_calibration_ms(cal);
            core.add_note(1000.0, RingTier::Hz5.index());
            core.start_attempt(0.0);
            assert_eq!(core.hit(1000.0 + cal + 100.0), RESULT_HIT);
            assert_eq!(core.last_feedback(), "LATE");

            let mut core = GameCore::new();
            core.begin_attempt(1);
            core.set_calibration_ms(cal);
            core.add_note(1000.0, RingTier::Hz5.index());
            core.start_attempt(0.0);
            assert_eq!(core.tick(1100.0 + cal), STATUS_PLAYING);
            assert_eq!(core.tick(1100.0 + cal + 0.01), STATUS_FAILED);
            assert_eq!(core.failure_reason(), "MISSED");
        }
    }

    #[test]
    fn pause_freezes_time_and_input() {
        let mut core = single(1000.0, 0);
        assert_eq!(core.pause(950.0), STATUS_PAUSED);
        assert_eq!(core.tick(5000.0), STATUS_PAUSED);
        assert_eq!(core.note_state(0), NOTE_UPCOMING);
        assert_eq!(core.hit(1000.0), RESULT_IGNORED);
        assert_eq!(core.hits(), 0);
        assert_eq!(core.resume(5000.0), STATUS_PLAYING);
        assert_eq!(core.hit(1000.0), RESULT_HIT);
        assert_eq!(core.status(), STATUS_COMPLETED);
    }

    #[test]
    fn duplicate_and_invalid_transitions_are_safe() {
        let mut core = GameCore::new();
        assert_eq!(core.hit(0.0), RESULT_IGNORED);
        assert_eq!(core.tick(0.0), STATUS_READY);
        assert_eq!(core.pause(0.0), STATUS_READY);
        assert_eq!(core.resume(0.0), STATUS_READY);
        assert_eq!(core.status_name(), "READY");

        core.begin_attempt(0);
        assert_eq!(core.add_note(0.0, 0), 0);
        assert_eq!(core.add_note(1000.0, 0), 1);
        assert_eq!(core.add_note(1500.0, 8), -1);
        assert_eq!(core.add_note(f64::NAN, 0), -1);
        assert_eq!(core.start_attempt(0.0), STATUS_PLAYING);
        assert_eq!(core.add_note(2000.0, 0), -1);

        assert_eq!(core.hit(0.0), RESULT_HIT);
        assert_eq!(core.hits(), 1);
        assert_eq!(core.status(), STATUS_PLAYING);
        assert_eq!(core.hit(0.0), RESULT_FAIL_TOO_EARLY);
        assert_eq!(core.hits(), 1);
        assert_eq!(core.status(), STATUS_FAILED);
        assert_eq!(core.current_index(), 1);

        let mut core = scripted(&[(0.0, 0)]);
        assert_eq!(core.hit(0.0), RESULT_HIT);
        assert_eq!(core.status(), STATUS_COMPLETED);
        assert_eq!(core.hit(0.0), RESULT_IGNORED);
        assert_eq!(core.hits(), 1);
    }

    #[test]
    fn calibration_shifts_boundary_without_rounding() {
        let mut core = single(0.0, 7);
        core.set_calibration_ms(20.0);
        let half = RingTier::Hz240.half_window_ms();
        assert_eq!(core.hit(20.0 + half), RESULT_HIT);
        approx(core.last_offset_ms(), half);

        let mut core = single(0.0, 7);
        core.set_calibration_ms(20.0);
        assert_eq!(core.hit(20.0 + half + 1e-6), RESULT_FAIL_TOO_LATE);
        assert_eq!(core.hit(f64::NAN), RESULT_IGNORED);
    }

    #[test]
    fn restart_resets_everything() {
        let mut core = scripted(&[(0.0, 0), (1000.0, 1)]);
        assert_eq!(core.hit(0.0), RESULT_HIT);
        assert_eq!(core.tick(1200.0), STATUS_FAILED);
        assert_eq!(core.hits(), 1);
        core.begin_attempt(2);
        assert_eq!(core.status(), STATUS_READY);
        assert_eq!(core.hits(), 0);
        assert_eq!(core.total_notes(), 0);
        assert_eq!(core.current_index(), 0);
        assert_eq!(core.completion_percentage(), 0.0);
        assert_eq!(core.failed_index(), -1);
        assert_eq!(core.level_id(), 2);
    }
}
