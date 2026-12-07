import { describe, expect, test } from 'bun:test'
import { CLAMP_RATIO, currentToDir, ISLAND_BLOCK_RATIO, velocityAt } from '../src/sim/currents.ts'
import { factor, reachRadius } from '../src/sim/island-shape.ts'
import { lengthVec3, TAU, vec3 } from '../src/sim/math.ts'
import { createScenarioSpec } from '../src/sim/scenarios.ts'
import {
  DEEP_DEPTH,
  depthAt,
  ISLAND_ROCK_RATIO,
  ISLAND_SHOAL_MARGIN,
  isReefAt,
  waveShelterAt,
} from '../src/sim/seabed.ts'
import type { ScenarioSpec, ShoalSpec } from '../src/sim/types.ts'

/**
 * Port of `games/helm-lab/tests/pure/test_seabed_currents.gd`: `depthAt` non-negative everywhere,
 * dry rock inside every island shore, exactly the open-ocean depth offshore, the sandbar crest,
 * a bounded depth gradient, the reef mask and swell shelter, slack water on the calm scenarios,
 * the live East drift on the sandbar and a numerically divergence-free potential-flow doublet.
 */

const GRID_EXTENT = 240
const GRID_STEP = 10
const GRADIENT_STEP = 0.01
const MAX_DEPTH_GRADIENT = 3
const DIVERGENCE_STEP = 0.05
const DIVERGENCE_TOL = 0.0001
const SANDBAR_CREST_DEPTH = 1.28
const SANDBAR_CURRENT_MS = 0.65
const CALM_SCENARIOS = ['open-sea', 'upwind-tack', 'squall-waves', 'cove-lee']
const GRID_SCENARIOS = ['open-sea', 'sandbar']

function near(actual: number, expected: number, eps: number, label: string): void {
  expect(
    Math.abs(actual - expected),
    `${label} (got ${actual} expected ${expected})`,
  ).toBeLessThanOrEqual(eps)
}

function divergence(x: number, z: number, spec: ScenarioSpec): number {
  const east = velocityAt(x + DIVERGENCE_STEP, z, spec)
  const west = velocityAt(x - DIVERGENCE_STEP, z, spec)
  const south = velocityAt(x, z + DIVERGENCE_STEP, spec)
  const north = velocityAt(x, z - DIVERGENCE_STEP, spec)
  const duDx = (east.x - west.x) / (2 * DIVERGENCE_STEP)
  const dwDz = (south.z - north.z) / (2 * DIVERGENCE_STEP)
  return duDx + dwDz
}

