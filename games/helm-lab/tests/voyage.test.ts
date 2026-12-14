import { describe, expect, test } from 'bun:test'
import { arrival } from '../src/arrival.ts'
import { drawChart } from '../src/chart-art.ts'
import {
  BOTTLE,
  bearing,
  DOCK_KNOTS,
  DOCK_RADIUS,
  distance,
  LANDMARKS,
  type Point,
  SEARCH_RADIUS,
  Voyage,
} from '../src/sim/voyage.ts'
import { createHelmWorld } from '../src/sim/world.ts'
import {
  createScenarioSpec,
  depthAt,
  getPresetConfig,
  HullState,
  MS_TO_KNOTS,
  PRESET_IDS,
  SCENARIO_IDS,
  shortestHeadingErrorDeg,
  vec3,
} from '../src/sim.ts'

function shipAt(p: Point) {
  const hull = new HullState()
  hull.pos = vec3(p.x, 0, p.z)
  return hull
}

function start() {
  return new Voyage(createScenarioSpec('open-sea'))
}

describe('Sailing chart', () => {
  test('north is up and bearings turn clockwise through east', () => {
    const home = { x: 5, z: 30 }
    for (const [heading, x, z] of [
      [0, 5, 0],
      [90, 20, 30],
      [180, 5, 90],
      [270, -4, 30],
      [315, -5, 20],
    ] as const)
      expect(bearing(home, { x, z })).toBeCloseTo(heading, 8)
  })

  test('all twelve approaches stay afloat inside the sailing area, even by Black Crag', () => {
    const v = start()
    expect(v.scenario.islands).toHaveLength(12)
    for (const island of v.scenario.islands) {
      expect(v.waterMark(island.pos)).toBeNull()
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8
        const mark = v.approach(island, {
          x: island.pos.x + Math.cos(a) * 140,
          z: island.pos.z + Math.sin(a) * 140,
        })
        expect(v.waterMark(mark)).not.toBeNull()
        expect(depthAt(mark.x, mark.z, v.scenario)).toBeGreaterThan(12)
      }
    }
    expect(v.waterMark({ x: 820, z: 0 })).toBeNull()
    const sandbar = new Voyage(createScenarioSpec('sandbar'))
    expect(sandbar.waterMark({ x: 0, z: 0 })).toBeNull()
  })

  test('islands are visited once and a return course still clears on arrival', () => {
    const v = start()
    for (const island of v.scenario.islands) {
      const mark = v.approach(island, v.scenario.spawnPos)
      v.course = mark
      expect(v.step(mark)).toBe('island')
      const harbor = v.ports.some((p) => p.id === mark.id)
      if (harbor) expect(v.course).toBe(mark)
      else expect(v.course).toBeNull()
      v.course = mark
      expect(v.step(mark)).toBe(harbor ? null : 'arrival')
      expect(v.step(mark)).toBeNull()
    }
    expect(v.visited.size).toBe(12)
    v.course = v.waterMark({ x: 0, z: 50 })
    expect(v.step(v.scenario.spawnPos)).toBe('arrival')
    expect(v.course).toBeNull()
  })
})

