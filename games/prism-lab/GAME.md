# Prism Lab

## Pitch

Interactive Three.js WebGPU + TSL sculpture sandbox showcasing 4 live-switchable node-shader looks (`Iridescent`, `Cel Toon`, `Retro PS1`, `Synthwave`), shockwave pulses, and `RenderPipeline` bloom.

## Core Loop

1. Drag anywhere on screen (touch or mouse) to orbit smoothly around the floating sculpture and crystal ring.
2. Cycle looks (`L` / `1`–`4` / **Look** touch button) to compare TSL styles in real time with zero shader hitching.
3. Fire **Pulse** (`Space` / **Pulse** touch button) to ripple a radial wave through the sculpture with a harmonic ZzFX chime.

## Controls

- Drag (mouse or touch) — Orbit yaw/pitch
- `L` / `1`–`4` / **Look** button — Switch shader look (`iridescent`, `toon`, `ps1`, `synthwave`)
- `Space` / **Pulse** button — Shockwave pulse + ZzFX chime
- `P` — Pause / resume time
- `R` — Reset time & camera

## Non-Goals (v1)

- Pure visual/shader R&D toy; no scoring or fail states.

## QA Scenarios

- `default`: Iridescent look at `t=0`.
- `toon` / `ps1` / `synthwave`: Direct boot into each look preset.
