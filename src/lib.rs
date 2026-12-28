use wasm_bindgen::prelude::*;

const APPROACH_MS: f64 = 1500.0;
const MISS_MS: f64 = 125.0;
const EARLY_LIMIT_MS: f64 = 130.0;
const LATE_GRACE_MS: f64 = 145.0;
const SAMPLE_RATE: u32 = 22050;
const BEATS_PER_BAR: f64 = 4.0;

/// Half of the real timing window for a ring tier: the allowed error on each
/// side of the note time.
/// 0 = white standard (100 ms early + 100 ms late, 200 ms total)
/// 1 = yellow 60 Hz (16.67 ms total, 8.33 ms each side)
/// 2 = orange 120 Hz (8.33 ms total, 4.17 ms each side)
/// 3 = red 240 Hz (4.17 ms total, 2.08 ms each side)
fn window_half_ms(tier: u8) -> f64 {
    match tier {
        1 => 1000.0 / 60.0 / 2.0,
        2 => 1000.0 / 120.0 / 2.0,
        3 => 1000.0 / 240.0 / 2.0,
        _ => 100.0,
    }
}

#[wasm_bindgen]
pub fn timing_window_half_ms(tier: u8) -> f64 {
    window_half_ms(tier)
}

#[wasm_bindgen]
pub fn timing_window_ms(tier: u8) -> f64 {
    window_half_ms(tier) * 2.0
}

#[wasm_bindgen]
pub fn approach_ms() -> f64 {
    APPROACH_MS
}

fn sanitize_bpm(bpm: f64) -> f64 {
    if bpm.is_finite() {
        bpm.clamp(1.0, 600.0)
    } else {
        60.0
    }
}

/// Beat positions of the notes. The first bar is an intro, the last bar is an
/// outro; the playable span is filled with copies of an 8-beat rhythm pattern.
fn chart_beats(bars: u32, pattern: &[f64]) -> Vec<f64> {
    let total_beats = bars as f64 * BEATS_PER_BAR;
    let mut clean: Vec<f64> = pattern
        .iter()
        .copied()
        .filter(|p| p.is_finite() && *p >= 0.0 && *p < 8.0)
        .collect();
    clean.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    clean.dedup_by(|a, b| (*a - *b).abs() < 1e-9);
    let mut out = Vec::new();
    if clean.is_empty() || bars < 3 {
        return out;
    }
    let end_beat = total_beats - BEATS_PER_BAR;
    let mut phrase = BEATS_PER_BAR;
    while phrase < end_beat - 1e-9 {
        for &p in &clean {
            let b = phrase + p;
            if b < end_beat - 1e-9 {
                out.push(b);
            }
        }
        phrase += 8.0;
    }
    out
}

/// Survival score: every hit adds points by how close to the exact note time
/// it was (1000 at the centre, 200 on the window edge). No combo, no accuracy.
#[wasm_bindgen]
pub struct ScoreEngine {
    score: u32,
    hits: u32,
    failed: bool,
    total: u32,
}

#[wasm_bindgen]
impl ScoreEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(total: u32) -> ScoreEngine {
        ScoreEngine {
            score: 0,
            hits: 0,
            failed: false,
            total,
        }
    }

    pub fn hit(&mut self, error_ms: f64, half_ms: f64) -> u32 {
        let e = if error_ms.is_finite() {
            error_ms.abs()
        } else {
            f64::INFINITY
        };
        let ratio = if half_ms > 0.0 {
            (e / half_ms).clamp(0.0, 1.0)
        } else {
            1.0
        };
        let pts = (200.0 + 800.0 * (1.0 - ratio)).round() as u32;
        self.hits += 1;
        self.score = self.score.saturating_add(pts);
        pts
    }

    pub fn miss(&mut self) {
        self.failed = true;
    }

    pub fn score(&self) -> u32 {
        self.score
    }
    pub fn hits(&self) -> u32 {
        self.hits
    }
    pub fn failed(&self) -> bool {
        self.failed
    }
    pub fn max_score(&self) -> u32 {
        self.total * 1000
    }
    pub fn reset(&mut self, total: u32) {
        self.score = 0;
        self.hits = 0;
        self.failed = false;
        self.total = total;
    }
}

