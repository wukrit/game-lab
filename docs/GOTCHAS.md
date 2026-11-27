# Gotchas & Hard-Won Lessons

Append concise one-liners whenever you hit a subtle bug so future sessions avoid repeating it.

## Three.js r187 (`0.187.0`) & WebGPU

- `THREE.Clock` is deprecated (r183) — use `Timer` from `'three/webgpu'` (`timer.update(timestamp)` + `timer.getDelta()`).
- `PostProcessing` was renamed to `RenderPipeline` (r183); never mix `EffectComposer` with `WebGPURenderer`.
- `PCFSoftShadowMap` was removed (r186) — use `PCFShadowMap` (now soft by default).
- `CubeUVReflectionMapping` was removed (r187); `PMREMGenerator` now uses cube render targets.
- `Object3D.dispose()` only dispatches an event — it does **not** free geometry, material, or texture GPU memory. Always use `ResourceScope`.
- Shadow-casting lights (`DirectionalLight` with `castShadow = true`) allocate GPU shadow-map textures that leak on scene reset unless `scope.trackObject(scene)` runs before `scene.clear()` so `light.shadow.dispose()` + `light.dispose()` are called.
- `RenderPipeline.dispose()` does **not** automatically dispose child TSL post-processing nodes (`pass(scene, camera)`, `bloom(...)`) — track every `PassNode` and `BloomNode` in `ResourceScope` so their render-target mip chains are freed on reset.
- `stats-gl` breaks/warns under `WebGPURenderer` (especially on WebGL2 fallback) — use Three.js's built-in `Inspector` (`three/addons/inspector/Inspector.js`).
- Always `await renderer.init()` before manual synchronous rendering or resolving `window.__GAME__.ready`.

## Headless Playwright & Testing

- Headless Chromium without a physical GPU often fails or hangs on native WebGPU — always pass `?forceWebGL=1` in automated smoke tests with `--use-angle=swiftshader --enable-unsafe-swiftshader`.
- On Linux, long `TMPDIR` paths break Chromium's `SingletonSocket` (108-byte Unix socket limit) — `scripts/lib/playwright-helpers.ts` automatically falls back to `TMPDIR=/tmp`.
- Sample the composited Playwright PNG rather than `ctx.drawImage(webglCanvas)` (without `preserveDrawingBuffer: true`, `drawImage` reads a cleared black backbuffer).
- Every `index.html` needs an inline data-URI `<link rel="icon">` so headless runs don't fail on `/favicon.ico` 404 console errors.
- A page with zero console errors can still render a black canvas — always verify non-blank pixels in `scripts/smoke.ts`.
- Never allocate `new Vector3()` / `new Quaternion()` inside hot simulation/render loops; use module-scope scratch objects.

## Monorepo & Tooling

- Keep Vite root at the repo root so HMR works across source-level `packages/*` imports without a package build step.
- Game assets must live in `games/<slug>/assets/` (never root `public/`) and use relative URLs so `bun run export-game <slug>` produces working standalone bundles.
- Use `@dimforge/rapier3d-compat` (base64-inlined WASM) to avoid `SharedArrayBuffer` / COOP-COEP header friction on static hosts like itch.io.
- Mobile browsers block `navigator.gpu` (WebGPU) over plain HTTP Tailscale IPs (`http://100.x.y.z:5173`) — always use `bun run dev:mobile` (`tailscale serve` HTTPS) when testing WebGPU on a phone.
