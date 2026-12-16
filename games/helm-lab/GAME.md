# Helm Lab

## Pitch

A weighty, readable simcade sailing sandbox — the maritime counterpart to Apex Lab — ported to
Three.js r187 (WebGPU + TSL) and Rapier3D. Dial in multi-point wave buoyancy, apparent wind, sail
trim, keel leeway, anchor clubhaul turns, rowing, and broadside roll stability. Explore twelve
islands and follow Captain Mara’s letter to a chest of silver. [Voyages of the Twelve Isles](VOYAGES.md)
collects the gameplay roadmap, design references, route surveys and puzzle solution.

## Core Loop

1. Sail out of open home waters (speed gates, floating slalom channel, and a derelict hulk target)
   into a ~1.5 km archipelago of twelve islands: sea stacks, ragged crags, green hilly isles, and
   low sandy cays, each with a bent coastline, turquoise shallows, and surf rings. Landmarks are
   the lighthouse on Smugglers' Key, the ruined fort on Fort Rock, Turtle Isle's jetty with
   channel markers, and the wreck beached on Gull Cay.
2. Feel multi-point Gerstner buoyancy, heel under sail pressure, apparent wind shifts, no-go
   luffing ("in irons"), close-hauled tacking, broad-reach speed peaks, island wind shadows,
   sweeps under oars, and bow-tethered anchor turns.
3. Swap live between **Corsair Sloop**, **Raider Brigantine**, and **Dread Galleon**
   (`1`/`2`/`3`), cycle cameras (`C`) or open **Combat** to try the seven island and harbor
   targets. Toggle the physics guides (`G`) and tune sailing conditions in the live Tweakpane panel.
4. Open the chart, pick a course and sail by the arrow. Collect the floating letter, draw the
   two lines of the riddle and anchor at their crossing. Return the silver to either harbor
   to bring the ferry back into service and earn a gold pennant for your fleet.

## Chart and harbors

Tap the **folded map** beside the menu or press **N**. While the chart is open, sailing and
weather wait. North is up. The blue arrow is your bow, the green arrow shows where the wind
blows and the dotted circle marks the sailing area. Check marks record islands visited.
Select an island or tap open water, then choose **Set course**. At sea the gold arrow points
relative to the bow. Steer until it points up. A course is a direct bearing. Choose your own
way around rocks or mark a turning point in open water. To head into the wind, lower the
sails and row. Reopen the chart to clear or change the course.

For **The Sailmaker’s Silver**, tap **Treasure** or sail toward the nearest red gates.
Within 18 m of the bottle you pick up a letter. A wax seal on the chart button marks
unread mail. Captain Mara needs the villages’ silver to replace a torn ferry sail.
Choose **Read the clue** and tap four landmarks in any order on the folded chart.
**Show a hint** suggests one at a time. Sail to the red X and look for a fishing float.
Within 26 m, tap **Anchor by the red float** to lower the sails and stop rowing.
At 5 knots or less, choose **Haul up the chest** and pick a harbor.

The anchor symbols mark the east channel at Turtle Isle and the west approach to Smugglers’
Key. Look for a gold lantern beside the market or lighthouse pier. Within 32 m of the berth, tap the gold prompt to slow down,
then **Dock** at 5 knots or less. Docking turns the ship toward open water, rests the rowers
and supplies the letter if you missed it. Either harbor master can pay the sailmaker.
The gold-sailed ferry resumes its crossing, and Mara gives you the **Two Shores pennant**.
Choose **Sail the crossing** to plot a course for the other port, then **Cast off**. Watch the ferry on the water or track it on the chart.

Changing hulls preserves the chart and returns the new ship to its starting position.
A restart or reload clears the voyage. Your pennant and whether you fly it stay on this
browser when local storage is available. Raise or lower it on the Treasure tab after
delivery or at the beginning of a new voyage.

## Feel Targets

- **Sail stages:** `FURLED` → `REEFED` → `FIGHTING` (~65% is the fought-canvas sweet spot) →
  `FULL`, with the stage carried in the HUD sail label.
- **Backed canvas:** holding `B` braces the yards aback; drive collapses, the bow swings downwind,
  and the ship makes sternway (`BACKED`) until she parks (`HOVE TO`).
