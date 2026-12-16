# State — helm-lab

- **Phase 20** — Sun and moon
- **Last verified** on 2026-12-15 in Chromium with WebGPU and WebGL2. Physical phone performance is still unmeasured for this revision.

## Mechanics research

The [Pirates! research atlas](docs/pirates/README.md) connects the 2004 PC game, other editions and recorded play to [possible next steps](docs/pirates/14-helm-lab.md). Its [Lantern Run study](docs/pirates/14a-passage.md) includes the script and data for 216 simulated passages at revision `242532f`. The study changes no gameplay. The delivery and rescue remain proposals.

The [Sea of Thieves atlas](docs/sea-of-thieves/README.md) covers cosmetic progression, exploration, crew roles and encounter design through 16 December 2026 UTC. The [Two Shores study](docs/sea-of-thieves/16-visibility.md) compares 360 pairs of phone-sized WebGL2 canvas views. The pennant changes the chase and overview views much more than the helm and broadside views. The [collection model](docs/sea-of-thieves/18-collection.md) and [one-handed playtests](docs/sea-of-thieves/19-tests.md) are proposals. Two Shores remains the game’s only permanent cosmetic reward.

## Sun and moon

- The discs now travel on separate east-to-west arcs. The moon rises at dusk every night so even a short sail can catch it. Its phase advances continuously over eight game days (88 minutes). A voyage seed sets the first phase. The fixed light presets hold a reproducible point in the first cycle.
- The moon shader lights a hemisphere and projects the markings in the moon's local frame. Clouds can cover it. A single directional light fades out at the horizon, then follows the other body. The water uses the same direction and the illuminated fraction controls the moon's glow, shadows and reflection.
- Check all eight phases using the clear 22:00 preset and seeds 4, 3, 18, 1, 42, 8, 7 and 11 in that order. Check twilight from both horizons and test the moon against the flags and upper touch controls in portrait.

## Rain motion and sea surface

- Rain now advances by the time since the last frame. A zoom starting 90 seconds into a shower used to make drops climb. With the same 55° camera widening by 0.05° per frame at 60 Hz, the dominant motion in a 1024 × 650 capture changed from 26–27 pixels up to 6 pixels down on successive frames. Both renderers showed the corrected direction.
- The ocean reflects the low cloud bank and breaks up sunlight with a third layer of ripples. Rain roughens the surface and waves develop patches of foam at compressed crests. The surf follows the sloping beach as the swell rises and falls. Wave displacement, chart depth and sailing physics are unchanged.
- Compared the same seed in chase, helm, broadside and overhead views, plus close views of the beach and portrait captures. Desktop and mobile WebGL2 smoke checks passed through three resets. The standalone export and all 214 tests passed.

## Harbor alignment and landmark clearance

See the [model review checklist](MODEL-REVIEW.md) for the before-and-after images, camera offsets, and the checks to repeat after changes to models, islands or berths.

- The narrow jetty now ends at the edge of each wider quay. Both have a deck height of 1.62 m and separate collision boxes. The berth, channel and chart coordinates are unchanged. `src/sim/harbor.ts` supplies the dimensions for the island, visual mesh and physics.
- The Baku towns have clear landings, adjusted cargo, stays and shopfronts. Stone steps connect the wharf to the lighthouse. The island builder grades the bank under each platform and reserves the area from shore rocks and vegetation. Fort Rock has a deeper tower footing on the exposed cliff side.
- Checked daylight and night views, both berths with all three ships, the wreck and the fort. Desktop and mobile WebGL2 smoke checks passed with stable geometry and texture counts through three resets. Inspected all six screenshots. The 212 tests include a check for triangle intersections over both quays at both detail levels.

## Baku model library

- The 12 GLBs in `assets/baku/` include the sloop, brigantine, galleon, lighthouse with brass portholes, and jetty with a hanging lantern. The fleet loads one ship at a time.
- The world scene brings both towns, the fort, wrecks, ferry, traders, wildlife, foliage, markers and props into Blender. Many of these build on the previous shapes. The game still generates the coastline, sea, sail cloth and rigging and animates the moving parts.
- See `GAME.md` for the export process and `tools/pack_models.py` for the packer. The local archive `exports/helm-lab-baku.zip` contains editable Fleet, Harbor and World scenes, Baku scripts and their inputs.

