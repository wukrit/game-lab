# Closed-Loop Verification & Debug Bridge

A game is **not** verified because it compiles. Every change climbs the 4-tier ladder:

1. **Builds:** `bun run check` (`tsc --noEmit`, Biome, `game.json` schema, boundary check) + `bun test` (pure `sim.ts` rules + determinism hash across two identical seeded runs).
2. **Runs:** `bun run smoke <slug>` boots the game in headless Chromium with `?forceWebGL=1&seed=1&paused=1`, verifies `window.__GAME__.ready`, asserts zero console/page/WebGL errors, and proves canvas pixels are non-blank.
3. **Plays:** Uses `window.__GAME__` to step frames deterministically (`step(frames, input)`), verify state transitions, capture multi-angle screenshots into `.smoke/<slug>/`, and execute 3× `reset()` while asserting `renderer.info.memory` does not leak.
4. **Feels:** Human playtest in a real WebGPU-capable browser, tuning `src/tuning.json` live via Tweakpane.

## The `window.__GAME__` Bridge Contract

Every game mounts this bridge via `attachGameBridge()` from `@lab/core`:

```ts
export interface GameBridge {
  readonly slug: string
  readonly backend: 'webgpu' | 'webgl2'
  readonly ready: Promise<void>
  describe(): { slug: string; cameras: string[]; scenarios: string[] }
  getState(): Record<string, unknown>
  step(frames: number, input?: Record<string, boolean | number>): Record<string, unknown>
  reset(opts?: { seed?: number; scenario?: string }): Promise<Record<string, unknown>>
  setCameraView(preset: string): void
  getMetrics(): {
    geometries: number
    textures: number
    calls: number
    triangles: number
    programs: number
  }
  getErrors(): string[]
}
```

### URL Query Flags (Handled by `@lab/core`)

- `?forceWebGL=1` — forces `WebGPURenderer` onto its WebGL2 backend (used by headless Playwright so TSL shaders compile to GLSL reliably under SwiftShader).
- `?seed=<int>` — initializes the deterministic PRNG seed.
- `?paused=1` — starts with the live loop paused so `window.__GAME__.step(n)` has full frame control.
- `?t=<seconds>` — optional initial simulation/shader time for deterministic frame capture.
- `?debug=1` — auto-opens `@lab/debug` (Three.js `Inspector` + Tweakpane) in dev mode.

## Running the Smoke & Screenshot Harness

```bash
# Smoke test one game (auto-starts Vite if not already running)
bun run smoke orbit-demo

# Smoke test every game in games/
bun run smoke --all

# Capture screenshots and update the game's gallery thumbnail.png
bun run smoke orbit-demo --update-thumbnail
```

Screenshots are written to `.smoke/<slug>/` (gitignored):

- `01-initial.png` — frame 0 after `ready`
- `02-stepped.png` — after deterministic `step(90)` frames
- `03-overview.png` — from the `overview` camera preset (when registered)

Inspect these PNGs visually whenever changing camera framing, lighting, geometry, or shaders.

## Headless Chromium & SwiftShader Notes

- `scripts/smoke.ts` automatically uses Playwright's bundled Chromium or falls back to system `/usr/bin/chromium` (override with `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`).
- Launches with `--use-angle=swiftshader --enable-unsafe-swiftshader` for consistent software WebGL2 rendering in headless environments.
- Never trust an empty console alone: a blank black canvas fails the luminance/variance pixel check automatically.
