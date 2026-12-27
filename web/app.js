const LEVELS=[
{name:"First Contact",desc:"Learn to feel the pulse.",bpm:88,count:28,pass:80,tiers:[0]},
{name:"Steady Hand",desc:"A tighter rhythm. Stay centered.",bpm:104,count:36,pass:82,tiers:[0,1]},
{name:"Cross Current",desc:"Syncopation enters the signal.",bpm:122,count:44,pass:84,tiers:[0,1,2]},
{name:"Redline",desc:"Precision is everything.",bpm:144,count:52,pass:86,tiers:[1,2,3]},
{name:"The Limit",desc:"Your timing. Your limit.",bpm:166,count:64,pass:88,tiers:[1,2,3]}];
const $=s=>document.querySelector(s),screens=["home","levels","game"],WINDOWS=[25,1000/120,1000/240,1000/480],LABELS=["MISS","WEAK","GOOD","GREAT","PERFECT","FRAME PERFECT"];
function readSave(key,fallback){try{const raw=localStorage.getItem(key);return raw===null?fallback:JSON.parse(raw)}catch(_){return fallback}}
function writeSave(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch(e){console.warn("PULSES: progress could not be saved.",e);return false}}
const savedUnlocked=Number(readSave("pulses-unlocked",1));
let unlocked=Number.isFinite(savedUnlocked)?Math.max(1,Math.min(5,Math.floor(savedUnlocked))):1;
const savedBest=readSave("pulses-best",{});
let best=savedBest&&typeof savedBest==="object"&&!Array.isArray(savedBest)?Object.fromEntries(Object.entries(savedBest).filter(([k,v])=>/^\d+$/.test(k)&&Number(k)<LEVELS.length&&Number.isFinite(Number(v))&&Number(v)>=0).map(([k,v])=>[k,Number(v)])):{};
let level=0,notes=[],startPerf=0,playing=false,paused=false,finished=false,score=0,combo=0,maxCombo=0,hits=0,judged=0,ctx=null,master=null,sound=true,raf=0,scheduler=null,sources=[],wasmEngine=null,activeEngine=null,lastElapsed=0;
(async()=>{try{const wasm=await import("./pkg/pulses_core.js");await wasm.default();wasmEngine=new wasm.ScoreEngine(0)}catch(e){console.info("PULSES: JS scoring fallback active; build WASM for Rust scoring.",e)}})();
function show(id){screens.forEach(x=>$("#"+x).classList.toggle("active",x===id));$("#pause").classList.remove("show");$("#result").classList.remove("show")}
function renderLevels(){
 $("#levelList").innerHTML=LEVELS.map((l,i)=>'<button class="level-card" data-level="'+i+'" '+(i+1>unlocked?"disabled":"")+'><span class="level-num">0'+(i+1)+'</span><span><div class="level-name">'+l.name+(best[i]?" ✓":"")+'</div><div class="level-desc">'+l.desc+'</div></span><span class="level-bpm">'+l.bpm+' BPM ↗</span></button>').join("");
 $("#homeProgress").textContent=String(unlocked).padStart(2,"0")+"/05";
 document.querySelectorAll("[data-level]").forEach(b=>b.addEventListener("click",()=>startLevel(Number(b.dataset.level))));
}
function getAudio(){
 if(!ctx||ctx.state==="closed"){
  ctx=null;master=null;
  const AudioCtor=window.AudioContext||window.webkitAudioContext;
  if(!AudioCtor)return null;
  try{ctx=new AudioCtor();master=ctx.createGain();master.gain.value=.22;master.connect(ctx.destination)}
  catch(e){ctx=null;master=null;console.warn("PULSES: audio unavailable; continuing silently.",e);return null}
 }
 if(ctx.state==="suspended")ctx.resume().catch(e=>console.warn("PULSES: audio resume failed.",e));
 return ctx
}
function beep(at,freq,dur,vol){
 if(!sound||!ctx||!master||ctx.state!=="running")return;
 try{const o=ctx.createOscillator(),g=ctx.createGain();o.type="sine";o.frequency.value=freq;g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(vol,at+.006);g.gain.exponentialRampToValueAtTime(.0001,at+dur);o.connect(g).connect(master);o.start(at);o.stop(at+dur+.01);sources.push(o);o.onended=()=>{sources=sources.filter(x=>x!==o)}}
 catch(e){console.warn("PULSES: skipped an audio cue.",e)}
}
function stopScheduler(){if(scheduler!==null){clearTimeout(scheduler);scheduler=null}for(const s of sources){try{s.stop()}catch(_){}}sources=[];for(const n of notes)if(!n.hit&&!n.miss)n.sounded=false}
function chart(cfg){const beat=60000/cfg.bpm;return Array.from({length:cfg.count},(_,i)=>{const tier=cfg.tiers[Math.min(cfg.tiers.length-1,Math.floor(i/Math.max(1,cfg.count/cfg.tiers.length)))],sync=i>5&&i%7===4?beat*.5:0;return{t:1600+i*beat+sync,tier,hit:false,miss:false,sounded:false}}).sort((a,b)=>a.t-b.t)}
function scheduleAudio(){if(!playing||paused||!ctx||!sound)return;const elapsed=performance.now()-startPerf,now=ctx.currentTime;for(const n of notes){if(n.hit||n.miss||n.sounded)continue;const dt=n.t-elapsed;if(dt>=-25&&dt<=140){n.sounded=true;beep(now+Math.max(0,dt)/1000,[587,740,880,1046][n.tier],.045,.10)}}scheduler=setTimeout(()=>{scheduler=null;scheduleAudio()},25)}
function startLevel(i){
 if(!Number.isInteger(i)||i<0||i>=LEVELS.length||i>=unlocked)return;
 stopScheduler();level=i;notes=chart(LEVELS[i]);score=combo=maxCombo=hits=judged=0;
 activeEngine=wasmEngine;
 if(activeEngine)activeEngine.reset(0);
 finished=paused=false;playing=true;show("game");
 $("#levelEyebrow").textContent="LEVEL 0"+(i+1);$("#levelTitle").textContent=LEVELS[i].name.toUpperCase();
 $("#judgment").textContent="READY";$("#judgment").style.color="var(--cyan)";
 getAudio();startPerf=performance.now()+900;lastElapsed=-900;updateHud();cancelAnimationFrame(raf);loop();scheduleAudio()
}
function applyJudgment(note,error){let rank=note.tier>0&&error<=WINDOWS[note.tier]?5:error<=25?4:error<=50?3:error<=85?2:error<=125?1:0;if(activeEngine){rank=activeEngine.judge(error,note.tier);score=activeEngine.score();combo=activeEngine.combo();maxCombo=activeEngine.max_combo();hits=activeEngine.hits();judged=activeEngine.judged()}else{judged++;if(rank===0)combo=0;else{hits++;combo++;maxCombo=Math.max(maxCombo,combo);score+=[0,200,500,750,1000,1200][rank]*(1+Math.min(9,Math.floor(combo/10)))}}feedback(LABELS[rank],rank===0?"var(--red)":note.tier===3?"var(--red)":note.tier===2?"var(--orange)":note.tier===1?"var(--yellow)":"white");if(rank>0&&ctx&&ctx.state==="running")beep(ctx.currentTime,rank>=4?950:620,.04,.07)}
function judge(){if(!playing||paused||finished)return;const now=performance.now()-startPerf,n=notes.find(x=>!x.hit&&!x.miss);if(!n)return;const delta=now-n.t;if(delta< -130){feedback("EARLY","var(--muted)");return}if(delta>145)return;n.hit=true;applyJudgment(n,Math.abs(delta));updateHud();if(judged>=notes.length)endLevel()}
function feedback(s,c){$("#judgment").textContent=s;$("#judgment").style.color=c}
function updateHud(){const a=judged?hits/judged*100:100;$("#score").textContent=String(score).padStart(6,"0");$("#combo").textContent=combo+"×";$("#accuracy").textContent=a.toFixed(1)+"%"}
function endLevel(){if(finished)return;finished=true;playing=false;stopScheduler();cancelAnimationFrame(raf);const acc=notes.length?hits/notes.length*100:0,passed=acc>=LEVELS[level].pass;best[level]=Math.max(Number(best[level]||0),score);if(passed)unlocked=Math.max(unlocked,Math.min(5,level+2));writeSave("pulses-best",best);try{localStorage.setItem("pulses-unlocked",String(unlocked))}catch(e){console.warn("PULSES: unlock progress could not be saved.",e)}$("#resultEyebrow").textContent=passed?"LEVEL CLEARED":"SIGNAL LOST";$("#resultTitle").innerHTML=passed?"SIGNAL <em>STABLE.</em>":"KEEP <em>GOING.</em>";$("#resultScore").textContent=score.toLocaleString();$("#resultAccuracy").textContent=acc.toFixed(1)+"%";$("#resultCombo").textContent=maxCombo+"×";$("#resultMessage").textContent=passed?(level===4?"All five signals mastered. You reached the limit.":"Next frequency unlocked."):"Need "+LEVELS[level].pass+"% accuracy to pass this level.";$("#nextBtn").style.display=passed&&level<4?"block":"none";$("#nextBtn").disabled=!passed;$("#result").classList.add("show");renderLevels()}
function pause(){if(!playing||paused)return;lastElapsed=performance.now()-startPerf;paused=true;stopScheduler();cancelAnimationFrame(raf);$("#pause").classList.add("show")}
function resume(){if(!paused||!playing)return;paused=false;startPerf=performance.now()-lastElapsed;$("#pause").classList.remove("show");getAudio();loop();scheduleAudio()}
function loop(){if(!playing||paused)return;const now=performance.now()-startPerf;lastElapsed=now;for(const n of notes)if(!n.hit&&!n.miss&&now>n.t+125){n.miss=true;applyJudgment(n,999);updateHud()}if(judged>=notes.length){endLevel();return}draw(now);raf=requestAnimationFrame(loop)}
function draw(now){const c=$("#arena"),r=c.getBoundingClientRect(),d=Math.min(window.devicePixelRatio||1,2);if(!r.width||!r.height)return;if(c.width!==Math.round(r.width*d)||c.height!==Math.round(r.height*d)){c.width=Math.round(r.width*d);c.height=Math.round(r.height*d)}const g=c.getContext("2d");if(!g)return;const w=r.width,h=r.height,x=w/2,y=h/2;g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);g.strokeStyle="#1b2832";g.lineWidth=1;for(const z of[48,86,124]){g.beginPath();g.arc(x,y,z,0,Math.PI*2);g.stroke()}g.strokeStyle="#42d6c5";g.globalAlpha=.65;g.lineWidth=2;g.beginPath();g.arc(x,y,47,0,Math.PI*2);g.stroke();g.globalAlpha=1;for(const n of notes){if(n.hit||n.miss)continue;const dt=n.t-now;if(dt>1500||dt< -130)continue;const p=Math.max(0,Math.min(1,1-dt/1500)),rad=190-p*143;g.globalAlpha=Math.max(.18,1-p*.55);g.strokeStyle=["#fff","#e8c66a","#f59a38","#ff5263"][n.tier];g.lineWidth=2;g.beginPath();g.arc(x,y,rad,0,Math.PI*2);g.stroke();g.globalAlpha=1}}
function exitLevels(){stopScheduler();playing=false;paused=false;finished=false;cancelAnimationFrame(raf);renderLevels();show("levels")}
$("#discover").addEventListener("click",()=>{renderLevels();show("levels")});
document.querySelectorAll(".back-home").forEach(b=>b.addEventListener("click",()=>show("home")));
$("#hitBtn").addEventListener("pointerdown",e=>{e.preventDefault();judge()});$("#arena").addEventListener("pointerdown",e=>{e.preventDefault();judge()});
window.addEventListener("keydown",e=>{if(e.code==="Space"||e.code==="Enter"){e.preventDefault();if(!paused&&!e.repeat)judge()}if(e.code==="Escape"&&!e.repeat){if(paused)resume();else pause()}});
$("#pauseBtn").addEventListener("click",pause);$("#resumeBtn").addEventListener("click",resume);
$("#restartBtn").addEventListener("click",()=>{$("#pause").classList.remove("show");startLevel(level)});
$("#exitGame").addEventListener("click",exitLevels);$("#pauseExit").addEventListener("click",exitLevels);
$("#retryBtn").addEventListener("click",()=>{$("#result").classList.remove("show");startLevel(level)});
$("#resultLevels").addEventListener("click",()=>{$("#result").classList.remove("show");exitLevels()});
$("#nextBtn").addEventListener("click",()=>{if(level<4)startLevel(level+1);else{$("#result").classList.remove("show");renderLevels();show("levels")}});
$("#soundToggle").addEventListener("click",()=>{sound=!sound;$("#soundToggle").style.color=sound?"var(--cyan)":"var(--muted)";if(!sound)stopScheduler();else if(playing&&!paused)scheduleAudio()});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && playing && !paused) pause();
});
window.addEventListener("pagehide", () => {
  if (playing && !paused) pause();
});

renderLevels();