## Verification for phase 17

- `bun run verify` passed 211 tests. WebGL2 smoke checks held at 102 geometries on desktop and 94 on mobile with 10 textures each through three resets. Inspected all six screenshots and checked both layouts again over the mobile HTTPS link.
- Checked all three ships under WebGPU with oars deployed and switched between chase and helm views. Reviewed close-ups of the ports and landmarks, then raised the beached wreck to keep its broken deck visible above the sand.
- Rebuilt and booted the standalone game without the QA bridge. Vite still warns about large chunks.

## Brass-pin touch HUD

- The selected design is the default for touch and `?touch=1`. It replaces the temporary Reach and Low layouts. The desktop dashboard, full chart, saved mirror setting and combat preference stay in place.
- The helm sits low with 55 CSS pixels beyond its outer edge on a 390-pixel screen. Anchor, Row and Hold follow the opposite edge. A tap or hold opens the four-setting sail fan between them. The ship's actual sail position governs hoisting.
- Hold Fire and lift on Cancel in the Sails slot. Passing through it is reversible. The reticle follows the projected landing point and displays the current range. This supersedes the phase 10 crossing gesture.
- Artwork lives in `src/assets/instruments.ts`. The controls stay mounted for pointer capture. `src/sail-control.ts` handles the fan, and `src/helm-layouts.css` positions the controls in portrait and landscape.

## Verification for phase 16

- `bun run verify` passed 204 tests. Desktop and mobile WebGL2 smoke checks held at 87 and 82 geometries respectively, with 10 textures each through three resets. Inspected all six screenshots.
- Checked 104 combinations of viewport, safe-area insets, combat state and hand setting in Chromium. Tested both hands with live touch events on WebGPU, including full steering from the outer spokes, all four sail settings, anchor, rowing, Hold, side selection, cancel, sliding back into aim, reload and chart access.
- Rebuilt the standalone ZIP and checked automatic touch detection, stored left-hand and combat preferences, the chart table, sail selection after rotating to landscape and opening the chart. The standalone build has no QA bridge. Vite still warns about large chunks. Physical phone reach and performance need a playtest.

## Verification for phase 15

- `bun run verify` passed 202 tests. Desktop and mobile WebGL2 smoke checks passed with no GPU growth across three resets. Inspected the six captures.
- Checked both layouts and both hand settings across 104 viewport and safe-area cases with the course, combat and cancel overlays visible. Verified hit areas, overlaps and viewport bounds. Used Chromium touch input on the standalone export to switch layouts, turn from each outside spoke, change sails, drop anchor, row, hold, cancel and open the chart. Real phone reach and performance still need a playtest.

## The Sailmaker’s Silver

- Captain Mara lost the villages’ sail money when her skiff capsized. Reconstruct her view from four landmarks. A red X marks where a fishing net caught the silver. The tethered float, sparkles and crew message guide the last approach. Haul the chest aboard to identify Kit’s bent coin and choose a harbor.
- Either harbor master can pay the sailmaker. Kit takes the first ferry to market. The working ferry and the Two Shores pennant share the same gold cloth. **Sail the crossing** plots the other harbor. Existing pennant unlocks still work.
- The chart has torn paper edges, folded panels, inked routes, a wax seal on unread mail and an illustrated chest. Keep the sailing controls in their familiar places. See [VOYAGES.md](VOYAGES.md) for the three HUD concepts.
- The voyage bridge uses `chest` as the salvage course ID. The hunt stages and local storage keys are unchanged.

## Verification for phase 14

- All 200 tests passed, including the timing of the red X and the ferry, both delivery ports and the return course. Inspected all six WebGL2 smoke captures. Three resets held at 87 geometries and 10 textures on desktop and 82 and 10 on mobile.
- Sailed all three hulls through delivery on Chromium WebGPU with scripted controls and touch. Checked the letter, clue and harbor choice in portrait and landscape, down to 320 × 568 and 568 × 320. Verified the pennant across resets and a letter pickup at Turtle Fish Market.
- The standalone export starts with storage blocked and the music toggle works. Vite still warns about the size of the main bundle.