/// Owns the whole run: chart, progress, unresolved note cursor, strict window
/// judgment and the one-miss-death state.
#[wasm_bindgen]
pub struct Session {
    times: Vec<f64>,
    tiers: Vec<u8>,
    next: usize,
    engine: ScoreEngine,
    bpm: f64,
    duration_ms: f64,
    failed: bool,
    last_index: i32,
    last_delta: f64,
    last_half: f64,
}

#[wasm_bindgen]
impl Session {
    #[wasm_bindgen(constructor)]
    pub fn new(bpm: f64, bars: u32, tiers: &[u8], pattern: &[f64]) -> Session {
        let bpm = sanitize_bpm(bpm);
        let bars = bars.clamp(1, 512);
        let beat_ms = 60000.0 / bpm;
        let times: Vec<f64> = chart_beats(bars, pattern)
            .into_iter()
            .map(|b| b * beat_ms)
            .collect();
        let tiers_in: Vec<u8> = if tiers.is_empty() {
            vec![0]
        } else {
            tiers.to_vec()
        };
        let count = times.len();
        // A tiers slice matching the note count assigns each note exactly
        // (sparse colored accent rings); a shorter slice is stretched in spans.
        let note_tiers: Vec<u8> = if count > 0 && tiers_in.len() == count {
            tiers_in
        } else {
            let span = (count as f64 / tiers_in.len() as f64).max(1.0);
            (0..count)
                .map(|i| tiers_in[((i as f64 / span).floor() as usize).min(tiers_in.len() - 1)])
                .collect()
        };
        Session {
            times,
            tiers: note_tiers,
            next: 0,
            engine: ScoreEngine::new(count as u32),
            bpm,
            duration_ms: bars as f64 * BEATS_PER_BAR * beat_ms,
            failed: false,
            last_index: -1,
            last_delta: 0.0,
            last_half: 0.0,
        }
    }

    pub fn len(&self) -> u32 {
        self.times.len() as u32
    }
    pub fn bpm(&self) -> f64 {
        self.bpm
    }
    pub fn duration_ms(&self) -> f64 {
        self.duration_ms
    }
    pub fn time(&self, i: u32) -> f64 {
        self.times.get(i as usize).copied().unwrap_or(f64::NAN)
    }
    pub fn tier(&self, i: u32) -> u8 {
        self.tiers.get(i as usize).copied().unwrap_or(0)
    }
    pub fn next_index(&self) -> u32 {
        self.next as u32
    }
    pub fn total(&self) -> u32 {
        self.times.len() as u32
    }
    pub fn last_index(&self) -> i32 {
        self.last_index
    }
    pub fn last_delta(&self) -> f64 {
        self.last_delta
    }
    pub fn last_half(&self) -> f64 {
        self.last_half
    }
    pub fn failed(&self) -> bool {
        self.failed || self.engine.failed()
    }

    /// Run progress in percent: 0 at the first beat, 100 at the end of the song.
    pub fn progress(&self, now_ms: f64) -> f64 {
        if !now_ms.is_finite() || self.duration_ms <= 0.0 {
            return 0.0;
        }
        (now_ms / self.duration_ms * 100.0).clamp(0.0, 100.0)
    }

    /// True once the song has reached its end and the run is still alive.
    pub fn done(&self, now_ms: f64) -> bool {
        now_ms.is_finite() && !self.failed() && now_ms >= self.duration_ms
    }

    fn fail(&mut self, delta: f64, half: f64) {
        self.last_index = self.next as i32;
        self.last_delta = delta;
        self.last_half = half;
        self.engine.miss();
        self.failed = true;
    }

