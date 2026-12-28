const LEVELS=[
 {name:"First Contact",desc:"Learn to feel the pulse.",bpm:96,bars:22,pattern:[0,1,2,3,4,5,6,7]},
 {name:"Steady Hand",desc:"An awkward rhythm. Stay centered.",bpm:108,bars:26,pattern:[0,1.5,2.5,3,4,5.5,6.5,7]},
 {name:"Cross Current",desc:"Syncopation enters the signal.",bpm:120,bars:30,pattern:[0,1,2,2.5,3.5,4,5,6,6.5,7],accents:[[.3,1],[.68,1]]},
 {name:"Redline",desc:"Precision is everything.",bpm:132,bars:34,pattern:[0,0.5,1.5,2,3,4,5,5.5,6.5,7],accents:[[.22,1],[.72,1],[.38,2],[.82,2]]},
 {name:"The Limit",desc:"Your timing. Your limit.",bpm:144,bars:38,pattern:[0,0.5,1,2,2.5,3,4,4.5,5,6,6.5,7],accents:[[.18,1],[.78,1],[.32,2],[.52,2],[.42,3],[.88,3]]}];
LEVELS.forEach((l,i)=>{l.seed=i});
const $=s=>document.querySelector(s),screens=["home","levels","game"],TIER=["#F2F0E9","#F0C95A","#FF9440","#FF5161"],TIER_LABEL=["perfect","60 Hz","120 Hz","240 Hz"],WINDOW_HALF=[100,1000/60/2,1000/120/2,1000/240/2];
const reduceMotion=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function readSave(key,fallback){try{const raw=localStorage.getItem(key);return raw===null?fallback:JSON.parse(raw)}catch(_){return fallback}}
function writeSave(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch(e){console.warn("PULSES: progress could not be saved.",e);return false}}
const savedUnlocked=Number(readSave("pulses-unlocked",1));
let unlocked=Number.isFinite(savedUnlocked)?Math.max(1,Math.min(5,Math.floor(savedUnlocked))):1;
const savedBest=readSave("pulses-best-ring",{});
let best=savedBest&&typeof savedBest==="object"&&!Array.isArray(savedBest)?Object.fromEntries(Object.entries(savedBest).filter(([k,v])=>/^\d+$/.test(k)&&Number(k)<LEVELS.length&&Number.isFinite(Number(v))&&Number(v)>=0).map(([k,v])=>[k,Number(v)])):{};
let level=0,session=null,startPerf=0,playing=false,paused=false,finished=false,ctx=null,master=null,sound=true,raf=0,lastElapsed=0,hitFx=null,core=null,runToken=0,autoRetry=readSave("pulses-auto-retry",false)===true,autoRetryTimer=0;

const SONG_DB="pulses-audio",SONG_STORE="songs",SONG_VER=2,SR=22050,PREROLL_MS=700;
const memSongs=new Map();let songDbPromise=null,songBuffer=null,songSrc=null;

(async()=>{try{const wasm=await import("./pkg/pulses_core.js");await wasm.default();core=wasm}catch(e){console.info("PULSES: Rust core not loaded; using the JS fallback.",e)}})();
if(screen.orientation&&screen.orientation.lock){try{screen.orientation.lock("landscape").catch(()=>{})}catch(_){}}

