import { describe, expect, test } from 'bun:test'
import {
  HEADING_DEADBAND_DEG,
  HEADING_KD,
  HEADING_KP,
  HEADING_MAX_HELM,
  HelmHoldController,
  RUDDER_LOCK_THRESHOLD,
  shortestHeadingErrorDeg,
} from '../src/sim/helm-hold.ts'
import { quatFromAxisAngle, rotateVec3ByQuat, scaleVec3, vec3 } from '../src/sim/math.ts'
import { createHelmWorld } from '../src/sim/world.ts'

/**
 * `HOLD · LASH`: the pure compass/wheel autopilot and its real Rapier course-keeping run.
 *
 * Compass convention under test: 0 deg = North (-Z), 90 deg = East (+X). Starboard helm turns
 * the bow toward +X, so it increases the heading and the yaw rate.
 */

const DT = 1 / 60

function near(actual: number, expected: number, eps: number, label: string): void {
  expect(
    Math.abs(actual - expected),
    `${label} (got ${actual} expected ${expected})`,
  ).toBeLessThanOrEqual(eps)
}

describe('helm-lab HOLD autopilot', () => {
  test('shortestHeadingErrorDeg wraps north without a 350 degree lurch', () => {
    near(shortestHeadingErrorDeg(355, 5), 10, 0.000001, '355 to 5 is a 10 deg starboard turn')
    near(shortestHeadingErrorDeg(5, 355), -10, 0.000001, '5 to 355 is a 10 deg port turn')
    near(shortestHeadingErrorDeg(359, 1), 2, 0.000001, '359 to 1 is short across north')
    near(shortestHeadingErrorDeg(1, 359), -2, 0.000001, '1 to 359 is short across north')
    expect(shortestHeadingErrorDeg(0, 180), 'the 0/180 tie resolves to +180').toBe(180)
    expect(shortestHeadingErrorDeg(90, 90), 'same course means zero error').toBe(0)
    near(shortestHeadingErrorDeg(350, 10), 20, 0.000001, '350 to 10 crosses north eastward')
    near(shortestHeadingErrorDeg(10, 350), -20, 0.000001, '10 to 350 crosses north westward')
    near(shortestHeadingErrorDeg(10, 200), -170, 0.000001, 'the short way round is port')

    for (let deg = -720; deg <= 720; deg += 7.5) {
      const error = shortestHeadingErrorDeg(deg, deg + 179.5)
      expect(error, `error stays in [-180, 180] at ${deg}`).toBeGreaterThanOrEqual(-180)
      expect(error, `error stays in [-180, 180] at ${deg}`).toBeLessThanOrEqual(180)
    }
  })

  test('engage picks rudder lash past the threshold and a compass course near centre', () => {
    const idle = new HelmHoldController()
    expect(idle.getSnapshot()).toEqual({
      engaged: false,
      mode: 'off',
      lockedHelm: 0,
      targetHeadingDeg: 0,
    })

    const turn = new HelmHoldController()
    expect(turn.engage(0.35, 400), 'a held wheel enters rudder lash').toBe('rudder')
    expect(turn.engaged).toBe(true)
    near(turn.lockedHelm, 0.35, 0.000001, 'the lash holds the released wheel angle')

    const portTurn = new HelmHoldController()
    expect(portTurn.engage(-0.2, 10), 'a port wheel also enters rudder lash').toBe('rudder')
    near(portTurn.lockedHelm, -0.2, 0.000001, 'the lash keeps the port angle')

    const boundary = new HelmHoldController()
    expect(
      boundary.engage(RUDDER_LOCK_THRESHOLD, 0),
      'exactly the threshold is a deliberate turn',
    ).toBe('rudder')
    expect(boundary.engage(-RUDDER_LOCK_THRESHOLD, 0), 'negative threshold mirrors it').toBe(
      'rudder',
    )

    const heavy = new HelmHoldController()
    heavy.engage(3, 0)
    near(heavy.lockedHelm, 1, 0.000001, 'the lash clamps a saturated wheel')

    const course = new HelmHoldController()
    expect(course.engage(0.05, -10), 'a near-centre wheel locks the heading').toBe('heading')
    expect(course.lockedHelm, 'heading hold carries no lash angle').toBe(0)
    near(course.targetHeadingDeg, 350, 0.000001, 'the target heading wraps into [0, 360)')
  })

  test('rudder lash returns the exact locked angle until the wheel is grabbed', () => {
    const controller = new HelmHoldController()
    controller.engage(0.4, 90)

    near(controller.step(0, false, 90, DT), 0.4, 0.000001, 'a released wheel holds its angle')
    near(controller.step(0, false, 110, DT), 0.4, 0.000001, 'the lash ignores the swinging bow')
    near(controller.step(-0.6, false, 130, DT), 0.4, 0.000001, 'an untouched live wheel is ignored')

    expect(controller.step(-0.8, true, 130, DT), 'grabbing the wheel hands it back').toBe(-0.8)
    expect(controller.mode, 'a port wheel re-latches the turn').toBe('rudder')
    near(controller.lockedHelm, -0.8, 0.000001, 'the new turn angle is latched at release')

    near(controller.step(0, false, 150, DT), -0.8, 0.000001, 'release holds the new port angle')
  })

  test('heading hold steers toward the course and damps the swing', () => {
    const port = new HelmHoldController()
    port.engage(0, 90)
    const portHelm = port.step(0, false, 80, DT)
    near(portHelm, 10 * HEADING_KP, 0.000001, 'drifted port of target calls for starboard helm')
    expect(portHelm, 'the correction is a starboard turn').toBeGreaterThan(0)

    const starboard = new HelmHoldController()
    starboard.engage(0, 90)
    const starboardHelm = starboard.step(0, false, 100, DT)
    near(
      starboardHelm,
      -10 * HEADING_KP,
      0.000001,
      'drifted starboard of target calls for port helm',
    )
    expect(starboardHelm, 'the correction is a port turn').toBeLessThan(0)

    const cap = new HelmHoldController()
    cap.engage(0, 0)
    const capped = cap.step(0, false, 90, DT)
    near(capped, -HEADING_MAX_HELM, 0.000001, 'a 90 deg starboard error saturates at the helm cap')
    expect(capped, 'a starboard-drifted bow gets full port helm').toBeLessThan(0)

    const damper = new HelmHoldController()
    damper.engage(0, 90)
    damper.step(0, false, 90, DT)
    const damped = damper.step(0, false, 90.5, DT)
    expect(damped, 'a fast starboard swing is counter-steered to port (the D term)').toBeLessThan(0)
    near(
      damped,
      -HEADING_MAX_HELM,
      0.000001,
      `30 deg/s of yaw outweighs a ${HEADING_DEADBAND_DEG} deg error`,
    )

    const settled = new HelmHoldController()
    settled.engage(0, 90)
    settled.step(0, false, 90, DT)
    expect(settled.step(0, false, 90, DT), 'a settled wheel sits dead centre').toBe(0)

    const gainsAgree = new HelmHoldController()
    gainsAgree.engage(0, 0)
    gainsAgree.step(0, false, 0, DT)
    const slowTurn = gainsAgree.step(0, false, 0.2, DT)
    near(
      slowTurn,
      -0.2 * HEADING_KP - (0.2 / DT) * HEADING_KD,
      0.000001,
      'P correction minus D damping matches the tuned gains',
    )
  })

  test('re-grabbing the wheel updates the latch live between turn and course', () => {
    const controller = new HelmHoldController()
    controller.engage(0, 40)
    expect(controller.mode, 'centre engage is a heading hold').toBe('heading')

    expect(controller.step(0.45, true, 45, DT), 'the player keeps the wheel they hold').toBe(0.45)
    expect(controller.mode, 'a held turn angle arms rudder lash').toBe('rudder')
    near(controller.lockedHelm, 0.45, 0.000001, 'the held angle is the live latch')
    near(controller.step(0, false, 60, DT), 0.45, 0.000001, 'release latches the new turn')

    expect(controller.step(0.02, true, 70, DT), 'easing back near centre hands over').toBe(0.02)
    expect(controller.mode, 'near-centre re-grab arms a compass course').toBe('heading')
    expect(controller.lockedHelm, 'a course hold clears the lash').toBe(0)
    near(controller.targetHeadingDeg, 70, 0.000001, 'the new course is the current heading')
    expect(controller.step(0, false, 70, DT), 'release holds the new course').toBe(0)

    const eased = new HelmHoldController()
    eased.engage(-0.3, 10)
    expect(eased.mode, 'a port turn starts lashed').toBe('rudder')
    eased.step(0.04, true, 120, DT)
    expect(eased.mode, 'easing past centre flips to heading hold').toBe('heading')
    near(eased.targetHeadingDeg, 120, 0.000001, 'the course follows the wheel in real time')
  })

  test('toggle and reset clear every engaged field and the derivative history', () => {
    const controller = new HelmHoldController()
    expect(controller.toggle(0.3, 45), 'toggle from off engages').toBe(true)
    expect(controller.mode).toBe('rudder')

    expect(controller.toggle(0, 0), 'toggle from on disengages').toBe(false)
    expect(controller.getSnapshot()).toEqual({
      engaged: false,
      mode: 'off',
      lockedHelm: 0,
      targetHeadingDeg: 0,
    })

    controller.toggle(0, 90)
    controller.step(0, false, 90, DT)
    expect(controller.hasPrevHeading).toBe(true)
    controller.reset()
    expect(controller.engaged).toBe(false)
    expect(controller.mode).toBe('off')
    expect(controller.lockedHelm).toBe(0)
    expect(controller.hasPrevHeading, 'reset forgets the previous heading').toBe(false)

    const freeWheel = new HelmHoldController()
    freeWheel.step(0, false, 0, DT)
    expect(
      freeWheel.step(0.2, false, 4, DT),
      'a disengaged controller never damps or corrects',
    ).toBe(0.2)
  })
})

