import { describe, expect, test } from 'bun:test'
import {
  AUTO_SIDE_DEADBAND_RAD,
  AUTO_SIDE_TARGET_RANGE_M,
  BEACH_RINGS,
  computeAimPreview,
  DEFAULT_ELEVATION_DEG,
  DRAG_K,
  GRAVITY,
  GUN_COUNT,
  GUN_PROFILES,
  GUN_STATIONS,
  GunnerySystem,
  gunStationFor,
  gunWorldPosition,
  islandBeachHeight,
  MAX_BALLS,
  MAX_ELEVATION_DEG,
  MAX_TRAVERSE_DEG,
  MIN_ELEVATION_DEG,
  mapGunLocalPos,
  resolveAutoSide,
  sideAwash,
  sideGunportClearance,
  sideGunportHeightAboveWater,
} from '../src/sim/gunnery.ts'
import { assignShape } from '../src/sim/island-shape.ts'
import { degToRad, quatFromAxisAngle, rotateVec3ByQuat, vec3 } from '../src/sim/math.ts'
import { createScenarioSpec } from '../src/sim/scenarios.ts'
import {
  applyConfigDict,
  createShipConfig,
  HullState,
  IslandSpec,
  ScenarioSpec,
  type TargetSpec,
  type TargetState,
  type Vec3,
} from '../src/sim/types.ts'
import { buildParams } from '../src/sim/waves.ts'
import { createHelmWorld } from '../src/sim/world.ts'

/**
 * Track A1 — pure gunnery: authored stations, per-class batteries, integrated ballistics, the
 * pooled broadside, island/target damage and the camera-side auto-selection contract, plus one
 * Rapier integration pass proving recoil/heel impulses reach the hull and reset leaves no state.
 */

const DT = 1 / 60
const FLAT = buildParams(0)
const SLOOP = createShipConfig()
const NO_RECOIL = (): void => {}

function near(actual: number, expected: number, eps: number, label: string): void {
  expect(
    Math.abs(actual - expected),
    `${label} (got ${actual} expected ${expected})`,
  ).toBeLessThanOrEqual(eps)
}

function presetConfig(
  preset: 'sloop' | 'brigantine' | 'galleon',
): ReturnType<typeof createShipConfig> {
  const profile = GUN_PROFILES[preset]
  const config = createShipConfig()
  applyConfigDict(config, {
    preset,
    hull_length: profile.nomLength,
    hull_beam: profile.nomBeam,
    hull_draft: profile.nomDraft,
  })
  return config
}

function makeSpec(id: string, overrides: Partial<TargetSpec> = {}): TargetSpec {
  return {
    id,
    label: overrides.label ?? id,
    kind: overrides.kind ?? 'barge',
    pos: overrides.pos ?? vec3(0, 0, 0),
    baseY: overrides.baseY ?? 0,
    yaw: overrides.yaw ?? 0,
    radius: overrides.radius ?? 3.4,
    height: overrides.height ?? 3.2,
    maxHp: overrides.maxHp ?? 2,
    floating: overrides.floating ?? false,
  }
}

function makeState(id: string, x: number, z: number, destroyed = false): TargetState {
  return {
    spec: makeSpec(id, { pos: vec3(x, 0, z) }),
    hp: destroyed ? 0 : 3,
    destroyed,
    hitFlashTicks: 0,
    destroyedTick: destroyed ? 1 : 0,
  }
}

/** Fires up to `broadsides` full starboard salvoes and lets every ball fly out. */
function fireUntilDestroyed(
  system: GunnerySystem,
  spec: ScenarioSpec,
  hull: HullState,
  broadsides: number,
): void {
  let tick = 0
  for (let salvo = 0; salvo < broadsides; salvo++) {
    if (system.targets[0]?.destroyed) break
    expect(
      system.fire(1, 7.5, 0, hull, SLOOP, FLAT, tick * DT, 0),
      `salvo ${salvo + 1} fires`,
    ).toBe(true)
    for (let i = 0; i < 260; i++) {
      tick += 1
      system.step(DT, tick, hull, SLOOP, spec, FLAT, tick * DT, 0, NO_RECOIL)
    }
  }
}

