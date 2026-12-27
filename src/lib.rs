use wasm_bindgen::prelude::*;
#[wasm_bindgen]
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Judgment { Miss=0, Weak=1, Good=2, Great=3, Perfect=4, FramePerfect=5 }
#[wasm_bindgen]
pub struct ScoreEngine { score:u32, combo:u32, max_combo:u32, hits:u32, judged:u32 }
#[wasm_bindgen]
impl ScoreEngine {
 #[wasm_bindgen(constructor)]
 pub fn new(_total:u32)->ScoreEngine{ScoreEngine{score:0,combo:0,max_combo:0,hits:0,judged:0}}
 pub fn judge(&mut self,error_ms:f64,tier:u8)->u8{
  let e=if error_ms.is_finite(){error_ms.abs()}else{f64::INFINITY};
  let frame=match tier{1=>1000.0/60.0/2.0,2=>1000.0/120.0/2.0,3=>1000.0/240.0/2.0,_=>0.0};
  let j=if frame>0.0&&e<=frame{Judgment::FramePerfect}else if e<=25.0{Judgment::Perfect}else if e<=50.0{Judgment::Great}else if e<=85.0{Judgment::Good}else if e<=125.0{Judgment::Weak}else{Judgment::Miss};
  self.judged+=1;
  let base=match j{Judgment::FramePerfect=>1200_u32,Judgment::Perfect=>1000,Judgment::Great=>750,Judgment::Good=>500,Judgment::Weak=>200,Judgment::Miss=>0};
  if base==0{self.combo=0}else{self.hits+=1;self.combo+=1;self.max_combo=self.max_combo.max(self.combo);self.score=self.score.saturating_add(base*(1+(self.combo/10).min(9)))}
  j as u8
 }
 pub fn score(&self)->u32{self.score}
 pub fn combo(&self)->u32{self.combo}
 pub fn max_combo(&self)->u32{self.max_combo}
 pub fn hits(&self)->u32{self.hits}
 pub fn judged(&self)->u32{self.judged}
 pub fn accuracy(&self)->f64{if self.judged==0{100.0}else{self.hits as f64/self.judged as f64*100.0}}
 pub fn reset(&mut self,_total:u32){self.score=0;self.combo=0;self.max_combo=0;self.hits=0;self.judged=0;}
}
#[wasm_bindgen]
pub fn timing_window_half_ms(tier:u8)->f64{match tier{1=>1000.0/60.0/2.0,2=>1000.0/120.0/2.0,3=>1000.0/240.0/2.0,_=>25.0}}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frame_perfect_windows_match_display_refresh_rates() {
        let mut engine = ScoreEngine::new(0);
        let windows = [
            (1, 1000.0 / 60.0 / 2.0),
            (2, 1000.0 / 120.0 / 2.0),
            (3, 1000.0 / 240.0 / 2.0),
        ];
        for (tier, window) in windows {
            assert_eq!(engine.judge(window, tier), Judgment::FramePerfect as u8);
            assert_eq!(engine.judge(window + 0.001, tier), Judgment::Perfect as u8);
        }
    }

    #[test]
    fn standard_and_fallback_judgment_boundaries_are_consistent() {
        let mut engine = ScoreEngine::new(0);
        assert_eq!(engine.judge(25.0, 0), Judgment::Perfect as u8);
        assert_eq!(engine.judge(25.001, 0), Judgment::Great as u8);
        assert_eq!(engine.judge(50.001, 0), Judgment::Good as u8);
        assert_eq!(engine.judge(85.001, 0), Judgment::Weak as u8);
        assert_eq!(engine.judge(125.001, 0), Judgment::Miss as u8);
    }

    #[test]
    fn invalid_timing_is_always_a_miss() {
        let mut engine = ScoreEngine::new(0);
        assert_eq!(engine.judge(f64::NAN, 1), Judgment::Miss as u8);
        assert_eq!(engine.judge(f64::INFINITY, 1), Judgment::Miss as u8);
        assert_eq!(engine.judged(), 2);
        assert_eq!(engine.hits(), 0);
        assert_eq!(engine.accuracy(), 0.0);
    }

    #[test]
    fn misses_reset_combo_but_preserve_max_combo() {
        let mut engine = ScoreEngine::new(0);
        for _ in 0..3 {
            engine.judge(0.0, 0);
        }
        engine.judge(999.0, 0);
        assert_eq!(engine.combo(), 0);
        assert_eq!(engine.max_combo(), 3);
        assert_eq!(engine.hits(), 3);
        assert_eq!(engine.judged(), 4);
    }

    #[test]
    fn reset_clears_all_score_state() {
        let mut engine = ScoreEngine::new(0);
        engine.judge(0.0, 0);
        engine.reset(0);
        assert_eq!(engine.score(), 0);
        assert_eq!(engine.combo(), 0);
        assert_eq!(engine.max_combo(), 0);
        assert_eq!(engine.hits(), 0);
        assert_eq!(engine.judged(), 0);
        assert_eq!(engine.accuracy(), 100.0);
    }
}