function fmtTime(ms){const s=Math.max(0,Math.round(ms/1000));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0")}
function levelDuration(l){return l.bars*4*60000/l.bpm}
function countNotes(bars,pattern){const end=bars*4-4;let n=0;for(let ph=4;ph<end-1e-9;ph+=8)for(const p of pattern)if(ph+p<end-1e-9)n++;return n}
function songFrames(l){return Math.round(levelDuration(l)/1000*SR)}
function songBytes(l){return 44+songFrames(l)}
function songId(i){const l=LEVELS[i];return "song-v"+SONG_VER+"-"+i+"-"+l.bpm+"-"+l.bars+"-"+l.seed+"-"+l.pattern.join("_")}
function songFile(i){return "song-0"+(i+1)+".wav"}

class FallbackSession{
 constructor(bpm,bars,tiers,pattern){
  bpm=Number.isFinite(bpm)?Math.min(600,Math.max(1,bpm)):60;
  bars=Math.max(1,Math.min(512,Math.floor(Number(bars)||1)));
  this.beat=60000/bpm;
  const tIn=Array.from(tiers&&tiers.length?tiers:[0]);
  const clean=Array.from(pattern||[]).filter(x=>Number.isFinite(x)&&x>=0&&x<8).sort((a,b)=>a-b);
  const end=bars*4-4;this.times=[];
  for(let ph=4;ph<end-1e-9;ph+=8)for(const p of clean){const b=ph+p;if(b<end-1e-9)this.times.push(b*this.beat)}
  this.durationMs=bars*4*this.beat;
  if(tIn.length===this.times.length)this.tierList=tIn.slice();
  else{const span=Math.max(1,this.times.length/tIn.length);this.tierList=this.times.map((_,i)=>tIn[Math.min(tIn.length-1,Math.floor(i/span))])}
  this.cursor=0;this._score=0;this._hits=0;this._failed=false;this._li=-1;this._ld=0;this._lh=0;
 }
 len(){return this.times.length}time(i){return i<this.times.length?this.times[i]:NaN}tier(i){return this.tierList[i]??0}
 duration_ms(){return this.durationMs}
 progress(now){return Number.isFinite(now)&&this.durationMs>0?Math.min(100,Math.max(0,now/this.durationMs*100)):0}
 done(now){return Number.isFinite(now)&&!this.failed()&&now>=this.durationMs}
 failed(){return this._failed}
 next_index(){return this.cursor}last_index(){return this._li}last_delta(){return this._ld}last_half(){return this._lh}
 _fail(delta,half){this._li=this.cursor;this._ld=delta;this._lh=half;this._failed=true}
 tap(now){
  if(this.failed())return -1;
  if(this.cursor>=this.times.length)return -1;
  const t=this.times[this.cursor],half=WINDOW_HALF[this.tierList[this.cursor]??0]??WINDOW_HALF[0];
  if(!Number.isFinite(now)){this._fail(NaN,half);return 0}
  const d=now-t;
  if(Math.abs(d)<=half){
   this._hits++;this._score+=Math.round(200+800*(1-Math.min(1,Math.abs(d)/half)));
   this._li=this.cursor;this._ld=d;this._lh=half;this.cursor++;return 1;
  }
  this._fail(d,half);return 0;
 }
 tick(now){
  if(this.failed()||!Number.isFinite(now))return 0;
  if(this.cursor<this.times.length){
   const t=this.times[this.cursor],half=WINDOW_HALF[this.tierList[this.cursor]??0]??WINDOW_HALF[0];
   if(now>t+half){this._fail(now-t,half);return 1}
  }
  return 0;
 }
 score(){return this._score}hits(){return this._hits}
}
function levelTiers(l){
 const n=countNotes(l.bars,l.pattern),t=new Uint8Array(n);
 if(l.accents)for(const [frac,tier] of l.accents)t[Math.max(0,Math.min(n-1,Math.round(frac*(n-1))))]=tier;
 return t;
}
function newSession(cfg){
 const tiers=levelTiers(cfg);
 if(core&&core.Session)return new core.Session(cfg.bpm,cfg.bars,tiers,new Float64Array(cfg.pattern));
 return new FallbackSession(cfg.bpm,cfg.bars,tiers,cfg.pattern);
}
function approachMs(){return core&&core.approach_ms?core.approach_ms():1500}

function show(id){
 screens.forEach(x=>$("#"+x).classList.toggle("active",x===id));
 $("#pause").classList.remove("show");$("#result").classList.remove("show");
}
function renderLevels(){
 $("#levelList").innerHTML=LEVELS.map((l,i)=>{
  const locked=i+1>unlocked,cleared=Number(best[i])>0||unlocked>i+1,mark=locked?"—":cleared?"✓":"→";
  const result=cleared?"best "+Number(best[i]||0).toLocaleString():"one miss ends the run";
  return '<button class="level-row" type="button" data-level="'+i+'" '+(locked?"disabled":"")+'>'+
   '<span class="level-num">0'+(i+1)+'</span>'+
   '<span class="level-info"><span class="level-name">'+l.name+'</span><span class="level-desc">'+l.desc+'</span></span>'+
   '<span class="level-meta"><b>'+l.bpm+' bpm · '+fmtTime(levelDuration(l))+'</b>'+result+'</span>'+
   '<span class="level-mark" aria-hidden="true">'+mark+'</span></button>';
 }).join("");
 $("#homeProgress").textContent=unlocked+" of 5 unlocked";
 document.querySelectorAll("[data-level]").forEach(b=>b.addEventListener("click",()=>startLevel(Number(b.dataset.level))));
}

function getAudio(){
 if(!ctx||ctx.state==="closed"){
  ctx=null;master=null;
  const AudioCtor=window.AudioContext||window.webkitAudioContext;
  if(!AudioCtor)return null;
  try{
   ctx=new AudioCtor();master=ctx.createGain();master.gain.value=.8;master.connect(ctx.destination);
  }catch(e){ctx=null;master=null;console.warn("PULSES: audio unavailable; continuing silently.",e);return null}
 }
 if(ctx.state==="suspended")ctx.resume().catch(e=>console.warn("PULSES: audio resume failed.",e));
 return ctx;
}

// ---- Song files: Rust synth -> WAV -> IndexedDB cache ----
function idb(){
 if(!songDbPromise){
  songDbPromise=new Promise((res,rej)=>{
   if(!window.indexedDB)return rej(new Error("no indexedDB"));
   const r=indexedDB.open(SONG_DB,1);
   r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(SONG_STORE))r.result.createObjectStore(SONG_STORE)};
   r.onsuccess=()=>res(r.result);
   r.onerror=()=>rej(r.error||new Error("indexedDB open failed"));
   r.onblocked=()=>rej(new Error("indexedDB blocked"));
  });
 }
 return songDbPromise;
}
async function storeGet(id){
 try{
  const db=await idb();
  return await new Promise((res,rej)=>{const q=db.transaction(SONG_STORE,"readonly").objectStore(SONG_STORE).get(id);q.onsuccess=()=>res(q.result||null);q.onerror=()=>rej(q.error)});
 }catch(e){return null}
}
async function storePut(id,blob){
 try{
  const db=await idb();
  await new Promise((res,rej)=>{const tx=db.transaction(SONG_STORE,"readwrite");tx.objectStore(SONG_STORE).put(blob,id);tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error||new Error("tx error"));tx.onabort=()=>rej(tx.error||new Error("tx aborted"))});
  return true;
 }catch(e){console.warn("PULSES: song cache write failed.",e);return false}
}
function writeWav(buf,frames,sr){
 const v=new DataView(buf),str=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
 str(0,"RIFF");v.setUint32(4,36+frames,true);str(8,"WAVE");str(12,"fmt ");
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);
 v.setUint32(28,sr,true);v.setUint16(32,1,true);v.setUint16(34,8,true);
 str(36,"data");v.setUint32(40,frames,true);
}
function memRemember(id,buf){
 memSongs.delete(id);memSongs.set(id,buf);
 while(memSongs.size>2){const first=memSongs.keys().next().value;memSongs.delete(first)}
}
async function prepareSong(i,onUpdate){
 const l=LEVELS[i],id=songId(i);
 if(memSongs.has(id)){onUpdate({phase:"cache",frac:1});return memSongs.get(id)}
 onUpdate({phase:"check",frac:0});
 const cached=await storeGet(id);
 if(cached){
  try{
   const buf=await cached.arrayBuffer();
   if(buf.byteLength>44){memRemember(id,buf);onUpdate({phase:"cache",frac:1});return buf}
  }catch(e){console.warn("PULSES: cached song could not be read; re-rendering.",e)}
 }
 if(!core||!core.SongSynth){onUpdate({phase:"silent",frac:1});return null}
 onUpdate({phase:"render",frac:0});
 const synth=new core.SongSynth(l.bpm,l.bars,l.seed,new Float64Array(l.pattern));
 const sr=synth.sample_rate(),total=synth.total_frames();
 const wav=new ArrayBuffer(44+total);writeWav(wav,total,sr);
 const pcm=new Uint8Array(wav,44,total);
 const chunk=sr;
 for(let f=0;f<total;f+=chunk){
  pcm.set(synth.render(Math.min(chunk,total-f)),f);
  onUpdate({phase:"render",frac:Math.min(.96,(f+chunk)/total*.96)});
  await new Promise(r=>setTimeout(r,0));
 }
 try{synth.free()}catch(_){}
 onUpdate({phase:"save",frac:.98});
 await storePut(id,new Blob([wav],{type:"audio/wav"}));
 memRemember(id,wav);
 onUpdate({phase:"ready",frac:1});
 return wav;
}

