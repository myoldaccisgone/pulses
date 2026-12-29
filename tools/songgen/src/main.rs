use hound::{SampleFormat, WavSpec, WavWriter};
use std::f32::consts::TAU;
use std::fs;
use std::path::PathBuf;

const SR: u32 = 44_100;
const SONG_OUTRO_MS: f64 = 1200.0;

struct Level {
    id: u32,
    bpm: f64,
    root: i32,
    scale: [i32; 7],
    prog: Vec<i32>,
    seed: u32,
    motif: Vec<(usize, i32)>,
    chart: &'static str,
}

#[derive(Clone, Copy)]
struct ChartNote {
    beat: f64,
    tier: u32,
}

fn chart_tier(code: char) -> u32 {
    match code {
        'W' => 0,
        'C' => 1,
        'V' => 2,
        'G' => 3,
        'Y' => 4,
        other => panic!("unknown chart tier code {other:?}"),
    }
}

fn chart_notes(lv: &Level) -> Vec<ChartNote> {
    lv.chart
        .split_whitespace()
        .map(|token| {
            let (beat_text, code_text) = token.split_at(token.len() - 1);
            let code = code_text.chars().next().expect("chart tier code");
            let beat = beat_text.parse::<f64>().expect("chart beat");
            assert!(beat.is_finite() && beat >= 0.0, "invalid chart beat in {token:?}");
            ChartNote { beat, tier: chart_tier(code) }
        })
        .collect()
}

fn levels() -> Vec<Level> {
    let minor = [0, 2, 3, 5, 7, 8, 10];
    let major = [0, 2, 4, 5, 7, 9, 11];
    let dorian = [0, 2, 3, 5, 7, 9, 10];
    vec![
        Level {
            id: 1, bpm: 88.0, root: 57, scale: minor,
            prog: vec![0, 5, 3, 4, 0, 5, 3, 4], seed: 0x51a7_1001,
            motif: vec![(0, 0), (4, 2), (6, 4), (8, 2), (10, 1), (12, 2), (14, 0)],
            chart: concat!(
                "4W 6W 8W 11W 13W 16W 19W 21W 23W 26W 28W 31W 35W 37W 39W ",
                "42W 44W 47W 51W 53W 55W 58W 60W 63W 66W 68W 70W 72W"
            ),
        },
        Level {
            id: 2, bpm: 104.0, root: 60, scale: major,
            prog: vec![0, 3, 4, 5, 0, 3, 4, 0], seed: 0x51a7_2002,
            motif: vec![(0, 0), (2, 2), (4, 4), (6, 2), (8, 0), (10, -1), (12, 0), (14, 2)],
            chart: concat!(
                "4W 6C 8.5W 10.5W 13C 15W 17.5W 20.5W 24C 26.5W 28.5W 31C ",
                "33W 35W 38C 41W 44W 46C 48W 50.5W 53C 56W 58W 61C 64W 66.5W ",
                "68.5C 70.5W 73W 75.5W 78.5C 81W 84W 87C 90W 94C"
            ),
        },
        Level {
            id: 3, bpm: 122.0, root: 62, scale: dorian,
            prog: vec![0, 2, 3, 1, 0, 2, 3, 4], seed: 0x51a7_3003,
            motif: vec![(0, 4), (2, 2), (4, 0), (6, 2), (8, 4), (10, 6), (12, 4), (14, 2)],
            chart: concat!(
                "4W 5.5W 7.5C 8.5W 10.5V 12C 14W 15.5W 17.5C 19W 21V 23W 25C ",
                "26.5W 28V 30C 31W 33W 34.5C 36.5W 38V 40W 42C 43.5W 45V 47C ",
                "48.5W 50.5W 51.5C 53.5W 55V 57W 58.5C 61W 63V 64C 65.5W 67.5W ",
                "69C 71W 72V 74.5W 76C 78W 80V 81.5C 83W 85V"
            ),
        },
        Level {
            id: 4, bpm: 144.0, root: 52, scale: minor,
            prog: vec![0, 5, 6, 4, 0, 5, 6, 4], seed: 0x51a7_4004,
            motif: vec![(0, 0), (1, 2), (3, 4), (4, 2), (6, 0), (8, 4), (10, 6), (12, 4), (14, 2)],
            chart: concat!(
                "4W 5.5C 7W 8V 9.5W 11G 12.5W 14C 16V 17W 18.5C 20W 21.5V 23G ",
                "24.5W 26C 28W 29.5V 30.5W 32G 33.5W 35C 36.5V 38W 40C 41.5V 43W ",
                "44.5G 46W 47.5C 49V 50W 52G 53.5C 55W 56V 57.5C 59W 60.5G 62V ",
                "64W 65G 66.5W 68C 69.5W 71V 72.5W 74G 76W 77C 78V 79W 80.5C ",
                "81.5V 83W 84G"
            ),
        },
        Level {
            id: 5, bpm: 166.0, root: 57, scale: minor,
            prog: vec![0, 5, 3, 4, 0, 6, 5, 4], seed: 0x51a7_5005,
            motif: vec![(0, 4), (1, 6), (2, 4), (3, 2), (4, 0), (6, 2), (8, 4), (9, 6), (10, 4), (12, 2), (14, 0)],
            chart: concat!(
                "4W 5C 6.5V 7.5W 9G 10C 11Y 12V 13W 14.5C 15.5G 16.5W 18V 19C ",
                "19.75Y 21Y 22W 23C 24.25V 25.5W 26.5G 28C 29Y 30V 31W 32.5C ",
                "33.5G 34.75W 35.75V 37C 38Y 39Y 40W 41C 42.5V 43.5W 45G 46C ",
                "47Y 48V 49W 50.5C 51.5G 52.5W 54V 55C 55.75Y 57Y 58W 59C ",
                "60.25V 61.5W 62.5G 64C 65Y 66V 67W 68.5C 70G 72W 74V 76C 78Y 80Y"
            ),
        },
    ]
}