describe('helm-lab gunnery — authored stations and profiles', () => {
  test('each class maps its authored gun stations 1:1 at nominal size', () => {
    for (const preset of ['sloop', 'brigantine', 'galleon'] as const) {
      const config = presetConfig(preset)
      const stations = GUN_STATIONS[preset]
      expect(stations.port.length, `${preset} has ${GUN_COUNT} port guns`).toBe(GUN_COUNT)
      expect(stations.starboard.length, `${preset} has ${GUN_COUNT} starboard guns`).toBe(GUN_COUNT)
      const out = vec3()
      for (let i = 0; i < GUN_COUNT; i++) {
        const port = stations.port[i]
        const starboard = stations.starboard[i]
        if (!port || !starboard) throw new Error(`${preset} missing gun ${i}`)
        mapGunLocalPos(port, config, out)
        near(out.x, port.x, 1e-9, `${preset} gun ${i} x`)
        near(out.y, port.y, 1e-9, `${preset} gun ${i} y`)
        near(out.z, port.z, 1e-9, `${preset} gun ${i} z`)
        near(starboard.x, -port.x, 1e-12, `${preset} gun ${i} starboard mirror`)
        near(starboard.y, port.y, 1e-12, `${preset} gun ${i} starboard height`)
        near(starboard.z, port.z, 1e-12, `${preset} gun ${i} starboard station`)
      }
      // Bow -> stern authoring order: z rises with the gun index on both sides.
      expect(stations.port[0]?.z ?? 0).toBeLessThan(stations.port[2]?.z ?? 0)
      expect(gunStationFor(-1, 0, preset).z).toBe(stations.port[0]?.z ?? Number.NaN)
    }
  })

  test('sloop stations and battery profile match the authored gunnery table', () => {
    const sloop = GUN_PROFILES.sloop
    expect(sloop.caliber).toBe('light')
    near(sloop.reloadS, 3.8, 1e-9, 'sloop reload')
    near(sloop.rippleS, 0.055, 1e-9, 'sloop ripple')
    near(sloop.muzzleSpeedMs, 58, 1e-9, 'sloop muzzle speed')
    near(sloop.damage, 1, 0, 'sloop damage')
    near(sloop.recoilDvMs, 0.36, 1e-9, 'sloop recoil')
    near(sloop.baseSpreadDeg, 1.1, 1e-9, 'sloop spread')
    near(GUN_PROFILES.brigantine.reloadS, 4.8, 1e-9, 'brigantine reload')
    near(GUN_PROFILES.galleon.reloadS, 6, 1e-9, 'galleon reload')
    near(GUN_PROFILES.galleon.damage, 2, 0, 'galleon damage')
    const port = GUN_STATIONS.sloop.port
    expect(port[0]?.x).toBe(-1.616)
    expect(port[0]?.y).toBe(0.455)
    expect(port[0]?.z).toBe(-2.2)
    expect(port[1]?.x).toBe(-2.06)
    expect(port[2]?.z).toBe(1.1)
  })

  test('gun world positions follow the hull translation and mirror the sides', () => {
    const hull = new HullState()
    hull.pos = vec3(10, 2, -3)
    const starboard = gunWorldPosition(1, 1, hull, SLOOP, vec3())
    const port = gunWorldPosition(-1, 1, hull, SLOOP, vec3())
    near(starboard.x, 10 + 2.06, 1e-9, 'starboard gun x')
    near(starboard.y, 2 + 0.455, 1e-9, 'starboard gun y')
    near(starboard.z, -3 - 0.55, 1e-9, 'starboard gun z')
    near(port.x, 10 - 2.06, 1e-9, 'port gun x')
    near(port.x + starboard.x, 20, 1e-9, 'sides straddle the centreline')
  })

  test('beach rings interpolate from the waterline up to the rock core', () => {
    const island = new IslandSpec()
    island.height = 20
    near(islandBeachHeight(island, BEACH_RINGS[0] ?? 1.3), 0, 1e-9, 'outer ring at water')
    near(
      islandBeachHeight(island, BEACH_RINGS[BEACH_RINGS.length - 1] ?? 0.8),
      20 * 0.55,
      1e-9,
      'rock ring elevation',
    )
    expect(islandBeachHeight(island, 1.22)).toBeGreaterThan(0)
    expect(islandBeachHeight(island, 1.22)).toBeLessThan(20 * 0.22)
  })
})