// ---- Splash rundown ----
let splashWasCached=false;
function splashOpen(i){
 const l=LEVELS[i];
 splashWasCached=false;
 $("#splashEyebrow").textContent="Level 0"+(i+1);
 $("#splashTitle").textContent=l.name;
 $("#splashMeta").textContent=l.bpm+" bpm · "+fmtTime(levelDuration(l))+" · "+countNotes(l.bars,l.pattern)+" pulses";
 $("#rdFile").textContent=songFile(i);
 $("#rdSource").textContent="device cache";
 $("#rdSize").textContent=(songBytes(l)/1048576).toFixed(1)+" MB";
 $("#splashStatus").textContent="Checking cache…";
 $("#splashPct").textContent="0%";
 $("#splashFill").style.transform="scaleX(0)";
 $("#splash").classList.add("show");
}
function hideSplash(){$("#splash").classList.remove("show")}
function splashUpdate(i,st){
 const frac=Math.max(0,Math.min(1,Number.isFinite(st.frac)?st.frac:0));
 let source="device cache",status="Checking cache…";
 switch(st.phase){
  case "check":break;
  case "cache":splashWasCached=true;source="device cache";status="Loaded from cache";break;
  case "render":source="generating locally";status="Rendering song file…";break;
  case "save":source="generating locally";status="Saving to cache…";break;
  case "decode":source=splashWasCached?"device cache":"saved to cache";status="Loading audio…";break;
  case "silent":source="unavailable";status="Audio unavailable · silent run";break;
  case "ready":source=splashWasCached?"device cache":"saved to cache";status="Ready";break;
 }
 $("#rdSource").textContent=source;
 $("#splashStatus").textContent=status;
 const pct=st.phase==="ready"||st.phase==="cache"||st.phase==="silent"?100:Math.round(frac*100);
 $("#splashPct").textContent=pct+"%";
 $("#splashFill").style.transform="scaleX("+(pct/100)+")";
}