fn half_window_ms(tier: u32) -> f64 {
    let freq = match tier { 0 => 5.0, 1 => 15.0, 2 => 30.0, 3 => 45.0, 4 => 60.0, 5 => 90.0, 6 => 120.0, _ => 240.0 };
    500.0 / freq
}

fn song_duration_ms(lv: &Level) -> f64 {
    let notes = chart_notes(lv);
    let last = notes.last().expect("chart has notes");
    last.beat * (60000.0 / lv.bpm) + half_window_ms(last.tier) + SONG_OUTRO_MS
}

fn note_midi(lv: &Level, deg: i32, octave: i32) -> i32 {
    let i = deg.rem_euclid(7) as usize;
    let o = octave + deg.div_euclid(7);
    lv.root + o * 12 + lv.scale[i]
}

fn freq(midi: f32) -> f32 {
    440.0 * 2.0_f32.powf((midi - 69.0) / 12.0)
}

fn hash_noise(seed: u32, n: u32) -> f32 {
    let mut x = n.wrapping_add(seed).wrapping_mul(0x9e37_79b9);
    x ^= x >> 15;
    x = x.wrapping_mul(0x85eb_ca6b);
    x ^= x >> 13;
    x = x.wrapping_mul(0xc2b2_ae35);
    x ^= x >> 16;
    (x as f32 / u32::MAX as f32) * 2.0 - 1.0
}

fn add_kick(buf: &mut [f32], amp: f32) {
    let n = (SR as f32 * 0.34) as usize;
    let mut phase = 0.0_f32;
    for i in 0..n.min(buf.len()) {
        let t = i as f32 / SR as f32;
        let f = 44.0 + 116.0 * (-t / 0.032).exp();
        phase += TAU * f / SR as f32;
        let env = (-t / 0.11).exp() * (1.0 - (-t / 0.002).exp());
        let click = if t < 0.006 { (1.0 - t / 0.006) * 0.25 } else { 0.0 };
        buf[i] += amp * (phase.sin() * env + click);
    }
}

fn add_snare(buf: &mut [f32], seed: u32, amp: f32, clap: bool) {
    let n = (SR as f32 * if clap { 0.22 } else { 0.2 }) as usize;
    let mut phase = 0.0_f32;
    for i in 0..n.min(buf.len()) {
        let t = i as f32 / SR as f32;
        let env = (-t / if clap { 0.055 } else { 0.075 }).exp();
        phase += TAU * 185.0 / SR as f32;
        let noise = hash_noise(seed, i as u32);
        let mut s = noise * env * 0.72;
        if clap {
            for tap in [0.0_f32, 0.011, 0.023] {
                if t >= tap {
                    let tt = t - tap;
                    s += noise * (-tt / 0.02).exp() * 0.28;
                }
            }
        } else {
            s += phase.sin() * env * 0.34;
        }
        buf[i] += amp * s;
    }
}