describe('helm-lab gunnery — ballistics and aim preview', () => {
  test('integrated range bands match the level-broadside ladder', () => {
    const hull = new HullState()
    const low = computeAimPreview(1, MIN_ELEVATION_DEG, 0, hull, SLOOP, [], FLAT, 0)
    const mid = computeAimPreview(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, [], FLAT, 0)
    const high = computeAimPreview(1, MAX_ELEVATION_DEG - 4, 0, hull, SLOOP, [], FLAT, 0)
    expect(low.rangeM >= 20 && low.rangeM <= 35, `2 deg lands at ${low.rangeM.toFixed(1)} m`).toBe(
      true,
    )
    expect(
      mid.rangeM >= 70 && mid.rangeM <= 105,
      `7.5 deg lands at ${mid.rangeM.toFixed(1)} m`,
    ).toBe(true)
    expect(
      high.rangeM >= 170 && high.rangeM <= 225,
      `20 deg lands at ${high.rangeM.toFixed(1)} m`,
    ).toBe(true)
    expect(low.flightTimeS).toBeGreaterThan(0)
    expect(high.flightTimeS).toBeGreaterThan(mid.flightTimeS)
    expect(low.arcPoints.length).toBe(12)
    expect(high.bandHalfWidthM).toBeGreaterThan(low.bandHalfWidthM)
    expect(high.landingPos.y <= 1e-6, 'a flat sea lands at the waterline').toBe(true)
  })

  test('the launch vector is horizon-stabilized and traversal clamps to the gunport arc', () => {
    const level = new HullState()
    const rolled = new HullState()
    rolled.quat = quatFromAxisAngle(vec3(0, 0, -1), degToRad(25))
    const base = computeAimPreview(1, DEFAULT_ELEVATION_DEG, 0, level, SLOOP, [], FLAT, 0)
    const heeled = computeAimPreview(1, DEFAULT_ELEVATION_DEG, 0, rolled, SLOOP, [], FLAT, 0)
    near(heeled.dir.x, base.dir.x, 1e-9, 'roll does not swing the shot aft/forward')
    near(heeled.dir.y, base.dir.y, 1e-9, 'roll does not pitch the shot down')
    near(heeled.dir.z, base.dir.z, 1e-9, 'roll does not traverse the shot')
    expect(heeled.awash, '25 deg of heel puts the starboard gunport under').toBe(true)
    expect(base.awash).toBe(false)

    const clamped = computeAimPreview(1, 999, 999, level, SLOOP, [], FLAT, 0)
    near(clamped.elevationDeg, MAX_ELEVATION_DEG, 1e-9, 'elevation clamps high')
    near(clamped.traverseDeg, MAX_TRAVERSE_DEG, 1e-9, 'traverse clamps high')
    const lowClamp = computeAimPreview(1, -999, -999, level, SLOOP, [], FLAT, 0)
    near(lowClamp.elevationDeg, MIN_ELEVATION_DEG, 1e-9, 'elevation clamps low')
    near(lowClamp.traverseDeg, -MAX_TRAVERSE_DEG, 1e-9, 'traverse clamps low')

    // Positive traverse walks the starboard shot toward the bow (-Z).
    const bowed = computeAimPreview(
      1,
      DEFAULT_ELEVATION_DEG,
      MAX_TRAVERSE_DEG,
      level,
      SLOOP,
      [],
      FLAT,
      0,
    )
    expect(bowed.dir.z).toBeLessThan(base.dir.z)
    expect(bowed.dir.x).toBeGreaterThan(0)
  })

  test('a level broadside lands where the preview says and soft-locks the target there', () => {
    const hull = new HullState()
    const bare = computeAimPreview(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, [], FLAT, 0)
    expect(bare.lockedTargetId).toBeNull()
    const spec = new ScenarioSpec()
    spec.targets.push(makeSpec('barge-range', { pos: vec3(bare.rangeM, 0, 0) }))
    const system = new GunnerySystem(spec, 1)
    const locked = system.computeAimPreview(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0)
    expect(locked.lockedTargetId).toBe('barge-range')
    spec.targets.push(makeSpec('barge-far', { pos: vec3(bare.rangeM, 0, 900), radius: 1 }))
    const stillLocked = system.computeAimPreview(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0)
    expect(stillLocked.lockedTargetId).toBe('barge-range')
  })

  test('firing is bit-identical for an identical seed, command and tick sequence', () => {
    const hull = new HullState()
    const spec = new ScenarioSpec()
    spec.targets.push(makeSpec('barge-det', { pos: vec3(88, 0, 0), maxHp: 4 }))
    const run = (seed: number): string => {
      const system = new GunnerySystem(spec, seed)
      expect(system.fire(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0, 0)).toBe(true)
      for (let tick = 1; tick <= 320; tick++) {
        system.step(DT, tick, hull, SLOOP, spec, FLAT, tick * DT, 0, NO_RECOIL)
      }
      const balls = system.balls
        .flatMap((ball) => [ball.pos.x, ball.pos.y, ball.pos.z, ball.age, ball.alive ? 1 : 0])
        .join(',')
      return `${balls}|${JSON.stringify(system.lastImpactPos)}|${system.targets[0]?.hp}|${system.shotsFired}`
    }
    expect(run(11)).toBe(run(11))
    expect(run(11) === run(12), 'a different seed changes the spread').toBe(false)
  })
})