// ---- Playback ----
let songWhen=0,songOff=0,songLive=false;
const AUDIO_LEAD=0.03;
function stopSong(){if(songSrc){try{songSrc.stop()}catch(_){}songSrc=null}songLive=false}
// The real audio output clock: which context time is being heard at which
// performance time. getOutputTimestamp reports the device-level pair; the
// output/base latency is the fallback when it is not available.
function outputMap(){
 if(!ctx)return null;
 try{
  if(ctx.getOutputTimestamp){const ts=ctx.getOutputTimestamp();if(ts&&ts.contextTime>0&&ts.performanceTime>0)return{ctx:ts.contextTime,perf:ts.performanceTime}}
 }catch(_){}
 const lat=ctx.outputLatency||ctx.baseLatency||0;
 return{ctx:ctx.currentTime-lat,perf:performance.now()};
}
// Keep startPerf locked to the audio actually leaving the device, so every
// ring lands on the beat the listener hears even if the two clocks drift.
function anchorToAudio(){
 if(!songLive||!sound||!songSrc||!ctx||ctx.state!=="running")return;
 const m=outputMap();if(!m)return;
 const now=performance.now();
 const heard=((m.ctx-songWhen+songOff)*1000)+(now-m.perf);
 const err=heard-(now-startPerf);
 if(Math.abs(err)<0.2)return;
 startPerf-=Math.max(-3,Math.min(3,err));
}
// Starts or resumes the song sample-aligned with the game clock: schedule it a
// little ahead and begin at the exact offset the run will have reached by the
// time that audio emerges from the output. Offset 0 at a fresh run is placed
// so it is heard exactly at startPerf (after the pre-roll).
function playAligned(){
 stopSong();
 if(!sound||!songBuffer||!ctx)return;
 const start=()=>{
  if(!sound||!songBuffer||!ctx||ctx.state!=="running"||!playing||paused||songSrc)return;
  try{
   const m=outputMap(),now=performance.now();
   let when,off;
   const target=m?m.ctx+(startPerf-m.perf)/1000:NaN;
   if(m&&target>=ctx.currentTime+AUDIO_LEAD){
    when=target;off=0;
   }else{
    when=ctx.currentTime+AUDIO_LEAD;
    const perfWhen=m?m.perf+(when-m.ctx)*1000:now+AUDIO_LEAD*1000;
    if(startPerf>now){startPerf=perfWhen;off=0}
    else off=Math.max(0,(perfWhen-startPerf)/1000);
   }
   const s=ctx.createBufferSource();s.buffer=songBuffer;s.connect(master);
   const o=Math.min(off,Math.max(0,songBuffer.duration-.01));
   s.start(when,o);songSrc=s;songWhen=when;songOff=o;songLive=true;
  }catch(e){console.warn("PULSES: song playback failed.",e)}
 };
 if(ctx.state==="running")start();
 else ctx.resume().then(start).catch(e=>console.warn("PULSES: audio resume failed.",e));
}
function tone(at,freq,dur,vol,type="sine",slideTo=0){
 if(!sound||!ctx||!master||ctx.state!=="running")return;
 try{
  const o=ctx.createOscillator(),g=ctx.createGain();
  o.type=type;o.frequency.setValueAtTime(freq,at);
  if(slideTo)o.frequency.exponentialRampToValueAtTime(slideTo,at+dur);
  g.gain.setValueAtTime(.0001,at);
  g.gain.exponentialRampToValueAtTime(Math.max(.0002,vol),at+.008);
  g.gain.exponentialRampToValueAtTime(.0001,at+dur);
  o.connect(g).connect(master);o.start(at);o.stop(at+dur+.02);
 }catch(e){console.warn("PULSES: skipped an audio cue.",e)}
}
function beep(at,freq,dur,vol){tone(at,freq,dur,vol,"sine")}

