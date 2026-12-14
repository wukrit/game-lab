import { PIER_OVERHANG } from './harbor.ts'
import { assignShape, factor, maxFactor } from './island-shape.ts'
import { degToRad, vec3 } from './math.ts'
import type { Color, ScenarioId, TargetKind, Vec3 } from './types.ts'
import {
  BuoySpec,
  color,
  HulkSpec,
  IslandSpec,
  LandmarkSpec,
  ScenarioSpec,
  ShoalSpec,
} from './types.ts'
import { surveyPassage } from './voyage.ts'

/**
 * Pure proving-ground definitions: the ~1.5 km archipelago (sea stacks, crags, green isles and
 * sandy cays with bent coastlines), speed gates, slalom channel, target hulk, set dressing,
 * the five QA spawn/wind/sea presets, and the sandbar run's shoals and tidal current.
 */

export const SCENARIO_IDS: readonly ScenarioId[] = [
  'open-sea',
  'upwind-tack',
  'squall-waves',
  'cove-lee',
  'sandbar',
]
export const ARENA_RADIUS = 800
/** Every spawn keeps at least this much water to the nearest hard-rock coastline... */
export const MIN_SPAWN_CLEARANCE = 100
/** ...and much more inside the downwind fan, where a drifting or wrong-footed ship is pushed. */
export const MIN_DOWNWIND_CLEARANCE = 180
export const DOWNWIND_FAN_DEG = 35
export const KIND_ROCK_COLORS: Record<string, Color> = {
  stack: color(0.33, 0.32, 0.31, 1),
  crag: color(0.29, 0.27, 0.25, 1),
  isle: color(0.4, 0.36, 0.31, 1),
  cay: color(0.52, 0.47, 0.38, 1),
}

export function createScenarioSpec(scenarioId: string): ScenarioSpec {
  const spec = new ScenarioSpec()
  spec.arenaRadius = ARENA_RADIUS
  populateLandmarks(spec)
  if (scenarioId === 'upwind-tack') {
    configureUpwindTack(spec)
  } else if (scenarioId === 'squall-waves') {
    configureSquallWaves(spec)
  } else if (scenarioId === 'cove-lee') {
    configureCoveLee(spec)
  } else if (scenarioId === 'sandbar') {
    configureSandbar(spec)
  } else {
    configureOpenSea(spec)
  }
  return spec
}

function configureOpenSea(spec: ScenarioSpec): void {
  spec.id = 'open-sea'
  spec.spawnPos = vec3(0, 0, 40)
  spec.spawnYaw = 0
  spec.initialSpeedMs = 0
  spec.initialHoist = 0
  spec.windToDeg = 105
  spec.windSpeedMs = 7.8
  spec.seaState = 1
}

function configureUpwindTack(spec: ScenarioSpec): void {
  spec.id = 'upwind-tack'
  spec.spawnPos = vec3(0, 0, 20)
  spec.spawnYaw = -0.785
  spec.initialSpeedMs = 3.8
  spec.initialHoist = 0.85
  spec.windToDeg = 180
  spec.windSpeedMs = 11
  spec.seaState = 1
}

function configureSquallWaves(spec: ScenarioSpec): void {
  spec.id = 'squall-waves'
  spec.spawnPos = vec3(0, 0, 10)
  spec.spawnYaw = 0
  spec.initialSpeedMs = 4.5
  spec.initialHoist = 0.8
  spec.windToDeg = 115
  spec.windSpeedMs = 14.5
  spec.seaState = 2
}

function configureCoveLee(spec: ScenarioSpec): void {
  spec.id = 'cove-lee'
  // 140 m south of Twin Stack and 37 m east of its centre: the northbound run crosses the
  // stack's lee while the easterly wind pushes the ship away from the rock, never onto it.
  spec.spawnPos = vec3(212, 0, 60)
  spec.spawnYaw = 0
  spec.initialSpeedMs = 4
  spec.initialHoist = 0.8
  spec.windToDeg = 90
  spec.windSpeedMs = 11
  spec.seaState = 0.85
}