## Local flags and aiming controls

- Smugglers’ Key flies a navy swallowtail with a striped lighthouse. Turtle Isle flies a green flag with a gold turtle. Both designs move with the cloth. The Two Shores reward pennant is unchanged.
- Touch and mouse drags stay in screen coordinates until preview and release. Both use the same conversion for the active side. In portrait the chase camera faces more directly across the deck, and both chase and broadside views widen while aiming.

## Verification for phase 13

- All 199 tests passed. Four new camera tests project the guide through both views on both sides, check the direction of movement and verify both extremes fit at 390 × 844. Desktop and mobile WebGL2 smoke checks passed. Inspected all six captures and checked reset counts held at 87 geometries and 10 textures on desktop and 82 and 10 on mobile.
- Reproduced the right-side inversion and checked the fix in Chromium WebGPU. Compared the preview and release inputs for mouse and both touch layouts. Retested cancellation, hiding combat, rotation and the two harbor views. Rebuilt the standalone ZIP.

## Earlier waterfront and sound design

- The tower on Smugglers’ Key moved to the bluff at the head of the pier. Stone steps lead from the landing. Both towns now have two timber shacks, an animated flag, market gear and cargo. Turtle Isle has drying nets and fish stalls. The docking camera frames the tower and ship together.
- Two Shores is 14 dB quieter. The old two-second ambience and shared water sample have been replaced by a bank of 25 original effects and loops. The offline generators live in `tools/`. See [GAME.md](GAME.md) for the modelling and audio workflows.

## Verification for phase 12

- All 195 tests passed, including the new lighthouse and waterfront geometry checks. Desktop and mobile WebGL2 smoke checks passed with six captures inspected. Three resets held at 87 geometries and 10 textures on desktop and 82 and 10 on mobile.
- Checked both docks in Chromium WebGPU with the sloop and galleon, using temporary test spawns at 320 × 568, 390 × 844, 568 × 320 and 1280 × 800. Verified the live HTTPS sound prompt, music switch and mute, plus standalone playback with storage blocked.
- Regenerated the MP3s and cue table in a scratch folder and confirmed identical hashes. Rendered music, water, controls, weather and the bell together using the game’s Web Audio code. Hardware speaker balance still needs a phone playtest.

## Phase 11 · Original ferry story and music (story replaced in phase 14)

- Turtle Fish Market and Lightkeeper’s Wharf have waterfront shops, lanterns and solid jetties. Docking frames the village. Delivery earns a gold pennant for all hulls, sounds a bell fanfare and puts a gold-sailed ferry on the water and chart. The voyage resets on reload. The pennant and the decision to fly it persist locally when storage is available.
- The previous game had effects and ambience only. The original 96-second Two Shores theme tries to play on load. A blocked start offers **Tap for sound**. The first gesture unlocks the effects. **⋯ → Music** or **J** toggles the music. **M** mutes everything.

## Verification for phase 11

- All 192 tests passed, including both jetties, the ferry route from each port and departures with all three ships. Desktop and mobile WebGL2 smoke checks passed. Inspected six captures. Three resets held at 87 geometries and 10 textures on desktop and 82 and 10 on mobile.
- Played the hunt through the QA bridge with touch in Chromium WebGPU at Smugglers’ Key on the sloop and galleon. Checked the arrival view at 320 × 568, 390 × 844, 568 × 320 and 1280 × 800. Verified the pennant toggle across a reload and the pre-quest letter at Turtle Fish Market using a test spawn.
- Checked media playback time, the music switch, master mute and recovery after a simulated autoplay rejection on the live HTTPS build. Verified the MP3 and three WAVs are present in the standalone ZIP.

## Optional combat controls