// ---- Run flow ----
const ABORT={};
async function startLevel(i){
 if(!Number.isInteger(i)||i<0||i>=LEVELS.length||i>=unlocked)return;
 clearAutoRetry();
 const token=++runToken;
 stopSong();playing=false;paused=false;finished=false;cancelAnimationFrame(raf);
 level=i;session=null;hitFx=null;
 const L=LEVELS[i];
 show("game");
 $("#levelEyebrow").textContent="Level 0"+(i+1);$("#levelTitle").textContent=L.name;
 $("#judgment").textContent="ready";$("#judgment").style.color=TIER[0];
 $("#hitHint").classList.remove("hide");
 updateProgressUI(0);
 splashOpen(i);
 const ctxA=getAudio();
 let wav=null;
 try{
  wav=await prepareSong(i,st=>{if(token!==runToken)throw ABORT;splashUpdate(i,st)});
  if(token!==runToken)throw ABORT;
 }catch(e){
  if(e===ABORT)return;
  console.warn("PULSES: song preparation failed.",e);
  splashUpdate(i,{phase:"silent",frac:1});
 }
 if(token!==runToken)return;
 let buf=null;
 if(wav&&ctxA){
  splashUpdate(i,{phase:"decode",frac:1});
  await new Promise(r=>setTimeout(r,16));
  if(token!==runToken)return;
  try{buf=await ctxA.decodeAudioData(wav.slice(0))}catch(e){console.warn("PULSES: song decode failed.",e)}
 }
 if(token!==runToken)return;
 if(wav&&buf)splashUpdate(i,{phase:"ready",frac:1});
 else splashUpdate(i,{phase:"silent",frac:1});
 await new Promise(r=>setTimeout(r,380));
 if(token!==runToken)return;
 hideSplash();
 startRun(i,buf);
}
function startRun(i,buf){
 level=i;session=newSession(LEVELS[i]);hitFx=null;
 finished=paused=false;playing=true;songBuffer=buf;
 getAudio();
 startPerf=performance.now()+PREROLL_MS;lastElapsed=-PREROLL_MS;lastDrawAt=-1e9;lastPctShown=-1;
 updateHud();updateProgressUI(0);
 playAligned();
 cancelAnimationFrame(raf);loop();
}
let trackFill=null,hudProgress=null,lastPctShown=-1;
function updateProgressUI(pct){
 const p=Math.max(0,Math.min(100,pct));
 if(!trackFill)trackFill=$("#trackFill");
 trackFill.style.transform="scaleX("+(p/100)+")";
 const n=Math.floor(p);
 if(n!==lastPctShown){lastPctShown=n;if(!hudProgress)hudProgress=$("#progressPct");hudProgress.textContent=n+"%"}
}
function halfText(tier){return (WINDOW_HALF[tier]??WINDOW_HALF[0]).toFixed(2).replace(/0$/,"").replace(/\.$/,"")}
function triggerHit(tier){
 const color=TIER[tier]||TIER[0];
 hitFx={at:performance.now(),color};
 feedback(TIER_LABEL[tier]||"perfect",color);
 $("#hitHint").classList.add("hide");
 if(ctx&&ctx.state==="running")beep(ctx.currentTime,880+90*tier,.035,.04);
}
function triggerMiss(){
 hitFx={at:performance.now(),color:TIER[3]};
 feedback("miss",TIER[3]);
 if(ctx&&ctx.state==="running")beep(ctx.currentTime,140,.14,.06);
}
function judge(){
 if(!playing||paused||finished||!session)return;
 const out=session.tap(performance.now()-startPerf);
 if(out===1){triggerHit(session.tier(session.last_index()));updateHud()}
 else if(out===0)failRun(session.last_delta(),true);
}
function feedback(s,c,pop=true){
 const el=$("#judgment");
 el.textContent=s;el.style.color=c;
 if(pop&&!reduceMotion&&el.animate)el.animate([{transform:"translateX(-50%) scale(1.14)"},{transform:"translateX(-50%) scale(1)"}],{duration:160,easing:"cubic-bezier(.2,.8,.2,1)"});
}
function updateHud(){
 if(!session)return;
 $("#score").textContent=String(session.score()).padStart(6,"0");
 $("#hits").textContent=session.hits()+"/"+session.len();
 const ni=session.next_index(),el=$("#nextWindow");
 if(ni<session.len()){const tier=session.tier(ni);el.textContent="±"+halfText(tier)+" ms";el.style.color=TIER[tier]||TIER[0]}
 else{el.textContent="—";el.style.color="var(--scope-muted)"}
}
function clearAutoRetry(){if(autoRetryTimer){clearTimeout(autoRetryTimer);autoRetryTimer=0}}
function finishRun(passed,detail){
 clearAutoRetry();
 const sc=session?session.score():0,total=session?session.len():0,hits=session?session.hits():0;
 const pct=session?Math.floor(session.progress(performance.now()-startPerf)):0;
 $("#resultEyebrow").textContent=passed?"Level cleared":"Timing missed";
 $("#resultTitle").innerHTML=passed?"Signal <em>stable.</em>":"Signal <em>lost.</em>";
 $("#resultScore").textContent=sc.toLocaleString();
 $("#resultPulses").textContent=hits+"/"+total;
 $("#resultReached").textContent=(passed?100:pct)+"%";
 $("#resultMessage").textContent=detail+(autoRetry&&!passed?" Retrying from the start…":"");
 $("#nextBtn").style.display=passed&&level<4?"":"none";$("#nextBtn").disabled=!passed;
 $("#result").classList.add("show");renderLevels();
 if(!passed&&autoRetry){
  const lv=level;
  autoRetryTimer=setTimeout(()=>{autoRetryTimer=0;if(!playing&&lv===level&&document.querySelector("#result").classList.contains("show"))startLevel(lv)},1600);
 }
}
function failRun(delta,tapped){
 if(finished)return;finished=true;playing=false;stopSong();cancelAnimationFrame(raf);
 triggerMiss();
 if(session)updateProgressUI(session.progress(performance.now()-startPerf));
 updateHud();
 const idx=session?session.last_index():0,total=session?session.len():0;
 let detail;
 if(tapped){
  detail=!Number.isFinite(delta)?"Pulse "+(idx+1)+" was mistimed.":
   delta<0?"Too early by "+Math.abs(delta).toFixed(1)+" ms — pulse "+(idx+1)+" of "+total+".":
   "Too late by "+delta.toFixed(1)+" ms — pulse "+(idx+1)+" of "+total+".";
 }else detail="Pulse "+(idx+1)+" of "+total+" slipped past its window.";
 finishRun(false,detail+" One miss ends the run.");
}
function completeRun(){
 if(finished)return;finished=true;playing=false;stopSong();cancelAnimationFrame(raf);
 updateProgressUI(100);updateHud();
 const idx=level,sc=session?session.score():0;
 best[idx]=Math.max(Number(best[idx]||0),sc);
 unlocked=Math.max(unlocked,Math.min(5,idx+2));
 writeSave("pulses-best-ring",best);try{localStorage.setItem("pulses-unlocked",String(unlocked))}catch(e){console.warn("PULSES: unlock progress could not be saved.",e)}
 finishRun(true,idx===4?"All five levels cleared. You reached the limit.":"Next frequency unlocked.");
}
function pause(){if(!playing||paused)return;lastElapsed=performance.now()-startPerf;paused=true;stopSong();cancelAnimationFrame(raf);$("#pause").classList.add("show")}
function resume(){if(!paused||!playing)return;paused=false;startPerf=performance.now()-lastElapsed;$("#pause").classList.remove("show");getAudio();playAligned();loop()}