- **Sweeps:** `X` toggles sustainable `STEADY` rowing; holding `Shift` pulls `HARD` (~1.4× faster
  with an asymmetric low-speed pivot) and burns crew stamina into `WINDED` recovery. Hoisted sails
  head-to-wind penalize sweep thrust, teaching furling before rowing upwind.
- **Class feel:** sloop ~9–13 kt with a ~4 s roll period, brigantine ~11–15 kt and two masts,
  galleon ~8–12 kt with a deep keel, wide no-go zone, and low-speed scull assist.
- **Set and drift:** a tidal current moves the water past the hull, so speed-over-ground is the big
  readout and `STW` appears only when it differs meaningfully. Shallow water shows `UKC`, and hard
  grounding paints `AGROUND`.
- **Anchor overload:** past the seabed hold limit the anchor drags instead of clubhauling for free.

## Touch controls

The brass-pin HUD appears automatically on touch devices. Use `?touch=1` to try it with a mouse.
The compass shows a bow-up boat and a turquoise arrow blowing inward. The parchment gives
wind and boat speed in knots. The Speed label also shows warnings such as **Into Wind**.
Choose **⋯ → Mirror** to swap hands. The setting stays in this browser.

- Drag the wheel left or right to steer. **Hold** keeps a course or turn when you let go.
  Tap **Held** to release it.
- Hold **Sails**, slide onto **Stop**, **Low**, **Mid** or **Full**, then lift.
  Return to the button before lifting to keep the previous setting. You can also tap
  **Sails** and tap a setting. Holding **Stop** in the open fan backs the sails.
- Tap **Row** to toggle steady rowing or hold it for a harder pull. **Anchor** stops rowing.
  Starting to row raises the anchor. A red wax check marks active controls.
- Tap the map for the chart. **⋯** opens the chart table for ships, camera, trim,
  mirrors, audio, restarts, weather and light.

## Controls

On a phone, tap **Combat** above the wheel to bring out the aiming controls and target count.
Tap **Hide** in the same spot to put them away. The button follows the wheel when you mirror the HUD.
The controls start open on desktop, with the toggle beside **Chart**. Your browser remembers the
last choice when local storage is available.

Hold **Fire** to aim. Drag left or right to move the guide in that direction on either
side of the ship. Mirroring swaps the controls and keeps the drag directions the same.
While aiming, **Cancel** takes the place of **Sails**. Move onto it until you see
**Release to cancel**. Lift there to cancel or slide away to keep aiming. A quick tap
or a release elsewhere fires. The red seal shows reload progress for the chosen side.
On desktop, press **Esc** before releasing the mouse to cancel. Hiding combat during a drag also
cancels it. While hidden, combat ignores taps, mouse clicks and combat shortcuts.

- `N` / folded map — Open or close the nautical chart. `Esc` also closes it.
- `Enter` / voyage prompt — Read a letter, drop or raise anchor, haul up the chest or dock
- `W` / `S` — Hoist / reef sails (**Sails** on touch)
- `A` / `D` or `←` / `→` — Helm port / starboard (wheel on touch)
- `Q` / `E` — Manual yard trim port / starboard (switches auto-trim off)
- `T` — Toggle auto-trim (`TRIM` chip on touch)
- `B` — Back sails / heave-to while held (hold **Stop** in the open sail fan on touch)
- `X` / `Shift` — Toggle `STEADY` sweeps / hold `HARD` sprint pull (`ROW` on touch)
- `Space` — Drop / raise the bow anchor (`ANCHOR` latch on touch)
- `LMB` / **Fire** — Hold and drag to aim, release to fire
- `Esc` / release on **Cancel** — Cancel the current aim
- `F` — Quick-fire active broadside at current elevation
- `V` — Toggle firing side (**Left** or **Right** on touch)
- `[` / `]` or Mouse Wheel — Adjust gun elevation (`2°–24°`)
- `1` / `2` / `3` — Switch ship: `sloop` / `brigantine` / `galleon`
- `C` — Cycle camera (`chase`, `helm`, `broadside`, `overview`)
- Right-drag / touch-drag — Orbit free-look offset in `chase`
- `G` — Toggle 3D buoyancy, wind, sail/keel, and broadside gun-line gizmos
- `J` / **⋯ → Music** — Toggle the score independently
- `M` — Mute or unmute all music and effects
- `P` — Pause / resume (freezes the fixed step and wave clock)
- `R` — Restart the voyage with fresh weather. An explicit `?seed=42` repeats the same voyage.
- `F2` — Toggle debug orbit camera (dev builds)

