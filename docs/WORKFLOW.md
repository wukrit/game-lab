# Agentic Game Development Workflow

Build small, verify visually, and keep scope locked before polishing.

## Phased Lifecycle

| Phase                         | Goal                                                               | Exit Gate                                           |
| ----------------------------- | ------------------------------------------------------------------ | --------------------------------------------------- |
| **0. Brief**                  | Write 1-page `GAME.md` (pitch, core loop, controls, **Non-Goals**) | Scope approved before coding                        |
| **1. Skeleton**               | `bun run new-game <slug>`, verify boot & bridge                    | `bun run verify` + `bun run smoke <slug>` pass      |
| **2. Greybox Core Loop**      | Primitives only; playable loop + deterministic `sim.ts`            | Determinism test passes + human feels the core loop |
| **3. Vertical Slice**         | Win/lose/restart cycle, scenarios, core mechanics                  | 3× `reset()` leaks zero GPU resources               |
| **4. Visual / Audio / Juice** | Palette, lighting rig, TSL materials, ZzFX SFX, shake/hitstop      | Before/after screenshots + playtest rubric review   |
| **5. Export (optional)**      | `bun run export-game <slug>`                                       | Standalone zip runs from a plain static server      |

## Session Protocol

1. Read `AGENTS.md`, `games/<slug>/GAME.md`, and `games/<slug>/STATE.md`.
2. Tackle **one concern per session** (do not mix physics tuning, UI menus, and shader rewrites in one pass).
3. Run `bun run verify` and `bun run smoke <slug>` after changes; inspect the generated screenshots in `.smoke/<slug>/`.
4. Update `games/<slug>/STATE.md` with what finished, the next exact step, and any blockers.
5. Append reusable discoveries to `docs/GOTCHAS.md`.

## Stopping Rules

- If two consecutive passes produce no measurable improvement, stop and reassess the design or ask the user.
- Cap automated polish/critic loops at 3 rounds before a human playtest.
- Do not add menus, progression systems, or extra content until the greybox core loop is genuinely fun.

---

## Template: `games/<slug>/GAME.md`

```markdown
# <Game Title>

## Pitch

One sentence describing what the player does and why it's fun.

## Core Loop

1. Input / action
2. Immediate feedback & risk
3. Outcome / score / restart

## Controls

- `WASD` / Arrows — Move
- `Space` — Action
- `R` — Restart

## Camera & World

- Camera: e.g. fixed isometric / third-person follow (FOV 40)
- World: dimensions, scale (1 unit = 1 m), visual style

## Non-Goals (Explicit Cuts for v1)

- No multiplayer, no save system, no skill trees, no complex menus.

## QA Scenarios (for `window.__GAME__.reset({ seed, scenario })`)

- `default`: Standard opening state
- `action`: Mid-action state for visual & physics verification
- `gameover`: End-state / restart verification
```

---

## Template: `games/<slug>/STATE.md`

```markdown
# State — <slug>

- **Phase:** 1 (Skeleton) | 2 (Greybox) | 3 (Vertical Slice) | 4 (Polish)
- **Last verified:** YYYY-MM-DD (`verify` ✅ / `smoke` ✅)

## Last Action

What changed in the previous session.

## Next Exact Step

The single next milestone or task to execute.

## Open Questions / Blockers

Anything needing a human playtest or taste decision.
```

---

## Playtest Rubric (Score 1–5)

Evaluate manually after Phase 2 and Phase 4. Aim for all dimensions ≥ 3 in Greybox and ≥ 4 before shipping:

1. **Clarity:** Goal and threats are obvious within 5 seconds with no tutorial wall.
2. **Responsiveness:** Controls feel crisp with zero input lag or awkward camera fighting.
3. **Feedback:** Every action produces visual + audio confirmation within ~100 ms.
4. **Challenge / Pacing:** Fair difficulty curve; quick restart (< 1 second).
5. **Readability:** Silhouettes, lighting, and contrast read cleanly at 1280×720.
6. **Performance:** Smooth 60 FPS, zero hitches, clean restart memory.
