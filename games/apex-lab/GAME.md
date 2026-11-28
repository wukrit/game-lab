# Apex Lab

## Pitch

A weighty, driftable simcade 3D driving sandbox powered by a custom 120 Hz 4-wheel suspension and combined-slip tire model on Rapier3D, rendered in Three.js WebGPU with procedural Web Audio and mobile multi-touch controls.

## Core Loop

1. Drive across the 220m × 180m Proving Ground (skidpad, slalom cones, washboard speed bumps, launch ramp, banked turn, and asphalt/wet/dirt/ice friction patches).
2. Feel emergent weight transfer, suspension compression, ABS braking, gear shifts, and handbrake drift transitions.
3. Swap live between **Street Grip**, **Drift Coupe**, and **Baja Buggy** (`1`/`2`/`3` or HUD/Tweakpane), toggle 3D suspension/force gizmos (`G`), and tune parameters directly into `src/tuning.json`.

## Controls

- `W` / `↑` — Throttle (`Gas` pedal on mobile landscape, auto-throttle option in portrait)
- `S` / `↓` — Brake (hold `0.18s` at standstill for Reverse)
- `A` / `D` or `←` / `→` — Steer (analog steering track on mobile)
- `Space` — Handbrake / Drift (tap-to-latch on mobile)
- `1` / `2` / `3` — Switch preset (`street-grip` / `drift-coupe` / `baja-buggy`)
- `C` — Cycle camera (`chase`, `hood`, `side-profile`, `wheel-closeup`, `overview`)
- `G` — Toggle 3D suspension & tire force gizmos
- `M` — Mute / unmute procedural engine & tire audio
- `R` — Reset car cleanly (`world.free()` + zero GPU leaks)

## Camera & World

- Camera: Velocity-aligned scalar chase rig with dynamic drift lag and speed FOV kick, plus inspection cameras.
- World: Right-handed, `+Y` up, `-Z` forward, `1 unit = 1 meter`.

## Non-Goals (v1)

- No AI traffic, no multiplayer, no career progression or external Blender car models.

## QA Scenarios (`window.__GAME__.reset({ seed, scenario })`)

- `proving-ground` _(default)_: Full proving ground spawn facing the skidpad and ramp.
- `ramp-jump`: High-speed run-up aimed straight at the launch ramp.
- `bump-gauntlet`: Aligned directly with the washboard & speed-bump strip.
- `skidpad-drift`: Spawned on the painted skidpad for steady-state cornering and drift testing.
