# PULSES

A mobile-first rhythm precision game with a five-level pass-to-unlock campaign. Android packaging uses Tauri 2. Gameplay is HTML, CSS and JavaScript; the Rust scoring engine is compiled to WebAssembly.

## Campaign

| Level | BPM | Pulses | Pass accuracy |
|---|---:|---:|---:|
| 01 — First Contact | 88 | 28 | 80% |
| 02 — Steady Hand | 104 | 36 | 82% |
| 03 — Cross Current | 122 | 44 | 84% |
| 04 — Redline | 144 | 52 | 86% |
| 05 — The Limit | 166 | 64 | 88% |

## Timing windows

- White: ±25 ms.
- Yellow: 60 Hz frame-perfect, ±8.33 ms.
- Orange: 120 Hz frame-perfect, ±4.17 ms.
- Red: 240 Hz frame-perfect, ±2.08 ms.

These are target scoring tolerances, not guarantees of physical display or touch latency.

## Android APK

GitHub Actions builds an arm64 APK on pushes to main that change app sources, and supports manual runs from the Actions tab. Download the `PULSES-Android-arm64` artifact from a completed run.

Local prerequisites: Rust, Node.js, Java 17, Android SDK/NDK and wasm-pack.

```sh
npm install
cargo install wasm-pack
rustup target add wasm32-unknown-unknown aarch64-linux-android
npm run build:wasm
npx tauri android init
npx tauri android build --apk --target aarch64
```

The beat scheduler uses a short Web Audio look-ahead window and cancels pending sounds when paused or restarted. Timing judgments use a monotonic performance clock; canvas animation timing is visual only. Progress and best scores are stored locally.
