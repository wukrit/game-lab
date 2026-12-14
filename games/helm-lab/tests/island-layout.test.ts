import { describe, expect, test } from 'bun:test'
import {
  contourPoint,
  factor,
  MAX_AMP_SUM,
  maxFactor,
  minFactor,
  normalizedDistance,
  reachRadius,
  wallSegments,
} from '../src/sim/island-shape.ts'
import { quatFromAxisAngle, rotateVec3ByQuat, vec3 } from '../src/sim/math.ts'
import { windShadowFactor, windToDir } from '../src/sim/sails.ts'
import {
  createScenarioSpec,
  DOWNWIND_FAN_DEG,
  MIN_DOWNWIND_CLEARANCE,
  MIN_SPAWN_CLEARANCE,
  SCENARIO_IDS,
  spawnDownwindClearance,
  spawnShoreClearance,
} from '../src/sim/scenarios.ts'
import { DEEP_DEPTH, depthAt, ISLAND_ROCK_RATIO, isReefAt } from '../src/sim/seabed.ts'
import { IslandSpec, type LandmarkSpec, type Vec3 } from '../src/sim/types.ts'

/**
 * Port of `games/helm-lab/tests/pure/test_island_layout.gd`: every scenario's spawn keeps clear
 * water to the nearest coastline and a long clear run inside the downwind fan; bent coastlines
 * stay star-shaped and bounded; aprons never overlap each other, the home-water course or the
 * open-water patches the physics tests use; the seabed follows the coastline; and every landmark
 * sits on its island with the jetty reaching out to sea.
 */

/** Open-water spots the physics tests place the hull at (turn rate, anchor, sandbar). */
const TEST_SPOTS: readonly Vec3[] = [
  vec3(-120, 0, 100),
  vec3(-60, 0, 60),
  vec3(0, 0, 26),
  vec3(0, 0, 40),
]
const TEST_SPOT_CLEARANCE = 80
const MIN_ISLANDS = 12

function near(actual: number, expected: number, eps: number, label: string): void {
  expect(
    Math.abs(actual - expected),
    `${label} (got ${actual} expected ${expected})`,
  ).toBeLessThanOrEqual(eps)
}

function at<T>(items: readonly T[], index: number, label: string): T {
  const value = items[index]
  if (value === undefined) throw new Error(`${label}: missing index ${index}`)
  return value
}

function flatDistance(a: Vec3, b: Vec3): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2)
}

