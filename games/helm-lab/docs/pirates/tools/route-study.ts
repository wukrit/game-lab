/** Reproduce the passage study from the repo root with Bun. CSV on stdout, no game edits. */

import {
  bearing,
  DOCK_KNOTS,
  DOCK_RADIUS,
  distance,
  SEARCH_RADIUS,
  surfaceKnots,
  Voyage,
} from '../../../src/sim/voyage.ts'
import { createHelmWorld } from '../../../src/sim/world.ts'
import {
  getPresetConfig,
  PRESET_IDS,
  type ShipPresetId,
  shortestHeadingErrorDeg,
} from '../../../src/sim.ts'

const rescue = { x: 118, z: -18 } // VOYAGES.md, Lantern Run
const seeds = [1, 17, 42, 73, 99, 123]
const weather = ['clear', 'shower'] as const
const routes = ['direct', 'pass', 'stop'] as const
const hz = 60
const delayTurn = Bun.argv.includes('--straight-start')
const seconds = (ticks: number) => (ticks / hz).toFixed(2)

async function passage(
  hullId: ShipPresetId,
  seed: number,
  sky: (typeof weather)[number],
  route: (typeof routes)[number],
) {
  const world = await createHelmWorld(seed, 'open-sea', getPresetConfig(hullId))
  try {
    world.sim.weather.mode = sky
    const voyage = new Voyage(world.scenario)
    const [from, to] = voyage.ports
    world.moor(from)
    const ship = world.getHullState()
    const telemetry = world.getTelemetry()
    let headingToPort = route === 'direct'
    let anchored = false
    let serviceTicks = 0
    let nextSteer = 0
    let rowUntil = 6 * hz
    let contactTicks = 0
    let aground = false
    let firstContact = ''
    let traveled = 0
    let shadowTicks = 0
    let arrival = ''
    for (let tick = 0; tick < 360 * hz; tick++) {
      if (!headingToPort && distance(ship.pos, rescue) <= SEARCH_RADIUS) {
        if (route === 'stop') {
          anchored = true
          if (telemetry.anchorDown && surfaceKnots(ship) <= DOCK_KNOTS) serviceTicks++
        }
        if (route === 'pass' || serviceTicks >= 8 * hz) {
          if (anchored) rowUntil = tick + 6 * hz
          anchored = false
          headingToPort = true
          nextSteer = tick
        }
      }
      if (headingToPort && distance(ship.pos, to) <= DOCK_RADIUS - 3) {
        anchored = true
        if (voyage.dock(ship)?.id === to.id) {
          arrival = seconds(tick)
          break
        }
      }
      // Use the keyboard-style steering rule in voyage.test.ts. Never teleport at the turn.
      if (anchored) {
        world.setInput(0, 0, 0, 0, true, true)
      } else if (tick === nextSteer || tick === rowUntil) {
        const goal = headingToPort ? to : rescue
        const difference = shortestHeadingErrorDeg(telemetry.headingDeg, bearing(ship.pos, goal))
        const correction = difference + ((ship.angVel.y * 180) / Math.PI) * 1.2
        const wheel =
          delayTurn && tick < 8 * hz ? 0 : Math.abs(correction) > 6 ? Math.sign(correction) : 0
        world.setInput(wheel, 1, -1, 0, true, false, false, tick < rowUntil ? 1 : 0)
        nextSteer = tick + 24
      }
      const { x, z } = ship.pos
      const state = world.stepTick()
      traveled += Math.hypot(ship.pos.x - x, ship.pos.z - z)
      if (state.contactCount > 0) {
        contactTicks++
        if (!firstContact) firstContact = seconds(tick + 1)
      }
      aground ||= telemetry.aground
      if (telemetry.windShadowFactor < 0.9) shadowTicks++
      voyage.step(ship.pos)
    }
    return [
      hullId,
      seed,
      sky,
      route,
      arrival || 'timeout',
      traveled.toFixed(1),
      seconds(shadowTicks),
      seconds(serviceTicks),
      contactTicks,
      firstContact,
      aground,
    ].join(',')
  } finally {
    world.dispose()
  }
}
console.log(
  'hull,seed,weather,route,dock_s,sailed_m,wind_factor_under_0.9_s,service_s,contact_ticks,first_contact_s,aground',
)
for (const hull of PRESET_IDS)
  for (const seed of seeds)
    for (const sky of weather)
      for (const route of routes) console.log(await passage(hull, seed, sky, route))