- On touch, **Combat** above the wheel opens the aiming controls and target count. **Hide** puts them away and cancels any held aim. The toggle follows the mirrored layout. On desktop it sits beside **Chart**. Fresh touch sessions begin with combat hidden and desktop sessions begin with it open. The browser remembers the choice under `helm-lab:combat-hud` when storage is available.
- Drag across the red **×** while holding **Fire**. The first crossing cancels the gesture immediately, recenters the control and shows **Cancelled**. Lifting anywhere after that has no effect. Use **Esc** to cancel with a keyboard. Opening the chart, losing capture, rotating the phone or pausing also clears the held aim. The QA bridge reports `combatOpen` and `aiming`.
- Hidden controls leave the water free for looking around. Hiding combat disables live combat shortcuts and keeps reload progress intact. Short landscape layouts preserve a clear path to the course prompt and show the range once.

## Verification for phase 10

- `bun run verify` passed all 191 tests. Seven new gesture tests cover both hands, ordinary drags, boundary hits and crossing the circle between samples.
- Desktop and mobile WebGL2 smoke tests passed. Inspected all six captures. Three resets held at 87 geometries and 10 textures on desktop and 82 and 10 on mobile.
- In Chromium WebGPU, tested a swipe past the circle, returning to the original button before lifting, a second finger hiding combat, system cancellation, Escape, the chart and rotation. Cancellations left both reloads and the shot count unchanged. A fresh tap or drag still worked. Rapid toggles and the saved preference survived a reload.
- Checked 42 combinations of viewport, safe area and handedness with an active course. Tested the standalone ZIP build at 2× pixel density with browser storage blocked, including 568 × 320 landscape and 390 × 844 portrait. Vite still reports a large main chunk.

## Exploring the Twelve Isles

- Tap the folded map beside **⋯** or press **N**. The north-up chart uses the coast shapes from the scenario. Choose an island or a water position and set a course. The arrow at sea is relative to the bow. Island visits, the selected course and treasure progress survive a ship change. A new voyage or page reload clears them.
- Sail through the bottle near the gates or stop in port to get the letter. The letter prompt recedes after nine simulation seconds, or four if following another course. The chart keeps a wax seal for unread mail. Select **Treasure** to trace the sight lines. Drop anchor at the red float and take the chest to either port.
- Both ports use assisted docking near a floating gold lantern. Within 32 m and at most 5 horizontal knots, **Dock** turns the ship out to sea and rests the crew. **Cast off** restores control. The departure prompt stays clear until the ship leaves the harbor or the captain selects the same port again.
- The chart and berth pause the simulation and preserve the player's prior pause choice. The QA bridge exposes the hunt stage, inked landmarks, visited islands, berth, chart visibility and course under `getState().voyage`. The simulation's serialized sailing fields are unchanged.
- [GAME.md](GAME.md) has the controls and a spoiler-free walkthrough. [VOYAGES.md](VOYAGES.md) records the full roadmap, source references, puzzle solution and surveyed routes for Lantern Run and Ghost Race. Those two activities are future work.

## Verification for phase 9

- `bun run verify` passed 184 tests. The eleven new voyage tests include a complete sail from the home spawn and departures from both ports on all three ships in rain. The tests also cover shoals, bearings, an outlying coast, repeat visits, hints' underlying landmark rules, chime rearming, approach speed, anchor gating and fresh voyages.
- Inspected desktop and mobile WebGL2 smoke captures. Three resets held at 87 geometries and 10 textures on desktop, 82 and 10 on mobile.
- Played the sloop and galleon from the home spawn through collection, map taps, anchoring, retrieval, docking at Smugglers’ Key and departure in Chromium WebGPU. Replayed the sailing inputs through the QA bridge and used the touch prompts for the interactions. The galleon held at 93 geometries and 10 textures over three resets. Confirmed chart input isolation, the unread reminder and resumption of an existing course.
- Inspected chart layouts from 320 × 568 through 1280 × 800, including landscape. Checked the relative-path standalone export in rainy weather using desktop keyboard controls and mirrored touch at 2× density. Dropped a sea mark after rotating to landscape and checked that the standalone page has no QA bridge. Vite still reports a large main chunk.

## Sailing and weather