describe('helm-lab HOLD course keeping (Rapier)', () => {
  test('open-sea crosswind: heading hold cuts 180-tick drift versus rudder 0', async () => {
    const SEED = 7
    const TICKS = 180
    const WIND_MS = 18
    const SPAWN = vec3(0, 0, 40)
    const YAW = Math.PI
    const SPEED_MS = 5

    const run = async (assisted: boolean) => {
      const world = await createHelmWorld(SEED, 'open-sea', { wind_speed_override: WIND_MS })
      const controller = new HelmHoldController()
      try {
        const quat = quatFromAxisAngle(vec3(0, 1, 0), YAW)
        const velocity = scaleVec3(rotateVec3ByQuat(vec3(0, 0, -1), quat), SPEED_MS)
        world.forceHullPose(SPAWN, YAW, velocity)
        world.sim.primeHull(SPAWN, quat, velocity)
        const telemetry = world.getTelemetry()
        const target = telemetry.headingDeg
        if (assisted) controller.engage(0, target)

        let prev = target
        let path = 0
        let maxError = 0
        let maxHelm = 0
        for (let tick = 0; tick < TICKS; tick++) {
          const helm = assisted ? controller.step(0, false, telemetry.headingDeg, DT) : 0
          maxHelm = Math.max(maxHelm, Math.abs(helm))
          world.stepTick({ helm, hoist: 1 })
          path += Math.abs(shortestHeadingErrorDeg(prev, telemetry.headingDeg))
          prev = telemetry.headingDeg
          maxError = Math.max(
            maxError,
            Math.abs(shortestHeadingErrorDeg(target, telemetry.headingDeg)),
          )
        }

        return {
          drift: Math.abs(shortestHeadingErrorDeg(target, telemetry.headingDeg)),
          maxError,
          path,
          maxHelm,
          mode: controller.mode,
          engaged: controller.engaged,
          knots: telemetry.speedKnots,
        }
      } finally {
        world.dispose()
      }
    }

    const free = await run(false)
    const held = await run(true)
    console.log(
      `HOLD_COURSE free drift=${free.drift.toFixed(3)} max=${free.maxError.toFixed(3)} ` +
        `path=${free.path.toFixed(3)} | held drift=${held.drift.toFixed(3)} ` +
        `max=${held.maxError.toFixed(3)} path=${held.path.toFixed(3)} ` +
        `helm=${held.maxHelm.toFixed(3)} mode=${held.mode} kt=${held.knots.toFixed(2)}`,
    )

    expect(free.knots, 'the crosswind run is under way').toBeGreaterThan(10)
    expect(free.drift, 'rudder 0 must actually be blown off course').toBeGreaterThan(2)
    expect(held.drift, 'heading hold must at least halve the 180-tick heading drift').toBeLessThan(
      free.drift * 0.6,
    )
    expect(
      held.maxError,
      'heading hold must cap the worst excursion well inside the free run',
    ).toBeLessThan(free.maxError * 0.7)
    expect(held.path, 'heading hold must also accumulate less total course wander').toBeLessThan(
      free.path * 0.8,
    )
    expect(held.engaged, 'the autopilot stays engaged').toBe(true)
    expect(held.mode, 'the autopilot stays on the compass course').toBe('heading')
    expect(held.maxHelm, 'the autopilot actually worked the wheel').toBeGreaterThan(0)
    expect(held.maxHelm, 'the autopilot never exceeds its authority cap').toBeLessThanOrEqual(
      HEADING_MAX_HELM,
    )
  })
})
