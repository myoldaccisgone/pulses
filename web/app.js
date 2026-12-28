import init, { GameCore, RingTier } from "./pkg/pulses_core.js";

const $ = (id) => document.getElementById(id);
const screens = ["homeScreen","levelsScreen","gameScreen","resultScreen"];
const levels = [
  {name:"FIRST CONTACT",subtitle:"Find the pulse",bpm:88,notes:28,accuracy:80,tiers:[0],complexity:1,description:"A calm introduction to the central beat."},
  {name:"STEADY HAND",subtitle:"Hold your rhythm",bpm:104,notes:36,accuracy:82,tiers:[0,1],complexity:1.15,description:"A quicker tempo with your first frame-perfect windows."},
  {name:"CROSS CURRENT",subtitle:"Read the pattern",bpm:122,notes:44,accuracy:84,tiers:[0,1,2],complexity:1.35,description:"Faster pulses and tighter timing windows."},
  {name:"REDLINE",subtitle:"Precision under pressure",bpm:144,notes:52,accuracy:86,tiers:[1,2,3],complexity:1.6,description:"High-speed patterns. Every millisecond counts."},
  {name:"THE LIMIT",subtitle:"Master the timing",bpm:166,notes:64,accuracy:88,tiers:[1,2,3],complexity:1.9,description:"The final examination of timing and consistency."}
];
const tierInfo = [
  {name:"WHITE / STANDARD",color:"#ffffff",window:50,half:25},
  {name:"YELLOW / 60 HZ",color:"#e8c66a",window:1000/60,half:1000/120},
  {name:"ORANGE / 120 HZ",color:"#f59a38",window:1000/120,half:1000/240},
  {name:"RED / 240 HZ",color:"#ff5263",window:1000/240,half:1000/480}
];
let core, wasmReady=false, audioCtx=null, master=null, soundOn=true;
let currentLevel=0, notes=[], noteIndex=0, running=false, paused=false, startAt=0, beatMs=0, raf=0;
let lastJudgment="", toastTimer=0, hitFlash=0, levelStart=0;
let bests=JSON.parse(localStorage.getItem("pulses-bests")||"{}");
let unlocked=Math.max(1,Number(localStorage.getItem("pulses-unlocked")||1));
let fallbackStats={score:0,combo:0,maxCombo:0,hits:0,misses:0,framePerfects:0,totalError:0};

try { await init(); core = new GameCore(); wasmReady=true; } catch(e) { console.warn("WASM unavailable; using JS scoring fallback.",e); }
showScreen("homeScreen"); renderLevels();