describe('helm-lab island layout', () => {
  test('every spawn keeps clear water to the coast and downwind', () => {
    for (const scenarioId of SCENARIO_IDS) {
      const spec = createScenarioSpec(scenarioId)
      const nearClearance = spawnShoreClearance(spec)
      const downwind = spawnDownwindClearance(spec, DOWNWIND_FAN_DEG)
      expect(
        nearClearance >= MIN_SPAWN_CLEARANCE,
        `${scenarioId} spawn keeps ${MIN_SPAWN_CLEARANCE} m to the nearest coast (got ${nearClearance.toFixed(1)})`,
      ).toBe(true)
      expect(
        downwind >= MIN_DOWNWIND_CLEARANCE,
        `${scenarioId} spawn keeps ${MIN_DOWNWIND_CLEARANCE} m clear downwind (got ${downwind.toFixed(1)})`,
      ).toBe(true)
      expect(
        depthAt(spec.spawnPos.x, spec.spawnPos.z, spec) >= 1.2,
        `${scenarioId} spawn floats`,
      ).toBe(true)
    }
  })

  test('every spawn starts in clear air', () => {
    for (const scenarioId of SCENARIO_IDS) {
      const spec = createScenarioSpec(scenarioId)
      const wind = windToDir(spec.windToDeg)
      const shadow = windShadowFactor(spec.spawnPos, wind, spec.islands)
      expect(
        shadow > 0.999,
        `${scenarioId} spawns in clear air (shadow ${shadow.toFixed(3)})`,
      ).toBe(true)
    }
  })

  test('the clearance helpers notice a lee island but ignore an upwind one', () => {
    const spec = createScenarioSpec('open-sea')
    const baseline = spawnDownwindClearance(spec, DOWNWIND_FAN_DEG)
    const wind = windToDir(spec.windToDeg)
    const planted = new IslandSpec()
    planted.id = 'probe'
    planted.radius = 10
    planted.pos = vec3(
      spec.spawnPos.x + wind.x * 60,
      spec.spawnPos.y + wind.y * 60,
      spec.spawnPos.z + wind.z * 60,
    )
    spec.islands.push(planted)
    const blocked = spawnDownwindClearance(spec, DOWNWIND_FAN_DEG)
    expect(
      blocked < 60 && blocked > 40,
      `a lee island 60 m away is seen (${blocked.toFixed(1)})`,
    ).toBe(true)
    expect(blocked < baseline, 'the planted island shortens the downwind run').toBe(true)
    planted.pos = vec3(
      spec.spawnPos.x - wind.x * 60,
      spec.spawnPos.y - wind.y * 60,
      spec.spawnPos.z - wind.z * 60,
    )
    const upwind = spawnDownwindClearance(spec, DOWNWIND_FAN_DEG)
    near(
      upwind,
      baseline,
      Math.max(Math.abs(baseline) * 0.00001, 0.00001),
      'upwind island outside fan',
    )
    expect(spawnShoreClearance(spec) < 60, 'an upwind island still counts as near').toBe(true)
  })

  test('coastlines are bounded, star-shaped and replay identically', () => {
    const spec = createScenarioSpec('open-sea')
    expect(spec.islands.length >= MIN_ISLANDS, `the archipelago has ${MIN_ISLANDS}+ islands`).toBe(
      true,
    )
    const kinds = new Set<string>()
    const again = createScenarioSpec('open-sea')
    for (const island of spec.islands) {
      kinds.add(island.kind)
      const amp = island.lobeAmp
      const ampSum = Math.abs(amp.x) + Math.abs(amp.y) + Math.abs(amp.z) + Math.abs(amp.w)
      expect(ampSum > 0.01, `${island.id} has a bent coastline`).toBe(true)
      expect(ampSum <= MAX_AMP_SUM + 1e-6, `${island.id} bend stays bounded`).toBe(true)
      let lo = Number.POSITIVE_INFINITY
      let hi = Number.NEGATIVE_INFINITY
      for (let i = 0; i < 720; i++) {
        const f = factor(island, (Math.PI * 2 * i) / 720)
        lo = Math.min(lo, f)
        hi = Math.max(hi, f)
      }
      expect(lo >= minFactor(island) - 1e-6, `${island.id} min factor bound`).toBe(true)
      expect(hi <= maxFactor(island) + 1e-6, `${island.id} max factor bound`).toBe(true)
      expect(lo > 0.6, `${island.id} coastline is star-shaped (min factor ${lo.toFixed(3)})`).toBe(
        true,
      )
      const other = again.islands.find((candidate) => candidate.id === island.id)
      if (!other) throw new Error(`missing replay island ${island.id}`)
      const sameAmp =
        other.lobeAmp.x === amp.x &&
        other.lobeAmp.y === amp.y &&
        other.lobeAmp.z === amp.z &&
        other.lobeAmp.w === amp.w
      const samePhase =
        other.lobePhase.x === island.lobePhase.x &&
        other.lobePhase.y === island.lobePhase.y &&
        other.lobePhase.z === island.lobePhase.z &&
        other.lobePhase.w === island.lobePhase.w
      expect(sameAmp, `${island.id} amps replay`).toBe(true)
      expect(samePhase, `${island.id} phases replay`).toBe(true)
    }
    for (const kind of ['stack', 'crag', 'isle', 'cay']) {
      expect(kinds.has(kind), `the archipelago includes a ${kind}`).toBe(true)
    }
  })

  test('island aprons never overlap', () => {
    const spec = createScenarioSpec('open-sea')
    for (let i = 0; i < spec.islands.length; i++) {
      for (let j = i + 1; j < spec.islands.length; j++) {
        const a = at(spec.islands, i, 'islands')
        const b = at(spec.islands, j, 'islands')
        const gap = flatDistance(a.pos, b.pos) - reachRadius(a) - reachRadius(b)
        expect(
          gap > 20,
          `${a.id} and ${b.id} keep open water between aprons (${gap.toFixed(1)} m)`,
        ).toBe(true)
      }
    }
  })

  test('the home-water course stays in deep, clear water', () => {
    const spec = createScenarioSpec('open-sea')
    const course: Vec3[] = []
    for (const buoy of spec.buoys) {
      if (buoy.kind === 'gate' || buoy.kind === 'slalom') course.push(buoy.pos)
    }
    course.push(spec.hulk.pos)
    course.push(...TEST_SPOTS)
    for (const spot of course) {
      expect(
        depthAt(spot.x, spot.z, spec) >= DEEP_DEPTH - 0.001,
        `(${spot.x.toFixed(0)}, ${spot.z.toFixed(0)}) sits in deep water`,
      ).toBe(true)
      for (const island of spec.islands) {
        const gap = flatDistance(spot, island.pos) - reachRadius(island)
        expect(
          gap >= TEST_SPOT_CLEARANCE,
          `(${spot.x.toFixed(0)}, ${spot.z.toFixed(0)}) is ${TEST_SPOT_CLEARANCE} m clear of ${island.id} (got ${gap.toFixed(1)})`,
        ).toBe(true)
      }
    }
  })

  test('the seabed follows every wall vertex, one metre of reef seaward', () => {
    const spec = createScenarioSpec('open-sea')
    for (const island of spec.islands) {
      const segments = wallSegments(island)
      let widest = 0
      let narrowest = Number.POSITIVE_INFINITY
      for (let s = 0; s < segments; s++) {
        const wall = contourPoint(island, s, ISLAND_ROCK_RATIO)
        const r = Math.sqrt(wall.x * wall.x + wall.y * wall.y)
        widest = Math.max(widest, r)
        narrowest = Math.min(narrowest, r)
        const atWall = depthAt(island.pos.x + wall.x, island.pos.z + wall.y, spec)
        expect(atWall < 0.01, `${island.id} wall vertex ${s} is dry (${atWall.toFixed(3)})`).toBe(
          true,
        )
        const out = { x: wall.x / r, y: wall.y / r }
        const pastX = island.pos.x + wall.x + out.x
        const pastZ = island.pos.z + wall.y + out.y
        const shallow = depthAt(pastX, pastZ, spec)
        expect(shallow > 0 && shallow < 3, `${island.id} just past wall ${s} is shoal water`).toBe(
          true,
        )
        expect(isReefAt(pastX, pastZ, spec), `${island.id} just past wall ${s} is hard reef`).toBe(
          true,
        )
      }
      expect(
        widest - narrowest > island.radius * 0.06,
        `${island.id} wall radius varies ${narrowest.toFixed(1)}..${widest.toFixed(1)} m`,
      ).toBe(true)
    }
  })

  test('landmarks stand on dry land and both jetties reach out to sea', () => {
    const spec = createScenarioSpec('open-sea')
    const kinds = new Map<string, LandmarkSpec>()
    for (const landmark of spec.landmarks) {
      kinds.set(landmark.kind, landmark)
      if (landmark.kind === 'jetty') continue
      let onLand = false
      for (const island of spec.islands) {
        const n = normalizedDistance(island, landmark.pos.x, landmark.pos.z)
        if (n <= island.radius * ISLAND_ROCK_RATIO) onLand = true
      }
      expect(onLand, `${landmark.id} stands on dry land`).toBe(true)
    }
    for (const kind of ['lighthouse', 'fort', 'jetty', 'wreck-beached']) {
      expect(kinds.has(kind), `the map dresses a ${kind}`).toBe(true)
    }
    const jetties = spec.landmarks.filter((l) => l.kind === 'jetty')
    expect(jetties).toHaveLength(2)
    for (const jetty of jetties) {
      expect(jetty.solid, 'the jetty is solid').toBe(true)
      const axis = rotateVec3ByQuat(
        vec3(0, 0, jetty.size.z * 0.5),
        quatFromAxisAngle(vec3(0, 1, 0), jetty.yaw),
      )
      const rootEnd = vec3(jetty.pos.x - axis.x, jetty.pos.y - axis.y, jetty.pos.z - axis.z)
      const seaEnd = vec3(jetty.pos.x + axis.x, jetty.pos.y + axis.y, jetty.pos.z + axis.z)
      expect(
        depthAt(rootEnd.x, rootEnd.z, spec) < 0.5,
        "the jetty's landward end meets the shore",
      ).toBe(true)
      expect(depthAt(seaEnd.x, seaEnd.z, spec) > 1, "the jetty's seaward end stands in water").toBe(
        true,
      )
    }
  })

  test('the archipelago reaches past 600 m but stays inside the arena', () => {
    const spec = createScenarioSpec('open-sea')
    let far = 0
    for (const island of spec.islands) {
      const distance = Math.sqrt(island.pos.x ** 2 + island.pos.z ** 2)
      far = Math.max(far, distance)
      expect(
        distance + island.radius <= spec.arenaRadius,
        `${island.id} sits inside the arena`,
      ).toBe(true)
    }
    expect(far > 600, `the archipelago reaches past 600 m (${far.toFixed(0)})`).toBe(true)
  })
})