/**
 * Calm shoal water with an easterly tidal drift: the sloop spawns furled 36 m short of a soft
 * sandbar, so a slow approach clears the 1.28 m crest with a sliver of under-keel clearance and
 * a fast one squats onto it.
 */
function configureSandbar(spec: ScenarioSpec): void {
  spec.id = 'sandbar'
  spec.spawnPos = vec3(0, 0, 36)
  spec.spawnYaw = 0
  spec.initialSpeedMs = 0
  spec.initialHoist = 0
  spec.windToDeg = 95
  spec.windSpeedMs = 10
  spec.seaState = 0
  spec.currentToDeg = 90
  spec.currentSpeedMs = 0.65
  addShoal(spec, 'east-bar', vec3(0, 0, 0), 18, 34, 1.28, false)
}

function populateLandmarks(spec: ScenarioSpec): void {
  // Home waters (inside ~250 m of the origin) stay open: the spawn, the speed gates, the slalom
  // channel and the target hulk. Two stacks frame them, then an archipelago rings out to ~700 m.
  addIsland(spec, 'twin-stack', 'stack', vec3(175, 0, -80), 14, 30, 16, 1)
  addIsland(spec, 'reef-pillar', 'stack', vec3(-150, 0, -140), 11, 24, 16, 2)
  addIsland(spec, 'outer-crag', 'crag', vec3(120, 0, -330), 24, 30, 20, 3)
  addIsland(spec, 'palm-cay', 'cay', vec3(-270, 0, -320), 26, 3.2, 46, 4)
  addIsland(spec, 'turtle-isle', 'isle', vec3(-430, 0, 110), 62, 26, 30, 5)
  addIsland(spec, 'smugglers-key', 'isle', vec3(420, 0, 260), 42, 18, 28, 6)
  addIsland(spec, 'fort-rock', 'crag', vec3(330, 0, -500), 30, 22, 22, 7)
  addIsland(spec, 'sentinel', 'stack', vec3(-40, 0, -560), 10, 26, 14, 8)
  addIsland(spec, 'gull-cay', 'cay', vec3(580, 0, -170), 20, 2.6, 40, 9)
  addIsland(spec, 'black-crag', 'crag', vec3(-610, 0, -430), 36, 40, 22, 10)
  addIsland(spec, 'kestrel-isle', 'isle', vec3(-170, 0, 560), 50, 22, 28, 11)
  addIsland(spec, 'hook-rock', 'stack', vec3(240, 0, 450), 12, 20, 16, 12)

  const hulk = new HulkSpec()
  hulk.id = 'target-hulk'
  hulk.pos = vec3(52, 0, -82)
  hulk.yaw = 0.45
  hulk.length = 15
  hulk.beam = 4.6
  spec.hulk = hulk

  addBuoy(spec, 'gate-near-west', vec3(-12, 0, -35), 'gate')
  addBuoy(spec, 'gate-near-east', vec3(12, 0, -35), 'gate')
  addBuoy(spec, 'gate-far-west', vec3(-12, 0, -75), 'gate')
  addBuoy(spec, 'gate-far-east', vec3(12, 0, -75), 'gate')

  for (let i = 0; i < 6; i++) {
    const x = i % 2 === 0 ? 8 : -8
    const z = -95 - i * 18
    addBuoy(spec, `slalom-${String(i + 1).padStart(2, '0')}`, vec3(x, 0, z), 'slalom')
  }

  addSetDressing(spec)
  addTargets(spec)
}

/**
 * Seven thematic island targets around the archipelago: two floating practice hulls, a derelict
 * hulk, a powder-keg cluster, a watch nest, a fort battery and a salvage cache. `spec.hulk` is
 * left untouched so the charted derelict keeps its authored mark.
 */