    /// Returns 1 on a hit inside the ring's real window, 0 when the tap misses
    /// the window (early or late) and kills the run, -1 when there is nothing
    /// to judge (already dead, or the notes are over).
    pub fn tap(&mut self, now_ms: f64) -> i32 {
        if self.failed() {
            return -1;
        }
        let Some(&t) = self.times.get(self.next) else {
            return -1;
        };
        let half = window_half_ms(self.tiers[self.next]);
        if !now_ms.is_finite() {
            self.fail(f64::NAN, half);
            return 0;
        }
        let delta = now_ms - t;
        if delta.abs() <= half {
            self.engine.hit(delta.abs(), half);
            self.last_index = self.next as i32;
            self.last_delta = delta;
            self.last_half = half;
            self.next += 1;
            1
        } else {
            self.fail(delta, half);
            0
        }
    }

    /// Kills the run when the pending note's late window edge has passed.
    /// Returns 1 when the note was missed, 0 otherwise.
    pub fn tick(&mut self, now_ms: f64) -> u32 {
        if self.failed() || !now_ms.is_finite() {
            return 0;
        }
        if let Some(&t) = self.times.get(self.next) {
            let half = window_half_ms(self.tiers[self.next]);
            if now_ms > t + half {
                self.fail(now_ms - t, half);
                return 1;
            }
        }
        0
    }

    pub fn score(&self) -> u32 {
        self.engine.score()
    }
    pub fn hits(&self) -> u32 {
        self.engine.hits()
    }
    pub fn max_score(&self) -> u32 {
        self.engine.max_score()
    }
}

// ---------------------------------------------------------------------------
// Song renderer: a small procedural synth that renders a whole level to PCM.
// The JS side wraps the chunks in a WAV container and caches it on the device.
// ---------------------------------------------------------------------------

const KICK: u8 = 0;
const SNARE: u8 = 1;
const HAT: u8 = 2;
const BASS: u8 = 3;
const PAD: u8 = 4;
const PLUCK: u8 = 5;
const TAU: f32 = std::f32::consts::TAU;

#[derive(Clone, Copy)]
struct Event {
    start: u32,
    dur: u32,
    kind: u8,
    freq: f32,
    amp: f32,
    seed: u32,
}

#[derive(Clone, Copy)]
struct Voice {
    kind: u8,
    t: u32,
    dur: u32,
    freq: f32,
    amp: f32,
    phase: f32,
    lp: f32,
    prev_noise: f32,
    rng: u32,
}

fn semis(root: f64, semis: f64) -> f32 {
    (root * 2.0_f64.powf(semis / 12.0)) as f32
}

fn song_root(seed: u32) -> f64 {
    [110.0, 98.0, 123.47, 130.81, 146.83][(seed % 5) as usize]
}

fn event_seed(start: u32, n: u32) -> u32 {
    let mut x = start
        .wrapping_mul(0x9E37_79B9)
        .wrapping_add(n.wrapping_mul(0x85EB_CA6B))
        | 1;
    x ^= x >> 15;
    x = x.wrapping_mul(0x2C1B_3C6D);
    x ^ x.rotate_left(13)
}

