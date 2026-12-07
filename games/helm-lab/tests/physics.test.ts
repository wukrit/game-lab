import { describe, expect, test } from 'bun:test'
import { hashState } from '@lab/core'
import {
  clamp,
  fposmod,
  identityQuat,
  radToDeg,
  rotateVec3ByQuat,
  snapped,
  vec3,
} from '../src/sim/math.ts'
import type { Quat, ScenarioId, ShipConfig, ShipPresetId, Vec3 } from '../src/sim/types.ts'
import { createHelmWorld, type HelmWorld } from '../src/sim/world.ts'
import { getPresetConfig, PRESET_IDS } from '../src/sim.ts'

/**
 * Port of the Godot Rapier/Jolt integration suites in
 * `games/helm-lab/tests/physics/` (tick_helper.gd plus the twelve `test_*.gd` files).
 *
 * Each suite builds fresh `HelmWorld` instances through the real Rapier3D physics tier and drives
 * them by hand, one `stepTick()` per 1/60 s sim tick, exactly as the Godot tests step their
 * own-world SubViewports with `sim_enabled = false`.
 */

type Input = Record<string, unknown>

/** Same helper as `tick_helper.gd::input`; snake_case selects HelmInput.applyDict. */
function input(
  helm = 0,
  hoist = -1,
  trimAxis = 0,
  autoTrim = true,
  anchor = false,
  back = false,
  rowEffort = 0,
): Input {
  return {
    helm,
    hoist,
    trim_axis: trimAxis,
    auto_trim: autoTrim,
    anchor,
    back,
    row_effort: rowEffort,
  }
}

/** Wraps a degree delta into (-180, 180]. */
function wrapDeg(angle: number): number {
  return fposmod(angle + 180, 360) - 180
}

function allFinite(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)
}

function hullPos(world: HelmWorld): Vec3 {
  const p = world.hull.translation()
  return vec3(p.x, p.y, p.z)
}

function hullVel(world: HelmWorld): Vec3 {
  const v = world.hull.linvel()
  return vec3(v.x, v.y, v.z)
}

function hullAngVel(world: HelmWorld): Vec3 {
  const v = world.hull.angvel()
  return vec3(v.x, v.y, v.z)
}

/** Godot's `tick_helper.yaw_deg`: a starboard (right) turn decreases this. */
function hullYawDeg(world: HelmWorld): number {
  const q = world.hull.rotation()
  const forward = rotateVec3ByQuat(vec3(0, 0, -1), {
    x: q.x,
    y: q.y,
    z: q.z,
    w: q.w,
  } as Quat)
  return radToDeg(Math.atan2(-forward.x, -forward.z))
}

/** Apparent wind angle of sail in degrees (+ wind over the starboard bow, - over port). */
function awaDeg(world: HelmWorld): number {
  return world.getTelemetry().apparentWindRelDeg
}

/** Port of `tick_helper.gd::awa_helm`: steer toward a target apparent wind angle. */
function awaHelm(world: HelmWorld, targetAbsDeg: number, gain = 12): number {
  const awa = awaDeg(world)
  if (Math.abs(awa) < 0.5) return 0
  const correction = clamp((targetAbsDeg - Math.abs(awa)) / gain, -1, 1)
  return -Math.sign(awa) * correction
}

function horizontal(v: Vec3): Vec3 {
  const flat = vec3(v.x, 0, v.z)
  const len = Math.sqrt(flat.x * flat.x + flat.z * flat.z)
  if (len * len < 0.000001) return vec3()
  return vec3(flat.x / len, 0, flat.z / len)
}

/** `tick_helper.tuned_preset`: the full preset with a few overrides. */
function presetConfig(preset: ShipPresetId, overrides: Partial<ShipConfig> = {}): ShipConfig {
  return { ...getPresetConfig(preset), ...overrides }
}

/** Mirrors `make_world`/`tuned_preset`; the Rapier world is always built fresh. */
async function makeWorld(
  preset: ShipPresetId,
  seed: number,
  scenario: ScenarioId = 'open-sea',
  overrides: Partial<ShipConfig> = {},
): Promise<HelmWorld> {
  return createHelmWorld(seed, scenario, presetConfig(preset, overrides))
}

/** `hull.global_position = pos`, keeping the body's current linear velocity like Godot does. */
function teleportHull(world: HelmWorld, pos: Vec3, yaw = 0): void {
  const v = hullVel(world)
  world.forceHullPose(pos, yaw, v)
}

const CALM_OVERRIDES: Partial<ShipConfig> = {
  sea_state_override: 0,
  wind_speed_override: 0,
}

function at<T>(items: readonly T[], index: number, label: string): T {
  const value = items[index]
  if (value === undefined) throw new Error(`${label}: missing index ${index}`)
  return value
}

function vec3Payload(v: Vec3): { x: number; y: number; z: number } {
  return { x: snapped(v.x, 0.001), y: snapped(v.y, 0.001), z: snapped(v.z, 0.001) }
}

function quatPayload(q: Quat): { x: number; y: number; z: number; w: number } {
  return {
    x: snapped(q.x, 0.001),
    y: snapped(q.y, 0.001),
    z: snapped(q.z, 0.001),
    w: snapped(q.w, 0.001),
  }
}