function showScreen(id){screens.forEach(s=>$(s).classList.toggle("active",s===id));}
function renderLevels(){
  $("levelGrid").innerHTML="";
  levels.forEach((lv,i)=>{
    const open=i<unlocked, best=bests[i];
    const card=document.createElement("button"); card.className="level-card"; card.disabled=!open;
    card.innerHTML=`<span class="level-number">STAGE 0${i+1}</span><h3>${lv.name}</h3><p>${lv.description}</p><div class="level-meta"><span>${lv.bpm} BPM</span><span>${lv.notes} PULSES</span></div><span class="status">${open?(best?`BEST ${best.accuracy.toFixed(1)}%`:"AVAILABLE"):"LOCKED · CLEAR PREVIOUS"}</span>`;
    card.addEventListener("click",()=>startLevel(i)); $("levelGrid").appendChild(card);
  });
}
function ensureAudio(){
  if(!audioCtx){audioCtx=new (window.AudioContext||window.webkitAudioContext)();master=audioCtx.createGain();master.gain.value=soundOn?.22:0;master.connect(audioCtx.destination);}
  if(audioCtx.state==="suspended")audioCtx.resume();
}
function tone(freq,duration=.07,type="sine",volume=.5,when=null){
  if(!audioCtx||!soundOn)return;
  const t=when??audioCtx.currentTime,osc=audioCtx.createOscillator(),gain=audioCtx.createGain();
  osc.type=type;osc.frequency.setValueAtTime(freq,t);gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(volume,t+.006);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
  osc.connect(gain);gain.connect(master);osc.start(t);osc.stop(t+duration+.02);
}
function kick(t){tone(58,.12,"sine",.85,t);tone(110,.035,"triangle",.25,t+.005);}
function scheduleMusic(){
  if(!audioCtx||!running||paused)return;
  const elapsed=(audioCtx.currentTime-levelStart)/ (beatMs/1000);
  const beat=Math.floor(elapsed);
  if(beat>musicBeat){for(let b=musicBeat+1;b<=beat;b++){const t=levelStart+b*beatMs/1000;kick(t);if(b%2===1)tone(740,.035,"square",.12,t);if(b%4===2)tone(330,.09,"triangle",.12,t+.02);}musicBeat=beat;}
}
let musicBeat=-1;
function makeChart(lv){
  const chart=[];let time=1500;
  for(let i=0;i<lv.notes;i++){
    const tier=lv.tiers[Math.min(lv.tiers.length-1,Math.floor((i/lv.notes)*lv.tiers.length))];
    // Progressive syncopation: later stages occasionally place notes on subdivisions.
    const subdivision=lv.complexity>1.2 && i%7===4 ? .5 : (lv.complexity>1.6 && i%11===7 ? .75 : 1);
    time+=beatMs*subdivision;
    chart.push({time,tier,hit:false});
  }
  return chart;
}
function startLevel(index){
  currentLevel=index;const lv=levels[index];ensureAudio();
  core?.reset();fallbackStats={score:0,combo:0,maxCombo:0,hits:0,misses:0,framePerfects:0,totalError:0};
  beatMs=60000/lv.bpm;notes=makeChart(lv);noteIndex=0;running=true;paused=false;
  $("levelName").textContent=`LEVEL 0${index+1} / ${lv.name}`;$("bpmValue").textContent=lv.bpm;
  $("judgment").textContent="GET READY";$("timingText").textContent="FIRST PULSE INCOMING";
  showScreen("gameScreen");updateStats();renderProgress();
  // Audio clock is the master timeline; visual animation only interpolates it.
  const lead=audioCtx?audioCtx.currentTime+.9:0;levelStart=lead;startAt=performance.now()+900;musicBeat=-1;
  if(audioCtx){for(let b=0;b<4;b++){const t=lead+b*beatMs/1000;kick(t);if(b%2)tone(740,.04,"square",.12,t);}}
  cancelAnimationFrame(raf);raf=requestAnimationFrame(frame);
}
function frame(now){
  if(!running||paused)return;
  const elapsed=now-startAt;
  if(audioCtx)scheduleMusic();
  drawArena(now);
  while(noteIndex<notes.length && notes[noteIndex].time<elapsed-170){if(!notes[noteIndex].hit){registerMiss();notes[noteIndex].hit=true;}noteIndex++;}
  if(noteIndex>=notes.length && elapsed>notes[notes.length-1].time+500){finishLevel();return;}
  raf=requestAnimationFrame(frame);
}
const canvas=$("arena"),ctx=canvas.getContext("2d");
function resizeCanvas(){const r=canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);canvas.width=Math.max(1,Math.floor(r.width*d));canvas.height=Math.max(1,Math.floor(r.height*d));}
new ResizeObserver(resizeCanvas).observe(canvas);
function drawArena(now){
  const w=canvas.width,h=canvas.height,cx=w/2,cy=h/2,r=Math.min(w,h)*.31,dpr=Math.min(devicePixelRatio||1,2);
  ctx.clearRect(0,0,w,h);
  // Subtle radial grid.
  for(let i=1;i<=4;i++){ctx.beginPath();ctx.arc(cx,cy,r*i/4,0,Math.PI*2);ctx.strokeStyle=`rgba(120,160,175,${.045+i*.009})`;ctx.lineWidth=1*dpr;ctx.stroke();}
  for(let a=0;a<12;a++){const ang=a*Math.PI/6;ctx.beginPath();ctx.moveTo(cx+Math.cos(ang)*r*.92,cy+Math.sin(ang)*r*.92);ctx.lineTo(cx+Math.cos(ang)*r*1.08,cy+Math.sin(ang)*r*1.08);ctx.strokeStyle="#25333d";ctx.stroke();}
  const active=notes.slice(noteIndex,noteIndex+4).filter(n=>!n.hit);
  active.forEach(n=>{
    const dt=n.time-(now-startAt),progress=1-dt/1900,rad=r*(1.75-progress*.75),color=tierInfo[n.tier].color;
    if(progress>-0.15&&progress<1.1){ctx.beginPath();ctx.arc(cx,cy,rad,0,Math.PI*2);ctx.strokeStyle=color;ctx.globalAlpha=Math.max(.08,1-progress*.85);ctx.lineWidth=(2.3+(1-progress)*1.2)*dpr;ctx.shadowColor=color;ctx.shadowBlur=13*dpr;ctx.stroke();ctx.shadowBlur=0;ctx.globalAlpha=1;}
  });
  // Central target ring.
  ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.strokeStyle="#42d6c5";ctx.lineWidth=2*dpr;ctx.shadowColor="#42d6c5";ctx.shadowBlur=18*dpr;ctx.stroke();ctx.shadowBlur=0;
  ctx.beginPath();ctx.arc(cx,cy,5*dpr,0,Math.PI*2);ctx.fillStyle="#42d6c5";ctx.fill();
  if(hitFlash>0){ctx.beginPath();ctx.arc(cx,cy,r+hitFlash*18*dpr,0,Math.PI*2);ctx.strokeStyle=`rgba(66,214,197,${hitFlash*.4})`;ctx.lineWidth=2*dpr;ctx.stroke();hitFlash=Math.max(0,hitFlash-.04);}
}
function inputHit(){
  if(!running||paused)return;
  const elapsed=performance.now()-startAt;
  while(noteIndex<notes.length && notes[noteIndex].hit) noteIndex++;
  const idx=noteIndex;
  const candidate=notes[idx];
  if(!candidate){showJudgment("SESSION ENDING","NO PULSES LEFT","#42d6c5");return;}
  const offset=elapsed-candidate.time;
  if(Math.abs(offset)>170){showJudgment("OFF BEAT","TOO EARLY / LATE","#ff5263");tone(150,.08,"sawtooth",.18);return;}
  candidate.hit=true;
  const label=judge(offset,candidate.tier);
  const color=label==="MISS"?"#ff5263":tierInfo[candidate.tier].color;
  showJudgment(label,`${offset<0?"EARLY":"LATE"} · ${Math.abs(offset).toFixed(1)} MS`,color);
  hitFlash=1;updateStats();renderProgress();
  tone(label==="FRAME PERFECT"?1050:label==="PERFECT"?880:label==="MISS"?130:660,.055,label==="MISS"?"sawtooth":"sine",.18);
}
function judge(offset,tier){
  if(wasmReady){return core.judge(offset,tier===0?RingTier.Standard:tier===1?RingTier.Hz60:tier===2?RingTier.Hz120:RingTier.Hz240);}
  const s=fallbackStats,e=Math.abs(offset),window=tierInfo[tier].half;
  let label,base;
  if(e<=window){label="FRAME PERFECT";base=1200;s.framePerfects++;}
  else if(e<=25){label="PERFECT";base=1000;}else if(e<=50){label="GREAT";base=750;}else if(e<=85){label="GOOD";base=500;}else if(e<=125){label="WEAK";base=200;}else{return registerMiss(),"MISS";}
  s.hits++;s.combo++;s.maxCombo=Math.max(s.maxCombo,s.combo);s.totalError+=e;s.score+=base*(1+Math.min(9,Math.floor(s.combo/10)));return label;
}
function registerMiss(){if(wasmReady){core.judge(999, RingTier.Standard);}else{fallbackStats.misses++;fallbackStats.combo=0;}updateStats();renderProgress();}
function stats(){if(wasmReady)return {score:core.score(),combo:core.combo(),maxCombo:core.max_combo(),hits:core.hits(),misses:core.misses(),framePerfects:core.frame_perfects(),accuracy:core.accuracy()};const s=fallbackStats,total=s.hits+s.misses;return {...s,accuracy:total?s.hits/total*100:100};}
function updateStats(){const s=stats();$("scoreValue").textContent=String(s.score).padStart(6,"0");$("comboValue").innerHTML=`${s.combo}<span>x</span>`;$("accuracyValue").innerHTML=`${s.accuracy.toFixed(1)}<span>%</span>`;}
function renderProgress(){const s=stats(),done=s.hits+s.misses,total=levels[currentLevel].notes;$("progressText").textContent=`${Math.min(done,total)} / ${total}`;$("progressBar").style.width=`${Math.min(100,done/total*100)}%`;const next=notes.slice(noteIndex).find(n=>!n.hit);$("tierLabel").textContent=next?tierInfo[next.tier].name:"—";}
function showJudgment(title,detail,color){$("judgment").textContent=title;$("judgment").style.color=color;$("timingText").textContent=detail;}
function finishLevel(){
  running=false;cancelAnimationFrame(raf);const s=stats(),lv=levels[currentLevel],passed=s.accuracy>=lv.accuracy;
  const previous=bests[currentLevel];if(!previous||s.score>previous.score)bests[currentLevel]={score:s.score,accuracy:s.accuracy,maxCombo:s.maxCombo};
  if(passed&&currentLevel+1<levels.length)unlocked=Math.max(unlocked,currentLevel+2);
  localStorage.setItem("pulses-bests",JSON.stringify(bests));localStorage.setItem("pulses-unlocked",String(unlocked));
  $("resultKicker").textContent=passed?"LEVEL CLEARED":"LEVEL FAILED";$("resultTitle").textContent=passed?(currentLevel===4?"YOU MASTERED IT.":"STAGE COMPLETE."):"KEEP PRACTICING.";
  $("resultMessage").textContent=passed?`You cleared ${lv.name.toLowerCase()} with ${s.accuracy.toFixed(1)}% accuracy.`:`You need ${lv.accuracy}% accuracy to pass. Your run reached ${s.accuracy.toFixed(1)}%.`;
  $("resultScore").textContent=s.score.toLocaleString();$("resultAccuracy").textContent=`${s.accuracy.toFixed(1)}%`;$("resultCombo").textContent=`${s.maxCombo}x`;
  $("nextButton").style.display=passed&&currentLevel<4?"inline-block":"none";$("nextButton").textContent=currentLevel===3?"FINAL LEVEL ↗":"NEXT LEVEL ↗";
  showScreen("resultScreen");renderLevels();
}
function togglePause(){
  if(!running)return;paused=!paused;
  if(paused){cancelAnimationFrame(raf);$("pauseButton").textContent="▶";$("judgment").textContent="PAUSED";if(audioCtx)master.gain.setTargetAtTime(0,audioCtx.currentTime,.03);}
  else{const shift=performance.now()-pauseAt;startAt+=shift;if(audioCtx){levelStart+=shift/1000;master.gain.setTargetAtTime(soundOn?.22:0,audioCtx.currentTime,.03);}pauseAt=0;$("pauseButton").textContent="Ⅱ";raf=requestAnimationFrame(frame);}
  if(paused)pauseAt=performance.now();
}
let pauseAt=0;
function exitGame(){running=false;paused=false;cancelAnimationFrame(raf);if(audioCtx)master.gain.setTargetAtTime(soundOn?.22:0,audioCtx.currentTime,.03);renderLevels();showScreen("levelsScreen");}
function showToast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),1800);}

