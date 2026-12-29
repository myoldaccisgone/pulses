export function createDiagnostics(enabled, getSnapshot) {
  const noop = { frame() {}, input() {}, destroy() {} };
  if (!enabled || typeof document === "undefined") return noop;

  const el = document.createElement("pre");
  el.id = "pulsesDiagnostics";
  el.setAttribute("aria-hidden", "true");
  el.style.cssText =
    "position:fixed;right:8px;bottom:8px;z-index:9999;margin:0;padding:6px 8px;" +
    "background:rgba(36,36,36,.88);color:#fff;font:10px/1.45 ui-monospace,monospace;" +
    "border-radius:6px;pointer-events:none;white-space:pre;max-width:46vw;overflow:hidden;";
  document.body.appendChild(el);

  let lastTs = 0;
  let frames = 0;
  let totalDt = 0;
  let longFrames = 0;
  let spikes = 0;
  let fps = 0;
  let avgFrame = 0;
  let inputMs = 0;
  let lastUpdate = 0;

  function frame(ts, renderMs) {
    if (lastTs > 0) {
      const dt = ts - lastTs;
      if (dt > 0 && dt < 1000) {
        frames += 1;
        totalDt += dt;
        if (dt > 25) longFrames += 1;
        if (dt > spikes) spikes = dt;
      }
    }
    lastTs = ts;
    if (ts - lastUpdate < 500) return;
    if (totalDt > 0) {
      fps = (frames * 1000) / totalDt;
      avgFrame = totalDt / Math.max(1, frames);
    }
    lastUpdate = ts;
    const s = getSnapshot() || {};
    el.textContent = [
      `FPS ${fps.toFixed(0)}  AVG ${avgFrame.toFixed(1)}ms  LONG ${longFrames}  SPIKE ${spikes.toFixed(1)}ms`,
      `SCALE ${Number(s.renderScale || 0).toFixed(2)}  RENDER ${Number(renderMs || 0).toFixed(2)}ms  INPUT ${inputMs.toFixed(2)}ms`,
      `WASM ${s.wasmReady ? "YES" : "NO"}  FALLBACK ${s.usingFallback ? "YES" : "NO"}  RUST ${s.statusName || "?"}`,
      `AUDIO ${s.audioState || "none"}  VOICES ${s.audioVoices || 0}  NOTES ${s.activeNotes || 0}  OFFSET ${Number(s.lastOffset || 0).toFixed(2)}ms`,
    ].join("\n");
    frames = 0;
    totalDt = 0;
    longFrames = 0;
    spikes = 0;
  }

  function input(ms) {
    inputMs = Number.isFinite(ms) ? ms : 0;
  }

  function destroy() {
    el.remove();
  }

  return { frame, input, destroy };
}
