# game-lab

A local-first monorepo for rapidly prototyping and polishing **Three.js (WebGPU + TSL)** games, with shared tooling, documented agentic workflows, a local gallery launcher, and an automated Playwright verification & screenshot harness.

## Quick Start

```bash
bun install
bun run dev
```

Open the printed local URL (default `http://localhost:5173/`) to browse the gallery and launch games at `/games/<slug>/`.

## Common Commands

| Command                                             | Purpose                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `bun run dev`                                       | Start Vite MPA dev server (gallery + all games)                                       |
| `bun run dev:mobile`                                | Serve gallery & games over Tailscale HTTPS (`:8444`) for mobile WebGPU                |
| `bun run new-game <slug>`                           | Scaffold a new game from `templates/minimal-3d`                                       |
| `bun run new-game <slug> --template action-physics` | Scaffold a Rapier3D physics game                                                      |
| `bun run new-game <slug> --template shader-tsl`     | Scaffold a TSL shader / `RenderPipeline` sandbox                                      |
| `bun run check`                                     | Run TypeScript, Biome, manifest, and boundary checks                                  |
| `bun test`                                          | Run fast deterministic simulation unit tests                                          |
| `bun run verify`                                    | Run `check` + `test`                                                                  |
| `bun run smoke <slug> [--mobile]`                   | Run Playwright boot, pixel, 3× leak & screenshot check (`--mobile` for 390×844 touch) |
| `bun run bench <slug> [--quick] [--mobile]`         | Run Playwright frame-time, sim CPU, and draw-call benchmark (writes `.bench/*.json`)  |
| `bun run export-game <slug>`                        | Build standalone relative-path bundle + itch.io zip in `exports/`                     |

## Documentation

- [AGENTS.md](./AGENTS.md) — concise rules, invariants, and Definition of Done for coding agents
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — monorepo structure, `sim.ts` / `view.ts` split, and resource scoping
- [docs/WORKFLOW.md](./docs/WORKFLOW.md) — phased game-making workflow, `GAME.md` / `STATE.md`, and playtest rubric
- [docs/VERIFICATION.md](./docs/VERIFICATION.md) — 4-tier verification ladder, `window.__GAME__` contract, and Playwright harness
- [docs/ART-AUDIO-TOOLBOX.md](./docs/ART-AUDIO-TOOLBOX.md) — code-first art direction, TSL style recipes, ZzFX audio, and CC0 assets
- [docs/MOBILE-TESTING.md](./docs/MOBILE-TESTING.md) — Tailscale HTTPS WebGPU testing on iOS/Android and `@lab/core` touch controls
- [docs/GOTCHAS.md](./docs/GOTCHAS.md) — append-only log of Three.js r187 and browser/tooling pitfalls