fn build_events(bars: u32, bpm: f64, seed: u32, pattern: &[f64]) -> Vec<Event> {
    let sr = SAMPLE_RATE as f64;
    let beat_sec = 60.0 / bpm;
    let frames_per_beat = beat_sec * sr;
    let bt = |beat: f64| -> u32 { (beat * frames_per_beat).round().max(0.0) as u32 };
    let sec = |s: f64| -> u32 { (s * sr).round().max(1.0) as u32 };
    let root = song_root(seed);
    let variant = (seed % 5) as u8;
    let total_beats = bars as f64 * BEATS_PER_BAR;
    let mut ev: Vec<Event> = Vec::new();
    let mut id = 0_u32;
    let mut push = |ev: &mut Vec<Event>, start_beat: f64, dur_frames: u32, kind: u8, freq: f32, amp: f32, id: &mut u32| {
        let start = bt(start_beat);
        *id = id.wrapping_add(1);
        ev.push(Event {
            start,
            dur: dur_frames,
            kind,
            freq,
            amp,
            seed: event_seed(start, *id),
        });
    };

    let chords = [0.0_f64, 8.0, 3.0, 10.0];
    let scale = [0.0_f64, 3.0, 5.0, 7.0, 10.0, 12.0, 15.0, 12.0, 10.0, 7.0, 5.0, 3.0];
    let break_bar = ((bars as f64 * 0.58).floor() as u32).clamp(2, bars.saturating_sub(4).max(2));
    let energy = |bar: u32| -> u8 {
        if bar == 0 || bar + 1 >= bars {
            0
        } else if bar == break_bar || bar == break_bar + 1 {
            1
        } else if variant >= 3 && bar * 2 >= bars {
            3
        } else {
            2
        }
    };

    for bar in 0..bars {
        let base = bar as f64 * BEATS_PER_BAR;
        let chord = chords[(bar as usize + (seed as usize % 4)) % 4];
        let chord_root = semis(root, chord) as f64;
        let e = energy(bar);

        // Pad: minor triad, sustained across the bar.
        let pad_dur = bt(base + BEATS_PER_BAR + 0.2) - bt(base);
        for (i, mult) in [2.0_f64, 2.378_414, 3.0].iter().enumerate() {
            let amp = if e == 0 { 0.042 } else { 0.036 };
            push(&mut ev, base, pad_dur, PAD, (chord_root * mult) as f32, amp + i as f32 * 0.004, &mut id);
        }

        // Hats
        let hat_step = if e == 3 { 0.25 } else { 0.5 };
        let mut h = 0.0;
        while h < BEATS_PER_BAR - 1e-9 {
            let off = ((h * 2.0).round() as i32) % 2 != 0 || (h * 2.0 - (h * 2.0).round()).abs() > 1e-6;
            let amp = match e {
                0 => 0.07,
                1 => 0.09,
                _ => if off { 0.10 } else { 0.16 },
            } * if e == 3 && (h * 4.0 - (h * 4.0).round()).abs() < 1e-6 && off { 0.55 } else { 1.0 };
            push(&mut ev, base + h, sec(0.06), HAT, 0.0, amp, &mut id);
            h += hat_step;
        }

        if e >= 2 {
            // Kick
            let kicks: &[f64] = if e == 3 { &[0.0, 1.0, 2.0, 3.0] } else { &[0.0, 2.0] };
            for &kb in kicks {
                push(&mut ev, base + kb, sec(0.3), KICK, 0.0, 0.85, &mut id);
            }
            // Snare / clap on 2 and 4
            for &sb in &[1.0, 3.0] {
                push(&mut ev, base + sb, sec(0.22), SNARE, 0.0, 0.48, &mut id);
            }
            // Bass
            let (bass_step, bass_amp) = if e == 3 { (0.5, 0.3) } else { (1.0, 0.34) };
            let mut b = 0.0;
            let mut n = 0;
            while b < BEATS_PER_BAR - 1e-9 {
                let oct = if e == 3 && n % 2 == 1 { 12.0 } else { 0.0 };
                let f = semis(root, chord + oct) * 0.5;
                push(&mut ev, base + b, bt(base + b + bass_step * 0.9) - bt(base + b), BASS, f, bass_amp, &mut id);
                b += bass_step;
                n += 1;
            }
        } else if e == 1 {
            // Breakdown: sparse sub bass on the bar root.
            let f = semis(root, chord) * 0.5;
            push(&mut ev, base, bt(base + 1.8) - bt(base), BASS, f, 0.24, &mut id);
            push(&mut ev, base + 2.0, bt(base + 3.8) - bt(base + 2.0), BASS, f, 0.2, &mut id);
        }
    }

    // Pluck melody locked to the chart: every note has a matching musical hit.
    let notes = chart_beats(bars, pattern);
    for (i, &b) in notes.iter().enumerate() {
        let bar = ((b / BEATS_PER_BAR).floor() as usize).min(bars as usize - 1);
        let chord = chords[(bar + (seed as usize % 4)) % 4];
        let idx = (i + seed as usize * 3) % scale.len();
        let mut f = semis(root * 2.0, chord + scale[idx]);
        if f > 1400.0 {
            f *= 0.5;
        }
        push(&mut ev, b, sec(0.42), PLUCK, f, 0.145, &mut id);
    }

    // Closing note: a soft long root to end the song on the tonic.
    let end = total_beats;
    push(&mut ev, end - 4.0, bt(end) - bt(end - 4.0), PAD, semis(root, 0.0) as f32, 0.05, &mut id);

    ev.sort_by_key(|e| e.start);
    ev
}