describe('The Sailmaker’s Silver', () => {
  test('two real sight lines meet on the deep-water lantern passage in every scenario', () => {
    for (const id of SCENARIO_IDS) {
      const v = new Voyage(createScenarioSpec(id))
      const {
        chest,
        ports: [a, b],
        sights: [p, q, r, s],
      } = v
      expect(chest.x).toBeCloseTo(75.116, 3)
      expect(chest.z).toBeCloseTo(197.674, 3)
      expect(bearing(p, q)).toBeCloseTo(bearing(q, chest), 8)
      expect(bearing(r, s)).toBeCloseTo(bearing(s, chest), 8)
      expect(distance(a, chest) + distance(b, chest)).toBeCloseTo(distance(a, b), 8)
      expect(depthAt(chest.x, chest.z, v.scenario)).toBe(24)
    }
  })

  test('the letter gates the puzzle, duplicate and wrong taps cannot solve it', () => {
    const v = start()
    expect(v.trace('palm-cay')).toBe(false)
    expect(v.raise(shipAt(v.chest), true)).toBe(false)
    v.course = BOTTLE
    expect(v.step(BOTTLE)).toBe('letter')
    expect(v.course).toBeNull()
    expect(v.step(BOTTLE)).toBeNull()
    for (const id of ['palm-cay', 'twin-stack', 'palm-cay', 'sentinel', 'reef-pillar']) v.trace(id)
    expect(v.traced.size).toBe(3)
    expect(v.hunt).toBe('letter')
    expect(v.trace('fort-rock')).toBe(true)
    expect(v.hunt).toBe('charted')
    expect(v.trace('twin-stack')).toBe(false)
  })

  test('the chart reveals the cross once solved and replaces the recovered treasure with a working ferry', () => {
    const v = start()
    const chart = () => drawChart(v, v.scenario.spawnPos, 0, 0, 0, null, true)
    v.step(BOTTLE)
    expect(chart()).not.toContain('data-place="chest"')
    for (const id of LANDMARKS) v.trace(id)
    expect(chart().match(/data-place="chest"/g)).toHaveLength(1)
    expect(v.raise(shipAt(v.chest), true)).toBe(true)
    expect(chart()).not.toContain('data-place="chest"')
    expect(chart()).not.toContain('Two Shores ferry')
    v.dock(shipAt(v.ports[0]))
    expect(chart()).toContain('Two Shores ferry')
    expect(chart()).not.toContain('data-place="chest"')
  })

  test('the crew spots the float on approach only after solving the chart', () => {
    const v = start()
    expect(v.step(v.chest)).toBeNull()
    v.step(BOTTLE)
    expect(v.step(v.chest)).toBeNull()
    for (const id of LANDMARKS) v.trace(id)
    expect(v.step(v.chest)).toBe('float')
    expect(v.step({ x: v.chest.x + 44, z: v.chest.z })).toBeNull()
    expect(v.step(v.chest)).toBeNull()
    v.step(v.scenario.spawnPos)
    expect(v.step(v.chest)).toBe('float')
  })

  test('anchor, proximity and horizontal speed gate retrieval. Either port accepts the silver once', () => {
    for (const index of [0, 1] as const) {
      const v = start()
      const port = v.ports[index]
      const hull = shipAt(port)
      hull.vel.x = (DOCK_KNOTS + 0.1) / MS_TO_KNOTS
      expect(v.dock(hull)).toBeNull()
      hull.vel = vec3(0, 6, 0)
      hull.pos.x += DOCK_RADIUS + 1
      expect(v.dock(hull)).toBeNull()
      hull.pos.x = port.x
      expect(v.dock(hull)).toBe(port)
      expect(v.hunt).toBe('letter')
      expect(v.dock(hull)).toBeNull()
      v.castOff()
      expect(v.nearbyPort(hull.pos)).toBeUndefined()
      for (const key of LANDMARKS) v.trace(key)
      hull.pos = vec3(v.chest.x, 0, v.chest.z)
      v.step(hull.pos)
      expect(v.raise(hull, false)).toBe(false)
      hull.vel.x = 4
      expect(v.raise(hull, true)).toBe(false)
      hull.vel.x = 0
      hull.pos.x += SEARCH_RADIUS + 1
      expect(v.raise(hull, true)).toBe(false)
      hull.pos.x = v.chest.x
      expect(v.raise(hull, true)).toBe(true)
      expect(v.raise(hull, true)).toBe(false)
      expect(v.hunt).toBe('aboard')
      expect(v.dock(hull)).toBeNull()
      v.step(port)
      expect(v.dock(shipAt(port))).toBe(port)
      expect(v.hunt).toBe('restored')
      v.castOff()
      expect(v.step(v.chest)).toBeNull()
      expect(start().snapshot()).toEqual({
        hunt: 'bottle',
        visited: [],
        traced: [],
        course: null,
        docked: null,
      })
    }
  })

  test('the ferry leaves the delivery port, passes the salvage site and keeps its schedule across visits', () => {
    for (const portIndex of [0, 1] as const) {
      const v = start()
      const port = v.ports[portIndex]
      const other = v.ports[portIndex === 0 ? 1 : 0]
      expect(v.restoredAt).toBeNull()
      v.hunt = 'aboard'
      v.dock(shipAt(port))
      expect(v.restoredAt).toBe(port)
      expect(arrival(port, v, true, true)).toContain(`data-do="${other.id}"`)
      const startPos = { ...v.ferry }
      expect(distance(startPos, port)).toBeLessThan(24)
      for (let i = 0; i < 600; i++) v.step(port)
      expect(v.ferry).toEqual(startPos)
      v.castOff()
      let closest = Infinity
      let shallowest = Infinity
      for (let i = 0; i < 9000; i++) {
        v.step(v.chest)
        closest = Math.min(closest, distance(v.ferry, v.chest))
        if (i % 30 === 0)
          shallowest = Math.min(shallowest, depthAt(v.ferry.x, v.ferry.z, v.scenario))
      }
      expect(shallowest).toBeGreaterThan(1)
      expect(closest).toBeGreaterThan(4)
      expect(closest).toBeLessThan(18)
      expect(distance(v.ferry, other)).toBeLessThan(24)
      for (let i = 0; i < 1800; i++) v.step(v.chest)
      const underway = { ...v.ferry }
      expect(v.dock(shipAt(other))).toBe(other)
      expect(v.restoredAt).toBe(port)
      expect(arrival(port, v, true, true)).toContain(`data-do="${other.id}"`)
      expect(v.ferry).toEqual(underway)
    }
  })

  test('the home sloop can sail the complete voyage using helm, sails and anchor', async () => {
    const world = await createHelmWorld(1, 'open-sea', getPresetConfig('sloop'))
    try {
      world.sim.weather.mode = 'clear'
      const v = new Voyage(world.scenario)
      const hull = world.getHullState()
      function sail(ticks: number, helm = 0, anchor = false) {
        world.setInput(helm, anchor ? 0 : 1, anchor ? 0 : -1, 0, true, anchor)
        for (let i = 0; i < ticks; i++) {
          world.stepTick()
          v.step(hull.pos)
        }
      }
      // Correct course every 0.4 seconds with the same full left/right inputs as a keyboard.
      function reach(goal: Point, radius: number) {
        for (let i = 0; i < 180 && distance(hull.pos, goal) > radius - 3; i++) {
          const error = shortestHeadingErrorDeg(
            world.getTelemetry().headingDeg,
            bearing(hull.pos, goal),
          )
          const steer = error + ((hull.angVel.y * 180) / Math.PI) * 1.2
          sail(24, Math.abs(steer) > 6 ? Math.sign(steer) : 0)
        }
        expect(distance(hull.pos, goal)).toBeLessThanOrEqual(radius)
        sail(315, 0, true)
      }
      sail(430)
      expect(v.hunt).toBe('letter')
      for (const id of LANDMARKS) v.trace(id)
      reach(v.chest, SEARCH_RADIUS)
      expect(v.raise(hull, world.getTelemetry().anchorDown)).toBe(true)
      world.setInput(0, 0, 0, 0, true, false)
      world.stepTick()
      reach(v.ports[1], DOCK_RADIUS)
      expect(v.dock(hull)).toBe(v.ports[1])
      expect(v.hunt).toBe('restored')
    } finally {
      world.dispose()
    }
  }, 15000)
})