function addTargets(spec: ScenarioSpec): void {
  addTarget(spec, 'practice-barge', 'Practice Barge', 'barge', -38, -6, 0, 0.35, 3.4, 3.2, 2, true)
  addTarget(spec, 'target-hulk', 'Derelict Hulk', 'hulk', 52, -82, 0, 0.45, 5.5, 4, 4, false)
  addTarget(spec, 'keg-cluster', 'Powder Kegs', 'kegs', -72, -128, 0, 0.1, 2.8, 2.4, 1, true)
  addTarget(
    spec,
    'twin-stack-nest',
    'Twin Stack Watch',
    'watch-nest',
    190,
    -80,
    0.6,
    1.57,
    3.4,
    4.5,
    2,
    false,
  )
  addTarget(
    spec,
    'fort-battery',
    'Fort Rock Battery',
    'fort-battery',
    356,
    -500,
    0.35,
    1.57,
    4,
    3.8,
    3,
    false,
  )
  addTarget(
    spec,
    'smugglers-cache',
    "Smugglers' Cache",
    'barge',
    385,
    218,
    0,
    -0.6,
    3.2,
    3,
    2,
    true,
  )
  addTarget(
    spec,
    'gull-wreck-cache',
    'Gull Cay Salvage',
    'kegs',
    604,
    -182,
    0.2,
    1.2,
    3.2,
    2.8,
    2,
    false,
  )
}

function addTarget(
  spec: ScenarioSpec,
  id: string,
  label: string,
  kind: TargetKind,
  x: number,
  z: number,
  baseY: number,
  yaw: number,
  radius: number,
  height: number,
  maxHp: number,
  floating: boolean,
): void {
  spec.targets.push({
    id,
    label,
    kind,
    pos: vec3(x, 0, z),
    baseY,
    yaw,
    radius,
    height,
    maxHp,
    floating,
  })
}

/** Lighthouse, fort, harbour jetty with its channel markers, and a beached wreck. */
function addSetDressing(spec: ScenarioSpec): void {
  // Lighthouse on Smugglers' Key's western bluff, with its door toward the pier.
  const key = islandById(spec, 'smugglers-key')
  addLandmarkOn(spec, key, 'key-light', 'lighthouse', degToRad(166), 0.72, Math.PI / 2)
  // Ruined fort crowning Fort Rock.
  const fort = islandById(spec, 'fort-rock')
  addLandmarkOn(spec, fort, 'rock-fort', 'fort', degToRad(150), 0.18, 0.35)
  // Beached wreck on Gull Cay's sand, facing the open sea.
  const gull = islandById(spec, 'gull-cay')
  addLandmarkOn(spec, gull, 'gull-wreck', 'wreck-beached', degToRad(-30), 0.66, 1.2)

  // Harbour jetty off Turtle Isle's east shore (towards the home waters), with a red/green
  // channel-marker pair leading in. The jetty is solid: a hull that hits it stops.
  const turtle = islandById(spec, 'turtle-isle')
  const east = 0
  const shore = turtle.radius * factor(turtle, east)
  const mouthX = turtle.pos.x + shore * 0.82 + 64
  addBuoy(spec, 'harbour-red', vec3(mouthX, 0, turtle.pos.z - 16), 'channel-red')
  addBuoy(spec, 'harbour-green', vec3(mouthX, 0, turtle.pos.z + 16), 'channel-green')
  // Each berth lies alongside its pier, clear of the piles even on the largest hull.
  for (const port of surveyPassage(spec).ports) {
    const sign = port.heading === 90 ? 1 : -1
    const island = islandById(spec, port.id)
    const baseX =
      island.pos.x + sign * island.radius * factor(island, sign === 1 ? 0 : Math.PI) * 0.8
    const endX = port.x + sign * PIER_OVERHANG
    const jetty = new LandmarkSpec()
    jetty.id = sign === 1 ? 'turtle-jetty' : 'key-jetty'
    jetty.kind = 'jetty'
    jetty.pos = vec3((baseX + endX) / 2, 0, port.z - sign * 8)
    jetty.yaw = (sign * Math.PI) / 2
    jetty.size = vec3(4.2, 3.2, Math.abs(endX - baseX))
    jetty.solid = true
    spec.landmarks.push(jetty)
  }
}

function addLandmarkOn(
  spec: ScenarioSpec,
  island: IslandSpec,
  landmarkId: string,
  kind: string,
  angle: number,
  ratio: number,
  yaw: number,
): void {
  const r = island.radius * ratio * factor(island, angle)
  const landmark = new LandmarkSpec()
  landmark.id = landmarkId
  landmark.kind = kind
  landmark.pos = vec3(island.pos.x + Math.cos(angle) * r, 0, island.pos.z + Math.sin(angle) * r)
  landmark.yaw = yaw
  landmark.solid = false
  spec.landmarks.push(landmark)
}