describe('helm-lab gunnery — collisions and damage', () => {
  test('fast balls never tunnel through the practice barge or the derelict hulk', () => {
    for (const preset of ['barge', 'hulk'] as const) {
      const hull = new HullState()
      const range = computeAimPreview(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, [], FLAT, 0).rangeM
      const spec = new ScenarioSpec()
      const authored =
        preset === 'barge'
          ? makeSpec('practice-barge', {
              label: 'Practice Barge',
              pos: vec3(range, 0, 0),
              maxHp: 2,
            })
          : makeSpec('target-hulk', {
              label: 'Derelict Hulk',
              kind: 'hulk',
              pos: vec3(range, 0, 0),
              radius: 5.5,
              height: 4,
              maxHp: 4,
            })
      spec.targets.push(authored)
      const system = new GunnerySystem(spec, 5)
      fireUntilDestroyed(system, spec, hull, 4)
      const target = system.targets[0]
      if (!target) throw new Error('missing target')
      expect(target.hp, `${preset} loses hit points`).toBeLessThan(authored.maxHp)
      expect(target.destroyed, `${preset} is destroyed by direct fire`).toBe(true)
      expect(target.destroyedTick).toBeGreaterThan(0)
      expect(system.targetsDestroyed).toBe(1)
      expect(system.targetsHit).toBe(1)
      expect(system.shotsHit).toBeGreaterThanOrEqual(authored.maxHp)
      expect(system.shotsFired).toBeGreaterThanOrEqual(GUN_COUNT)
    }
  })

  test('a ball that reaches the sea emits a water splash and records the impact', () => {
    const hull = new HullState()
    const spec = new ScenarioSpec()
    const system = new GunnerySystem(spec, 3)
    expect(system.fire(1, MAX_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0, 0)).toBe(true)
    let splashed = false
    for (let tick = 1; tick <= 400; tick++) {
      system.step(DT, tick, hull, SLOOP, spec, FLAT, tick * DT, 0, NO_RECOIL)
      for (const event of system.lastEvents) {
        if (event.kind !== 'water-splash') continue
        splashed = true
        expect(event.caliber).toBe('light')
        expect(event.gunIndex).toBeGreaterThanOrEqual(0)
      }
    }
    expect(splashed, 'the salvo ends in the sea').toBe(true)
    expect(system.lastImpactPos).not.toBeNull()
    expect(system.lastImpactTick).toBeGreaterThan(0)
    const impact = system.lastImpactPos as Vec3
    expect(Number.isFinite(impact.x) && Number.isFinite(impact.y)).toBe(true)
    near(impact.y, 0, 1e-6, 'flat-water splash height')
    expect(system.activeBallCount).toBe(0)
  })

  test('island rock at u <= 0.8 stops the ball with a terrain hit', () => {
    const hull = new HullState()
    const spec = new ScenarioSpec()
    const island = new IslandSpec()
    island.id = 'rock-target'
    island.kind = 'stack'
    island.pos = vec3(120, 0, 0)
    island.radius = 20
    island.height = 20
    island.shoalMargin = 22
    island.shapeSeed = 3
    assignShape(island)
    spec.islands.push(island)
    const system = new GunnerySystem(spec, 3)
    expect(system.fire(1, MAX_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0, 0)).toBe(true)
    let terrain = false
    for (let tick = 1; tick <= 400 && !terrain; tick++) {
      system.step(DT, tick, hull, SLOOP, spec, FLAT, tick * DT, 0, NO_RECOIL)
      for (const event of system.lastEvents) {
        if (event.kind === 'terrain-hit') terrain = true
      }
    }
    expect(terrain, 'the rock wall is struck').toBe(true)
    expect(system.lastImpactPos).not.toBeNull()
    const impact = system.lastImpactPos as Vec3
    expect(Math.hypot(impact.x - island.pos.x, impact.z - island.pos.z)).toBeLessThanOrEqual(
      island.radius * 1.3,
    )
  })

  test('targets take damage, flash and report remaining hit points in the event', () => {
    const hull = new HullState()
    const range = computeAimPreview(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, [], FLAT, 0).rangeM
    const spec = new ScenarioSpec()
    spec.targets.push(makeSpec('flash-target', { pos: vec3(range, 0, 0), maxHp: 9 }))
    const system = new GunnerySystem(spec, 9)
    expect(system.fire(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0, 0)).toBe(true)
    let hitEvent = false
    for (let tick = 1; tick <= 260 && !hitEvent; tick++) {
      system.step(DT, tick, hull, SLOOP, spec, FLAT, tick * DT, 0, NO_RECOIL)
      for (const event of system.lastEvents) {
        if (event.kind !== 'target-hit') continue
        hitEvent = true
        expect(event.targetId).toBe('flash-target')
        expect(event.targetLabel).toBe('flash-target')
        expect(event.maxHp).toBe(9)
        expect(event.remainingHp).toBeGreaterThanOrEqual(0)
      }
    }
    expect(hitEvent, 'a hit event is emitted').toBe(true)
    const target = system.targets[0]
    if (!target) throw new Error('missing target')
    expect(target.hitFlashTicks).toBeGreaterThan(0)
    expect(target.hp).toBeLessThan(9)
  })
})

