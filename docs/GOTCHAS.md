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
- When a TSL material sets `positionNode`, the node replaces `positionLocal`, so `instanceMatrix` (and therefore a tiny "hidden" instance matrix) is **ignored**. To hide an instanced billboard, collapse its per-instance size/opacity attributes to zero — the shader must do the hiding, not the matrix.
- Billboard quads built in the vertex stage must take the camera basis from `cameraWorldMatrix` columns (`cameraWorldMatrix.mul(vec4(1,0,0,0)).xyz` = right, `…(0,1,0,0)` = up), never `cameraViewMatrix`, because the position node is already world space.
- `premultipliedAlpha: true` makes `NodeMaterial.setupOutput()` multiply rgb by alpha, so a custom `colorNode` must return **straight** `vec4(color, alpha)`; returning already-premultiplied rgb squares the alpha and visibly darkens/thins the edges. Blend factors then become One/OneMinusSrcAlpha as intended.
- Per-instance smoke puffs can be depth-sorted on the CPU with a preallocated `Uint16Array` order list + `Float32Array` depths and an insertion sort; sorting key is `dot(puffPos - cameraPos, cameraForward)` from `camera.matrixWorld` (column 2 negated), descending = back-to-front (largest positive forward depth draws first).
- Vite 8's `KNOWN_ASSET_TYPES` does **not** include `.glb`/`.gltf` — import GLBs with explicit `?url` (`import hullUrl from '../assets/baku/ship_sloop.glb?url'`) so both `dev` and `export-game` bundle them cleanly.
- Rapier3D `applyImpulseAtPoint(impulse, point, wakeUp)` expects a **world-space** point (`bodyPos + offset`), not a body-relative offset like Godot's `apply_impulse`. When setting explicit principal inertia with `setAdditionalMassProperties`, give colliders `density = 0` so collider shapes do not add extra mass/inertia on top.
- Cross-reset caches (parsed GLB geometries, indexed ocean clipmaps, procedural island meshes) must stay **outside** per-reset `ResourceScope`; track only per-view materials, per-view geometries, and lights so 3× `reset()` neither disposes shared caches nor leaks shadow maps.
- On mobile touch viewports (`320–390 px` portrait and `844×390` landscape), offset the top-left HUD card below any top-right touch chip strip (e.g. via a `body.<slug>-touch-active` class), hide keyboard hint lines, and skip auto-mounting the dev Tweakpane when touch controls are active unless `?debug=1` is passed.
- Never use TSL's global `time` node for animated shaders (like drifting clouds) in pausable games — `time` tracks wall-clock renderer time and keeps advancing while the sim is paused; pass a CPU-wrapped uniform driven by `sim.elapsed` instead.
- `ResourceScope.trackMaterial()` only scans direct material properties, not `texture(...)` nodes buried inside a TSL `colorNode` graph — either cache shared procedural `DataTexture` atlases at module scope (outside `ResourceScope`) or call `scope.track(tex)` explicitly so 3× `reset()` never leaks textures.
- Godot Compatibility → Three.js r187 porting rule: keep Three's `ACESFilmicToneMapping` at exposure `1.05` (matches Godot ACES white=32 / exposure=1.0 within `0.006`), drop Godot's sRGB-in / cubic-polynomial-out shader workarounds (`Color('#hex')` is already linear), and replace `FogExp2` with a linear-in-depth `setupFog` override (`1 - exp(-depth * density)`) when matching Godot exponential fog.

## Headless Playwright & Testing

- Headless Chromium without a physical GPU often fails or hangs on native WebGPU — always pass `?forceWebGL=1` in automated smoke tests with `--use-angle=swiftshader --enable-unsafe-swiftshader`.
- On Linux, long `TMPDIR` paths break Chromium's `SingletonSocket` (108-byte Unix socket limit) — `scripts/lib/playwright-helpers.ts` automatically falls back to `TMPDIR=/tmp`.
- Sample the composited Playwright PNG rather than `ctx.drawImage(webglCanvas)` (without `preserveDrawingBuffer: true`, `drawImage` reads a cleared black backbuffer).
- Use an inline data URI or a game-local SVG for `<link rel="icon">` so headless runs avoid a `/favicon.ico` 404. Verify the URL in the standalone build.
- A page with zero console errors can still render a black canvas — always verify non-blank pixels in `scripts/smoke.ts`.
- Never allocate `new Vector3()` / `new Quaternion()` inside hot simulation/render loops; use module-scope scratch objects.

