# PULSES

A mobile-first rhythm precision game with a five-level pass-to-unlock campaign, locked to landscape. Android packaging uses Tauri 2. Gameplay is HTML, CSS and JavaScript; the Rust core (compiled to WebAssembly) owns the run: chart generation, note state, timing windows, misses and scoring. Music and sound are synthesized live with Web Audio, no audio files are bundled.

## Campaign

Each level is a full song of roughly a minute (average about 59.6 s). The run is driven by run progress: 0% at the first beat, 100% at the end of the song.

| Level | BPM | Bars | Length | Pulses | Colored rings |
|---|---:|---:|---:|---:|---|
| 01 — First Contact | 96 | 22 | 0:55 | 80 | none, white only |
| 02 — Steady Hand | 108 | 26 | 0:58 | 96 | none, white only |
| 03 — Cross Current | 120 | 30 | 1:00 | 140 | 2 yellow |
| 04 — Redline | 132 | 34 | 1:02 | 160 | 2 yellow, 2 orange |
| 05 — The Limit | 144 | 38 | 1:03 | 216 | 2 yellow, 2 orange, 2 red |

Level 1 is the plain introduction on the beat. Level 2 keeps the same white rings but uses an awkward off-beat rhythm. From level 3 on, a few colored accent rings sneak in — at most two of each color per level, placed late enough in the chart to surprise.

## Timing windows — one miss ends the run

The ring windows are real: a note must be tapped inside its ring's window, measured against the monotonic performance clock.

| Ring | Window (total) | Early | Late |
|---|---:|---:|---:|
| White (standard) | 200 ms | 100 ms | 100 ms |
| Yellow (60 Hz) | 16.67 ms | 8.33 ms | 8.33 ms |
| Orange (120 Hz) | 8.33 ms | 4.17 ms | 4.17 ms |
| Red (240 Hz) | 4.17 ms | 2.08 ms | 2.08 ms |

There is no accuracy and no combo. A tap before or after the window (early or late) fails the run, and letting a pulse pass its late edge fails it too. The run ends on the first miss, shows how far off the tap was, and restarts the level from the beginning on retry. Hits score 1000 points at the exact note time down to 200 on the window edge; clearing every pulse unlocks the next level.

The home screen has a **Settings** panel with an **Auto retry** switch. When it is on, a failed run shows the miss reason and restarts the same level from the top after a short beat (~1.6 s) without any tap. The setting is remembered on the device.

These are the game's rules on the monotonic clock, not a calibration of physical display or touch latency.

## Android APK

GitHub Actions builds an arm64 APK on pushes to main that change app sources, and supports manual runs from the Actions tab. Download the `PULSES-Android-arm64` artifact from a completed run.

Local prerequisites: Rust, Node.js, Java 17, Android SDK/NDK and wasm-pack. If `web/pkg` is missing, the web layer falls back to a small JavaScript session so the page still runs; builds always compile the Rust core first.

```sh
npm install
cargo install wasm-pack
rustup target add wasm32-unknown-unknown aarch64-linux-android
npm run build:wasm
npx tauri android init
npx tauri android build --apk --target aarch64
```

## Music, cache and splash

Every level has its own generated song: a small procedural synth written in Rust (`SongSynth` in `src/lib.rs`) renders kick, snare, hats, bass, pad and a pluck melody locked to the notes of the chart, as mono 22.05 kHz 8-bit PCM (about 22 KB per second, so a one-level song file is roughly 0.9–1.4 MB — the whole five-level campaign fits in about 6 MB). The web layer wraps the chunks in a WAV container, decodes it with Web Audio for sample-accurate playback and stores the file in IndexedDB (`pulses-audio` / `songs`), so the song is rendered once and then loads from the device cache on every later play, including offline. A short splash before each level shows the song file rundown (file, source, size, progress) while the song is rendered and cached, or reports that it was loaded from cache. If the cache or Web Audio is unavailable the level still runs silently.

The run is measured as 0–100% progress over the song length; the top bar and HUD percentage follow it, and the level ends at 100% if no pulse was missed. The HUD shows pulses hit and the next ring's ± window. Notes are placed by an 8-beat rhythm pattern repeated between a one-bar intro and a one-bar outro, so every level averages about a minute. Pause, resume and the sound toggle start/stop the cached song at the right offset. The run is locked to the real audio output clock: the game maps song position to the performance clock through `AudioContext.getOutputTimestamp()` (falling back to the reported output latency) and re-anchors continuously, so output delay, pause/resume, sound toggles and clock drift cannot push the beat away from the rings. Timing judgments use that audio-locked performance clock; canvas animation timing is visual only. Incoming rings spawn at the dashed outer boundary and shrink inward onto the cobalt hit ring, reaching it exactly at the note time (osu-style approach circles). The arena is drawn on a lightweight 2D canvas stepped at a fixed 60 Hz for low-end phones: no blur filters, no canvas shadows and no translucent disc fills, only thin stroked rings, with canvas pixel density capped. Progress and best scores are stored locally.
