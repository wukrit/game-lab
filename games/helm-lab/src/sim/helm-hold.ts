/**
 * Deterministic `HOLD · LASH` helm autopilot.
 *
 * Two ways to leave the wheel: `rudder` lashes it at the angle the player released it, so the
 * ship carves a steady turn; `heading` locks the compass course and works the wheel against
 * weather helm, waves and current. Pure and allocation-free: the view/HUD calls `step()` once
 * per fixed 1/60 s tick with the post-solver heading.
 *
 * Compass convention: 0 deg points along -Z (North), 90 deg along +X (East). Starboard helm
 * (+1) turns the bow toward +X, so it INCREASES `headingDeg` and the yaw rate.
 */

export type HelmHoldMode = 'off' | 'heading' | 'rudder'

export interface HelmHoldSnapshot {
  engaged: boolean
  mode: HelmHoldMode
  lockedHelm: number
  targetHeadingDeg: number
}

/** A helm at or past this magnitude is a deliberate turn, not a course correction. */
export const RUDDER_LOCK_THRESHOLD = 0.1
/** Proportional gain, helm per degree of heading error. */
export const HEADING_KP = 0.04
/** Derivative gain, helm per degree/second of yaw rate. */
export const HEADING_KD = 0.028
/** Cap on the autopilot's helm so the player always keeps authority around centre. */
export const HEADING_MAX_HELM = 0.65
/** Inside this error and yaw-rate band the autopilot lets the wheel sit dead centre. */
export const HEADING_DEADBAND_DEG = 0.8
/** Yaw rate inside the deadband that still counts as settled, degrees/second. */
export const HEADING_SETTLED_YAW_DEG_S = 1.5
/** Drift-free fastest tick the derivative term will trust, seconds. */
const MIN_STEP_DT = 1 / 240

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** Wraps a bearing into [0, 360). */
function wrapHeadingDeg(deg: number): number {
  return ((deg % 360) + 360) % 360
}

/**
 * Shortest signed turn from `currentDeg` to `targetDeg`, in [-180, +180].
 * Positive means a starboard turn reaches the target, negative means port.
 * The 0/180 tie resolves to +180.
 */
export function shortestHeadingErrorDeg(currentDeg: number, targetDeg: number): number {
  const wrapped = wrapHeadingDeg(targetDeg - currentDeg)
  return wrapped > 180 ? wrapped - 360 : wrapped
}

export class HelmHoldController {
  static readonly RUDDER_LOCK_THRESHOLD = RUDDER_LOCK_THRESHOLD
  static readonly HEADING_KP = HEADING_KP
  static readonly HEADING_KD = HEADING_KD
  static readonly HEADING_MAX_HELM = HEADING_MAX_HELM
  static readonly HEADING_DEADBAND_DEG = HEADING_DEADBAND_DEG

  engaged = false
  mode: HelmHoldMode = 'off'
  lockedHelm = 0
  targetHeadingDeg = 0
  lastHeadingDeg = 0
  hasPrevHeading = false

  /**
   * Engages the autopilot at the wheel's current angle. A wheel held at or past
   * `RUDDER_LOCK_THRESHOLD` is lashed where it stands; anything nearer centre locks the
   * present compass heading.
   */
  engage(currentHelm: number, headingDeg: number): HelmHoldMode {
    this.engaged = true
    const helm = clamp(currentHelm, -1, 1)
    if (Math.abs(helm) >= RUDDER_LOCK_THRESHOLD) {
      this.mode = 'rudder'
      this.lockedHelm = helm
    } else {
      this.mode = 'heading'
      this.lockedHelm = 0
      this.targetHeadingDeg = wrapHeadingDeg(headingDeg)
    }
    return this.mode
  }

  disengage(): void {
    this.engaged = false
    this.mode = 'off'
    this.lockedHelm = 0
  }

  reset(): void {
    this.disengage()
    this.hasPrevHeading = false
  }

  /** Engages from off, disengages from on; returns the new `engaged` flag. */
  toggle(currentHelm: number, headingDeg: number): boolean {
    if (this.engaged) {
      this.disengage()
      return false
    }
    this.engage(currentHelm, headingDeg)
    return true
  }

  /**
   * One fixed tick. Returns the helm to feed the sim.
   *
   * `liveHelm` is the wheel the player is holding; while `helmTouched` the lock target follows
   * it live, so simply letting go latches either the new course or the new turn angle.
   */
  step(liveHelm: number, helmTouched: boolean, headingDeg: number, dt: number): number {
    const helm = clamp(liveHelm, -1, 1)

    // Derivative term: how fast the compass is swinging (starboard positive).
    let yawRateDegS = 0
    if (this.hasPrevHeading) {
      yawRateDegS =
        shortestHeadingErrorDeg(this.lastHeadingDeg, headingDeg) / Math.max(dt, MIN_STEP_DT)
    }
    this.lastHeadingDeg = headingDeg
    this.hasPrevHeading = true

    if (!this.engaged) return helm

    if (helmTouched) {
      if (Math.abs(helm) >= RUDDER_LOCK_THRESHOLD) {
        this.mode = 'rudder'
        this.lockedHelm = helm
      } else {
        this.mode = 'heading'
        this.lockedHelm = 0
        this.targetHeadingDeg = wrapHeadingDeg(headingDeg)
      }
      return helm
    }

    if (this.mode === 'rudder') return this.lockedHelm

    const err = shortestHeadingErrorDeg(headingDeg, this.targetHeadingDeg)
    if (Math.abs(err) < HEADING_DEADBAND_DEG && Math.abs(yawRateDegS) < HEADING_SETTLED_YAW_DEG_S) {
      return 0
    }
    return clamp(err * HEADING_KP - yawRateDegS * HEADING_KD, -HEADING_MAX_HELM, HEADING_MAX_HELM)
  }

  getSnapshot(): HelmHoldSnapshot {
    return {
      engaged: this.engaged,
      mode: this.mode,
      lockedHelm: this.lockedHelm,
      targetHeadingDeg: this.targetHeadingDeg,
    }
  }
}