describe('helm-lab gunnery — battery readiness', () => {
  test('port and starboard reload independently', () => {
    const hull = new HullState()
    const system = new GunnerySystem(new ScenarioSpec(), 2)
    expect(system.portReload).toBe(1)
    expect(system.starboardReload).toBe(1)
    expect(system.fire(-1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0, 0)).toBe(true)
    near(system.portReload, 0, 1e-9, 'port starts reloading')
    near(system.starboardReload, 1, 1e-9, 'starboard stays ready')
    expect(system.fire(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0, 0)).toBe(true)
    expect(system.fire(-1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0, 0)).toBe(false)
    expect(system.lastEvents.some((event) => event.kind === 'dry-fire')).toBe(true)
    for (let tick = 1; tick <= 60; tick++) {
      system.step(DT, tick, hull, SLOOP, new ScenarioSpec(), FLAT, tick * DT, 0, NO_RECOIL)
    }
    expect(system.portReload).toBeGreaterThan(0)
    expect(system.portReload).toBeLessThan(1)
    for (let tick = 61; tick <= 240; tick++) {
      system.step(DT, tick, hull, SLOOP, new ScenarioSpec(), FLAT, tick * DT, 0, NO_RECOIL)
    }
    near(system.portReload, 1, 1e-9, 'port reloads fully')
    near(system.starboardReload, 1, 1e-9, 'starboard reloads fully')
  })

  test('a rolling broadside staggers three shots bow to stern then holds fire', () => {
    const hull = new HullState()
    const spec = new ScenarioSpec()
    const system = new GunnerySystem(spec, 4)
    expect(system.fire(1, DEFAULT_ELEVATION_DEG, 0, hull, SLOOP, FLAT, 0, 0)).toBe(true)
    expect(system.pendingShotCount).toBe(GUN_COUNT)
    const gunIndices: number[] = []
    for (let tick = 1; tick <= 20; tick++) {
      system.step(DT, tick, hull, SLOOP, spec, FLAT, tick * DT, 0, NO_RECOIL)
      for (const event of system.lastEvents) {
        if (event.kind === 'muzzle') gunIndices.push(event.gunIndex)
      }
    }
    expect(gunIndices).toEqual([0, 1, 2])
    expect(system.pendingShotCount).toBe(0)
    expect(system.shotsFired).toBe(GUN_COUNT)
    expect(system.activeBallCount).toBe(GUN_COUNT)
    expect(system.balls.length).toBe(MAX_BALLS)
  })

  test('awash gating blocks the heeled-down side and keeps the weather side fireable', () => {
    const starboardDown = new HullState()
    starboardDown.quat = quatFromAxisAngle(vec3(0, 0, -1), degToRad(30))
    const starboardClearance = sideGunportHeightAboveWater(1, starboardDown, SLOOP, FLAT, 0)
    const portClearance = sideGunportHeightAboveWater(-1, starboardDown, SLOOP, FLAT, 0)
    expect(starboardClearance).toBeLessThan(0)
    expect(portClearance).toBeGreaterThan(0)
    expect(sideAwash(1, starboardDown, SLOOP, FLAT, 0)).toBe(true)
    expect(sideAwash(-1, starboardDown, SLOOP, FLAT, 0)).toBe(false)
    expect(sideGunportClearance(1, 30, -0.2)).toBe(true)
    expect(sideGunportClearance(-1, 30, -0.2)).toBe(false)

    const system = new GunnerySystem(new ScenarioSpec(), 6)
    expect(system.fire(1, DEFAULT_ELEVATION_DEG, 0, starboardDown, SLOOP, FLAT, 0, 0)).toBe(false)
    expect(system.lastEvents.some((event) => event.kind === 'dry-fire')).toBe(true)
    expect(system.fire(-1, DEFAULT_ELEVATION_DEG, 0, starboardDown, SLOOP, FLAT, 0, 0)).toBe(true)

    const portDown = new HullState()
    portDown.quat = quatFromAxisAngle(vec3(0, 0, -1), degToRad(-30))
    expect(sideAwash(-1, portDown, SLOOP, FLAT, 0)).toBe(true)
    expect(sideAwash(1, portDown, SLOOP, FLAT, 0)).toBe(false)
    const mirror = new GunnerySystem(new ScenarioSpec(), 6)
    expect(mirror.fire(-1, DEFAULT_ELEVATION_DEG, 0, portDown, SLOOP, FLAT, 0, 0)).toBe(false)
    expect(mirror.fire(1, DEFAULT_ELEVATION_DEG, 0, portDown, SLOOP, FLAT, 0, 0)).toBe(true)
  })
})

