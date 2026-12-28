# PULSES

**Feel the beat. Master the timing.**

PULSES is a five-stage rhythm precision arcade game. The frontend is HTML/CSS/JavaScript; its scoring and judgment core is Rust compiled to WebAssembly.

## Five-level campaign

| Level | BPM | Pulses | Pass accuracy | Main challenge |
|---|---:|---:|---:|---|
| 01 — First Contact | 88 | 28 | 80% | Learn the pulse |
| 02 — Steady Hand | 104 | 36 | 82% | First 60 Hz windows |
| 03 — Cross Current | 122 | 44 | 84% | 120 Hz windows and syncopation |
| 04 — Redline | 144 | 52 | 86% | 240 Hz precision |
| 05 — The Limit | 166 | 64 | 88% | Final timing test |

A stage passes when accuracy meets its threshold. Passing unlocks the next level. Best score and campaign unlock progress are saved locally in the browser.

## Ring windows

The displayed frame-perfect window is one frame wide, centered on the beat. Early and late tolerance are half of that interval.

| Ring | Total window | Early / late |
|---|---:|---:|
| White / Standard | 50.00 ms | ±25.00 ms |
| Yellow / 60 Hz | 16.67 ms | ±8.33 ms |
| Orange / 120 Hz | 8.33 ms | ±4.17 ms |
| Red / 240 Hz | 4.17 ms | ±2.08 ms |

These are scoring windows, not a promise that a browser, touchscreen, display refresh, and input polling pipeline can physically deliver that accuracy. Audio timing uses the Web Audio clock; the animation loop only draws visuals.

## Build

Requirements: Rust, `wasm-pack`, and a static web server.

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
wasm-pack build --target web --out-dir web/pkg
```

Serve the `web/` directory with any static server. For example:

```bash
cd web
python3 -m http.server 8080
```

Open `http://localhost:8080`.

If the WASM package is not built, the frontend uses its JavaScript fallback scoring implementation so the prototype remains playable.

## Controls

- Touch: tap the TAP button or anywhere in the arena.
- Keyboard: Space / Enter.
- Escape: pause / resume.
- The browser may require the first user interaction before audio can start.

## Notes

- No external music files are used; the soundtrack is synthesized with Web Audio.
- Progress and best scores are stored in localStorage.
- This is an early playable prototype. Input-latency calibration, sustained notes, swipe notes, and multi-lane polyrhythm are planned follow-ups.
