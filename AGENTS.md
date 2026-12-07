# game-lab — Agent Contract

Local monorepo for building and experimenting with **Three.js (WebGPU + TSL)** games.

## Commands

```bash
bun install                                # install workspaces (isolated linker + catalog)
bun run dev                                # Vite MPA dev server: gallery at /, games at /games/<slug>/
bun run dev:mobile                         # Vite + Tailscale HTTPS (:8444) for mobile WebGPU testing
bun run new-game <slug> [--template name]  # templates: minimal-3d (default) | action-physics | shader-tsl
bun run check                              # typecheck + biome lint + game manifests + import boundaries
bun test                                   # fast deterministic simulation tests (Bun test runner)
bun run verify                             # check + test
bun run smoke <slug> [--mobile]            # headless Playwright (?forceWebGL=1) boot/error/pixel/3x-leak + screenshots
bun run bench <slug> [--quick] [--mobile]  # headless Playwright frame-time, sim CPU & draw-call benchmark -> .bench/
bun run export-game <slug>                 # standalone relative-path build + itch.io zip in exports/
```

## Layout

- `packages/core` (`@lab/core`) — WebGPU renderer bootstrap, `Timer` fixed loop, `ResourceScope`, input, seeded PRNG, `window.__GAME__` bridge, ZzFX audio helper.
- `packages/debug` (`@lab/debug`) — dev-only dynamic import: Three.js `Inspector`, Tweakpane tuning panel (persists to `src/tuning.json`), debug orbit camera & wireframes.
- `gallery/` — launcher UI at `/`; globs `games/*/game.json` and thumbnails only (never imports game code).
- `games/<slug>/` — self-contained games with `game.json`, `GAME.md`, `STATE.md`, `index.html`, `src/{main,sim,view}.ts`, `tests/`.
- `templates/` — starter scaffolds (`minimal-3d`, `action-physics`, `shader-tsl`).
- `docs/` — architecture, workflow, verification, art/audio toolbox, and gotchas.

## Non-Negotiable Invariants

1. **WebGPU + TSL first (Three.js `0.187.0` pinned):**
   - Import Three.js runtime classes from `'three/webgpu'` and shaders from `'three/tsl'`.
   - Never mix legacy `WebGLRenderer`, `ShaderMaterial`, `onBeforeCompile`, or `EffectComposer`.
   - Use `RenderPipeline` (not `PostProcessing`), `Timer` (not deprecated `Clock`), `PCFShadowMap` (not removed `PCFSoftShadowMap`), and `SkyMesh`/`WaterMesh` (not WebGL-only `Sky`/`Water`).
   - Always `await renderer.init()` before first render or resolving `window.__GAME__.ready`.
   - Respect `?forceWebGL=1` (handled automatically by `createWebGPURenderer` in `@lab/core`) so headless Playwright runs cleanly via TSL→GLSL fallback.
2. **Split simulation from rendering:**
   - `games/<slug>/src/sim.ts` must **never** import `three`, `three/webgpu`, `three/tsl`, or DOM APIs.
   - No `Math.random()`, `Date.now()`, or `performance.now()` inside `sim.ts` — use `createRng(seed)` and fixed `dt` (`1 / 60`).
3. **Strict boundaries:**
   - `gallery/` never imports `games/*/src`. Games never import other games. Packages never import `games/` or `gallery/`.
   - Keep game assets inside `games/<slug>/assets/` imported via `?url` or `new URL(..., import.meta.url)` (never root `public/`) so standalone exports work.
   - Do not upgrade `three` or `@types/three` without checking the Three.js Migration Guide and re-running `bun run verify` + `bun run smoke`.
4. **Coordinate & units contract:**
   - Right-handed, **+Y up**, **-Z forward**, **1 world unit = 1 meter**.
5. **GPU disposal & zero leaks:**
   - Track every geometry, material, texture, render target, and `RenderPipeline` in `ResourceScope`.
   - On reset/teardown, dispose the scope; on full unmount, call `renderer.setAnimationLoop(null)` and `renderer.dispose()`.
   - Remember `Object3D.dispose()` does **not** free GPU buffers.
6. **Debug bridge & dev-only tooling:**
   - Every game exposes `window.__GAME__` via `attachGameBridge()` in dev/QA (`import.meta.env.DEV || __LAB_BRIDGE__`), never in standalone production exports unless explicitly enabled.
   - Lazy-import `@lab/debug` behind `import.meta.env.DEV`.

## Workflow & Definition of Done

1. Before writing code for a new game, read `docs/WORKFLOW.md` and write a 1-page `games/<slug>/GAME.md` (with explicit **Non-Goals**).
2. Before modifying an existing game, read its `GAME.md` and `STATE.md`.
3. Every change must pass:
   - `bun run verify` (zero TS, Biome, manifest, boundary, or unit-test failures)
   - `bun run smoke <slug>` (zero console/page/WebGL errors, non-blank canvas, zero GPU memory growth across 3× `reset()`, screenshots inspected in `.smoke/<slug>/`)
4. Update `games/<slug>/STATE.md` when wrapping up a session and append reusable discoveries to `docs/GOTCHAS.md`.

## Where to Look

- Architecture & boundaries: `docs/ARCHITECTURE.md`
- Game-making phases & templates: `docs/WORKFLOW.md`
- Debug bridge & Playwright verification: `docs/VERIFICATION.md`
- Procedural art, TSL looks, ZzFX audio & asset pipeline: `docs/ART-AUDIO-TOOLBOX.md`
- Mobile Tailscale HTTPS serving & touch controls: `docs/MOBILE-TESTING.md`
- Hard-won lessons & r187 notes: `docs/GOTCHAS.md`
