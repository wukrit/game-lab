# Tower Wreck

## Pitch

Ram and dash a heavy wrecking orb into seeded Rapier3D towers—building combo multipliers, camera shake, and hitstop—to topple the golden crown block.

## Core Loop

1. Roll toward the tower (`WASD` / Arrows / left floating thumbstick).
2. Trigger **Dash** (`Space` / primary touch button) to launch a high-impact smash into the base or upper tiers.
3. Topple blocks for combo points and drop the golden crown for a +500 bonus; press `R` (or **Reset**) to instantly rebuild cleanly.

## Controls

- `WASD` / Arrows / Left Thumbstick — Roll
- `Space` / **Dash** button — Directional boost + hop impulse (short cooldown)
- `1` / `2` / `3` — Switch layout (`default` castle, `tall-tower`, `twin-pillars`)
- `R` / **Reset** button — Rebuild tower (`world.free()` + zero GPU leaks)
- `F2` — Toggle free debug orbit camera (dev)

## Camera & World

- Camera: Damped follow camera behind the orb with impact trauma shake + `overview` preset.
- World: 20m × 20m bevel-rimmed arena plinth, `+Y` up, `-Z` forward, gravity `-18 m/s²`.

## Non-Goals (v1)

- No level progression screen, no leaderboard persistence, no multiplayer.

## QA Scenarios

- `default`: 3-layer interlocking castle + golden crown.
- `tall-tower`: 5-layer slender spire + golden crown.
- `twin-pillars`: Dual pillars bridged by a lintel + golden crown.