/** Determinism payload: serialize() plus hull pose/velocity, yaw/speed and every buoy. */
function determinismHash(world: HelmWorld): string {
  const payload: Record<string, unknown> = { ...world.serialize() }
  const pos = hullPos(world)
  const vel = hullVel(world)
  const angVel = hullAngVel(world)
  const q = world.hull.rotation()
  const telemetry = world.getTelemetry()
  payload.hull = {
    pos: vec3Payload(pos),
    quat: quatPayload({ x: q.x, y: q.y, z: q.z, w: q.w }),
    vel: vec3Payload(vel),
    ang_vel: vec3Payload(angVel),
    yaw_deg: snapped(hullYawDeg(world), 0.001),
    speed_knots: snapped(telemetry.speedKnots, 0.001),
  }
  payload.buoys = world.buoyBodies.map((body) => {
    const p = body.translation()
    return vec3Payload(vec3(p.x, p.y, p.z))
  })
  payload.buoy_displacement = snapped(world.getMaxBuoyDisplacement(), 0.001)
  return hashState(payload)
}

describe('helm-lab physics integration (Rapier3D)', () => {
  test('buoyancy rest: all presets float level on flat water', async () => {
    const SETTLE_TICKS = 180
    const REST_Y_TOLERANCE = 0.12
    const LEVEL_TOLERANCE_DEG = 2

    for (const preset of PRESET_IDS) {
      const world = await makeWorld(preset, 7, 'open-sea', { sea_state_override: 0 })
      try {
        for (let tick = 0; tick < SETTLE_TICKS; tick++) world.stepTick(input())
        const telemetry = world.getTelemetry()
        const pos = hullPos(world)
        const vel = hullVel(world)
        console.log(
          `BUOYANCY_REST ${preset} rest_y=${pos.y.toFixed(4)} heel=${telemetry.heelDeg.toFixed(3)} ` +
            `pitch=${telemetry.pitchDeg.toFixed(3)} tick=${world.sim.tick}`,
        )
        expect(Math.abs(pos.y), `${preset} must settle at its rest draft`).toBeLessThan(
          REST_Y_TOLERANCE,
        )
        expect(Math.abs(telemetry.heelDeg), `${preset} must settle level (heel)`).toBeLessThan(
          LEVEL_TOLERANCE_DEG,
        )
        expect(Math.abs(telemetry.pitchDeg), `${preset} must settle level (pitch)`).toBeLessThan(
          LEVEL_TOLERANCE_DEG,
        )
        expect(
          allFinite(pos) && allFinite(vel),
          `${preset} hull pose and velocity must be finite`,
        ).toBe(true)
      } finally {
        world.dispose()
      }
    }
  })

  test('sailing reach: sloop accelerates, heels and travels forward on a broad reach', async () => {
    const SAIL_TICKS = 420
    const REACH_AWA_DEG = 88
    const MIN_SPEED_KT = 7.5
    const MIN_FORWARD_M = 5
    const MIN_HEEL_DEG = 2
    const MAX_HEEL_DEG = 30

    const world = await makeWorld('sloop', 11)
    try {
      const spawn = hullPos(world)
      for (let tick = 0; tick < SAIL_TICKS; tick++) {
        const helm = awaHelm(world, REACH_AWA_DEG)
        world.stepTick(input(helm, 1))
      }
      const telemetry = world.getTelemetry()
      const pos = hullPos(world)
      const vel = hullVel(world)
      const speedKt = telemetry.speedKnots
      const heel = telemetry.heelDeg
      const hoist = telemetry.sailHoist
      const forwardM = spawn.z - pos.z
      const lateralM = pos.x - spawn.x
      console.log(
        `SAILING_REACH speed_kt=${speedKt.toFixed(3)} heel=${heel.toFixed(3)} ` +
          `hoist=${hoist.toFixed(3)} forward_m=${forwardM.toFixed(3)} ` +
          `lateral_m=${lateralM.toFixed(3)} point=${telemetry.pointOfSail}`,
      )
      expect(hoist, 'sails must be fully hoisted after 7 s').toBeGreaterThan(0.9)
      expect(speedKt, `sloop must reach ${MIN_SPEED_KT} kt on the reach`).toBeGreaterThanOrEqual(
        MIN_SPEED_KT,
      )
      expect(forwardM, 'sloop must travel forward along -Z').toBeGreaterThanOrEqual(MIN_FORWARD_M)
      expect(Math.abs(heel), 'sloop must heel under sail pressure').toBeGreaterThanOrEqual(
        MIN_HEEL_DEG,
      )
      expect(Math.abs(heel), 'sloop heel must stay below the cap').toBeLessThanOrEqual(MAX_HEEL_DEG)
      expect(allFinite(pos) && allFinite(vel), 'hull state must be finite').toBe(true)
      expect(Number.isFinite(speedKt), 'telemetry speed must be finite').toBe(true)
    } finally {
      world.dispose()
    }
  })

  test('turn rate: hard 180 degree turns scale with hull size and scrub speed', async () => {
    const RUNUP_TICKS = 600
    const MAX_TURN_TICKS = 1400
    const RUNUP_AWA_DEG = 95
    const TARGET_TURN_DEG = 180
    const MIN_SPEED_FACTOR = 0.35
    const MAX_SPEED_FACTOR = 0.95
    const MIN_ENTRY_KT = 3
    const BANDS: Record<ShipPresetId, readonly [number, number]> = {
      sloop: [6, 10.5],
      brigantine: [9.5, 15],
      galleon: [13, 20],
    }

    for (const preset of PRESET_IDS) {
      const world = await makeWorld(preset, 13, 'open-sea', { sea_state_override: 0 })
      try {
        // Clear deep water away from twin-stack's sloping shoal apron.
        teleportHull(world, vec3(-120, 0, 100))
        for (let tick = 0; tick < RUNUP_TICKS; tick++) {
          world.stepTick(input(awaHelm(world, RUNUP_AWA_DEG), 1))
        }

        const telemetry = world.getTelemetry()
        const entryKt = telemetry.speedKnots
        let minKt = entryKt
        let prevHeading = telemetry.headingDeg
        let turnedDeg = 0
        let turnTicks = 0
        while (turnTicks < MAX_TURN_TICKS && Math.abs(turnedDeg) < TARGET_TURN_DEG) {
          world.stepTick(input(1, 1))
          turnTicks += 1
          const heading = telemetry.headingDeg
          turnedDeg += wrapDeg(heading - prevHeading)
          prevHeading = heading
          minKt = Math.min(minKt, telemetry.speedKnots)
        }

        const [bandMin, bandMax] = BANDS[preset]
        const t180 = turnTicks / 60
        const completed = Math.abs(turnedDeg) >= TARGET_TURN_DEG
        const pos = hullPos(world)
        const vel = hullVel(world)
        console.log(
          `TURN_RATE ${preset} entry=${entryKt.toFixed(2)}kt min=${minKt.toFixed(2)}kt ` +
            `t180=${t180.toFixed(2)}s turned=${turnedDeg.toFixed(2)}deg complete=${completed}`,
        )
        expect(entryKt, `${preset} must build reach speed before the turn`).toBeGreaterThanOrEqual(
          MIN_ENTRY_KT,
        )
        expect(completed, `${preset} must complete a 180 degree turn`).toBe(true)
        expect(t180, `${preset} 180 degree turn time must sit in its band`).toBeGreaterThanOrEqual(
          bandMin,
        )
        expect(t180, `${preset} 180 degree turn time must sit in its band`).toBeLessThanOrEqual(
          bandMax,
        )
        expect(minKt, `${preset} must not stop dead mid-turn`).toBeGreaterThanOrEqual(
          entryKt * MIN_SPEED_FACTOR,
        )
        expect(minKt, `${preset} hard turn must scrub speed`).toBeLessThanOrEqual(
          entryKt * MAX_SPEED_FACTOR,
        )
        expect(allFinite(pos) && allFinite(vel), `${preset} hull state must be finite`).toBe(true)
      } finally {
        world.dispose()
      }
    }
  })

  test('roll period: each preset rings down at its natural roll period', async () => {
    const SETTLE_TICKS = 10
    const TRACK_TICKS = 900
    const ROLL_KICK_RAD_S = 0.15
    const MIN_HALF_PERIOD_S = 0.5
    const MIN_PEAK_DEG = 0.2
    const MAX_EXTREMA = 8
    const BANDS: Record<ShipPresetId, readonly [number, number]> = {
      sloop: [3.5, 4.7],
      brigantine: [4.7, 6.3],
      galleon: [6.9, 9.3],
    }

    for (const preset of PRESET_IDS) {
      const world = await makeWorld(preset, 7, 'open-sea', CALM_OVERRIDES)
      try {
        for (let tick = 0; tick < SETTLE_TICKS; tick++) world.stepTick(input(0, 0))
        const telemetry = world.getTelemetry()

        world.hull.setAngvel({ x: 0, y: 0, z: ROLL_KICK_RAD_S }, true)
        let samples = 0
        let prevHeel = telemetry.heelDeg
        let prevPrevHeel = prevHeel
        let prevTime = 0
        let lastExtremumTime = 0
        const extremumTimes: number[] = []
        const extremumValues: number[] = []
        // Step on the kick frame too, so buoyancy keeps balancing gravity every tick.
        world.stepTick(input(0, 0))

        for (let tracked = 1; tracked <= TRACK_TICKS; tracked++) {
          world.stepTick(input(0, 0))
          const heel = telemetry.heelDeg
          const timeS = tracked / 60
          if (samples >= 2) {
            const delta = prevHeel - prevPrevHeel
            const nextDelta = heel - prevHeel
            const turned =
              delta !== 0 && nextDelta !== 0 && Math.sign(delta) !== Math.sign(nextDelta)
            const spaced = prevTime - lastExtremumTime >= MIN_HALF_PERIOD_S
            const meaningful = Math.abs(prevHeel) >= MIN_PEAK_DEG
            if (turned && spaced && meaningful && extremumTimes.length < MAX_EXTREMA) {
              extremumTimes.push(prevTime)
              extremumValues.push(prevHeel)
              lastExtremumTime = prevTime
            }
          }
          prevPrevHeel = prevHeel
          prevHeel = heel
          prevTime = timeS
          samples += 1
        }

        let halfSum = 0
        let halfCount = 0
        for (let index = 1; index < extremumTimes.length; index++) {
          const half =
            at(extremumTimes, index, 'extremumTimes') -
            at(extremumTimes, index - 1, 'extremumTimes')
          if (half >= MIN_HALF_PERIOD_S) {
            halfSum += half
            halfCount += 1
          }
        }
        const period = halfCount > 0 ? (2 * halfSum) / halfCount : 0
        const amplitude = extremumValues.length > 0 ? Math.abs(at(extremumValues, 0, 'amp')) : 0
        const [bandMin, bandMax] = BANDS[preset]
        console.log(
          `ROLL_PERIOD ${preset} T=${period.toFixed(3)}s extrema=${extremumTimes.length} ` +
            `halves=${halfCount} first_amp=${amplitude.toFixed(2)}deg ` +
            `band=${bandMin}..${bandMax}`,
        )
        expect(halfCount, `${preset} must complete at least one full roll period`).toBeGreaterThan(
          0,
        )
        expect(period, `${preset} natural roll period must sit in its band`).toBeGreaterThanOrEqual(
          bandMin,
        )
        expect(period, `${preset} natural roll period must sit in its band`).toBeLessThanOrEqual(
          bandMax,
        )
        expect(amplitude, `${preset} roll kick must swing the hull`).toBeGreaterThanOrEqual(1)
      } finally {
        world.dispose()
      }
    }
  })

  test('tack symmetry: mirrored wind produces mirrored sailing and weather helm', async () => {
    const RUN_TICKS = 420
    const START_HEADING_DEG = 0
    const PORT_WIND_TO_DEG = 105
    const STARBOARD_WIND_TO_DEG = 255
    const MIN_REACH_KT = 6
    const MAX_SPEED_DIFF_KT = 0.5
    const MAX_HEEL_SUM_DEG = 3
    const MAX_TURN_SUM_DEG = 3
    const MIN_ABS_TURN_DEG = 3

    const peakKt: number[] = []
    const signedHeel: number[] = []
    const maxAbsHeel: number[] = []
    const finalHeading: number[] = []
    const finite: boolean[] = []

    for (let run = 0; run < 2; run++) {
      const world = await makeWorld('sloop', 41, 'open-sea', { sea_state_override: 0 })
      try {
        world.scenario.windToDeg = run === 0 ? PORT_WIND_TO_DEG : STARBOARD_WIND_TO_DEG
        // Start in unobstructed southern water so neither tack sails through Twin Stack's lee.
        teleportHull(world, vec3(0, 0, 120))
        let peak = 0
        let signed = 0
        for (let tick = 0; tick < RUN_TICKS; tick++) {
          world.stepTick(input(0, 1))
          const telemetry = world.getTelemetry()
          if (telemetry.speedKnots > peak) peak = telemetry.speedKnots
          if (Math.abs(telemetry.heelDeg) > Math.abs(signed)) signed = telemetry.heelDeg
        }
        const telemetry = world.getTelemetry()
        peakKt.push(peak)
        signedHeel.push(signed)
        maxAbsHeel.push(telemetry.maxHeelDeg)
        finalHeading.push(telemetry.headingDeg)
        finite.push(allFinite(hullPos(world)) && allFinite(hullVel(world)))
      } finally {
        world.dispose()
      }
    }

    const portKt = at(peakKt, 0, 'peakKt')
    const stbdKt = at(peakKt, 1, 'peakKt')
    const portHeel = at(signedHeel, 0, 'signedHeel')
    const stbdHeel = at(signedHeel, 1, 'signedHeel')
    const portHdg = at(finalHeading, 0, 'finalHeading')
    const stbdHdg = at(finalHeading, 1, 'finalHeading')
    const speedDiff = Math.abs(portKt - stbdKt)
    const heelSum = Math.abs(portHeel + stbdHeel)
    const turnPort = wrapDeg(portHdg - START_HEADING_DEG)
    const turnStbd = wrapDeg(stbdHdg - START_HEADING_DEG)
    const turnSum = Math.abs(turnPort + turnStbd)
    console.log(
      `TACK_SYMMETRY port=(${portKt.toFixed(2)}kt, ${portHeel.toFixed(2)}deg, ` +
        `hdg=${portHdg.toFixed(1)}) stbd=(${stbdKt.toFixed(2)}kt, ${stbdHeel.toFixed(2)}deg, ` +
        `hdg=${stbdHdg.toFixed(1)})`,
    )
    console.log(
      `TACK_SYMMETRY d_speed=${speedDiff.toFixed(3)}kt d_heel=${heelSum.toFixed(3)}deg ` +
        `d_turn=${turnSum.toFixed(3)}deg max_heel=` +
        `${at(maxAbsHeel, 0, 'maxAbsHeel').toFixed(2)}/` +
        `${at(maxAbsHeel, 1, 'maxAbsHeel').toFixed(2)}`,
    )

    expect(at(finite, 0, 'finite'), 'port tack hull state must stay finite').toBe(true)
    expect(at(finite, 1, 'finite'), 'starboard tack hull state must stay finite').toBe(true)
    expect(portKt, `port tack must reach ${MIN_REACH_KT} kt`).toBeGreaterThanOrEqual(MIN_REACH_KT)
    expect(stbdKt, `starboard tack must reach ${MIN_REACH_KT} kt`).toBeGreaterThanOrEqual(
      MIN_REACH_KT,
    )
    expect(speedDiff, 'mirrored tacks must reach the same speed').toBeLessThanOrEqual(
      MAX_SPEED_DIFF_KT,
    )
    expect(portHeel * stbdHeel, 'mirrored tacks must heel to opposite sides').toBeLessThan(0)
    expect(heelSum, 'mirrored heels must match in magnitude').toBeLessThanOrEqual(MAX_HEEL_SUM_DEG)
    expect(
      portHdg > 180 || Math.sin((portHdg * Math.PI) / 180) < 0,
      `port tack must bear away to port (heading ${portHdg.toFixed(1)})`,
    ).toBe(true)
    expect(
      stbdHdg < 180 || Math.sin((stbdHdg * Math.PI) / 180) > 0,
      `starboard tack must bear away to starboard (heading ${stbdHdg.toFixed(1)})`,
    ).toBe(true)
    expect(Math.abs(turnPort), 'port tack must actually turn').toBeGreaterThanOrEqual(
      MIN_ABS_TURN_DEG,
    )
    expect(Math.abs(turnStbd), 'starboard tack must actually turn').toBeGreaterThanOrEqual(
      MIN_ABS_TURN_DEG,
    )
    expect(turnSum, 'weather helm must mirror exactly').toBeLessThanOrEqual(MAX_TURN_SUM_DEG)
  })

  test('upwind and irons: luff, close-hauled progress and starboard helm sense', async () => {
    const IRONS_TICKS = 360
    const CLOSE_HAULED_TICKS = 360
    const CLOSE_HAULED_AWA_DEG = 45
    const HELM_SPINUP_TICKS = 120
    const HELM_SPINUP_AWA_DEG = 95
    const HELM_SIGN_TICKS = 150
    const MIN_UPWIND_M = 4
    const MIN_UPWIND_SPEED_KT = 1.5
    const MAX_IRONS_SPEED_KT = 6
    const MIN_STARBOARD_DEG = 5

    // Stage 1: steer straight into the wind until the sails luff or the point of sail is IRONS.
    {
      const world = await makeWorld('sloop', 23, 'upwind-tack')
      try {
        const telemetry = world.getTelemetry()
        let luffed = false
        let luffTick = -1
        let startKt = 0
        for (let tick = 0; tick < IRONS_TICKS; tick++) {
          if (tick === 1) startKt = telemetry.speedKnots
          const helm = clamp(telemetry.trueWindRelDeg / 15, -1, 1)
          world.stepTick(input(helm, 1))
          if (telemetry.pointOfSail === 'IRONS' || telemetry.sailLuff > 0.5) {
            luffed = true
            if (luffTick < 0) luffTick = tick
          }
        }
        console.log(
          `IRONS luffed=${luffed} first_luff_tick=${luffTick} start_kt=${startKt.toFixed(3)} ` +
            `final_kt=${telemetry.speedKnots.toFixed(3)} point=${telemetry.pointOfSail} ` +
            `luff=${telemetry.sailLuff.toFixed(3)}`,
        )
        expect(luffed, 'steering into the wind must luff the sails or read IRONS').toBe(true)
        expect(telemetry.speedKnots, 'a boat steered into the wind must slow down').toBeLessThan(
          MAX_IRONS_SPEED_KT,
        )
      } finally {
        world.dispose()
      }
    }

    // Stage 2: hold close-hauled with auto-trim and make ground toward the wind source.
    {
      const world = await makeWorld('sloop', 23, 'upwind-tack')
      try {
        const telemetry = world.getTelemetry()
        const spawn = hullPos(world)
        for (let tick = 0; tick < CLOSE_HAULED_TICKS; tick++) {
          world.stepTick(input(awaHelm(world, CLOSE_HAULED_AWA_DEG), 1))
        }
        const windTo = horizontal(telemetry.trueWindTo)
        const pos = hullPos(world)
        const displacement = vec3(pos.x - spawn.x, pos.y - spawn.y, pos.z - spawn.z)
        const upwindM =
          displacement.x * -windTo.x + displacement.y * -windTo.y + displacement.z * -windTo.z
        console.log(
          `IRONS close_hauled upwind_m=${upwindM.toFixed(3)} ` +
            `speed_kt=${telemetry.speedKnots.toFixed(3)} point=${telemetry.pointOfSail} ` +
            `rel_deg=${telemetry.trueWindRelDeg.toFixed(2)}`,
        )
        expect(upwindM, 'holding close-hauled must make upwind progress').toBeGreaterThanOrEqual(
          MIN_UPWIND_M,
        )
        expect(
          telemetry.speedKnots,
          'a close-hauled boat must keep sailing',
        ).toBeGreaterThanOrEqual(MIN_UPWIND_SPEED_KT)
      } finally {
        world.dispose()
      }
    }

    // Stage 3: helm = +1.0 must turn the bow to starboard.
    {
      const world = await makeWorld('sloop', 23, 'open-sea')
      try {
        const telemetry = world.getTelemetry()
        let yawBefore = 0
        let headingBefore = 0
        for (let tick = 0; tick < HELM_SPINUP_TICKS + HELM_SIGN_TICKS; tick++) {
          if (tick === HELM_SPINUP_TICKS) {
            yawBefore = hullYawDeg(world)
            headingBefore = telemetry.headingDeg
          }
          const helm = tick >= HELM_SPINUP_TICKS ? 1 : awaHelm(world, HELM_SPINUP_AWA_DEG)
          world.stepTick(input(helm, 1))
        }
        const yawDelta = wrapDeg(hullYawDeg(world) - yawBefore)
        const headingDelta = wrapDeg(telemetry.headingDeg - headingBefore)
        console.log(
          `IRONS helm_plus yaw_delta=${yawDelta.toFixed(3)} ` +
            `heading_delta=${headingDelta.toFixed(3)}`,
        )
        expect(
          yawDelta < -MIN_STARBOARD_DEG || headingDelta > MIN_STARBOARD_DEG,
          'helm = +1.0 must turn the bow to starboard',
        ).toBe(true)
      } finally {
        world.dispose()
      }
    }
  })

  test('squall stability: every preset survives 15 s beam-on to a squall', async () => {
    const SQUALL_TICKS = 900
    const HOLD_AWA_DEG = 95
    const MIN_MAX_HEEL_DEG = 5
    const MAX_MAX_HEEL_DEG = 50
    const MIN_FINAL_KT = 1

    for (const preset of PRESET_IDS) {
      const world = await makeWorld(preset, 17, 'squall-waves')
      try {
        // Clear open-water sea room away from twin-stack (48, -42).
        teleportHull(world, vec3(-40, 0, 50))
        const telemetry = world.getTelemetry()
        let maxAbsHeel = 0
        let nonFiniteTicks = 0
        for (let tick = 0; tick < SQUALL_TICKS; tick++) {
          world.stepTick(input(awaHelm(world, HOLD_AWA_DEG), 1))
          maxAbsHeel = Math.max(maxAbsHeel, Math.abs(telemetry.heelDeg))
          if (!allFinite(hullPos(world)) || !allFinite(hullVel(world))) nonFiniteTicks += 1
        }
        const pos = hullPos(world)
        const speedKt = telemetry.speedKnots
        console.log(
          `SQUALL_STABILITY ${preset} max_heel=${maxAbsHeel.toFixed(2)}deg ` +
            `speed=${speedKt.toFixed(2)}kt non_finite=${nonFiniteTicks} ` +
            `hoist=${telemetry.sailHoist.toFixed(2)} ` +
            `heel_max_tel=${telemetry.maxHeelDeg.toFixed(2)}`,
        )
        expect(nonFiniteTicks, `${preset} hull state must stay finite every tick`).toBe(0)
        expect(allFinite(pos), `${preset} hull position must be finite at the end`).toBe(true)
        expect(maxAbsHeel, `${preset} must heel visibly in the squall`).toBeGreaterThanOrEqual(
          MIN_MAX_HEEL_DEG,
        )
        expect(maxAbsHeel, `${preset} must not capsize in the squall`).toBeLessThan(
          MAX_MAX_HEEL_DEG,
        )
        expect(speedKt, `${preset} must still be sailing after the squall`).toBeGreaterThanOrEqual(
          MIN_FINAL_KT,
        )
        expect(Number.isFinite(speedKt), `${preset} telemetry speed must be finite`).toBe(true)
      } finally {
        world.dispose()
      }
    }
  })

  test('anchor turn: dropping the anchor brakes hard and swings the bow to starboard', async () => {
    const RUNUP_TICKS = 420
    const RUNUP_AWA_DEG = 95
    const ANCHOR_TICKS = 360
    const MIN_RUNUP_KT = 3
    const MAX_SPEED_FACTOR = 0.8
    const MIN_STARBOARD_DEG = 25

    const world = await makeWorld('sloop', 31, 'open-sea')
    try {
      teleportHull(world, vec3(-60, 0, 60))
      const telemetry = world.getTelemetry()
      for (let tick = 0; tick < RUNUP_TICKS; tick++) {
        world.stepTick(input(awaHelm(world, RUNUP_AWA_DEG), 1))
      }
      const runupKt = telemetry.speedKnots
      let prevHeading = telemetry.headingDeg
      let headingTotal = 0
      for (let tick = 0; tick < ANCHOR_TICKS; tick++) {
        world.stepTick(input(1, 1, 0, true, true))
        const heading = telemetry.headingDeg
        headingTotal += wrapDeg(heading - prevHeading)
        prevHeading = heading
      }
      const speedKt = telemetry.speedKnots
      const pos = hullPos(world)
      console.log(
        `ANCHOR_TURN runup_kt=${runupKt.toFixed(3)} final_kt=${speedKt.toFixed(3)} ` +
          `heading_total=${headingTotal.toFixed(3)} anchor=${telemetry.anchorDown} ` +
          `tension=${telemetry.anchorTension.toFixed(1)} pos=(${pos.x.toFixed(1)},` +
          `${pos.z.toFixed(1)})`,
      )
      expect(runupKt, 'sloop must build reach speed before the anchor drop').toBeGreaterThanOrEqual(
        MIN_RUNUP_KT,
      )
      expect(telemetry.anchorDown, 'the anchor must report down while it is dropped').toBe(true)
      expect(speedKt, 'dropping the anchor must brake the ship').toBeLessThanOrEqual(
        runupKt * MAX_SPEED_FACTOR,
      )
      expect(
        headingTotal,
        'anchor plus starboard helm must swing the bow starboard',
      ).toBeGreaterThanOrEqual(MIN_STARBOARD_DEG)
      expect(allFinite(pos), 'hull position must be finite').toBe(true)
    } finally {
      world.dispose()
    }
  })

  test('sandbar and current: slow pass skims, fast pass grounds, tide splits SOG from STW', async () => {
    const SPAWN_Z = 26
    const SLOW_SPEED_MS = 1.5
    const SLOW_TICKS = 300
    const SLOW_MIN_KT = 2.5
    const SLOW_MAX_KT = 3.5
    const FAST_SPEED_MS = 4.5
    const FAST_TICKS = 240
    const MIN_STW_SOG_GAP_KT = 0.2

    const runs = [
      { speedMs: SLOW_SPEED_MS, ticks: SLOW_TICKS, slow: true },
      { speedMs: FAST_SPEED_MS, ticks: FAST_TICKS, slow: false },
    ]

    for (const run of runs) {
      const world = await makeWorld('sloop', 37, 'sandbar', { wind_speed_override: 0 })
      try {
        const spawn = vec3(0, 0, SPAWN_Z)
        const velocity = vec3(0, 0, -run.speedMs)
        world.forceHullPose(spawn, 0, velocity)
        // `prime_hull` in the source test: make the hull's water frame match on tick 1.
        world.sim.primeHull(spawn, identityQuat(), velocity)
        const telemetry = world.getTelemetry()
        let minUkc = 1000
        let maxGapKt = 0
        let startKt = 0
        let finalKt = 0
        let agroundSeen = false
        let finiteOk = true
        for (let tick = 0; tick < run.ticks; tick++) {
          world.stepTick(input(0, 0))
          const sog = telemetry.speedKnots
          const stw = telemetry.stwKnots
          minUkc = Math.min(minUkc, telemetry.ukc)
          maxGapKt = Math.max(maxGapKt, Math.abs(sog - stw))
          finalKt = sog
          agroundSeen = agroundSeen || telemetry.aground
          if (tick === 0) startKt = sog
          finiteOk = finiteOk && allFinite(hullPos(world)) && allFinite(hullVel(world))
        }
        if (run.slow) {
          console.log(
            `SANDBAR_SLOW start_kt=${startKt.toFixed(2)} min_ukc=${minUkc.toFixed(3)} ` +
              `aground=${agroundSeen} max_sog_stw_diff=${maxGapKt.toFixed(2)}`,
          )
          expect(startKt, 'the slow pass is primed at 2.5..3.5 kt').toBeGreaterThanOrEqual(
            SLOW_MIN_KT,
          )
          expect(startKt, 'the slow pass is primed at 2.5..3.5 kt').toBeLessThanOrEqual(SLOW_MAX_KT)
          expect(maxGapKt, 'the East tide splits STW from SOG by >= 0.2 kt').toBeGreaterThanOrEqual(
            MIN_STW_SOG_GAP_KT,
          )
          expect(minUkc, 'a ~3 kt pass keeps positive under-keel clearance').toBeGreaterThan(0)
          expect(agroundSeen, 'a ~3 kt pass skims over the bar without grounding').toBe(false)
          const state = world.serialize()
          expect(
            Object.hasOwn(state, 'stwKn') &&
              Object.hasOwn(state, 'ukc') &&
              Object.hasOwn(state, 'aground'),
            'serialize exposes the tide and grounding telemetry',
          ).toBe(true)
        } else {
          console.log(
            `SANDBAR_FAST min_ukc=${minUkc.toFixed(3)} aground=${agroundSeen} ` +
              `final_kt=${finalKt.toFixed(2)}`,
          )
          expect(agroundSeen, 'an ~8.7 kt pass grounds on the bar at least once').toBe(true)
          expect(minUkc, 'squat drives under-keel clearance negative').toBeLessThan(0)
          expect(finiteOk, 'the grounding pass keeps position and velocity finite').toBe(true)
        }
      } finally {
        world.dispose()
      }
    }
  })

  test('determinism: three identical seeded worlds replay bit-identically', async () => {
    const TOTAL_TICKS = 240
    const RUN_COUNT = 3
    const SEED_VALUE = 42

    const scriptedInput = (tickIndex: number): Input => {
      const hoist = tickIndex < 20 ? 0 : 1
      let helm = 0
      if (tickIndex >= 90 && tickIndex < 150) {
        helm = -0.6
      } else if (tickIndex >= 170) {
        helm = 0.85
      }
      return input(helm, hoist)
    }

    const hashes: string[] = []
    const displacements: number[] = []
    for (let run = 0; run < RUN_COUNT; run++) {
      const world = await makeWorld('sloop', SEED_VALUE)
      try {
        for (let tick = 0; tick < TOTAL_TICKS; tick++) {
          world.stepTick(scriptedInput(tick))
        }
        const hash = determinismHash(world)
        const displacement = world.getMaxBuoyDisplacement()
        hashes.push(hash)
        displacements.push(displacement)
        console.log(
          `HELM_DETERMINISM RUN ${run + 1}/${RUN_COUNT} hash=${hash} tick=${world.sim.tick} ` +
            `buoy_disp=${displacement.toFixed(3)}`,
        )
      } finally {
        world.dispose()
      }
    }

    console.log(
      `HELM_DETERMINISM hashes=${JSON.stringify(hashes)} ` +
        `buoy_displacements=${displacements.map((d) => d.toFixed(3)).join(',')}`,
    )
    expect(hashes.length, 'all determinism runs produce a hash').toBe(RUN_COUNT)
    expect(hashes[0], 'run 1 and run 2 are bit-identical').toBe(hashes[1])
    expect(hashes[0], 'run 1 and run 3 are bit-identical').toBe(hashes[2])
    expect(displacements[0], 'buoy displacement matches across runs').toBe(displacements[1])
    expect(displacements[0], 'buoy displacement matches across runs').toBe(displacements[2])
  })

  test('hull collision: bow-first impact reaches the rock and never blows up', async () => {
    const APPROACH_POS = vec3(155, 0, -80)
    const APPROACH_VEL = vec3(5, 0, -1.2)
    const APPROACH_TICKS = 120
    const MIN_CONTACT_IMPULSE = 50
    const LEAK_RUNS = 3
    const LEAK_TICKS = 5

    {
      const world = await makeWorld('sloop', 7, 'open-sea', CALM_OVERRIDES)
      try {
        const flatDir = horizontal(APPROACH_VEL)
        const yaw = Math.atan2(-flatDir.x, -flatDir.z)
        world.forceHullPose(APPROACH_POS, yaw, APPROACH_VEL)
        let maxContactImpulse = 0
        let anyContact = false
        let nonFiniteTicks = 0
        for (let tick = 0; tick < APPROACH_TICKS; tick++) {
          world.stepTick(input(0, 0))
          maxContactImpulse = Math.max(maxContactImpulse, world.lastContactImpulse)
          if (world.contactCount > 0) anyContact = true
          if (
            !allFinite(hullPos(world)) ||
            !allFinite(hullVel(world)) ||
            !allFinite(hullAngVel(world))
          ) {
            nonFiniteTicks += 1
          }
        }
        const pos = hullPos(world)
        console.log(
          `HULL_COLLISION contact=${anyContact} max_imp=${maxContactImpulse.toFixed(1)} ` +
            `pos=(${pos.x.toFixed(1)},${pos.z.toFixed(1)}) non_finite=${nonFiniteTicks}`,
        )
        expect(nonFiniteTicks, 'every impact tick leaves a finite hull pose and velocity').toBe(0)
        expect(anyContact, 'the compound hull must contact the sea stack').toBe(true)
        expect(
          maxContactImpulse,
          `peak contact impulse must exceed ${MIN_CONTACT_IMPULSE} N.s`,
        ).toBeGreaterThan(MIN_CONTACT_IMPULSE)
      } finally {
        world.dispose()
      }
    }

    // Build, step and free three fresh worlds: a disposed world must refuse further ticks.
    for (let run = 0; run < LEAK_RUNS; run++) {
      const world = await makeWorld('sloop', 7, 'open-sea', CALM_OVERRIDES)
      try {
        for (let tick = 0; tick < LEAK_TICKS; tick++) world.stepTick(input(0, 0))
        expect(world.getPhysicsTickCount(), `leak run ${run + 1} steps every tick`).toBe(LEAK_TICKS)
      } finally {
        world.dispose()
      }
      expect(
        () => world.stepTick(input(0, 0)),
        `a disposed world (leak run ${run + 1}) refuses further ticks`,
      ).toThrow()
    }
  })

  test('rowing: STEADY speed bands, HARD sprint and the low-speed oar pivot', async () => {
    const STEADY_TICKS = 360
    const SPRINT_TICKS = 420
    const REST_TICKS = 320
    const PIVOT_TICKS = 180
    const BANDS: Record<ShipPresetId, readonly [number, number]> = {
      sloop: [4.8, 7.0],
      brigantine: [3.7, 5.6],
      galleon: [2.5, 4.2],
    }

    let sloopSteadyKt = 0
    for (const preset of PRESET_IDS) {
      const world = await makeWorld(preset, 17, 'open-sea', CALM_OVERRIDES)
      try {
        teleportHull(world, vec3(-60, 0, 60))
        for (let tick = 0; tick < STEADY_TICKS; tick++) {
          world.stepTick(input(0, 0, 0, true, false, false, 1))
        }
        const telemetry = world.getTelemetry()
        const speedKt = telemetry.speedKnots
        const stamina = telemetry.rowStamina
        const [bandMin, bandMax] = BANDS[preset]
        console.log(
          `ROWING_STEADY ${preset} kt=${speedKt.toFixed(2)} stamina=${stamina.toFixed(2)} ` +
            `band=${bandMin}..${bandMax}`,
        )
        expect(
          speedKt,
          `${preset} STEADY rowing speed must sit in its band`,
        ).toBeGreaterThanOrEqual(bandMin)
        expect(speedKt, `${preset} STEADY rowing speed must sit in its band`).toBeLessThanOrEqual(
          bandMax,
        )
        expect(stamina, `${preset} STEADY cruise must not drain stamina`).toBeGreaterThanOrEqual(
          0.99,
        )
        if (preset === 'sloop') sloopSteadyKt = speedKt
      } finally {
        world.dispose()
      }
    }

    // HARD sprint must beat STEADY, exhaust the crew into WINDED, then recover when rested.
    {
      const world = await makeWorld('sloop', 19, 'open-sea', CALM_OVERRIDES)
      try {
        teleportHull(world, vec3(-60, 0, 60))
        const telemetry = world.getTelemetry()
        let sprintPeakKt = 0
        let sawWinded = false
        for (let tick = 0; tick < SPRINT_TICKS; tick++) {
          world.stepTick(input(0, 0, 0, true, false, false, 2))
          sprintPeakKt = Math.max(sprintPeakKt, telemetry.speedKnots)
          if (telemetry.rowWinded) sawWinded = true
        }
        for (let tick = 0; tick < REST_TICKS; tick++) {
          world.stepTick(input(0, 0, 0, true, false, false, 0))
        }
        console.log(
          `ROWING_SPRINT peak=${sprintPeakKt.toFixed(2)}kt steady=${sloopSteadyKt.toFixed(2)}kt ` +
            `saw_winded=${sawWinded} end_stamina=${telemetry.rowStamina.toFixed(2)} ` +
            `end_winded=${telemetry.rowWinded}`,
        )
        expect(sprintPeakKt, 'HARD pull must noticeably beat STEADY').toBeGreaterThanOrEqual(
          sloopSteadyKt + 1,
        )
        expect(sawWinded, 'sustained HARD pull must exhaust crew into WINDED').toBe(true)
        expect(
          !telemetry.rowWinded && telemetry.rowStamina >= 0.25,
          'resting after WINDED must clear exhaustion once >= 25%',
        ).toBe(true)
      } finally {
        world.dispose()
      }
    }

    // A stationary, furled sloop under HARD + full starboard helm must pivot on the oars.
    {
      const world = await makeWorld('sloop', 31, 'open-sea', CALM_OVERRIDES)
      try {
        teleportHull(world, vec3(-60, 0, 60))
        const telemetry = world.getTelemetry()
        const startHeading = telemetry.headingDeg
        let turnedDeg = 0
        let prevHeading = startHeading
        for (let tick = 0; tick < PIVOT_TICKS; tick++) {
          world.stepTick(input(1, 0, 0, true, false, false, 2))
          turnedDeg += wrapDeg(telemetry.headingDeg - prevHeading)
          prevHeading = telemetry.headingDeg
        }
        console.log(
          `ROWING_PIVOT turned=${turnedDeg.toFixed(2)}deg ` +
            `speed=${telemetry.speedKnots.toFixed(2)}kt`,
        )
        expect(
          turnedDeg,
          'HARD + starboard helm must pivot a stationary ship to starboard',
        ).toBeGreaterThanOrEqual(3)
      } finally {
        world.dispose()
      }
    }
  })
})