fn voice_sample(v: &mut Voice) -> f32 {
    let sr = SAMPLE_RATE as f32;
    let t = v.t as f32 / sr;
    let dur_s = v.dur as f32 / sr;
    // xorshift noise, refreshed every sample
    v.rng ^= v.rng << 13;
    v.rng ^= v.rng >> 17;
    v.rng ^= v.rng << 5;
    let noise = (v.rng as f32 / u32::MAX as f32) * 2.0 - 1.0;

    let out = match v.kind {
        KICK => {
            let f = 46.0 + 110.0 * (-t / 0.035).exp();
            v.phase += TAU * f / sr;
            if v.phase > TAU {
                v.phase -= TAU;
            }
            let env = (-t / 0.12).exp() * (1.0 - (t / dur_s).min(1.0)).sqrt();
            let click = if t < 0.004 { noise * 0.3 * (1.0 - t / 0.004) } else { 0.0 };
            (v.phase.sin() * env + click) * v.amp
        }
        SNARE => {
            let n = noise - v.prev_noise;
            v.prev_noise = noise;
            v.phase += TAU * 185.0 / sr;
            if v.phase > TAU {
                v.phase -= TAU;
            }
            let body = v.phase.sin() * (-t / 0.045).exp() * 0.5;
            let env = (-t / 0.075).exp();
            (n * env + body) * v.amp
        }
        HAT => {
            let n = noise - v.prev_noise;
            v.prev_noise = noise;
            let env = (-t / 0.02).exp();
            n * env * v.amp
        }
        BASS => {
            v.phase += v.freq / sr;
            if v.phase >= 1.0 {
                v.phase -= 1.0;
            }
            let saw = v.phase * 2.0 - 1.0;
            v.lp += (saw - v.lp) * 0.045;
            let atk = (t / 0.006).min(1.0);
            let dec = 0.7 + 0.3 * (-t / 0.12).exp();
            let rel = ((dur_s - t) / 0.02).clamp(0.0, 1.0);
            v.lp * atk * dec * rel * v.amp
        }
        PAD => {
            v.phase += TAU * v.freq / sr;
            if v.phase > TAU {
                v.phase -= TAU;
            }
            let atk = (t / 0.2).min(1.0);
            let rel = ((dur_s - t) / 0.3).clamp(0.0, 1.0);
            (v.phase.sin() + 0.25 * (2.0 * v.phase).sin()) * atk * rel * v.amp
        }
        _ => {
            v.phase += v.freq / sr;
            if v.phase >= 1.0 {
                v.phase -= 1.0;
            }
            let tri = 4.0 * (v.phase - 0.5).abs() - 1.0;
            let atk = (t / 0.004).min(1.0);
            let env = atk * (-t / 0.15).exp() * ((dur_s - t) / 0.03).clamp(0.0, 1.0);
            tri * env * v.amp
        }
    };
    v.t += 1;
    out
}

#[wasm_bindgen]
pub struct SongSynth {
    events: Vec<Event>,
    next_event: usize,
    voices: Vec<Voice>,
    delay: Vec<f32>,
    delay_idx: usize,
    pos: u32,
    total: u32,
}

#[wasm_bindgen]
impl SongSynth {
    #[wasm_bindgen(constructor)]
    pub fn new(bpm: f64, bars: u32, seed: u32, pattern: &[f64]) -> SongSynth {
        let bpm = sanitize_bpm(bpm);
        let bars = bars.clamp(1, 512);
        let beat_frames = 60.0 / bpm * SAMPLE_RATE as f64;
        let total = (bars as f64 * BEATS_PER_BAR * beat_frames).round() as u32;
        let delay_len = ((0.75 * beat_frames).round() as usize).max(1);
        SongSynth {
            events: build_events(bars, bpm, seed, pattern),
            next_event: 0,
            voices: Vec::new(),
            delay: vec![0.0; delay_len],
            delay_idx: 0,
            pos: 0,
            total,
        }
    }

    pub fn total_frames(&self) -> u32 {
        self.total
    }