## Monorepo & Tooling

- Keep Vite root at the repo root so HMR works across source-level `packages/*` imports without a package build step.
- Game assets must live in `games/<slug>/assets/` (never root `public/`) and use relative URLs so `bun run export-game <slug>` produces working standalone bundles.
- Use `@dimforge/rapier3d-compat` (base64-inlined WASM) to avoid `SharedArrayBuffer` / COOP-COEP header friction on static hosts like itch.io.
- Mobile browsers block `navigator.gpu` (WebGPU) over plain HTTP Tailscale IPs (`http://100.x.y.z:5173`) — always use `bun run dev:mobile` (`tailscale serve` HTTPS) when testing WebGPU on a phone.

## Rendering checks from Helm Lab

- `OrbitControls` can reorient the camera during construction even if the panel starts disabled. Apply the gameplay camera pose after debug setup and inspect a paused spawn away from the world origin.
- For a cylindrical sky lookup, wrapping `atan` to a texture coordinate creates a jump in the screen-space derivatives at the seam. Sample the bank at an explicit mip level there, repeat horizontally, and leave a clear row at the clamped upper edge.
- Sample water textures before a non-uniform TSL `If` that skips distant detail. Use `.toVar()` to keep the implicit derivatives in uniform control flow on WebGPU. Check both the WebGL2 fallback and native WGSL.

- For static, non-indexed scenery, place close-only triangles first, shared terrain next and distant silhouettes last. Two `BufferGeometry` objects can share each `BufferAttribute` and select overlapping vertex ranges with `setDrawRange()`. Keep both geometries in the same cache and dispose them together. Check the shared coastline vertices and triangle counts on both sides of the `LOD` switch.
- When fitting trim to an imported hull, intersect the cross-section edges with the intended trim height and take the outermost hit on each side. Quantize the station key so tiny positive and negative offsets around zero collapse into the same section.

- In r187, `NodeMaterial.setupPosition` applies the instance transform before evaluating `positionNode`. For batched wing beats or tail motion, derive the bend weight from `positionGeometry`, then add the offset to `positionLocal`. Using the transformed position as the weight can fling distant instances out of view.
- Give moving weather an unwrapped simulation clock, even when waves use a periodic one. Keep weather samples independent of query order so rendering distant clouds cannot change the wind the player feels. A low-resolution, linearly filtered data texture can share that field across sky, water and land.

## Sailing charts and pauses

- For a north-up chart in a −Z-forward world, compute the clockwise bearing with `atan2(target.x - ship.x, ship.z - target.z)`. Use the inverse of the SVG's `getScreenCTM()` for taps so the same conversion works after rotation, resizing and safe-area padding.
- A `FixedLoop` pause skips scheduled updates. Explicit bridge steps still invoke the update callback. Guard both paths while a modal owns the controls, clear held pointers on entry and restore the previous pause setting when it closes.
- Judge a docking approach by horizontal speed. Counting the hull's vertical velocity can reject a stationary vessel in a swell. Give cast-off a little distance before showing the arrival prompt again.

## Captured touch gestures

- A captured pointer keeps sending events to the control where the drag started. For a drag-to-cancel target, measure the visible zone with `getBoundingClientRect()` and check the path between successive client coordinates, including the final lift. Invalidate the pointer before releasing capture so a late event cannot complete a cancelled action.
- A touch browser can deliver a pair of pointer presses and omit a compatibility click, especially during multi-touch. For a toggle that needs to work while another finger holds a control, handle the press directly and keep keyboard activation through the native button. Check rapid taps and both mirrored layouts.

