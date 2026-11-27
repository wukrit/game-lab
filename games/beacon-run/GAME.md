# Beacon Run

## Pitch

Collect glowing beacons across a stylized 3D arena with crisp movement and deterministic simulation.

## Core Loop

1. Steer the capsule with `WASD` / Arrow keys.
2. Touch the glowing beacon to score and spawn the next target.
3. Press `R` to reset cleanly with zero memory leaks.

## Controls

- `WASD` / Arrows — Move
- `R` — Reset
- `F2` — Toggle free debug camera (dev)

## Camera & World

- Camera: Stylized elevated chase/isometric angle (FOV 40) + `overview` preset.
- World: 16m × 16m arena, right-handed `+Y` up, `-Z` forward.

## Non-Goals (v1)

- No menus, no audio tracks, no progression economy.

## QA Scenarios

- `default`: Player at origin, seeded beacon spawn.
- `close-target`: Beacon placed directly ahead for deterministic scoring verification.