$("levelsButton").onclick=()=>{renderLevels();showScreen("levelsScreen");};
$("homeButton").onclick=()=>showScreen("homeScreen");
$("startButton").onclick=()=>{renderLevels();showScreen("levelsScreen");};
$("howButton").onclick=()=>$("howModal").classList.add("open");
$("closeModal").onclick=()=>$("howModal").classList.remove("open");
$("howModal").onclick=e=>{if(e.target.id==="howModal")$("howModal").classList.remove("open");};
$("exitButton").onclick=exitGame;$("pauseButton").onclick=togglePause;$("hitButton").onclick=inputHit;
$("nextButton").onclick=()=>startLevel(Math.min(4,currentLevel+1));
$("retryButton").onclick=()=>startLevel(currentLevel);
$("resultLevelsButton").onclick=()=>{renderLevels();showScreen("levelsScreen");};
$("soundToggle").onclick=()=>{soundOn=!soundOn;if(master)master.gain.setTargetAtTime(soundOn?.22:0,audioCtx.currentTime,.03);$("soundToggle").style.opacity=soundOn?"1":".4";showToast(soundOn?"SOUND ENABLED":"SOUND MUTED");};
window.addEventListener("keydown",e=>{if(["Space","Enter"].includes(e.code)){if(e.repeat)return;e.preventDefault();inputHit();}if(e.code==="Escape"&&running)togglePause();});
window.addEventListener("blur",()=>{if(running&&!paused)togglePause();});

canvas.addEventListener("pointerdown", (e)=>{ if(e.target!==$("hitButton")) inputHit(); });