- Test blocked music playback by rejecting `play()` with `NotAllowedError` until a real tap. Automated Chromium may allow playback before input. Retry on touch release in capture phase and resume the Web Audio context in the same gesture.
- For an MP3 bank, put silence around each one-shot and repeat the crossfaded loop seam on both ends. Start and end loops inside the matching audio to keep codec padding out of the sea and rain beds.
- Keep pointer displacement in screen coordinates. When a view can switch sides, test drag direction by projecting the resulting marker through the camera on each side. A correctly moving HUD alone can mask an inverted world guide.
- A full-screen grid dialog can grow an implicit row to the height of a letter and push its action off a short phone screen. Give the dialog a `minmax(0, 1fr)` row and column, let the notes scroll, and check the last button in both orientations. Clip torn edges on the background pseudo-element so focus rings and hit areas stay intact.
- For a continuous touch strip, measure the area used by pointer math as well as the visible buttons. With CSS Grid, write explicit track widths when using named areas in the `grid-template` shorthand. A `repeat()` there can invalidate the entire declaration and stack controls into one cell. Test each mirrored button’s center with `elementFromPoint` in addition to comparing rectangles.
- For a reversible drop target, use the captured pointer’s current position for highlighting and the release position for commitment. A segment crossing check would cancel even after the finger leaves. Give an SVG fan’s transparent wrapper `pointer-events: none` and restore hit testing on the sectors so the wrapper cannot intercept a tap on the button beneath.

## Baku static meshes in Helm Lab

- Keep the `part__surface` node name when exporting a collection. Blender may suffix repeated names across collections. Export one ship at a time with exactly one object named `hull__hull` so surface queries see the correct shell.
- For flat-shaded paint, weld identical position and color pairs only. Expand triangle indices before computing normals or neighboring faces will share lighting. Keep `COLOR_0` in linear space for the town lights and wildlife shaders.
- The two island detail ranges share their middle vertices. Put shrub cores there, keep both silhouettes on the same pivot and recalculate wind flex relative to the planted trunk base.

## Shoreline construction

- A level pad for a building can raise terrain through adjacent decking. Apply landing clearance after leveling, include the footprint in the island cache key and exclude both beach rocks and scattered foliage. Check the baked triangles against the space above the deck. A triangle can cross the landing even when all three vertices are outside it.
- Check shoreline joins from above, along the deck and from below the cliff. A top-down view can hide unsupported masonry or a height mismatch. The [Helm Lab model review](../games/helm-lab/MODEL-REVIEW.md) includes matched examples and camera offsets.

## Rain and water in a moving camera

- Dividing total drop travel by the current view height can reverse the apparent fall during a zoom. Accumulate each frame's projected travel using that frame's field of view and aspect. Keep the phase bounded and use whole screen traversals per wrap. Test a gradual zoom after 90 seconds, a paused zoom and a wrap.
- Helm Lab's submerged rock radius is only 80% of the island radius. Using it as a surf line can hide the breakers under the beach. Check the visible shelf at different wave heights from above and near the water. Keep depth and grounding tied to the chart.
- In a non-uniform fragment branch, sample a mip explicitly or perform the texture read before branching. A reflected cloud bank also needs a soft mip to prevent the azimuth seam and sharp facets from flickering.

## Celestial lighting

- Use elapsed simulation time for multi-day cycles. A clock that wraps at midnight will repeat the same moon every night. For a fixed lighting preview, freeze both the hour and the phase.
- Give the sun and moon their own sky directions. When reusing one shadow light, fade its intensity and the directional highlights on the water before switching horizons. Project lunar markings onto disc-local axes so the texture stays attached throughout the arc.

## Measuring a sailing route

- Compare routes in pairs with the same hull, weather and seed. Measure elapsed simulation ticks, actual distance, time in wind shadow, contact and grounding separately. A longer passage can be quicker if it leaves shelter sooner.
- Repeat with a different departure maneuver before setting a time limit. In the [Helm Lab passage study](../games/helm-lab/docs/pirates/14a-passage.md), holding the helm centered for eight seconds reversed the typical cost of stopping. Inspect pier contact even when every run reaches its destination. Test with human steering before promising a difficulty level.

## Checking a cosmetic reward

- Compare the same camera, simulation tick, light and render size with the item stowed, worn, worn and stowed. Copy each frame immediately after the bridge redraw, before the browser can discard the drawing buffer. Run a control that leaves the item alone. Tiny changes can appear even there.
- Check the largest connected patch alongside the total changed area. Several small flags can add many pixels without making a single emblem easier to read. Test what the player can identify in normal play with the HUD visible. The [Two Shores study](../games/helm-lab/docs/sea-of-thieves/16-visibility.md) includes matched canvas examples for all four camera presets.
