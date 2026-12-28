use wasm_bindgen::prelude::*;

#[wasm_bindgen]
#[derive(Clone, Copy)]
pub enum RingTier { Standard = 0, Hz60 = 1, Hz120 = 2, Hz240 = 3 }

impl RingTier {
    fn half_window_ms(self) -> f64 {
        match self {
            RingTier::Standard => 25.0,
            RingTier::Hz60 => 1000.0 / 120.0,
            RingTier::Hz120 => 1000.0 / 240.0,
            RingTier::Hz240 => 1000.0 / 480.0,
        }
    }
}

#[wasm_bindgen]
pub struct GameCore {
    score: u64, combo: u32, max_combo: u32,
    hits: u32, misses: u32, total_error: f64, frame_perfects: u32,
}

#[wasm_bindgen]
impl GameCore {
    #[wasm_bindgen(constructor)]
    pub fn new() -> GameCore {
        GameCore { score: 0, combo: 0, max_combo: 0, hits: 0, misses: 0, total_error: 0.0, frame_perfects: 0 }
    }
    pub fn reset(&mut self) {
        self.score=0; self.combo=0; self.max_combo=0; self.hits=0; self.misses=0; self.total_error=0.0; self.frame_perfects=0;
    }
    // Negative offset = early, positive offset = late.
    pub fn judge(&mut self, offset_ms: f64, tier: RingTier) -> String {
        let error = offset_ms.abs();
        let (label, base) = if error <= tier.half_window_ms() {
            self.frame_perfects += 1; ("FRAME PERFECT", 1200u64)
        } else if error <= 25.0 { ("PERFECT", 1000)
        } else if error <= 50.0 { ("GREAT", 750)
        } else if error <= 85.0 { ("GOOD", 500)
        } else if error <= 125.0 { ("WEAK", 200)
        } else {
            self.misses += 1; self.combo = 0; return "MISS".to_string();
        };
        self.hits += 1; self.combo += 1; self.max_combo = self.max_combo.max(self.combo);
        self.total_error += error;
        let multiplier = 1 + (self.combo / 10).min(9) as u64;
        self.score += base * multiplier;
        label.to_string()
    }
    pub fn score(&self) -> u64 { self.score }
    pub fn combo(&self) -> u32 { self.combo }
    pub fn max_combo(&self) -> u32 { self.max_combo }
    pub fn hits(&self) -> u32 { self.hits }
    pub fn misses(&self) -> u32 { self.misses }
    pub fn frame_perfects(&self) -> u32 { self.frame_perfects }
    pub fn accuracy(&self) -> f64 {
        let total = self.hits + self.misses;
        if total == 0 { 100.0 } else { self.hits as f64 / total as f64 * 100.0 }
    }
    pub fn average_error(&self) -> f64 {
        if self.hits == 0 { 0.0 } else { self.total_error / self.hits as f64 }
    }
    pub fn ring_window_ms(tier: RingTier) -> f64 { tier.half_window_ms() * 2.0 }
}
