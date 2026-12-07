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
- `MeshBasicNodeMaterial` silently ignores `material.normalNode` and has no `emissiveNode` — subclass `MeshToonNodeMaterial` + `LightingModel` for custom cel/toon shaders with normal bevels and real `DirectionalLight` shadows (`lightColor` in `direct()` already includes shadow attenuation).
- In Three r187 (`useLegacyLights = false`), `DirectionalLight` `lightColor` is NOT multiplied by `π`. Custom `LightingModel.direct()` implementations porting Godot `light()` shaders must NOT divide by `PI` (unlike Godot Compatibility), or surfaces render ~3× too dark; likewise `MeshStandardNodeMaterial` divides Lambert diffuse by `π`.
- Three r187 only invokes a material's `setupFog()` override when `scene.fog` is non-null — attach a `FogExp2` to `scene.fog` and override `setupFog()` when you want linear-in-depth exponential fog (`1 - exp(-depth * density)`) instead of quadratic `FogExp2`.
- `renderer.info.render.calls` is **cumulative** since app start; `renderer.info.render.drawCalls` is the per-frame draw-call count. Shader program count lives at `renderer.info.memory.programs`.
- Three r187 keys WebGPU/WebGL shader program reuse by generated shader source text: baking per-material JS color/number literals into TSL nodes compiles a separate program per material instance. Pass per-material parameters as `uniform(...)` so materials share programs.
- WGSL rejects `fwidth()` / `dFdx()` / `dFdy()` inside non-uniform control flow (`If`) — keep derivative-based anti-aliasing branchless (`select` / soft smoothstep fades), while reserving TSL `If` fast paths for derivative-free branches (e.g. far-ocean wave/seabed skips).
- `InstancedMesh` custom per-instance TSL attributes use `THREE.InstancedBufferAttribute` + `attribute('name', 'vec4')`; buffer length must be exact (`count * stride`) or WebGPU fails validation.
- Vite 8's `KNOWN_ASSET_TYPES` does **not** include `.glb`/`.gltf` — import GLBs with explicit `?url` (`import hullUrl from '../assets/forma/ship_sloop.glb?url'`) so both `dev` and `export-game` bundle them cleanly.
- Rapier3D `applyImpulseAtPoint(impulse, point, wakeUp)` expects a **world-space** point (`bodyPos + offset`), not a body-relative offset like Godot's `apply_impulse`. When setting explicit principal inertia with `setAdditionalMassProperties`, give colliders `density = 0` so collider shapes do not add extra mass/inertia on top.
- Cross-reset caches (parsed GLB geometries, indexed ocean clipmaps, procedural island meshes) must stay **outside** per-reset `ResourceScope`; track only per-view materials, per-view geometries, and lights so 3× `reset()` neither disposes shared caches nor leaks shadow maps.
- On mobile touch viewports (`320–390 px` portrait and `844×390` landscape), offset the top-left HUD card below any top-right touch chip strip (e.g. via a `body.<slug>-touch-active` class), hide keyboard hint lines, and skip auto-mounting the dev Tweakpane when touch controls are active unless `?debug=1` is passed.
- Godot Compatibility → Three.js r187 porting rule: keep Three's `ACESFilmicToneMapping` at exposure `1.05` (matches Godot ACES white=32 / exposure=1.0 within `0.006`), drop Godot's sRGB-in / cubic-polynomial-out shader workarounds (`Color('#hex')` is already linear), and replace `FogExp2` with a linear-in-depth `setupFog` override (`1 - exp(-depth * density)`) when matching Godot exponential fog.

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
