# State — helm-lab

- **Phase:** 4 (complete playable Three.js r187 WebGPU/TSL + Rapier3D port)
- **Last verified:** 2026-12-06 (`bun run verify` ✅, desktop + mobile `smoke` ✅, `build` ✅, `export-game` ✅, 7-segment `bench` ✅)

## Last Action

Completed the full port of Helm Lab from `godot-game-lab` (`main` @ `d53c0c8`, including commit `617cabd`'s fleet refit, plank cel shader, and perf pass) to Three.js r187 WebGPU/TSL + Rapier3D, followed by a visual/benchmark polish pass:

- Switched `ocean.ts` from `MeshStandardNodeMaterial` to `MeshToonNodeMaterial` + Lambert `OceanLightingModel` and removed the extra `/PI` divisor in `ocean.ts`, `sail.ts`, and `pennant.ts` so sea and canvas match Godot's bright sunlit cel palette.
- Added real TSL `If` fast paths in `ocean.ts` (vertex Gerstner skip past 310 m, fragment far-field fast path past 320 m), boosting software SwiftShader FPS ~20% (`6.2 → 7.4 avg fps`, `p99` roughly halved).
- Parameterized `cel-surface.ts` with uniforms instead of per-material baked literals, collapsing compiled shader programs (`78 → 49–51`).
- Fixed `packages/core` `readRendererMetrics` to read per-frame `info.render.drawCalls` (instead of cumulative `calls`) and preserved pre-restore segment `finalState` in `scripts/bench.ts`.
- Fixed mobile portrait/narrow HUD layout (`body.helm-touch-active` lowers `#hud` below the 44 px top chip row, hides keyboard hints, widens narrow `ANCHOR`), flushed `#debug-line` on bridge steps, set gallery `"order": 15`, and updated `thumbnail.png`.

## Verification

- `bun run verify` — **107 pass, 0 fail (4,764 assertions)** across 15 files (all 8 pure suites + 12 Rapier3D integration suites + `packages/core` + existing games); `tsc --noEmit`, Biome, `check:games`, and `check:boundaries` clean.
- `bun run smoke helm-lab --update-thumbnail` — PASS (`webgl2`, `lum=112.57`, `var=1927.88`, `tick=90`, 3× reset flat at `66 geos / 5 tex`).
- `bun run smoke helm-lab --mobile` — PASS (`webgl2`, `lum=98.29`, `var=2186.72`, `tick=90`, 3× reset flat at `52 geos / 5 tex`).
- `bun run build` & `bun run export-game helm-lab` — PASS (`helm-lab` JS 79.96 kB gzip; standalone `exports/helm-lab.zip` built in 274 ms).
- `bun run bench helm-lab` (7 segments, SwiftShader WebGL2): `7.0–7.4 avg fps`, `sim 1.69–2.99 ms/tick`, `73–87 calls/frame`, `46.9k–53.4k tris`, `66–70 geos`, `5 tex`, `49–53 programs`.
- Desktop and mobile screenshots inspected in `.smoke/helm-lab/` against Godot's `thumbnail.png`.

## Next Step

Run a live mobile playtest over Tailscale HTTPS (`bun run dev:mobile`) on a physical iPhone to record native WebGPU frame times and visual A/B of the fleet refit + plank cel shader.

## Open Items

- Reattach the dev debug panel's `OrbitControls` after a mid-session reset (currently holds the pre-reset camera until reload; normal chase/helm/broadside/overview switching works after resets).
- Record real-device WebGPU benchmark numbers via `bun run dev:mobile` / phone playtest.