- Open sea starts around 15 knots. The last two radii of an island's lee ease back to full wind. Light-wind sail drive and progressive rudder assistance preserve the existing handling tests for all three ships. The dedicated squall scenario keeps its high wind and waves.
- Each new voyage draws a seed. An explicit seed reproduces moving weather at any point on the chart. Seeded gusts and fronts run on elapsed simulation time, independently of the 120-second wave loop. Restart keeps manual weather and light choices.
- Use **⋯ → Chart Table → Weather / Light** on touch, or **Weather & light** in the desktop tuning panel. For a quick night storm, load `?seed=1&weather=storm&hour=22`. The QA bridge reports local conditions in `getState().weather`.
- The sky, light, water and land share an 11-minute cycle and a 64 × 64 weather map. Cloud shadows and gust patches move across the water. Palms bend, wet planks reflect the sky, and the lighthouse sweeps through haze. Rain taps on canvas, rings the water and slants with wind. Lightning precedes thunder.
- The night sky includes Orion, the Big Dipper, Cassiopeia and occasional meteors. The ship has glowing windows, lanterns and a luminous wake. Gulls, dolphins, traders and wave spray use four reusable instance batches. The ocean shader draws fish only in shallow water.

## Verification for phase 8

- `bun run verify` passed all 173 tests. Eight new weather tests cover starting wind, island shelter, forecast weights, repeatability, moving showers, long sails, storm timing and overrides.
- Sampled 40 seeds at the open-sea start every half-second for one full day cycle. Of 52,800 unsheltered samples, 48,750 (92.3%) were in the 12–17 knot band. The highest was 19.12 knots. This measures wind at one location, independent of helm input.
- Desktop and mobile WebGL2 smoke runs passed with stable counts across three resets. Desktop held 85 geometries and 10 textures, mobile 82 and 10. Inspected both sailing views.
- Chromium WebGPU rendered all weather settings, golden hour and moonlight. Reviewed a moving shower and dolphins during a longer sail. Inspected the fish schools from above Palm Cay. Tested the touch selectors at 390 × 844 and 844 × 390. Neither drawer overflowed. A storm at Cove Lee on the brigantine held at 79 geometries and 10 textures for three resets at 402 × 874 and 2× density.
- Checked Web Audio schedules for rain taps and a single thunder event after a seeded lightning flash. No listening test on phone speakers yet.
- The quick mobile benchmark selected WebGPU on the SwiftShader software adapter. It averaged 10.7 fps for the sailing reach and 10.8 fps at the helm. Use those timings only for comparisons on this runner. The Vulkan browser check also selected a software adapter.
- The standalone export loaded from relative URLs with no QA bridge. Tested the light selector in the exported game. Vite still flags the main bundle size.

## Three model revisions and reviews (phase 7)

1. Reshaped cliffs and grouped the shore rocks. Fitted sweeping bow rails and a lower rubbing strip to each original hull. The first close-ups showed that the rock bands were too regular, shrubs resembled boulders and the stern ledges needed more detail.
2. Varied the stone faces, shaped the palm trunks, cut the fronds and added leafy undergrowth. Added a lighthouse balcony, recessed fort gate, lantern walks, new cabin windows and standing rigging. The second review found crowded deck steps, bare stretches of sand and small plants that cost as much to draw on the horizon as up close.
3. Cleared the deck stairs, fitted the capstan and sloop skylight, and attached the yard lifts to the rotating sail assemblies. Placed grass and beach stones directly on terrain triangles. Checked all three ships at 402 × 874 and inspected both island detail levels. Palm Cay drew 7,152 fewer triangles in the distant view with 28 scene draw calls in each capture.

All phase 7 changes were visual. The original hull data, collision boundaries and simulation remain unchanged. The gallery thumbnail shows the revised brigantine at Cove Lee.

## Verification for phase 7