for (const preset of PRESET_IDS) {
  test(`${preset} can leave both moorings in rain with the crew rested`, async () => {
    const world = await createHelmWorld(17, 'open-sea', getPresetConfig(preset))
    try {
      world.sim.weather.mode = 'shower'
      for (const port of new Voyage(world.scenario).ports) {
        world.setInput(1, 1, 1, 0, true, true)
        world.stepTick()
        const t = world.getTelemetry()
        t.rowStamina = 0.1
        const tick = world.sim.tick
        world.moor(port)
        expect(world.sim.tick).toBe(tick)
        expect(t.headingDeg).toBeCloseTo(port.heading, 3)
        expect(t.sailHoist).toBe(0)
        expect(t.rowStamina).toBe(1)
        expect(t.anchorDown).toBe(false)
        expect(t.rudderAngleRad).toBe(0)
        expect(t.speedKnots).toBe(0)
        expect(distance(port, world.getHullRenderPose(0).pos)).toBeLessThan(0.001)
        world.setInput(0, 0, 0, 0, true, false, false, 1)
        let contacts = 0
        for (let i = 0; i < 360; i++) contacts += world.stepTick().contactCount
        expect(contacts).toBe(0)
        expect(distance(port, world.getHullState().pos)).toBeGreaterThan(3)
        expect(t.aground).toBe(false)
      }
    } finally {
      world.dispose()
    }
  })
}
