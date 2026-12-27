# PULSES

A mobile-first precision rhythm game built with Rust, HTML, CSS, and JavaScript.

## Gameplay

Tap when the incoming pulse reaches the center ring. The campaign has five progressively harder levels. Clear a level by reaching its accuracy requirement to unlock the next one.

| Level | BPM | Pulses | Pass accuracy |
|---|---:|---:|---:|
| 01 — First Contact | 88 | 28 | 80% |
| 02 — Steady Hand | 104 | 36 | 82% |
| 03 — Cross Current | 122 | 44 | 84% |
| 04 — Redline | 144 | 52 | 86% |
| 05 — The Limit | 166 | 64 | 88% |

## Timing windows

- White: ±25 ms standard window.
- Yellow: 60 Hz frame-perfect, ±8.33 ms.
- Orange: 120 Hz frame-perfect, ±4.17 ms.
- Red: 240 Hz frame-perfect, ±2.08 ms.

These are target judgment tolerances, not a guarantee of physical display or touch latency. Actual results depend on display refresh, touch sampling, browser scheduling, and device latency.

## Run locally

```bash
cd web
python3 -m http.server 8080
```

Open `http://localhost:8080`.

## Build the Rust WebAssembly scoring core

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
wasm-pack build --target web --out-dir web/pkg
```

The browser build includes a JavaScript scoring path and can run without the optional WASM package. The Rust crate exposes the scoring engine and timing-window calculations for WASM integration.

## Controls

- Tap the arena or TAP button.
- Keyboard: Space / Enter.
- Pause: pause button or Escape.

Progress and best scores are saved in local storage.