- `bun run verify` passed with 165 tests. New coverage checks hull trim on all three ships, both island draw ranges, shared coast vertices and deterministic placement.
- Desktop and mobile `bun run smoke helm-lab` passed on WebGL2. Geometry and texture counts stayed flat across three resets at 82 and 8 on desktop and 79 and 8 on mobile. Inspected the initial, sailing and overview images.
- Chromium WebGPU completed the three visual reviews. With a 402 × 874 touch viewport at 2× pixel density, the brigantine at Cove Lee held at 73 geometries and 8 textures through three resets.
- `bun run export-game helm-lab` produced a working relative-path build. Checked that the standalone game rendered with touch controls and without the QA bridge. Vite still reports a large main chunk.

## Previous artwork pass (phase 6)

- Extended the original Forma models with fitted gallery windows, open lanterns, brass wind roses, carved stern details, a working eight-spoke wheel and more detailed shore landmarks, wrecks and buoys. The additions join the original material batches at load. Hull and collision shapes are unchanged.
- Rebuilt the look of the three sail plans, including class colours, pinstripes, gathered folds at rest, billowing hems, masthead flags, shrouds and ratlines. Adjusted chase framing and restored the initial camera after dev orbit setup.
- Added a seeded bank of sunlit clouds, wavelets, waterline wash, shoal caustics, surf and broken wake foam. Refreshed smoke, oars, targets, cliffs and foliage. The water and wake share a single texture.
- Redrew the instruments and icons, separated the desktop shortcuts from telemetry and moved the landscape aiming cluster off the ship. The gallery image shows the brigantine under way at `cove-lee`. The export omits the QA bridge unless explicitly enabled.

### Phase 6 verification

- `bun run verify` passed with 163 tests, including 12 new checks for all three ship models, shared fittings, five coastal props, texture seams and disposal.
- Desktop and mobile `bun run smoke helm-lab` passed on WebGL2. Three resets held at 80 geometries and 8 textures on desktop and 77 geometries and 8 textures on mobile.
- WebGPU through the Tailscale HTTPS endpoint at 402 × 874 and 2× pixel density held at 75 geometries and 8 textures through three resets. Inspected all three ships, helm and chase cameras, storm and cove scenes, and both HUD layouts.
- `bun run export-game helm-lab` passed. The standalone bundle loaded from relative URLs without the dev bridge. Tapped full sail and the mirror toggle. Checked the touch bounds in both hand layouts at 320 × 640, 375 × 812, 390 × 844, 402 × 874 and 874 × 402.

## Previous work (2026-12-07)

Iterated on Helm Lab's cannon gunnery VFX:

- **Stylized TSL Powder Smoke & Muzzle Flashes (`src/shaders/smoke.ts`, `src/world/cannon-fx.ts`):** New branch-free camera-basis billboard smoke material sampling one module-cached `256×256` procedural RGBA smoke atlas (R lobe fBM 3/6/12, G wisp 6/12/24, B grain 12/24/48; tileable periodic value noise, seed `0x534d4b31`), with a noisy cauliflower silhouette, 3-tone sun-aligned cel terminator, late-life wispy erosion, warm muzzle core, dark-umber fire-smoke blend and alpha-only linear-depth fog. The `IcosahedronGeometry` + `MeshLambertNodeMaterial` pool became a `PlaneGeometry(1,1)` instanced billboard pool (`MAX_SMOKE_PUFFS = 192`, `aPos`/`aPuff`/`aSeed` dynamic attributes) with true quadratic drag, staggered `age = -delay` jets, hull-velocity carry, and zero-allocation back-to-front depth sorting. Muzzle flashes became soft additive camera-facing star-burst cards (`MAX_MUZZLE_FLASHES = 24`) replacing the six-sided cone. Smoke handles `|hullVel|` from `view.ts` and re-tints via `setStorm` alongside the sky.

Previously, same phase:

