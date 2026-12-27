use wasm_bindgen::prelude::*;

#[wasm_bindgen]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Judgment { Miss, Weak, Good, Great, Perfect, FramePerfect }

#[wasm_bindgen]
pub struct ScoreEngine { score: u32, combo: u32, max_combo: u32, hits: u32, total: u32 }

#[wasm_bindgen]
impl ScoreEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(total: u32) -> ScoreEngine { ScoreEngine { score: 0, combo: 0, max_combo: 0, hits: 0, total } }
    pub fn judge(&mut self, error_ms: f64, tier: u8) -> u32 {
        let e = error_ms.abs();
        let frame = match tier { 1 => 1000.0/60.0/2.0, 2 => 1000.0/120.0/2.0, 3 => 1000.0/240.0/2.0, _ => 0.0 };
        let j = if frame > 0.0 && e <= frame { Judgment::FramePerfect }
            else if e <= 25.0 { Judgment::Perfect }
            else if e <= 50.0 { Judgment::Great }
            else if e <= 85.0 { Judgment::Good }
            else if e <= 125.0 { Judgment::Weak } else { Judgment::Miss };
        let base = match j { Judgment::FramePerfect => 1200, Judgment::Perfect => 1000, Judgment::Great => 750, Judgment::Good => 500, Judgment::Weak => 200, Judgment::Miss => 0 };
        if base == 0 { self.combo = 0; return 0; }
        self.hits += 1; self.combo += 1; self.max_combo = self.max_combo.max(self.combo);
        let multiplier = 1 + (self.combo / 10).min(9);
        let gained = base * multiplier; self.score += gained; gained
    }
    pub fn score(&self) -> u32 { self.score }
    pub fn combo(&self) -> u32 { self.combo }
    pub fn max_combo(&self) -> u32 { self.max_combo }
    pub fn accuracy(&self) -> f64 { if self.total == 0 { 0.0 } else { self.hits as f64 / self.total as f64 * 100.0 } }
    pub fn reset(&mut self, total: u32) { *self = ScoreEngine::new(total); }
}

#[wasm_bindgen]
pub fn timing_window_half_ms(tier: u8) -> f64 {
    match tier { 1 => 1000.0/60.0/2.0, 2 => 1000.0/120.0/2.0, 3 => 1000.0/240.0/2.0, _ => 25.0 }
}
