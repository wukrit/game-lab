# Architecture

## Stack Summary

- **Runtime / Package Manager / Test Runner:** Bun 1.4 (`workspaces`, `catalog:`, isolated linker in `bunfig.toml`, `bun test`, native TS scripts).
- **Dev Server & Bundler:** Vite 8 (`appType: 'mpa'`). Root `/` serves `gallery/`; each `games/<slug>/index.html` is an independent entry point.
- **3D Engine:** Three.js `0.187.0` (exact pin) using **`WebGPURenderer`** (`three/webgpu`) + **TSL** (`three/tsl`) by default, with automatic WebGL2 fallback and explicit `?forceWebGL=1` support for headless testing.
- **Quality Gate:** TypeScript 7 (`tsc --noEmit`), Biome 2.6, `check-games.ts` (Ajv JSON Schema), and `check-boundaries.ts`.

## Dependency Boundaries

```text
gallery/  ──(game.json + thumbnail only)──▶ games/*     (never imports game source)
games/*   ────────────────────────────────▶ @lab/*      (games never import other games)
sim.ts    ──(pure TS only)────────────────▶ ❌ three / ❌ DOM
@lab/*    ────────────────────────────────▶ three       (peerDependency via catalog)
```

These boundaries are statically verified by `bun run check:boundaries`.

### Second-Use Rule for `packages/`

Keep `packages/` small and boring. Do **not** build a generic engine upfront:

- `@lab/core` owns shared runtime primitives: `createWebGPURenderer`, `FixedLoop` (`Timer`-based), `ResourceScope`, `InputManager`, `createRng`, `attachGameBridge`, and `AudioBank` (ZzFX).
- `@lab/debug` is dynamically imported behind `import.meta.env.DEV` and owns Three.js `Inspector`, Tweakpane tuning + save-to-disk (`/__tuning/:slug`), debug camera, and helpers.
- Extract a new helper or package only when a **second game** genuinely needs the exact same module.

## Simulation / View Split

Every game separates deterministic state from Three.js rendering:

- **`src/sim.ts`** — pure state, seeded PRNG (`createRng`), fixed-timestep `stepSim(state, input, dt)`, and state snapshots. Imports **zero** Three.js or DOM modules. Tested directly in `bun test`.
- **`src/view.ts`** — builds the Three.js scene, lighting, TSL materials, and meshes; reads `sim` state each render frame with interpolation `alpha`; owns a `ResourceScope` for clean reset/disposal.
- **`src/main.ts`** — glues `@lab/core`, `sim`, `view`, `tuning.json`, dev-only `@lab/debug`, and `window.__GAME__`.

## Coordinate & Units Contract

- **Handedness:** Right-handed (Three.js standard)
- **Up axis:** `+Y`
- **Forward axis:** `-Z` (objects/characters authored facing `-Z` so `lookAt` and cameras align consistently)
- **Scale:** `1 world unit = 1 meter` (human height ~`1.7`, door ~`2.2`, gravity `-9.81`)
- **Rotations:** Prefer quaternions or `lookAt` for 3D orientation; if using Euler angles for FPS/TPS cameras, set `rotation.order = 'YXZ'` (yaw before pitch).

## GPU Resource Lifecycle (`ResourceScope`)

`WebGPURenderer` caches bind groups, pipelines, and render objects. Never rely on garbage collection for GPU resources:

1. Register every created geometry, material, texture, render target, and `RenderPipeline` with `scope.track(resource)`.
2. On game `reset()`, dispose the level/world `ResourceScope` and clear the scene before rebuilding.
3. On full unmount/teardown, stop the animation loop (`renderer.setAnimationLoop(null)`), dispose all scopes, and call `renderer.dispose()`.
4. Keep external assets under `games/<slug>/assets/` and import via `?url` or `new URL('./file.glb', import.meta.url)` so standalone exports stay self-contained.