function islandById(spec: ScenarioSpec, islandId: string): IslandSpec {
  for (const island of spec.islands) {
    if (island.id === islandId) return island
  }
  const first = spec.islands[0]
  if (!first) throw new Error(`scenario ${spec.id} has no islands`)
  return first
}

/** Clear water between the spawn and the nearest hard-rock coastline (`1.05 * radius`, bent). */
export function spawnShoreClearance(spec: ScenarioSpec): number {
  let best = Infinity
  for (const island of spec.islands) {
    best = Math.min(best, shoreGap(island, spec.spawnPos))
  }
  return best
}

/** Clear water to the nearest coastline inside the downwind fan (`windTo` +/- half angle). */
export function spawnDownwindClearance(spec: ScenarioSpec, halfAngleDeg: number): number {
  let best = Infinity
  const windRad = degToRad(spec.windToDeg)
  const windDir = vec3(Math.sin(windRad), 0, -Math.cos(windRad))
  const cosLimit = Math.cos(degToRad(halfAngleDeg))
  for (const island of spec.islands) {
    const toIsland = vec3(island.pos.x - spec.spawnPos.x, 0, island.pos.z - spec.spawnPos.z)
    const dist = Math.sqrt(toIsland.x * toIsland.x + toIsland.z * toIsland.z)
    if (dist < 0.001) return 0
    // Count the island when any part of its coastline disc falls inside the fan.
    const halfWidth = Math.asin(Math.min(1, (island.radius * maxFactor(island)) / dist))
    const offAxis = Math.acos(
      clampValue((toIsland.x * windDir.x + toIsland.z * windDir.z) / dist, -1, 1),
    )
    if (offAxis - halfWidth > Math.acos(cosLimit)) continue
    best = Math.min(best, shoreGap(island, spec.spawnPos))
  }
  return best
}

function clampValue(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function shoreGap(island: IslandSpec, pos: Vec3): number {
  const dx = pos.x - island.pos.x
  const dz = pos.z - island.pos.z
  const dist = Math.sqrt(dx * dx + dz * dz)
  const shore = island.radius * 1.05 * factor(island, Math.atan2(dz, dx))
  return dist - shore
}

function addIsland(
  spec: ScenarioSpec,
  islandId: string,
  kind: string,
  pos: Vec3,
  radius: number,
  height: number,
  shoalMargin: number,
  shapeSeed: number,
): void {
  const island = new IslandSpec()
  island.id = islandId
  island.kind = kind
  island.pos = pos
  island.radius = radius
  island.height = height
  island.shoalMargin = shoalMargin
  island.shapeSeed = shapeSeed
  island.color = KIND_ROCK_COLORS[kind] ?? color(0.34, 0.36, 0.38, 1)
  assignShape(island)
  spec.islands.push(island)
}

function addShoal(
  spec: ScenarioSpec,
  shoalId: string,
  pos: Vec3,
  radius: number,
  outerRadius: number,
  crestDepth: number,
  isReef: boolean,
): void {
  const shoal = new ShoalSpec()
  shoal.id = shoalId
  shoal.pos = pos
  shoal.radius = radius
  shoal.outerRadius = outerRadius
  shoal.crestDepth = crestDepth
  shoal.isReef = isReef
  spec.shoals.push(shoal)
}

function addBuoy(spec: ScenarioSpec, buoyId: string, pos: Vec3, kind: string): void {
  const buoy = new BuoySpec()
  buoy.id = buoyId
  buoy.pos = pos
  buoy.kind = kind
  if (kind === 'gate') {
    buoy.color = color(0.92, 0.24, 0.22, 1)
  } else if (kind === 'channel-red') {
    buoy.color = color(0.82, 0.12, 0.14, 1)
  } else if (kind === 'channel-green') {
    buoy.color = color(0.1, 0.62, 0.3, 1)
  } else {
    buoy.color = color(0.95, 0.42, 0.12, 1)
  }
  spec.buoys.push(buoy)
}