describe('helm-lab gunnery — camera side selection', () => {
  test('positive chase orbit yaw sits starboard and looks across to the port battery (camera.ts sign contract)', () => {
    // camera.ts chase rig: `baseAngle = atan2(-forward.x, -forward.z)` and the camera offset is
    // `x = sin(baseAngle + CHASE_STERN_QUARTER + orbitYaw)`, `z = cos(...)`.
    // With the bow along -Z, positive orbitYaw puts the camera on +X (starboard) looking toward
    // -X (port), so the visible aiming broadside is PORT (-1), and negative orbitYaw aims STBD (+1).
    const cameraX = (yaw: number): number => Math.sin(0 + 0.42 + yaw)
    expect(cameraX(0.6) > 0, 'positive yaw swings the camera to +X (starboard)').toBe(true)
    expect(cameraX(-0.6) < 0, 'negative yaw swings the camera to -X (port)').toBe(true)
    const hull = new HullState()
    expect(resolveAutoSide(0.6, 1, hull, [], null)).toBe(-1)
    expect(resolveAutoSide(-0.6, -1, hull, [], null)).toBe(1)
  })

  test('the centreline deadband picks the nearest target side, otherwise holds', () => {
    const hull = new HullState()
    const justInside = AUTO_SIDE_DEADBAND_RAD - 0.01
    expect(resolveAutoSide(justInside, -1, hull, [], null)).toBe(-1)
    expect(resolveAutoSide(-justInside, 1, hull, [], null)).toBe(1)
    expect(resolveAutoSide(AUTO_SIDE_DEADBAND_RAD + 0.01, 1, hull, [], null)).toBe(-1)
    expect(resolveAutoSide(-AUTO_SIDE_DEADBAND_RAD - 0.01, -1, hull, [], null)).toBe(1)

    const starboardTarget = makeState('starboard', 60, 0)
    const portTarget = makeState('port', -60, 0)
    expect(resolveAutoSide(0, -1, hull, [starboardTarget], null)).toBe(1)
    expect(resolveAutoSide(0, 1, hull, [portTarget], null)).toBe(-1)
    // A target further away on the port beam loses to the closer starboard one.
    expect(resolveAutoSide(0, 1, hull, [makeState('near', 30, 0), portTarget], null)).toBe(1)
    // Beyond the auto-side range the current side is held.
    expect(resolveAutoSide(0, 1, hull, [makeState('far', 400, 0)], null)).toBe(1)
    expect(AUTO_SIDE_TARGET_RANGE_M).toBe(240)
    // Destroyed targets are not considered.
    expect(resolveAutoSide(0, -1, hull, [makeState('dead', 40, 0, true)], null)).toBe(-1)
    // A manual override always wins over the camera.
    expect(resolveAutoSide(0.9, -1, hull, [starboardTarget], 1)).toBe(1)
    expect(resolveAutoSide(-0.9, 1, hull, [portTarget], -1)).toBe(-1)
  })
})

