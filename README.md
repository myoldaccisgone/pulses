# PULSES

**Feel the beat. Master the timing.**

PULSES is a fixed-landscape rhythm precision game. The frontend is plain HTML/CSS/JavaScript; timing validation, miss detection, progress, and completion are authoritative in a Rust core compiled to WebAssembly (with a behavior-identical JavaScript fallback for preview and testing).

## Rules

- Tap when a ring reaches the target ring.
- Every accepted hit adds one note to progress. Progress is `hits / total` and never moves while waiting, rendering, or letting time pass.
- One miss or one out-of-window tap fails the attempt immediately.
- Completing every note in the stage clears it and unlocks the next stage. No score, combo, accuracy, grades, health, or lives exist.

## Five-stage campaign

| Stage | BPM | Notes | Tiers used | Main challenge |
|---|---:|---:|---|---|
| 01 — First Contact | 88 | 28 | White 5 Hz | Learn the pulse |
| 02 — Steady Hand | 104 | 36 | White + Cyan 15 Hz | First tight windows |
| 03 — Cross Current | 122 | 44 | White + Cyan + Violet 30 Hz | Faster changes |
| 04 — Redline | 144 | 52 | White + Cyan + Violet + Green 45 Hz | High precision |
| 05 — The Limit | 166 | 64 | Cyan + Violet 30 Hz + Yellow 60 Hz | Final timing test |

## Timing tiers

Windows are centered on the note time and inclusive at both ends. Taps outside the window fail immediately; misses are detected as soon as the window has fully elapsed. Only hit feedback is shown as `EARLY`, `LATE`, or `ON TIME` with a signed millisecond offset rounded to one decimal place for display.

| Tier | Frequency | Color | Total window | Half window (early / late) | Base thickness |
|---|---:|---|---:|---:|---:|
| White | 5 Hz | `#FFFFFF` | 200 ms | ±100 ms | 22 px |
| Cyan | 15 Hz | `#42D6C5` | 66.667 ms | ±33.333 ms | 15 px |
| Violet | 30 Hz | `#A78BFA` | 33.333 ms | ±16.667 ms | 11 px |
| Green | 45 Hz | `#65D68A` | 22.222 ms | ±11.111 ms | 9 px |
| Yellow | 60 Hz | `#E8C66A` | 16.667 ms | ±8.333 ms | 7 px |
| Orange | 90 Hz | `#F59A38` | 11.111 ms | ±5.556 ms | 5 px |
| Pink | 120 Hz | `#EC78B5` | 8.333 ms | ±4.167 ms | 3 px |
| Red | 240 Hz | `#FF5263` | 4.167 ms | ±2.083 ms | 2 px |

The campaign uses the first five tiers; Orange, Pink, and Red are available in the core configuration. A numerical epsilon of 1e-9 ms only compensates floating-point rounding at inclusive boundaries and does not widen windows.

## Input, clock, and audio

- Input checks use the browser's original `event.timeStamp` (DOMHighResTimeStamp) on a monotonic `performance.now()` clock.
- Pausing or backgrounding freezes the attempt clock, suspends music, and preserves progress; resuming shifts the clock so no time is lost or gained.
- Music is synthesized with Web Audio and scheduled ahead of time. All music timers and voices stop when an attempt fails or completes.
- Input calibration shifts both hit windows and miss timing consistently. It can be edited manually or measured with the 8-beat tap test in Settings.

## Fixed landscape and Android

- The web UI is fixed-landscape, with a rotate gate if shown in portrait. The first gesture requests fullscreen and attempts `screen.orientation.lock("landscape")` where supported.
- The Android manifest locks the main activity to `sensorLandscape`; the GitHub Actions workflow patches this after `tauri android init`.

## Build and preview

Requirements: Rust, `wasm-pack`, Node.js, and a static web server.

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
npm install
npm run build:wasm
```

Serve `web/` with any static server, for example:

```bash
cd web
python3 -m http.server 8080
```

Open `http://localhost:8080`. If the WASM package has not been built, `web/pkg/pulses_core.js` re-exports the tested JavaScript fallback so the app remains playable.

Add `?diag` to the URL (or set `globalThis.__PULSES_DIAG__ = true` before load) to show the optional FPS/frame-time/scale/audio/WASM diagnostics overlay.

## Tests

```bash
cargo test                       # requires Rust >= 1.81
npm test                         # node --test tests/*.test.mjs
npm run build:wasm && npm run test:wasm   # Rust/WASM ↔ JS parity
```

- `src/lib.rs` contains Rust unit tests for the exact tier table, inclusive boundaries, misses, progress, pause, calibration, and invalid input.
- `tests/core.test.mjs` verifies the JavaScript fallback core and canonical tier JSON.
- `tests/app.test.mjs` drives the UI headlessly with DOM, timer, storage, canvas, and Web Audio mocks to cover campaign charts, progress, failure screens, calibration, pause/background/orientation behavior, auto-retry, unlock/persistence migration, audio shutdown, and completion.
- `tests/wasm-parity.mjs` loads the built WASM package directly and compares tier configuration, boundary/tick matrices, progress, pause, completion, and invalid input against the JS fallback.

## Android APK via GitHub Actions

`.github/workflows/android.yml` runs on pushes to `main` (relevant paths) or manual `workflow_dispatch`:

1. Installs Java 17, Android SDK 35, build-tools 35, NDK 27, Rust Android/WASM targets, and `wasm-pack`.
2. Runs JavaScript syntax checks, Rust tests, and JavaScript tests.
3. Builds the WASM core and verifies WASM/JS parity.
4. Initializes the Tauri Android project, patches `sensorLandscape`, and builds a debug arm64 APK.
5. Uploads the APK as the `PULSES-Android-arm64` artifact.

## Project layout

- `web/index.html`, `web/style.css`, `web/app.js` — fixed-landscape UI, timing/presentation, audio, persistence.
- `web/core-fallback.js`, `web/pkg/pulses_core.js` — JS fallback and WASM/fallback export shim.
- `web/diagnostics.js` — optional diagnostics overlay.
- `src/lib.rs` — Rust authoritative gameplay core and unit tests.
- `tests/` — Node test suite and headless harness.
- `scripts/patch-android-orientation.mjs` — local Android manifest `sensorLandscape` patch.
- `src-tauri/` — Tauri wrapper and Android build configuration.