fn add_hat(buf: &mut [f32], seed: u32, amp: f32, open: bool) {
    let dur = if open { 0.16 } else { 0.045 };
    let n = (SR as f32 * dur) as usize;
    let mut prev_noise = 0.0_f32;
    for i in 0..n.min(buf.len()) {
        let t = i as f32 / SR as f32;
        let noise = hash_noise(seed, i as u32);
        let high = noise - prev_noise;
        prev_noise = noise;
        let env = (-t / if open { 0.085 } else { 0.016 }).exp() * (1.0 - (-t / 0.0008).exp());
        buf[i] += amp * high * env;
    }
}

fn add_crash(buf: &mut [f32], seed: u32, amp: f32) {
    let n = (SR as f32 * 1.4).min(buf.len() as f32) as usize;
    let mut low = 0.0_f32;
    for i in 0..n {
        let t = i as f32 / SR as f32;
        let noise = hash_noise(seed, i as u32);
        low += 0.18 * (noise - low);
        let metallic = (noise - low) * 0.7 + (t * 5230.0).sin() * 0.15 + (t * 7710.0).sin() * 0.11;
        let env = (-t / 0.55).exp() * (1.0 - (-t / 0.004).exp());
        buf[i] += amp * metallic * env;
    }
}

fn add_bass(buf: &mut [f32], midi: i32, amp: f32) {
    let f = freq(midi as f32);
    let n = buf.len();
    let attack = (0.006 * SR as f32) as usize;
    let release = (0.035 * SR as f32) as usize;
    let mut phase = 0.0_f32;
    let mut lp = 0.0_f32;
    let mut lp2 = 0.0_f32;
    let hold = n.saturating_sub(release);
    for i in 0..n {
        let mut env = 1.0_f32;
        if i < attack { env = i as f32 / attack as f32; }
        if i > hold { env *= (n - i) as f32 / release as f32; }
        env *= 0.72 + 0.28 * (-((i as f32) / SR as f32) / 0.16).exp();
        phase += TAU * f / SR as f32;
        let saw = 2.0 * (phase / TAU - (phase / TAU + 0.5).floor()) + 1.0;
        let sub = (phase * 0.5).sin();
        let raw = saw * 0.5 + sub * 0.6;
        lp += 0.11 * (raw - lp);
        lp2 += 0.11 * (lp - lp2);
        let click = if i < 140 { (1.0 - i as f32 / 140.0) * 0.35 } else { 0.0 };
        buf[i] += amp * env * (lp2 * 0.85 + click);
    }
}

fn add_pad(buf: &mut [f32], midi: i32, amp: f32, detune: f32) {
    let f0 = freq(midi as f32);
    let n = buf.len();
    let attack = (0.28 * SR as f32) as usize;
    let release = (0.55 * SR as f32) as usize;
    let hold = n.saturating_sub(release);
    let mut phases = [0.0_f32; 3];
    let freqs = [f0 * (1.0 - detune), f0, f0 * (1.0 + detune)];
    let mut lp = 0.0_f32;
    let mut lp2 = 0.0_f32;
    for i in 0..n {
        let mut env = 1.0_f32;
        if i < attack { env = i as f32 / attack as f32; }
        if i > hold { env *= ((n - i) as f32 / release as f32).max(0.0); }
        let mut saw = 0.0_f32;
        for k in 0..3 {
            phases[k] += TAU * freqs[k] / SR as f32;
            let p = phases[k] / TAU;
            saw += 2.0 * (p - (p + 0.5).floor()) + 1.0;
        }
        let tri = (phases[0] * 0.5).sin() * 0.5;
        let raw = saw / 3.0 * 0.45 + tri * 0.55;
        lp += 0.035 * (raw - lp);
        lp2 += 0.035 * (lp - lp2);
        buf[i] += amp * env * lp2;
    }
}

fn add_lead(buf: &mut [f32], midi: i32, amp: f32, decay: f32, bright: f32) {
    let f = freq(midi as f32);
    let n = buf.len();
    let attack = (0.004 * SR as f32) as usize;
    let release = (0.04 * SR as f32) as usize;
    let hold = n.saturating_sub(release);
    let mut p1 = 0.0_f32;
    let mut p2 = 0.0_f32;
    let mut p3 = 0.0_f32;
    let mut lp = 0.0_f32;
    for i in 0..n {
        let t = i as f32 / SR as f32;
        let mut env = (1.0 - (-(i as f32) / attack.max(1) as f32).exp()) * (-t / decay).exp();
        if i > hold { env *= (n - i) as f32 / release as f32; }
        p1 += TAU * f / SR as f32;
        p2 += TAU * (f * 1.004) / SR as f32;
        p3 += TAU * (f * 0.5) / SR as f32;
        let q1 = p1 / TAU;
        let q2 = p2 / TAU;
        let saw = (2.0 * (q1 - (q1 + 0.5).floor()) + 1.0) + (2.0 * (q2 - (q2 + 0.5).floor()) + 1.0);
        let sq = if (p1 % TAU) < std::f32::consts::PI { 1.0 } else { -1.0 };
        let sub = p3.sin();
        let raw = saw * 0.22 + sq * 0.16 * (0.4 + 0.6 * bright) + sub * 0.22;
        lp += (0.085 + bright * 0.16) * (raw - lp);
        buf[i] += amp * env * lp;
    }
}