- **Stylized Procedural TSL Skybox (`src/shaders/sky.ts`):** Branch-free WebGPU+TSL cel-shaded skybox with ocean-matched zenith, fog-matched horizon, sun disc/halo, module-cached tileable 512×256 cloud atlas, sim-clock wind-drifting clouds, and uniform-only `skyStorm` transitions.
- **Deterministic Broadside Gunnery & 7 Island Targets (`src/sim/gunnery.ts`, `src/sim/scenarios.ts`, `src/sim/world.ts`):** Authored 3-gun-per-side stations, independent port/starboard reloads, per-side gunport-awash gating, staggered ripple fire with Rapier recoil, sub-stepped ballistics, and 7 destructible targets.
- **Cannon VFX, Aiming Band & Procedural Audio (`src/world/cannon-fx.ts`, `src/world/target-meshes.ts`, `src/audio.ts`):** Pooled instanced cannonballs, tracers, cel smoke, splashes, splinters, 3D arc beads + water-projected aiming band, target damage/HP pips, and layered Web Audio cannon/UI voices.
- **Touch-First Captain's Arc v2 + Playtest Polish (`src/mobile-controls.ts`, `src/camera.ts`, `src/sim/helm-hold.ts`, `src/hud.ts`, `src/main.ts`, `index.html`):**
  - Expanded curved brass 2-axis broadside aim & fire cluster (`260×248 px`), removed `LONG`/`SHORT`/`±18°` clutter, centered 3 reload pips and moved the tappable `◀ LEFT / RIGHT ▶` readiness pill directly onto the Fire Arc, and added smooth spring-back to dead-center `(50%, 50%)` on release.
  - Upgraded aiming camera in `src/camera.ts` from relative fixed turn + FOV zoom-in to shortest-path blend toward an absolute elevated opposite-beam vantage (`±1.18 rad`, `+0.28 rad` pitch, `+44%` zoom-out distance, `+4°` FOV) so aiming always frames cleanly over the ship regardless of prior orbit.
  - Fixed mobile wind compass arrow to start on the outer rim and point **inward** toward a centered bow-up ship silhouette (matching the red upwind no-go wedge and physics 1:1), plus added a live `WIND xx kt` readout pill beside it.
  - Shifted the helm wheel + `HOLD` pill inboard (`right: 38px`) with tighter drag (`dx / 78`), reworked the rowing icon into crossed oars, and replaced nautical jargon with casual copy (`STOP | LOW | MID | FULL`, `INTO WIND`, `FLOODED`, `LEFT / RIGHT`, `COURSE / TURN`).
- **Mobile Dev Loading Speed & Boot Diagnostics (`vite.config.ts`, `index.html`, `src/main.ts`):** Added dev-only gzip compression + dep inline-sourcemap stripping in `vite.config.ts` (cutting mobile dev transfer from ~31 MB to ~2.5 MB), live `#loading-splash` stage progress, and unsanitized `import('./src/main.ts')` error reporting.

### Earlier verification

- `bun run verify` — **151 pass, 0 fail (7,261 assertions)** across 19 files (including 6 tests in `tests/smoke.test.ts`, 20 in `tests/gunnery.test.ts`, 11 in `tests/sky.test.ts`, and 7 in `tests/hold-course.test.ts`); `tsc --noEmit`, Biome, `check:games`, and `check:boundaries` clean.
- `bun run smoke helm-lab` — PASS (`webgl2`, `tick=90`, 3× reset flat at `81 geos / 7 tex`).
- `bun run smoke helm-lab --mobile` — PASS (`webgl2`, `lum=108.53`, `var=3505.73`, `tick=90`, 3× reset flat at `65 geos / 6 tex`).
- Live `402 × 874` Playwright inspection — verified Right-Hand Option B layout, rightward curved arc drag firing (`shotsFired=3`), ghost reticle/3D arc parity, `⋯` Chart-Table drawer, and Left-Hand `.is-mirrored` flip (74 px bezel clearance, 0 overlaps, 0 live `backdrop-filter`, 0 errors).
- `bun run build` & `bun run export-game helm-lab` — PASS (`helm-lab` JS 102.27 kB gzip; standalone `exports/helm-lab.zip` built in 288 ms).

## Next Step

Check reach to the sail fan and Cancel with each hand on a physical phone. Play the hunt, check the small island names, visibility of the red float in a storm, the steering arrow while tacking and how easily each hull can stop at the lantern. Try Lantern Run next using the two working ports.

## Open Items

- Reattach the dev debug panel's `OrbitControls` after a mid-session reset (existing open item).
- Record real-device WebGPU benchmark numbers via `bun run dev:mobile` / phone playtest.