## Camera & World

- Cameras: horizon-stabilized `chase` (orbit look-drag + speed FOV kick), deck `helm`,
  port/starboard `broadside`, and elevated `overview`.
- World: right-handed, `+Y` up, `-Z` forward, 1 world unit = 1 metre; gravity `-9.81 m/s²`.
- Physics: Rapier3D at a fixed **60 Hz**; the hull is a tapered compound collider (bow taper, midship
  box, aft taper, keel fin) so sandbar and sea-stack strikes land where the visible hull is.
- Ocean: one shared Gerstner height function drives the GPU surface, CPU buoyancy samples, seabed
  shoaling tint, and surf rings, so a bar reads before the depth alarm does.
- Islands: `sim/island_shape` bends each coast with harmonics shared by the seabed, collider, and
  terrain mesh. Stepped cliffs, clusters of shore rocks, split palm fronds and dune grass share
  one vertex-coloured mesh per island. Beyond 155 m plus the island radius the renderer uses
  simpler foliage and skips the smallest stones. Both levels share the coastline vertices.
- Baku and Blender supply the static models in `assets/baku/`. The loader in
  `src/assets/model-assets.ts` reads shared scenery once and loads each ship on demand.
  Each ship carries its own deck, rails, cabin windows and lamps. The separate
  `hull__hull` surface locates the rig, oars and bow spray. The game builds cloth grids
  and rigging to fit the active ship, and the lines supporting the yards turn with the sails.
- The two ports share a material that lights the painted windows at night and ripples the
  flags. Smugglers’ Key has a lighthouse with straight columns of round brass portholes.
  Its door faces the jetty. The navy swallowtail shows the lighthouse and its beams.
  Turtle Isle flies a gold sea turtle on green. A hanging lantern marks each landing.
- The Baku library also supplies the ferry, traders, sea marks, target props, wildlife,
  palms and other shore props. The island builder places four variants each of palms
  and shrubs and reuses the same variant at both viewing distances.
- `src/assets/weather-maps.ts` bakes a tile shared by the sea, shoals and wake, plus a cylindrical
  cloud bank. The sea reflects a softened version of that moving bank. Three ripple scales
  break up the reflected light, and foam follows wave crests and the visible beach slope.
  Each scene owns its GPU textures and reuses the same seeded source pixels.
- The fleet shares ivory canvas and a compass rose. The sloop flies red stripes, the brigantine
  teal and the galleon navy. The touch instruments use the same brass and navy palette.
- Wind convention: the sim publishes a single horizontal `wind_to` unit vector (direction the wind
  blows toward); pennant, HUD rose, sail polar, and lee shadow all consume it.

- Each day lasts 11 minutes. The sun rises in the east and sets in the west, with the moon
  rising across the water at dusk. Both cast moving shadows and reflections. Moonlight
  waxes and wanes over eight nights. After dark, the lighthouse sweeps the water and bioluminescence
  lights the wake beneath the stern windows. Look for Orion, the Big Dipper and Cassiopeia.
- Animated gulls circle islands, schools of fish cross shallow reefs and dolphins occasionally
  swim alongside a moving ship. Distant traders and wildlife are scenery without collision bodies.
  Rock spray follows the lead wave, and rain rings appear on the water under a shower.
- **Gunnery & targets:** pure deterministic ballistics (`sim/gunnery.ts`) with per-class 3-gun
  broadside stations, independent port/starboard reloads, per-side gunport-awash gating, staggered
  bow→stern ripple fire with Rapier recoil impulses, water-projected aiming band & impact ring
  (`world/cannon-fx.ts`), and 7 thematic harbor/island targets (`world/target-meshes.ts`).

## Weather and light

On a phone, open **⋯ → Chart Table**. **Weather** can follow passing fronts or stay clear,
cloudy, rainy, misty or stormy. **Light** can cycle or hold sunrise, daylight, golden hour or
moonlight. The desktop development panel has the same choices under **Weather & light**.
For reproducible conditions, try `?seed=1&weather=storm&hour=22`. Supported weather values
are `auto`, `clear`, `cloudy`, `shower`, `mist` and `storm`. Omit `hour` to let time advance.