fn add_arp(buf: &mut [f32], midi: i32, amp: f32, decay: f32) {
    let f = freq(midi as f32);
    let n = buf.len();
    let attack = (0.002 * SR as f32) as usize;
    let release = (0.03 * SR as f32) as usize;
    let hold = n.saturating_sub(release);
    let mut p = 0.0_f32;
    let mut p2 = 0.0_f32;
    for i in 0..n {
        let t = i as f32 / SR as f32;
        let mut env = (i.min(attack) as f32 / attack.max(1) as f32) * (-t / decay).exp();
        if i > hold { env *= (n - i) as f32 / release as f32; }
        p += TAU * f / SR as f32;
        p2 += TAU * f * 2.0 / SR as f32;
        let s = p.sin() * 0.65 + p2.sin() * 0.22 + (p * 0.5).sin() * 0.25;
        buf[i] += amp * env * s;
    }
}

fn mix_into(dst: &mut [f32], at: f64, src: &[f32]) {
    let start = (at.max(0.0) * SR as f64).round() as usize;
    if start >= dst.len() { return; }
    let n = src.len().min(dst.len() - start);
    for i in 0..n { dst[start + i] += src[i]; }
}

fn render_song(lv: &Level, duration_ms: f64) -> Vec<f32> {
    let sec_per_beat = 60.0 / lv.bpm;
    let bar_sec = sec_per_beat * 4.0;
    let step_sec = bar_sec / 16.0;
    let total_sec = duration_ms / 1000.0;
    let n_bars = (total_sec / bar_sec).ceil() as usize;
    let total_samples = (total_sec * SR as f64).round() as usize;
    let mut main = vec![0.0_f32; total_samples];
    let mut fx = vec![0.0_f32; total_samples];
    let lift_start = n_bars.saturating_sub(4);
    let seed = lv.seed;

    for bar in 0..n_bars {
        let bar_at = bar as f64 * bar_sec;
        if bar_at >= total_sec { break; }
        let chord_deg = lv.prog[bar % lv.prog.len()];
        let intro = bar == 0;
        let outro = bar + 1 == n_bars;
        let lift = bar >= lift_start && !outro;
        let chord_len = ((bar_sec - 0.02).max(0.1) * SR as f64) as usize;

        // Lush pad voicing under every bar.
        let pad_amp = if intro { 0.085 } else if lift { 0.065 } else { 0.07 };
        for (i, offset) in [0, 2, 4, 8].iter().enumerate() {
            let midi = note_midi(lv, chord_deg + offset, if i == 3 { 1 } else { 0 });
            let mut pad = vec![0.0_f32; chord_len];
            add_pad(&mut pad, midi, pad_amp, 0.0025 + i as f32 * 0.0006);
            mix_into(&mut main, bar_at, &pad);
        }

        // Drums.
        let pattern_steps: &[usize] = if intro { &[0, 8] } else { &[0, 4, 8, 12] };
        if !outro {
            for &s in pattern_steps {
                let at = bar_at + s as f64 * step_sec;
                let mut kick = vec![0.0_f32; (SR as f32 * 0.34) as usize];
                add_kick(&mut kick, if intro { 0.34 } else { 0.62 });
                mix_into(&mut main, at, &kick);
                if lv.bpm >= 120.0 && !intro && (s == 4 || s == 12) && bar % 2 == 0 {
                    let mut ghost = vec![0.0_f32; (SR as f32 * 0.2) as usize];
                    add_kick(&mut ghost, 0.22);
                    mix_into(&mut main, at + step_sec * 1.5, &ghost);
                }
            }
        }
        if !intro && !outro {
            for &s in &[4_usize, 12_usize] {
                let at = bar_at + s as f64 * step_sec;
                let clap = bar % 4 == 3;
                let mut snare = vec![0.0_f32; (SR as f32 * 0.22) as usize];
                add_snare(&mut snare, seed.wrapping_add(bar as u32 * 97 + s as u32), if clap { 0.28 } else { 0.34 }, clap);
                mix_into(&mut main, at, &snare);
            }
        }
        for s in 0..16 {
            let hat_on = if intro { s % 2 == 0 } else if lift { true } else { s % 2 == 0 || (s % 4 == 3 && bar % 2 == 1) };
            if !hat_on { continue; }
            let at = bar_at + s as f64 * step_sec;
            let open = lift && s % 4 == 2 && s % 8 != 0;
            let amp = match (lift, s % 4) {
                (true, 0) => 0.065,
                (true, 2) => 0.075,
                (true, _) => 0.032,
                (false, 0) => 0.055,
                (false, _) => 0.032,
            };
            let mut hat = vec![0.0_f32; (SR as f32 * if open { 0.16 } else { 0.045 }) as usize];
            add_hat(&mut hat, seed.wrapping_add((bar * 31 + s) as u32 * 131), amp, open);
            mix_into(&mut main, at, &hat);
        }
        if lift && bar + 1 == lift_start + 4 {
            for s in 12..16 {
                let at = bar_at + s as f64 * step_sec;
                let mut snare = vec![0.0_f32; (SR as f32 * 0.16) as usize];
                add_snare(&mut snare, seed.wrapping_add(bar as u32 * 977 + s as u32), 0.16 + s as f32 * 0.025, false);
                mix_into(&mut main, at, &snare);
            }
        }
        if bar % 8 == 0 || (outro && bar > 0) {
            let mut crash = vec![0.0_f32; (SR as f32 * 1.4) as usize];
            add_crash(&mut crash, seed.wrapping_add(bar as u32 * 17), if outro { 0.2 } else { 0.15 });
            mix_into(&mut main, bar_at, &crash);
        }

        // Bassline, syncopated 3-3-2 groove.
        if !outro {
            let bass_pattern: &[usize] = if intro { &[0, 8] } else if lift { &[0, 3, 6, 8, 11, 12, 14] } else { &[0, 3, 6, 8, 11, 14] };
            let root_midi = note_midi(lv, chord_deg, -2);
            for (pi, &s) in bass_pattern.iter().enumerate() {
                let at = bar_at + s as f64 * step_sec;
                let next_s = bass_pattern.get(pi + 1).copied().unwrap_or(16);
                let gap = (next_s - s) as f64 * step_sec;
                let dur = (gap * 0.88).clamp(0.07, 0.34);
                let mut note = if (pi == 3 || (lift && pi == 5)) && bar % 4 == 1 { root_midi + 12 } else { root_midi };
                if lift && pi == 4 { note = note_midi(lv, chord_deg + 2, -2); }
                if lift && pi == 6 { note = root_midi + 7; }
                let mut bass = vec![0.0_f32; (dur * SR as f64) as usize];
                add_bass(&mut bass, note, if intro { 0.24 } else { 0.38 });
                mix_into(&mut main, at, &bass);
            }
        }

        // Arpeggio sparkle in intro and lift.
        if intro || lift {
            let arp_steps: &[usize] = if intro { &[0, 2, 4, 6, 8, 10, 12, 14] } else { &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] };
            let chord_tones = [0, 2, 4, 7, 4, 2];
            for (idx, &s) in arp_steps.iter().enumerate() {
                let at = bar_at + s as f64 * step_sec;
                if at >= total_sec { break; }
                let deg = chord_deg + chord_tones[idx % chord_tones.len()];
                let midi = note_midi(lv, deg, 1);
                let mut arp = vec![0.0_f32; (step_sec * 1.45 * SR as f64) as usize];
                add_arp(&mut arp, midi, if intro { 0.10 } else { 0.085 }, 0.16);
                mix_into(&mut fx, at, &arp);
            }
        }

        // Lead melody: original motif transposed through each chord.
        if !intro && !outro {
            let motif = &lv.motif;
            let shift = if bar % 8 >= 6 { 7 } else if bar % 4 == 2 { -2 } else { 0 };
            for (idx, &(s, offset)) in motif.iter().enumerate() {
                let at = bar_at + s as f64 * step_sec;
                if at >= total_sec - 0.05 || (outro && at >= total_sec) { continue; }
                let deg = chord_deg + offset + shift;
                let oct = if lift { 1 } else { 1 };
                let midi = note_midi(lv, deg, oct);
                let next_s = motif.get(idx + 1).map(|x| x.0).unwrap_or_else(|| if s < 12 { s + 2 } else { 16 });
                let gap = ((next_s.max(s + 1) - s) as f64 * step_sec).clamp(0.08, 0.48);
                let mut lead = vec![0.0_f32; (gap * SR as f64) as usize];
                add_lead(&mut lead, midi, if lift { 0.17 } else { 0.15 }, 0.26 + if lift { 0.06 } else { 0.0 }, if lift { 0.75 } else { 0.5 });
                mix_into(&mut fx, at, &lead);
                if lift && idx % 3 == 0 {
                    let mut harm = vec![0.0_f32; (gap * SR as f64) as usize];
                    add_lead(&mut harm, midi + 12, 0.055, 0.22, 0.35);
                    mix_into(&mut fx, at + step_sec * 0.25, &harm);
                }
            }
        }
    }

    // Outro: resolve chord one last time and gently arpeggiate into the fade.
    let outro_at = (n_bars.saturating_sub(1)) as f64 * bar_sec;
    let final_deg = lv.prog[(n_bars - 1) % lv.prog.len()];
    for (i, offset) in [0, 2, 4, 8].iter().enumerate() {
        let midi = note_midi(lv, final_deg + offset, if i == 3 { 1 } else { 0 });
        let len = ((total_sec - outro_at).max(0.2) * SR as f64) as usize;
        let mut pad = vec![0.0_f32; len];
        add_pad(&mut pad, midi, 0.075, 0.003);
        mix_into(&mut main, outro_at, &pad);
    }

    // Dotted-eighth style stereo-less delay on lead/arp bus.
    let delay_len = ((step_sec * 3.0) * SR as f64).round() as usize;
    if delay_len > 0 && delay_len < fx.len() {
        let mut delay = vec![0.0_f32; delay_len];
        let mut ptr = 0usize;
        for i in 0..fx.len() {
            let delayed = delay[ptr];
            let input = fx[i];
            delay[ptr] = input + delayed * 0.30;
            fx[i] = input + delayed * 0.24;
            ptr += 1;
            if ptr == delay_len { ptr = 0; }
        }
    }

    // Mix, soft limit, normalize, and fade the last 250 ms.
    let mut out = vec![0.0_f32; total_samples];
    let mut peak = 0.0_f32;
    for i in 0..total_samples {
        let s = (main[i] * 0.78 + fx[i] * 1.0) * 0.92;
        let s = (s * 1.12).tanh() / 1.12_f32.tanh();
        out[i] = s;
        let a = s.abs();
        if a > peak { peak = a; }
    }
    let norm = if peak > 0.0001 { 0.9 / peak } else { 1.0 };
    let fade_in = (0.012 * SR as f32) as usize;
    let fade_out = (0.28 * SR as f32) as usize;
    for i in 0..total_samples {
        let mut gain = norm;
        if i < fade_in { gain *= i as f32 / fade_in as f32; }
        let remain = total_samples.saturating_sub(i);
        if remain < fade_out { gain *= remain as f32 / fade_out as f32; }
        out[i] = (out[i] * gain).clamp(-1.0, 1.0);
    }
    out
}

