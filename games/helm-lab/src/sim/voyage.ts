import { factor } from './island-shape.ts'
import { fposmod, radToDeg } from './math.ts'
import { depthAt } from './seabed.ts'
import { type HullState, type IslandSpec, MS_TO_KNOTS, type ScenarioSpec } from './types.ts'

export interface Point {
  x: number
  z: number
}

export interface Mark extends Point {
  id: string
  name: string
}

export interface Harbor extends Mark {
  heading: number
}

export const DOCK_RADIUS = 32
export const DOCK_KNOTS = 5
export const SEARCH_RADIUS = 26
export const BOTTLE: Mark = { id: 'bottle', name: 'Sealed bottle', x: 4, z: -14 }
export const LANDMARKS = ['palm-cay', 'reef-pillar', 'fort-rock', 'twin-stack'] as const

export function islandName(id: string): string {
  if (id === 'smugglers-key') return 'Smugglers’ Key'
  return id.replaceAll('-', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

export function bearing(a: Point, b: Point) {
  return fposmod(radToDeg(Math.atan2(b.x - a.x, a.z - b.z)), 360)
}

export function surfaceKnots(hull: HullState) {
  // Heave in a swell must never prevent a stationary ship from docking.
  return Math.hypot(hull.vel.x, hull.vel.z) * MS_TO_KNOTS
}

function crossing(a: Point, b: Point, c: Point, d: Point): Point {
  const dx = b.x - a.x,
    dz = b.z - a.z
  const ex = d.x - c.x,
    ez = d.z - c.z
  const det = dx * ez - dz * ex
  if (Math.abs(det) < 0.001) throw new Error('Treasure sight lines are parallel')
  const t = ((c.x - a.x) * ez - (c.z - a.z) * ex) / det
  return { x: a.x + dx * t, z: a.z + dz * t }
}

type Hunt = 'bottle' | 'letter' | 'charted' | 'aboard' | 'restored'
type Discovery = 'letter' | 'float' | 'arrival' | 'island'

/** One session's discoveries. All locations are XZ metres, including marks from the chart. */
export class Voyage {
  readonly scenario: ScenarioSpec
  readonly ports: readonly [Harbor, Harbor]
  readonly sights: readonly [Point, Point, Point, Point]
  readonly chest: Mark
  readonly visited = new Set<string>()
  readonly traced = new Set<string>()
  hunt: Hunt = 'bottle'
  restoredAt: Harbor | null = null
  course: Mark | null = null
  docked: Harbor | null = null
  // Time on the ferry route only advances while the captain is at sea.
  private ferryTicks = 0
  readonly ferry = { x: 0, z: 0, yaw: 0 }
  private sailFerry() {
    if (!this.restoredAt) return
    const [west, east] = this.ports
    const seconds = this.ferryTicks / 60 + (this.restoredAt === east ? 150 : 0)
    const outbound = seconds % 300 < 150
    const t = Math.min(1, Math.max(0, ((seconds % 150) - 7) / 136))
    const u = outbound ? t : 1 - t
    // The passenger landing is on the far side of each pier.
    // Ease into the crossing parallel to the piers and clear of the channel markers.
    const dx = east.x - west.x + 18,
      dz = east.z - west.z + 35
    this.ferry.x = west.x - 9 + dx * u
    this.ferry.z = west.z - 20 + dz * u * u * (3 - 2 * u)
    this.ferry.yaw = Math.atan2(-dx, -dz * 6 * u * (1 - u)) + (outbound ? 0 : Math.PI)
  }
  lastDiscovery = ''
  private floatSpotted = false
  private departing: Harbor | null = null

  constructor(scenario: ScenarioSpec) {
    this.scenario = scenario
    const chart = surveyPassage(scenario)
    this.sights = chart.sights
    this.chest = chart.chest
    this.ports = chart.ports
  }

  /** Target navigable water on the near side of the coast, never the island centre. */
  approach(island: IslandSpec, from: Point): Mark {
    const port = this.ports.find((p) => p.id === island.id)
    if (port) return port
    const approach = (angle: number) => {
      const r = (island.radius + island.shoalMargin) * factor(island, angle) + 12
      return {
        id: island.id,
        name: islandName(island.id),
        x: island.pos.x + r * Math.cos(angle),
        z: island.pos.z + r * Math.sin(angle),
      }
    }
    const near = approach(Math.atan2(from.z - island.pos.z, from.x - island.pos.x))
    // Black Crag's seaward shoals extend beyond the arena.
    return Math.hypot(near.x, near.z) <= this.scenario.arenaRadius
      ? near
      : approach(Math.atan2(-island.pos.z, -island.pos.x))
  }

  waterMark(p: Point): Mark | null {
    if (Math.hypot(p.x, p.z) > this.scenario.arenaRadius || depthAt(p.x, p.z, this.scenario) < 5)
      return null
    return { id: 'pin', name: 'Sea mark', x: p.x, z: p.z }
  }

  /** Clue pairs can be read in either order. Mistakes keep all previous ink. */
  trace(id: string): boolean {
    if (this.hunt !== 'letter' || !LANDMARKS.some((key) => key === id)) return false
    this.traced.add(id)
    if (this.traced.size === LANDMARKS.length) this.hunt = 'charted'
    return true
  }

  nearbyPort(pos: Point) {
    return this.ports.find(
      (port) =>
        (port !== this.departing || this.course?.id === port.id) &&
        distance(pos, port) <= DOCK_RADIUS,
    )
  }

  castOff() {
    this.departing = this.docked
    this.docked = null
  }

  dock(hull: HullState): Harbor | null {
    const port = this.nearbyPort(hull.pos)
    if (this.docked || !port || surfaceKnots(hull) > DOCK_KNOTS) return null
    this.docked = port
    this.visited.add(port.id)
    if (this.course?.id === port.id) this.course = null
    if (this.hunt === 'aboard') {
      this.hunt = 'restored'
      this.restoredAt = port
      this.sailFerry()
    }
    if (this.hunt === 'bottle') this.readLetter()
    return port
  }

  private readLetter() {
    this.hunt = 'letter'
    if (this.course?.id === BOTTLE.id) this.course = null
  }

  canRaise(hull: HullState, anchorDown: boolean) {
    return (
      this.hunt === 'charted' &&
      distance(hull.pos, this.chest) <= SEARCH_RADIUS &&
      anchorDown &&
      surfaceKnots(hull) <= DOCK_KNOTS
    )
  }

  raise(hull: HullState, anchorDown: boolean) {
    if (!this.canRaise(hull, anchorDown)) return false
    this.hunt = 'aboard'
    this.course = null
    return true
  }

  step(pos: Point): Discovery | null {
    if (this.docked) return null
    if (this.restoredAt) {
      this.ferryTicks++
      this.sailFerry()
    }
    if (this.departing && distance(pos, this.departing) > DOCK_RADIUS + 5) this.departing = null
    if (this.hunt === 'bottle' && distance(pos, BOTTLE) <= 18) {
      this.readLetter()
      return 'letter'
    }
    const range = distance(pos, this.chest)
    if (range > 62) this.floatSpotted = false
    if (!this.floatSpotted && range <= 40 && this.hunt === 'charted') {
      this.floatSpotted = true
      return 'float'
    }
    if (
      this.course &&
      distance(pos, this.course) <= 18 &&
      (this.course.id === 'pin' ||
        (this.visited.has(this.course.id) && !this.ports.some((p) => p.id === this.course?.id)))
    ) {
      this.course = null
      return 'arrival'
    }
    for (const island of this.scenario.islands) {
      if (this.visited.has(island.id)) continue
      if (distance(pos, island.pos) > island.radius + island.shoalMargin + 55) continue
      this.visited.add(island.id)
      this.lastDiscovery = islandName(island.id)
      if (this.course?.id === island.id && !this.ports.some((p) => p.id === island.id))
        this.course = null
      return 'island'
    }
    return null
  }

  snapshot() {
    return {
      hunt: this.hunt,
      traced: [...this.traced],
      visited: [...this.visited],
      docked: this.docked?.id ?? null,
      course: this.course && { ...this.course },
    }
  }
}

// The ferry piers, sailing directions and treasure sight lines share one survey.
export function surveyPassage(scenario: ScenarioSpec) {
  const lookup = (id: string) => {
    const entry = [...scenario.islands, ...scenario.landmarks, ...scenario.buoys].find(
      (item) => item.id === id,
    )
    if (!entry) throw new Error(`Missing chart landmark ${id}`)
    return entry.pos
  }
  // The fort is slightly off the island's centre. Use the actual building.
  const sights: Voyage['sights'] = [
    lookup('palm-cay'),
    lookup('reef-pillar'),
    lookup('rock-fort'),
    lookup('twin-stack'),
  ]
  const chest = { id: 'chest', name: 'Sunken chest', ...crossing(...sights) }
  const red = lookup('harbour-red'),
    green = lookup('harbour-green')
  const turtle = {
    id: 'turtle-isle',
    name: islandName('turtle-isle'),
    heading: 90,
    x: (red.x + green.x) / 2,
    z: (red.z + green.z) / 2,
  }
  // The skiff capsized on the direct crossing between the two piers.
  const x = lookup('smugglers-key').x - 70
  const z = turtle.z + ((x - turtle.x) * (chest.z - turtle.z)) / (chest.x - turtle.x)
  const ports: Voyage['ports'] = [
    turtle,
    { id: 'smugglers-key', name: islandName('smugglers-key'), heading: 270, x, z },
  ]
  return { sights, chest, ports }
}