describe('helm-lab seabed and currents', () => {
  test('charted seabed and tide constants are pinned', () => {
    near(DEEP_DEPTH, 24, 0, 'open-ocean depth is 24 m')
    near(ISLAND_SHOAL_MARGIN, 22, 0, 'the beach apron reaches 22 m past an island')
    near(ISLAND_ROCK_RATIO, 0.8, 0, 'the rock shore sits at 0.80 x island radius')
    near(ISLAND_BLOCK_RATIO, 0.85, 0, 'islands block the current at 0.85 x radius')
    near(CLAMP_RATIO, 2, 0, 'current speeds clamp at twice the background drift')
  })

  test('the sandbar scenario charts one soft east bar and a flood tide', () => {
    const spec = createScenarioSpec('sandbar')
    expect(spec.id, 'sandbar scenario id').toBe('sandbar')
    expect(
      spec.spawnPos.x === 0 && spec.spawnPos.y === 0 && spec.spawnPos.z === 36,
      'sandbar spawn sits 36 m short of the bar',
    ).toBe(true)
    near(spec.spawnYaw, 0, 0, 'sandbar spawns facing North')
    near(spec.initialSpeedMs, 0, 0, 'sandbar starts at rest')
    near(spec.initialHoist, 0, 0, 'sandbar starts furled')
    near(spec.windToDeg, 95, 0, 'sandbar wind blows just south of East')
    near(spec.windSpeedMs, 10, 0, 'sandbar wind speed')
    near(spec.seaState, 0, 0, 'sandbar water is calm')
    near(spec.currentToDeg, 90, 0, 'sandbar tide runs East')
    near(spec.currentSpeedMs, SANDBAR_CURRENT_MS, 0, 'sandbar tide runs at 0.65 m/s')
    expect(spec.shoals.length, 'sandbar declares exactly one shoal').toBe(1)
    const bar = spec.shoals[0]
    if (!bar) throw new Error('missing east bar')
    expect(bar.id, 'the sandbar shoal is the east bar').toBe('east-bar')
    expect(
      bar.pos.x === 0 && bar.pos.y === 0 && bar.pos.z === 0,
      'the east bar sits on the arena origin',
    ).toBe(true)
    near(bar.radius, 18, 0, 'east bar crest radius')
    near(bar.outerRadius, 34, 0, 'east bar outer radius')
    near(bar.crestDepth, SANDBAR_CREST_DEPTH, 0, 'east bar crest depth')
    expect(bar.isReef, 'the east bar is soft sand, not rock').toBe(false)
  })

  test('calm scenarios keep slack water and the full archipelago', () => {
    for (const scenarioId of CALM_SCENARIOS) {
      const spec: ScenarioSpec = createScenarioSpec(scenarioId)
      expect(spec.shoals.length, `${scenarioId} declares no shoals`).toBe(0)
      near(spec.currentSpeedMs, 0, 0, `${scenarioId} keeps slack water`)
      near(spec.currentToDeg, 90, 0, `${scenarioId} keeps the default current bearing`)
      expect(spec.islands.length, `${scenarioId} keeps all twelve islands`).toBe(12)
      expect(spec.buoys.length, `${scenarioId} keeps all twelve buoys`).toBe(12)
    }
  })

  test('open water is exactly the 24 m chart datum', () => {
    const spec = createScenarioSpec('open-sea')
    near(depthAt(0, 0, spec), DEEP_DEPTH, 0.000001, 'origin is open water')
    near(depthAt(200, 120, spec), DEEP_DEPTH, 0.000001, 'far offshore is deep')
    near(depthAt(-210, 205, spec), DEEP_DEPTH, 0.000001, 'the SW corner is deep')
    const sandbar = createScenarioSpec('sandbar')
    near(
      depthAt(180, 180, sandbar),
      DEEP_DEPTH,
      0.000001,
      'water off the sandbar arena edge is deep',
    )
  })

  test('every island has dry rock, a zero-depth shore and open water past the apron', () => {
    for (const scenarioId of CALM_SCENARIOS) {
      const spec = createScenarioSpec(scenarioId)
      for (const island of spec.islands) {
        const shoreR = island.radius * ISLAND_ROCK_RATIO * factor(island, 0)
        near(
          depthAt(island.pos.x, island.pos.z, spec),
          0,
          0.000001,
          `${scenarioId} ${island.id} is dry rock at its centre`,
        )
        near(
          depthAt(island.pos.x + shoreR, island.pos.z, spec),
          0,
          0.000001,
          `${scenarioId} ${island.id} has zero depth on the shore`,
        )
        const offshore = depthAt(island.pos.x + reachRadius(island) + 2, island.pos.z, spec)
        near(offshore, DEEP_DEPTH, 0.000001, `${scenarioId} ${island.id} reaches open water`)
      }
    }
  })

  test('the sandbar crest holds 1.28 m then slopes monotonically deeper', () => {
    const spec = createScenarioSpec('sandbar')
    near(depthAt(0, 0, spec), SANDBAR_CREST_DEPTH, 0.000001, 'the bar crest sits at 1.28 m')
    near(depthAt(0, 18, spec), SANDBAR_CREST_DEPTH, 0.000001, 'the crest holds out to its radius')
    near(depthAt(0, 34, spec), DEEP_DEPTH, 0.000001, 'the bar is open depth at its outer radius')
    let previous = depthAt(0, 0, spec)
    for (let step = 1; step < 19; step++) {
      const z = step * 2
      const current = depthAt(0, z, spec)
      expect(
        current >= previous - 0.000001,
        `the bar slopes monotonically deeper at z = ${z.toFixed(1)}`,
      ).toBe(true)
      previous = current
    }
  })

  test('the 49x49 depth grid stays finite and inside the chart datum', () => {
    for (const scenarioId of GRID_SCENARIOS) {
      const spec = createScenarioSpec(scenarioId)
      let shallowest = DEEP_DEPTH
      let deepest = 0
      let nonFinite = 0
      const steps = Math.round((GRID_EXTENT * 2) / GRID_STEP)
      for (let ix = 0; ix <= steps; ix++) {
        for (let iz = 0; iz <= steps; iz++) {
          const x = -GRID_EXTENT + ix * GRID_STEP
          const z = -GRID_EXTENT + iz * GRID_STEP
          const depth = depthAt(x, z, spec)
          if (!Number.isFinite(depth)) {
            nonFinite += 1
            continue
          }
          shallowest = Math.min(shallowest, depth)
          deepest = Math.max(deepest, depth)
        }
      }
      expect(nonFinite, `${scenarioId} depth is finite over the whole grid`).toBe(0)
      expect(shallowest >= 0, `${scenarioId} depth never goes below the chart datum`).toBe(true)
      expect(
        deepest <= DEEP_DEPTH + 0.000001,
        `${scenarioId} depth never exceeds open water (max ${deepest.toFixed(6)})`,
      ).toBe(true)
    }
  })

  test('the seabed gradient stays under 3 m/m across the grid', () => {
    for (const scenarioId of GRID_SCENARIOS) {
      const spec = createScenarioSpec(scenarioId)
      let steepest = 0
      const steps = Math.round((GRID_EXTENT * 2) / GRID_STEP)
      for (let ix = 0; ix <= steps; ix++) {
        for (let iz = 0; iz <= steps; iz++) {
          const x = -GRID_EXTENT + ix * GRID_STEP
          const z = -GRID_EXTENT + iz * GRID_STEP
          const east = depthAt(x + GRADIENT_STEP, z, spec)
          const west = depthAt(x - GRADIENT_STEP, z, spec)
          const south = depthAt(x, z + GRADIENT_STEP, spec)
          const north = depthAt(x, z - GRADIENT_STEP, spec)
          steepest = Math.max(steepest, Math.abs((east - west) / (2 * GRADIENT_STEP)))
          steepest = Math.max(steepest, Math.abs((south - north) / (2 * GRADIENT_STEP)))
        }
      }
      expect(
        steepest,
        `${scenarioId} seabed gradient stays under ${MAX_DEPTH_GRADIENT} m/m (got ${steepest.toFixed(3)})`,
      ).toBeLessThan(MAX_DEPTH_GRADIENT)
    }
  })

  test('the reef mask covers rock stacks but not sandbars', () => {
    const spec = createScenarioSpec('open-sea')
    expect(isReefAt(175, -80, spec), 'the Twin Stack centre is rock').toBe(true)
    expect(isReefAt(0, 0, spec), 'open water is not rock').toBe(false)
    const sandbar = createScenarioSpec('sandbar')
    expect(isReefAt(0, 0, sandbar), 'the soft bar is not a rock reef').toBe(false)
    expect(isReefAt(175, -80, sandbar), 'the Twin Stack stays rock on the bar run').toBe(true)
  })

  test('swell shelter bottoms at 0.35 over the bar and opens to 1.0 offshore', () => {
    const spec = createScenarioSpec('sandbar')
    near(waveShelterAt(0, 0, spec), 0.35, 0.000001, 'the bar crest shelters the swell')
    near(waveShelterAt(180, 180, spec), 1, 0.000001, 'open water carries the full swell')
    for (const z of [0, 20, 40, 120]) {
      const shelter = waveShelterAt(0, z, spec)
      expect(
        shelter >= 0.35 && shelter <= 1,
        `shelter stays inside 0.35..1.0 at z = ${z.toFixed(0)}`,
      ).toBe(true)
    }
  })

  test('the current bearing helper flows compass-true', () => {
    const north = currentToDir(0)
    near(north.x, 0, 0.000001, 'bearing 0 has no East component')
    near(north.z, -1, 0.000001, 'bearing 0 flows North (-Z)')
    const east = currentToDir(90)
    near(east.x, 1, 0.000001, 'bearing 90 flows East (+X)')
    near(east.z, 0, 0.000001, 'bearing 90 has no North component')
    const south = currentToDir(180)
    near(south.z, 1, 0.000001, 'bearing 180 flows South (+Z)')
    near(lengthVec3(east), 1, 0.000001, 'the bearing helper returns a unit vector')
  })

  test('calm scenarios return exact zero current everywhere', () => {
    const samples = [vec3(0, 0, 0), vec3(40, 0, -40), vec3(-60, 0, -90), vec3(140, 0, 60)]
    for (const scenarioId of CALM_SCENARIOS) {
      const spec = createScenarioSpec(scenarioId)
      for (const sample of samples) {
        const flow = velocityAt(sample.x, sample.z, spec)
        expect(
          flow.x === 0 && flow.y === 0 && flow.z === 0,
          `${scenarioId} keeps slack water at (${sample.x}, ${sample.z})`,
        ).toBe(true)
      }
    }
  })

  test('the sandbar tide runs East, clamps, and slows upstream of the stack', () => {
    const spec = createScenarioSpec('sandbar')
    const offshore = velocityAt(40, 160, spec)
    near(offshore.x, SANDBAR_CURRENT_MS, 0.02, 'the tide runs East in open water')
    near(offshore.y, 0, 0, 'the current has no vertical component')
    near(offshore.z, 0, 0.02, 'open-water tide has no North component')
    const limit = SANDBAR_CURRENT_MS * 2 + 0.0001
    for (let ix = -4; ix <= 4; ix++) {
      for (let iz = -4; iz <= 4; iz++) {
        const x = ix * 12
        const z = iz * 12
        const flow = velocityAt(x, z, spec)
        expect(flow.y === 0, `current stays horizontal at (${x}, ${z})`).toBe(true)
        expect(
          Math.sqrt(flow.x * flow.x + flow.z * flow.z) <= limit,
          `current speed clamps at 1.3 m/s at (${x}, ${z})`,
        ).toBe(true)
      }
    }
    const upstream = velocityAt(157, -80, spec)
    near(upstream.x, 0.366, 0.01, 'the doublet slows the tide upstream of the Twin Stack')
    expect(
      upstream.z > -0.01 && upstream.z < 0.01,
      'the upstream flow stays near the East axis',
    ).toBe(true)
  })

  test('the potential-flow doublet is numerically divergence-free', () => {
    const spec = createScenarioSpec('sandbar')
    const island = spec.islands[0]
    if (!island) throw new Error('missing first island')
    expect(island.id, 'divergence sampling runs around the Twin Stack').toBe('twin-stack')
    for (const radius of [16, 19, 24]) {
      for (let step = 0; step < 8; step++) {
        const angle = (TAU * step) / 8
        const x = island.pos.x + Math.cos(angle) * radius
        const z = island.pos.z + Math.sin(angle) * radius
        const flow = velocityAt(x, z, spec)
        expect(
          lengthVec3(flow) > 0.01,
          `the current still moves at r = ${radius}, step ${step}`,
        ).toBe(true)
        const div = divergence(x, z, spec)
        expect(
          Math.abs(div),
          `divergence at r ${radius} step ${step} is ${div.toFixed(9)}`,
        ).toBeLessThan(DIVERGENCE_TOL)
      }
    }
  })
})

export type { ShoalSpec }