fn write_wav(path: &PathBuf, samples: &[f32]) -> Result<(), String> {
    let spec = WavSpec { channels: 1, sample_rate: SR, bits_per_sample: 16, sample_format: SampleFormat::Int };
    let mut writer = WavWriter::create(path, spec).map_err(|e| format!("create {}: {e}", path.display()))?;
    for &s in samples {
        let v = (s * i16::MAX as f32).round().clamp(i16::MIN as f32, i16::MAX as f32) as i16;
        writer.write_sample(v).map_err(|e| format!("write {}: {e}", path.display()))?;
    }
    writer.finalize().map_err(|e| format!("finalize {}: {e}", path.display()))
}

fn main() {
    let out_dir = std::env::args().nth(1).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("web/audio"));
    fs::create_dir_all(&out_dir).expect("create output directory");
    for lv in levels() {
        let duration_ms = song_duration_ms(&lv);
        let samples = render_song(&lv, duration_ms);
        let path = out_dir.join(format!("stage-{}.wav", lv.id));
        write_wav(&path, &samples).expect("write wav");
        println!(
            "stage-{}: {:.2}s, {} samples, {:.1} KB -> {}",
            lv.id,
            samples.len() as f64 / SR as f64,
            samples.len(),
            samples.len() as f64 * 2.0 / 1024.0,
            path.display()
        );
    }
}