    pub fn sample_rate(&self) -> u32 {
        SAMPLE_RATE
    }

    /// Renders the next `frames` samples as mono 8-bit unsigned PCM (offset 128).
    pub fn render(&mut self, frames: u32) -> Vec<u8> {
        let want = (frames as usize).min(self.total.saturating_sub(self.pos) as usize);
        let mut out = Vec::with_capacity(want);
        let attack = (SAMPLE_RATE / 100) as f32; // 10 ms fade-in
        let release = (SAMPLE_RATE * 3 / 10) as f32; // 300 ms fade-out
        for _ in 0..want {
            while self.next_event < self.events.len() && self.events[self.next_event].start <= self.pos {
                let e = self.events[self.next_event];
                self.next_event += 1;
                self.voices.push(Voice {
                    kind: e.kind,
                    t: self.pos.saturating_sub(e.start),
                    dur: e.dur,
                    freq: e.freq,
                    amp: e.amp,
                    phase: 0.0,
                    lp: 0.0,
                    prev_noise: 0.0,
                    rng: e.seed | 1,
                });
            }
            let mut mix = 0.0_f32;
            let mut send = 0.0_f32;
            for v in self.voices.iter_mut() {
                if v.t >= v.dur {
                    continue;
                }
                let s = voice_sample(v);
                mix += s;
                if v.kind == PLUCK {
                    send += s;
                }
            }
            self.voices.retain(|v| v.t < v.dur);
            let read = self.delay[self.delay_idx];
            self.delay[self.delay_idx] = send + read * 0.3;
            self.delay_idx += 1;
            if self.delay_idx >= self.delay.len() {
                self.delay_idx = 0;
            }
            mix += read * 0.4;

            let mut gain = 0.62_f32;
            if self.pos < attack as u32 {
                gain *= self.pos as f32 / attack;
            }
            let remaining = self.total - self.pos;
            if remaining < release as u32 {
                gain *= remaining as f32 / release;
            }
            let s = (mix * gain).clamp(-1.0, 1.0);
            out.push(((s * 0.5 + 0.5) * 255.0).round().clamp(0.0, 255.0) as u8);
            self.pos += 1;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const P8: [f64; 8] = [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0];

    #[test]
    fn real_windows_match_the_rings() {
        // totals: white is 100 ms early + 100 ms late
        assert_eq!(timing_window_ms(0), 200.0);
        assert!((timing_window_ms(1) - 1000.0 / 60.0).abs() < 1e-9);
        assert!((timing_window_ms(2) - 1000.0 / 120.0).abs() < 1e-9);
        assert!((timing_window_ms(3) - 1000.0 / 240.0).abs() < 1e-9);
        // halves: early / late per side
        assert_eq!(timing_window_half_ms(0), 100.0);
        assert!((timing_window_half_ms(1) - 8.3333333333).abs() < 1e-9);
        assert!((timing_window_half_ms(2) - 4.1666666667).abs() < 1e-9);
        assert!((timing_window_half_ms(3) - 2.0833333333).abs() < 1e-9);
    }

    #[test]
    fn chart_fills_the_playable_span_between_intro_and_outro() {
        let s = Session::new(96.0, 22, &[0], &P8);
        let beat = 60000.0 / 96.0;
        assert_eq!(s.len(), 80);
        assert!((s.time(0) - 4.0 * beat).abs() < 1e-9);
        assert!((s.time(1) - 5.0 * beat).abs() < 1e-9);
        assert!((s.time(8) - 12.0 * beat).abs() < 1e-9);
        assert!((s.time(79) - 83.0 * beat).abs() < 1e-9);
        assert!((s.duration_ms() - 22.0 * 4.0 * beat).abs() < 1e-9);
        assert_eq!(s.tier(0), 0);
    }

    #[test]
    fn patterns_can_syncopate_and_count_matches_length() {
        let pat = [0.0, 1.0, 2.0, 2.5, 3.5, 4.0, 5.0, 6.0, 6.5, 7.0];
        let s = Session::new(120.0, 30, &[0, 1, 2], &pat);
        assert_eq!(s.len(), 140);
        let beat = 500.0;
        assert!((s.time(3) - 6.5 * beat).abs() < 1e-9);
        assert_eq!(s.tier(0), 0);
        assert_eq!(s.tier(139), 2);
        assert!((s.duration_ms() - 60000.0).abs() < 1e-9);
    }

    #[test]
    fn progress_runs_zero_to_hundred_over_song_length() {
        let s = Session::new(96.0, 22, &[0], &P8);
        assert_eq!(s.progress(-500.0), 0.0);
        assert!((s.progress(s.duration_ms() * 0.5) - 50.0).abs() < 1e-9);
        assert_eq!(s.progress(s.duration_ms() * 2.0), 100.0);
        assert_eq!(s.progress(f64::NAN), 0.0);
        assert!(!s.done(s.duration_ms() - 1.0));
        assert!(s.done(s.duration_ms()));
    }

    #[test]
    fn empty_patterns_produce_no_notes() {
        let s = Session::new(96.0, 22, &[0], &[]);
        assert_eq!(s.len(), 0);
    }

    #[test]
    fn white_ring_window_is_100_ms_early_and_100_ms_late() {
        let mut s = Session::new(96.0, 22, &[0], &P8);
        let t0 = s.time(0);
        assert_eq!(s.tap(t0 - 100.0), 1);
        assert_eq!(s.tap(s.time(1) + 100.0), 1);
        assert_eq!(s.hits(), 2);
        assert!(!s.failed());
    }

    #[test]
    fn a_single_tap_outside_the_window_early_or_late_kills_the_run() {
        for offset in [-100.0001, 100.0001, -150.0, 150.0] {
            let mut s = Session::new(96.0, 22, &[0], &P8);
            let t0 = s.time(0);
            assert_eq!(s.tap(t0 + offset), 0, "offset {offset} should die");
            assert!(s.failed());
            assert_eq!(s.hits(), 0);
            assert_eq!(s.score(), 0);
            // dead: nothing else is judged or scored
            assert_eq!(s.tap(t0), -1);
            assert_eq!(s.tick(t0 + 5000.0), 0);
            assert_eq!(s.hits(), 0);
            assert!(!s.done(s.duration_ms() + 1000.0));
        }
    }

    #[test]
    fn each_ring_tier_uses_its_own_real_window() {
        let tiers = [(1, 1000.0 / 60.0 / 2.0), (2, 1000.0 / 120.0 / 2.0), (3, 1000.0 / 240.0 / 2.0)];
        for (tier, half) in tiers {
            let mut ok = Session::new(120.0, 22, &[tier], &P8);
            let t0 = ok.time(0);
            assert_eq!(ok.tap(t0 - half + 1e-6), 1, "tier {tier} early edge");
            assert_eq!(ok.tap(ok.time(1) + half - 1e-6), 1, "tier {tier} late edge");
            assert!(!ok.failed());

            let mut early = Session::new(120.0, 22, &[tier], &P8);
            let t0 = early.time(0);
            assert_eq!(early.tap(t0 - half - 0.01), 0, "tier {tier} just early");
            assert!(early.failed());

            let mut late = Session::new(120.0, 22, &[tier], &P8);
            let t0 = late.time(0);
            assert_eq!(late.tap(t0 + half + 0.01), 0, "tier {tier} just late");
            assert!(late.failed());
        }
    }

    #[test]
    fn letting_a_note_pass_its_window_kills_the_run() {
        let mut s = Session::new(96.0, 22, &[0], &P8);
        let t0 = s.time(0);
        assert_eq!(s.tick(t0 + 100.0), 0);
        assert!(!s.failed());
        assert_eq!(s.tick(t0 + 100.0001), 1);
        assert!(s.failed());
        assert_eq!(s.last_index(), 0);
        assert_eq!(s.last_half(), 100.0);
        assert_eq!(s.hits(), 0);
    }

    #[test]
    fn taps_after_the_last_note_are_ignored_not_fatal() {
        let mut s = Session::new(96.0, 22, &[0], &P8);
        for i in 0..s.len() {
            assert_eq!(s.tap(s.time(i)), 1);
        }
        assert!(!s.failed());
        assert_eq!(s.tap(s.time(79) + 800.0), -1);
        assert!(!s.failed());
        assert!(s.done(s.duration_ms()));
    }

    #[test]
    fn score_rewards_being_closer_to_the_note_and_never_uses_combo() {
        let mut center = Session::new(96.0, 22, &[0], &P8);
        let mut edge = Session::new(96.0, 22, &[0], &P8);
        assert_eq!(center.tap(center.time(0)), 1);
        assert_eq!(edge.tap(edge.time(0) + 100.0), 1);
        assert_eq!(center.score(), 1000);
        assert_eq!(edge.score(), 200);
        for i in 1..10 {
            let t = center.time(i);
            assert_eq!(center.tap(t + 50.0), 1);
        }
        // every hit is worth the same for the same error: no combo multiplier
        assert_eq!(center.hits(), 10);
        let expected = 1000 + 9 * (200.0 + 800.0 * 0.5_f64).round() as u32;
        assert_eq!(center.score(), expected);
        assert_eq!(center.max_score(), 80_000);
    }

    #[test]
    fn invalid_taps_are_fatal_and_ignored_when_dead() {
        let mut s = Session::new(96.0, 22, &[0], &P8);
        assert_eq!(s.tap(f64::NAN), 0);
        assert!(s.failed());
        assert_eq!(s.tap(0.0), -1);
        assert_eq!(s.tick(f64::NAN), 0);
    }

    #[test]
    fn sparse_ring_accents_assign_exact_notes() {
        let s = Session::new(120.0, 4, &[0, 0, 1, 0, 0, 2, 0, 0], &P8);
        assert_eq!(s.len(), 8);
        assert_eq!(s.tier(0), 0);
        assert_eq!(s.tier(2), 1);
        assert_eq!(s.tier(5), 2);
        let mut accent = Session::new(120.0, 4, &[0, 0, 1, 0, 0, 2, 0, 0], &P8);
        // white note tolerates 100 ms early, colored note only its own half
        assert_eq!(accent.tap(accent.time(0) - 99.9), 1);
        assert_eq!(accent.tap(accent.time(1) - 99.9), 1);
        assert_eq!(accent.tap(accent.time(2) - 8.34), 0);
        assert!(accent.failed());
    }

    #[test]
    fn song_length_matches_level_duration() {
        let synth = SongSynth::new(96.0, 22, 0, &P8);
        let expected = 55.0 * SAMPLE_RATE as f64;
        assert_eq!(synth.total_frames(), expected as u32);
        assert_eq!(synth.sample_rate(), 22050);
    }

    #[test]
    fn song_renders_audible_bounded_chunks_of_exact_length() {
        let mut synth = SongSynth::new(120.0, 6, 1, &P8);
        let total = synth.total_frames() as usize;
        let mut all = Vec::with_capacity(total);
        while all.len() < total {
            let chunk = synth.render(22050);
            assert!(!chunk.is_empty());
            all.extend_from_slice(&chunk);
        }
        assert_eq!(all.len(), total);
        assert!(synth.render(22050).is_empty());
        let peak = all.iter().map(|s| (*s as i32 - 128).unsigned_abs() as u8).max().unwrap_or(0);
        assert!(peak > 30, "song should be audible, peak was {peak}");
        assert!(peak <= 127);
        assert_eq!(all[0], 128);
        let energy: i64 = all.iter().skip(22050).map(|s| (*s as i64 - 128).abs()).sum();
        assert!(energy > 0);
        // light file: 8-bit mono at 22.05 kHz = ~22 KB per second
        assert!(total < 22_050 * 13);
    }

    #[test]
    fn song_is_deterministic_and_clamps_parameters() {
        let pat = [0.0, 1.0, 2.0];
        let mut a = SongSynth::new(110.0, 4, 2, &pat);
        let mut b = SongSynth::new(110.0, 4, 2, &pat);
        for _ in 0..10 {
            assert_eq!(a.render(8192), b.render(8192));
        }
        let bad = SongSynth::new(f64::NAN, 99999, 0, &pat);
        assert!(bad.total_frames() > 0);
    }
}
