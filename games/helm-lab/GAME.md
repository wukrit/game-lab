# Helm Lab

## Pitch

A weighty, readable simcade sailing sandbox — the maritime counterpart to Apex Lab — ported to
Three.js r187 (WebGPU + TSL) and Rapier3D. Dial in multi-point wave buoyancy, apparent wind, sail
trim, keel leeway, anchor clubhaul turns, rowing, and broadside roll stability on the way to a
future pirate game.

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
   (`1`/`2`/`3`), cycle inspection and broadside cameras (`C`), toggle aero/hydro gizmos (`G`),
   and tune ship/wind/sea parameters in the live Tweakpane panel.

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

## Controls

- `W` / `S` — Hoist / reef sails (`HOIST` / `REEF` on touch)
- `A` / `D` or `←` / `→` — Helm port / starboard (analogue helm slider on touch)
- `Q` / `E` — Manual yard trim port / starboard (switches auto-trim off)
- `T` — Toggle auto-trim (`TRIM` chip on touch)
- `B` — Back sails / heave-to while held (`BACK` on touch)
- `X` / `Shift` — Toggle `STEADY` sweeps / hold `HARD` sprint pull (`ROW` on touch)
- `Space` — Drop / raise the bow anchor (`ANCHOR` latch on touch)
- `1` / `2` / `3` — Switch ship: `sloop` / `brigantine` / `galleon`
- `C` — Cycle camera (`chase`, `helm`, `broadside`, `overview`)
- Right-drag / touch-drag — Orbit free-look offset in `chase`
- `G` — Toggle 3D buoyancy, wind, sail/keel, and broadside gun-line gizmos
- `M` — Mute / unmute ocean, wind, and splash audio
- `P` — Pause / resume (freezes the fixed step and wave clock)
- `R` — Reset ship cleanly (dispose scope, fresh world)
- `F2` — Toggle debug orbit camera (dev builds)
- `Esc` / `< Games` — Return to the gallery

## Camera & World

- Cameras: horizon-stabilized `chase` (orbit look-drag + speed FOV kick), deck `helm`,
  port/starboard `broadside`, and elevated `overview`.
- World: right-handed, `+Y` up, `-Z` forward, 1 world unit = 1 metre; gravity `-9.81 m/s²`.
- Physics: Rapier3D at a fixed **60 Hz**; the hull is a tapered compound collider (bow taper, midship
  box, aft taper, keel fin) so sandbar and sea-stack strikes land where the visible hull is.
- Ocean: one shared Gerstner height function drives the GPU surface, CPU buoyancy samples, seabed
  shoaling tint, and surf rings, so a bar reads before the depth alarm does.
- Islands: `sim/island_shape` bends each coast with harmonics shared by the seabed, collider, and
  terrain mesh; authored props come from the shipped Forma `.glb` files.
- Models: the three player hulls and all deck furniture, hulk, wreck, lighthouse, fort, jetty, and
  course buoys are authored offline as `assets/forma/*.glb`.
- Wind convention: the sim publishes a single horizontal `wind_to` unit vector (direction the wind
  blows toward); pennant, HUD rose, sail polar, and lee shadow all consume it.

## Audio

Three offline mono WAVs live in `assets/`: `ocean_loop.wav` (hull wake), `wind_loop.wav`
(rigging), and `splash_thud.wav` (bow slam / anchor splash). Only pitch and volume are modulated
at runtime.

## Non-Goals (Explicit Cuts for v1)

- No cannon firing, projectiles, hull damage/sinking, or enemy AI ships.
- No multiplayer, crew NPCs, economy/trading, save system, or open-world streaming.
- No 3D wind ribbons, masthead camera, or runtime audio synthesis.
- No third-party or hand-edited 3D art: every model is a reproducible build product of the checked-in
  Forma sources.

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
