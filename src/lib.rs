use wasm_bindgen::prelude::*;
#[wasm_bindgen]
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Judgment { Miss=0, Weak=1, Good=2, Great=3, Perfect=4, FramePerfect=5 }
#[wasm_bindgen]
pub struct ScoreEngine { score:u64, combo:u32, max_combo:u32, hits:u32, judged:u32 }
#[wasm_bindgen]
impl ScoreEngine {
 #[wasm_bindgen(constructor)]
 pub fn new(_total:u32)->ScoreEngine{ScoreEngine{score:0,combo:0,max_combo:0,hits:0,judged:0}}
 pub fn judge(&mut self,error_ms:f64,tier:u8)->u8{
  let e=if error_ms.is_finite(){error_ms.abs()}else{f64::INFINITY};
  let frame=match tier{1=>1000.0/60.0/2.0,2=>1000.0/120.0/2.0,3=>1000.0/240.0/2.0,_=>0.0};
  let j=if frame>0.0&&e<=frame{Judgment::FramePerfect}else if e<=25.0{Judgment::Perfect}else if e<=50.0{Judgment::Great}else if e<=85.0{Judgment::Good}else if e<=125.0{Judgment::Weak}else{Judgment::Miss};
  self.judged+=1;
  let base=match j{Judgment::FramePerfect=>1200_u64,Judgment::Perfect=>1000,Judgment::Great=>750,Judgment::Good=>500,Judgment::Weak=>200,Judgment::Miss=>0};
  if base==0{self.combo=0}else{self.hits+=1;self.combo+=1;self.max_combo=self.max_combo.max(self.combo);self.score=self.score.saturating_add(base*(1+(self.combo/10).min(9) as u64))}
  j as u8
 }
 pub fn score(&self)->u64{self.score}
 pub fn combo(&self)->u32{self.combo}
 pub fn max_combo(&self)->u32{self.max_combo}
 pub fn hits(&self)->u32{self.hits}
 pub fn judged(&self)->u32{self.judged}
 pub fn accuracy(&self)->f64{if self.judged==0{100.0}else{self.hits as f64/self.judged as f64*100.0}}
 pub fn reset(&mut self,_total:u32){self.score=0;self.combo=0;self.max_combo=0;self.hits=0;self.judged=0;}
}
#[wasm_bindgen]
pub fn timing_window_half_ms(tier:u8)->f64{match tier{1=>1000.0/60.0/2.0,2=>1000.0/120.0/2.0,3=>1000.0/240.0/2.0,_=>25.0}}