The voyage seed picks the starting moon phase. To compare the same view on different nights,
try `?weather=clear&hour=22&seed=3` for a waxing crescent, seed 42 for a full moon or seed 11
for a waning crescent. Fixed light holds the phase as well as the hour. Choose **Day & night** on mobile to
resume the voyage clock.

The open-sea wind starts at 7.8 m/s (about 15 knots). The ship regains wind gradually when
leaving an island's shelter. A darker patch of water travels ahead of a gust. Bands of rain
cross the chart with the prevailing wind, so a captain can steer around a shower. The five
forecast weights are 45% clear, 25% cloudy, 15% showers, 8% mist and 7% storms. The route,
dry gaps and gradual transitions affect how much time the ship spends in each condition.
Storms soften the high end of the wind range on open sea. The dedicated rough-sea scenario
keeps its own wind and wave settings.

## Audio

**Two Shores** is an original 96-second instrumental loop in 6/8. The reward chimes echo
its opening phrase. The game streams `assets/two-shores.mp3` locally and tries to start it
on load. If the browser blocks playback, tap **Tap for sound** or use a game control.
The first gesture also unlocks Web Audio. Music pauses while the tab is hidden.
The Music preference is saved in this browser when storage is available.

The master of Two Shores plays 14 dB lower than its first release. The adjustment is in the
file so the balance stays consistent when a phone controls the media volume.

After the first gesture, Web Audio decodes `assets/foley.mp3` once. Its 25 cues include
wind, ocean and rain loops with different periods, separate water sounds for the bow,
oars and anchor, wooden controls, impacts and the reward fanfare. A maximum of 24 one-shots
can overlap. Thunder follows the simulated flash. Master mute covers music and effects.

The checked-in MP3s are ready to play. To change the sound design, run
`python tools/score.py` or `python tools/foley.py` from the game folder with NumPy, SciPy
and FFmpeg installed. The latter also updates the timings in `src/foley.ts`.

## Editing the models

The game loads the checked-in GLBs directly. To change a model, edit its authoring
scene in Baku or import the corresponding GLB into an empty Baku session. Use metres,
Blender +Z up and +Y forward. Export a collection at its game origin as a static GLB.
Keep each object name in the form `part__surface`. The loader maps that suffix to a
game material or reads linear RGB from the vertex paint. Preserve the original pivots
on fittings, the flag reach and the single hull mesh on each player ship.

From the game folder, run `python3 tools/pack_models.py <raw-export-directory>` with
the changed files, using the same filenames as in `assets/baku/`. The tool repacks
positions and paint, strips flat normals and updates the manifest. The game computes
face normals after expanding indices. Use this only for static flat-shaded meshes.
Use the [model review checklist](MODEL-REVIEW.md) for the harbor and cliff reference views,
ship clearance checks and regression tests.

## Non-Goals (Explicit Cuts for v2)

- No player hull damage/sinking or enemy AI ships firing back.
- No multiplayer, crew NPCs, economy/trading, mid-voyage saves, or open-world streaming.
- No 3D wind ribbons or masthead camera.
- No externally hosted model dependencies. All meshes ship with the game.

## QA Scenarios (`window.__GAME__.reset({ seed, scenario })`)

- `open-sea` _(default)_: Trade wind from port-beam (`wind_to_deg = 105°`), ship furled at
  `(0, 40)` facing north toward the speed corridor, slalom buoys, and target hulk, ~200 m off the
  nearest coast.
- `upwind-tack`: Close-hauled spawn with way on (`hoist = 0.85`, heading 45° off wind) to test
  in-irons luffing and upwind tacking.
- `squall-waves`: Heavy sea (`sea_state = 2.0`, `14.5 m/s` wind, `hoist = 0.8`) for Gerstner
  buoyancy stability, righting, and bow-slam spray.
- `cove-lee`: Beam reach 140 m south of Twin Stack aimed north through its lee, verifying smoothstep
  wind attenuation and anchor turns.
- `sandbar`: Calm shoal water with an easterly `0.65 m/s` drift; the sloop starts furled 36 m short
  of the `east-bar` sandbar, clears at ~3 kt, grounds at ~8 kt, and kedges off with anchor + backed
  canvas.