describe('helm-lab gunnery — Rapier integration', () => {
  test('a starboard broadside recoils the hull to port, heels her, and reset clears state', async () => {
    const fired = await createHelmWorld(7, 'open-sea')
    const control = await createHelmWorld(7, 'open-sea')
    try {
      // One settling tick on both worlds, then fire only the starboard battery.
      fired.stepTick()
      control.stepTick()
      const rotation = fired.hull.rotation()
      const right = rotateVec3ByQuat(vec3(1, 0, 0), rotation)
      const forward = rotateVec3ByQuat(vec3(0, 0, -1), rotation)

      expect(fired.getTelemetry().targetsTotal).toBe(7)
      expect(fired.fireBroadside(1, DEFAULT_ELEVATION_DEG, 0)).toBe(true)
      expect(fired.gunnery.pendingShotCount).toBe(GUN_COUNT)
      expect(fired.fireBroadside(1, DEFAULT_ELEVATION_DEG, 0)).toBe(false)
      expect(fired.gunnery.lastEvents.some((event) => event.kind === 'dry-fire')).toBe(true)

      for (let i = 0; i < 12; i++) {
        fired.stepTick()
        control.stepTick()
      }
      const firedVel = fired.hull.linvel()
      const controlVel = control.hull.linvel()
      const lateral = (firedVel.x - controlVel.x) * right.x + (firedVel.z - controlVel.z) * right.z
      expect(lateral, `lateral recoil delta ${lateral.toFixed(3)} m/s`).toBeLessThan(-0.18)
      expect(
        lateral,
        `lateral recoil stays calibrated (${lateral.toFixed(3)} m/s)`,
      ).toBeGreaterThan(-0.55)

      const firedAng = fired.hull.angvel()
      const controlAng = control.hull.angvel()
      const roll =
        (firedAng.x - controlAng.x) * forward.x +
        (firedAng.y - controlAng.y) * forward.y +
        (firedAng.z - controlAng.z) * forward.z
      expect(Math.abs(roll), `roll rate delta ${roll.toFixed(4)} rad/s`).toBeGreaterThan(0.01)

      expect(fired.gunnery.activeBallCount).toBe(GUN_COUNT)
      expect(fired.gunnery.shotsFired).toBe(GUN_COUNT)
      expect(fired.getTelemetry().starboardReload).toBeLessThan(1)

      // Fly the salvo out, then reset the battery: no balls, no pending shots, full targets.
      for (let i = 0; i < 200; i++) fired.stepTick()
      expect(fired.gunnery.activeBallCount).toBe(0)
      fired.gunnery.reset(fired.scenario, fired.seed)
      expect(fired.gunnery.activeBallCount).toBe(0)
      expect(fired.gunnery.pendingShotCount).toBe(0)
      expect(fired.gunnery.targets.every((target) => !target.destroyed)).toBe(true)
      expect(
        fired.gunnery.targets.every((target) => target.hp === target.spec.maxHp),
        'reset restores every target',
      ).toBe(true)
      expect(fired.gunnery.targetsHit).toBe(0)
      expect(fired.gunnery.targetsDestroyed).toBe(0)

      fired.stepTick()
      const telemetry = fired.getTelemetry()
      expect(telemetry.targetsTotal).toBe(7)
      expect(telemetry.targetsHit).toBe(0)
      expect(telemetry.targetsDestroyed).toBe(0)
      expect(telemetry.portReload).toBe(1)
      expect(telemetry.starboardReload).toBe(1)
      expect(telemetry.portAwash).toBe(false)
      expect(telemetry.starboardAwash).toBe(false)
    } finally {
      fired.dispose()
      control.dispose()
    }
  })

  test('every scenario carries the seven thematic targets and keeps the authored hulk', () => {
    for (const scenarioId of ['open-sea', 'upwind-tack', 'squall-waves', 'cove-lee', 'sandbar']) {
      const spec = createScenarioSpec(scenarioId)
      expect(spec.targets.length, `${scenarioId} has seven targets`).toBe(7)
      expect(spec.targets.map((target) => target.id)).toEqual([
        'practice-barge',
        'target-hulk',
        'keg-cluster',
        'twin-stack-nest',
        'fort-battery',
        'smugglers-cache',
        'gull-wreck-cache',
      ])
      const hulk = spec.hulk
      expect(hulk.pos.x).toBe(52)
      expect(hulk.pos.z).toBe(-82)
      near(hulk.yaw, 0.45, 0, 'the authored hulk stays on its mark')
      const barge = spec.targets[0]
      if (!barge) throw new Error('missing barge')
      expect(barge.floating).toBe(true)
      expect(barge.maxHp).toBe(2)
      expect(barge.kind).toBe('barge')
    }
  })
})

describe('helm-lab gunnery — physical constants', () => {
  test('the integrator uses the documented drag and gravity', () => {
    expect(DRAG_K).toBe(0.0005)
    expect(GRAVITY).toBe(9.81)
    expect(MAX_BALLS).toBe(24)
  })
})