const DRAW_MS=1000/60,TAU=Math.PI*2;
let lastDrawAt=-1e9,ctx2d=null,cw=0,ch=0,cd=0;
function loop(){
 if(!playing||paused)return;
 anchorToAudio();
 const now=performance.now()-startPerf;lastElapsed=now;
 if(session){
  if(session.tick(now)>0){failRun(session.last_delta(),false);return}
  updateProgressUI(session.progress(now));
  if(session.done(now)){completeRun();return}
  const t=performance.now();
  if(t-lastDrawAt>=DRAW_MS-2){lastDrawAt=t;draw(now)}
 }
 raf=requestAnimationFrame(loop);
}
function draw(now){
 if(!ctx2d){ctx2d=$("#arena").getContext("2d",{alpha:true});if(!ctx2d)return}
 const c=ctx2d.canvas,w=c.clientWidth,h=c.clientHeight;
 if(!w||!h||!session)return;
 const d=Math.min(window.devicePixelRatio||1,1.5);
 if(cw!==w||ch!==h||cd!==d){cw=w;ch=h;cd=d;c.width=Math.round(w*d);c.height=Math.round(h*d);ctx2d.setTransform(d,0,0,d,0,0)}
 const g=ctx2d,x=w/2,y=h/2,m=Math.min(w,h),rMax=m*.43,r0=m*.165,approach=approachMs();
 g.clearRect(0,0,w,h);

 // spawn boundary (dashed) and faint mid guide
 g.setLineDash([2,7]);g.lineWidth=1;g.strokeStyle="rgba(242,240,233,.22)";g.beginPath();g.arc(x,y,rMax,0,TAU);g.stroke();g.setLineDash([]);
 g.strokeStyle="rgba(242,240,233,.04)";g.beginPath();g.arc(x,y,r0+(rMax-r0)*.5,0,TAU);g.stroke();

 // incoming rings travel from the boundary inward onto the hit ring (60 Hz steps; cheap strokes: no shadows, no disc fills)
 const total=session.len();
 for(let i=session.next_index();i<total;i++){
  const dt=session.time(i)-now;if(dt>approach)break;if(dt< -130)continue;
  // 1 at the outer spawn boundary, 0 on the blue hit ring at the note time (osu-style approach)
  const p=Math.max(-.1,Math.min(1,dt/approach)),close=1-Math.max(0,p);
  const tier=session.tier(i),col=TIER[tier]||TIER[0];
  const rad=r0+(rMax-r0)*p,alpha=.2+.8*close,lw=2+2.4*close+tier*.35;
  g.strokeStyle=col;
  g.globalAlpha=alpha*.15;g.lineWidth=lw+8;g.beginPath();g.arc(x,y,rad,0,TAU);g.stroke();
  g.globalAlpha=alpha;g.lineWidth=lw;g.beginPath();g.arc(x,y,rad,0,TAU);g.stroke();
  if(tier>0){g.globalAlpha=.22+.45*close;g.lineWidth=1+close;g.beginPath();g.arc(x,y,Math.max(r0*.3,rad-7),0,TAU);g.stroke()}
 }
 g.globalAlpha=1;

 // beat pulse stays on the hit ring itself; nothing spawns outward from it
 const beat=60000/LEVELS[level].bpm;
 const phase=playing?(((now%beat)+beat)%beat)/beat:0;
 const kick=1-phase;
 g.strokeStyle="#5B72FF";g.globalAlpha=.16*kick;g.lineWidth=10;
 g.beginPath();g.arc(x,y,r0,0,TAU);g.stroke();

 // hit ring (cobalt)
 g.globalAlpha=.22+.1*kick;g.lineWidth=11+8*kick;
 g.beginPath();g.arc(x,y,r0,0,TAU);g.stroke();
 g.globalAlpha=1;g.lineWidth=3+1.1*kick;
 g.beginPath();g.arc(x,y,r0,0,TAU);g.stroke();
 g.strokeStyle="rgba(242,240,233,.9)";g.lineWidth=1.25;g.beginPath();g.arc(x,y,r0,0,TAU);g.stroke();
 g.strokeStyle="rgba(242,240,233,.14)";g.lineWidth=1;g.beginPath();g.arc(x,y,r0-8,0,TAU);g.stroke();
 g.fillStyle=TIER[0];g.beginPath();g.arc(x,y,2.6+kick*1.8,0,TAU);g.fill();

 // hit/miss flash stays on the hit ring and core, never a ring travelling outward
 if(hitFx){
  const age=(performance.now()-hitFx.at)/280;
  if(age>=1)hitFx=null;
  else{
   const k=1-age;
   g.strokeStyle=hitFx.color;
   g.globalAlpha=k*.25;g.lineWidth=8+18*k;g.beginPath();g.arc(x,y,r0,0,TAU);g.stroke();
   g.globalAlpha=k;g.lineWidth=2+6*k;g.beginPath();g.arc(x,y,r0,0,TAU);g.stroke();
   g.fillStyle=hitFx.color;g.globalAlpha=k*.9;g.beginPath();g.arc(x,y,4+8*k,0,TAU);g.fill();
   g.globalAlpha=1;
  }
 }
}
function exitLevels(){
 runToken++;stopSong();playing=false;paused=false;finished=false;cancelAnimationFrame(raf);
 songBuffer=null;hideSplash();renderLevels();show("levels");
}
$("#discover").addEventListener("click",()=>{renderLevels();show("levels")});
document.querySelectorAll(".back-home").forEach(b=>b.addEventListener("click",()=>show("home")));
$("#splashCancel").addEventListener("click",()=>{runToken++;hideSplash();show("levels")});
$("#game").addEventListener("pointerdown",e=>{
 if(e.target.closest("button"))return;
 e.preventDefault();judge();
});
window.addEventListener("keydown",e=>{if(e.code==="Space"||e.code==="Enter"){e.preventDefault();if(!paused&&!e.repeat)judge()}if(e.code==="Escape"&&!e.repeat){if(paused)resume();else pause()}});
$("#pauseBtn").addEventListener("click",pause);$("#resumeBtn").addEventListener("click",resume);
$("#restartBtn").addEventListener("click",()=>{$("#pause").classList.remove("show");startLevel(level)});
$("#exitGame").addEventListener("click",exitLevels);$("#pauseExit").addEventListener("click",exitLevels);
$("#retryBtn").addEventListener("click",()=>{clearAutoRetry();$("#result").classList.remove("show");startLevel(level)});
$("#resultLevels").addEventListener("click",()=>{clearAutoRetry();$("#result").classList.remove("show");exitLevels()});
function syncSettings(){
 const t=$("#autoRetryToggle");
 t.setAttribute("aria-checked",String(autoRetry));t.classList.toggle("on",autoRetry);
}
$("#settingsBtn").addEventListener("click",()=>{syncSettings();$("#settings").classList.add("show")});
$("#closeSettings").addEventListener("click",()=>$("#settings").classList.remove("show"));
$("#autoRetryToggle").addEventListener("click",()=>{autoRetry=!autoRetry;writeSave("pulses-auto-retry",autoRetry);syncSettings()});
$("#nextBtn").addEventListener("click",()=>{if(level<4)startLevel(level+1);else{$("#result").classList.remove("show");renderLevels();show("levels")}});
$("#soundToggle").addEventListener("click",()=>{
 sound=!sound;
 const btn=$("#soundToggle");
 btn.setAttribute("aria-pressed",String(sound));
 btn.setAttribute("aria-label",sound?"Turn sound off":"Turn sound on");
 if(!sound)stopSong();
 else if(playing&&!paused)playAligned();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && playing && !paused) pause();
});
window.addEventListener("pagehide", () => {
  if (playing && !paused) pause();
});

syncSettings();
renderLevels();
