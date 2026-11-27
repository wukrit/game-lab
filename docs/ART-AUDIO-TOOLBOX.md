# Code-First Art, Procedural Visuals, Audio & Asset Pipeline

Optimize for tight code→screenshot iteration loops. Avoid Blender/photoreal bottlenecks until a game's core loop is proven.

## Code-First Art Direction Rules

1. **Palette discipline:** Pick 6 cohesive colors + 1 high-contrast accent in `src/tuning.json` or `src/palette.ts`. No ad-hoc random hex values.
2. **Hue-shifted lighting:** Warm key sun (`DirectionalLight`) + cool sky/ground `HemisphereLight` (never flat `AmbientLight`-only scenes).
3. **Fog is composition:** Match `scene.fog` color to the background/horizon (`FogExp2` density `0.008–0.025`).
4. **Silhouettes first:** If an object is unreadable as a solid silhouette at 1280×720, fix geometry before tweaking materials.
5. **Camera FOV:** `35–45°` for stylized/isometric/third-person; `60–75°` for first-person.
6. **Subtle post-processing:** Keep bloom ≤ `0.35`, vignette ≤ `0.25`. Fix framing and lighting before adding post FX.

## Agent-Friendly Visual Styles (TSL / WebGPU)

| Style                             | Core Technique                                                          | Best For                              |
| --------------------------------- | ----------------------------------------------------------------------- | ------------------------------------- |
| **Stylized Low-Poly** _(default)_ | Faceted/beveled primitives, flat shading, vertex colors, warm sun + fog | Arcade, puzzle, action prototypes     |
| **Cel / Toon**                    | Quantized diffuse band in TSL + subtle outline pass in `RenderPipeline` | Characters, vibrant worlds            |
| **Retro PS1**                     | Low-res pixelation pass, nearest filtering, vertex snap, dense fog      | Horror, racing, nostalgia experiments |
| **Synthwave / Wireframe**         | Dark fog, emissive edges/grids, TSL bloom pass                          | Space, rhythm, abstract games         |

## Code-First Audio (ZzFX)

`@lab/core` includes a lightweight `AudioBank` powered by **ZzFX**:

- Zero audio files required; sounds are compact numeric arrays you can tweak in code.
- Handles browser autoplay unlock on first pointer/keydown gesture automatically.
- Supports pitch jitter (`±8%`) and mute toggle so rapid impacts don't sound robotic.
- Always keep audio clocks in real time (do not freeze audio during hitstop).

## External 3D Assets (When Needed)

Use external GLBs selectively for hero characters or animated props:

- **CC0 sources:** Kenney, Quaternius, KayKit, Poly Haven (textures/HDRIs), AmbientCG.
- **Keep raw packs out of git:** Put downloads in `vendor/` (gitignored) and commit only optimized `.glb` / `.ktx2` files inside `games/<slug>/assets/`.
- **CLI optimization:** Use `@gltf-transform/cli` (`meshopt` + `ktx2`) or `gltfpack` — never commit unoptimized multi-megabyte meshes.
- **Target budgets:** Props < 300 KB (< 5k tris), Characters < 2 MB (< 20k tris), Scenes < 8 MB (< 150 draw calls).
- **WebGPU note:** Always run `bun run smoke <slug>` after importing a new `.glb` to verify WebGPU accepts its vertex buffer layout.
