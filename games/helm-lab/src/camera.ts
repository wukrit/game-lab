// Port of games/helm-lab/view.gd's camera rig (preset framing, damping and orbit drag).
//
// Compatibility/Three conventions: right-handed, +Y up, -Z forward, 1 world unit = 1 metre.
// The hull transform is passed as a world-space `Matrix4`; the rig never writes simulation
// state. Four presets, exactly as the Godot view:
//
//  - chase:      stern-quarter follow with 25% of the heel fed into the camera up vector.
//  - helm:       rigid captain's-eye view behind the wheel (no damping at all).
//  - broadside:  level-horizon beam view of the gun line.
//  - overview:   elevated quarter view of the whole ship and her wake.
//
// Every frame is allocation-free: the camera, three target vectors, the damped state and all
// scratch vectors / quaternions live on the instance. Do not replace the in-place vector calls
// below with `clone()`, `add()`, `rotateX()` or array destructuring.

import { type Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu'
import { clamp, degToRad, radToDeg, TAU } from './sim/math.ts'

export const CAMERA_PRESETS = ['chase', 'helm', 'broadside', 'overview'] as const
export type CameraPreset = (typeof CAMERA_PRESETS)[number]

// A drag is positive to screen right. The simulation counts toward the bow,
// which appears on the left when the camera looks out to starboard.
export function screenToTraverse(side: -1 | 1, screenDeg: number): number {
  return side === 1 ? -screenDeg : screenDeg
}

export const CAMERA_NEAR = 0.15
/** The ocean clipmap reaches 1280 m, so the far plane keeps every drawn island inside. */
export const CAMERA_FAR = 1000
export const BASE_FOV = 55
export const HELM_FOV = 62
export const BROADSIDE_FOV = 46
export const OVERVIEW_FOV = 50

const PORTRAIT_SCALE = 1.3
const PORTRAIT_CHASE_LIFT = 1.15
const CHASE_STERN_QUARTER = -0.31
const CHASE_HEEL_FEED = 0.25
const ORBIT_YAW_PER_PIXEL = 0.006
const ORBIT_PITCH_PER_PIXEL = 0.004
const ORBIT_PITCH_MIN = -0.3
const ORBIT_PITCH_MAX = 0.95
const POSITION_DAMPING = 6
const LOOK_DAMPING = 9
const UP_DAMPING = 3
const FOV_DAMPING = 4
const MIN_DT = 1 / 240
const MAX_DT = 0.1
const MIN_LENGTH = 0.001
const AIM_DAMPING = 7
const AIM_LOOK_BIAS = 1.45
const AIM_LOOK_FORWARD = 0.2
const AIM_TARGET_YAW = 1.18
// A narrow viewport needs a more side-on view and room at both ends of the guide.
const PORTRAIT_AIM_YAW = 1.43
const PORTRAIT_AIM_FORWARD = -0.17
const AIM_HALF_WIDTH = Math.tan(degToRad(19))
function minimumAimFov(aspect: number) {
  return Math.min(89, 2 * radToDeg(Math.atan(AIM_HALF_WIDTH / aspect)))
}
const AIM_TARGET_PITCH = 0.28
const AIM_DIST_SCALE = 0.44
const AIM_HEIGHT_BOOST = 0.45
const AIM_FOV_WIDEN = 4
const SHAKE_DAMPING = 12
const SHAKE_FREQ = 38
const SHAKE_LOOK_BIAS = 0.03
const SHAKE_MIN_LENGTH = 0.4
const SHAKE_MAX_LENGTH = 30

const WORLD_UP = new Vector3(0, 1, 0)
const WORLD_RIGHT = new Vector3(1, 0, 0)

/**
 * Godot's `fposmod(yaw + PI, TAU) - PI`: the orbit yaw stays in [-PI, PI), so a long drag can
 * never accumulate into the trig functions' precision-loss range.
 */
export function wrapCameraOrbitYaw(yaw: number): number {
  return yaw - TAU * Math.floor((yaw + Math.PI) / TAU)
}

export function isCameraPreset(value: string): value is CameraPreset {
  return (CAMERA_PRESETS as readonly string[]).includes(value)
}

/**
 * A single ship camera rig. `update()` is allocation-free after construction; the only objects
 * created live in this class (plus Three's own module-level look-at scratch).
 */
export class HelmCameraRig {
  readonly camera: PerspectiveCamera

  private activePreset: CameraPreset = 'chase'
  private orbitYaw = 0
  private orbitPitch = 0
  private started = false

  /** +1 = the starboard beam is the firing side, -1 = port. */
  private broadsideSide: -1 | 1 = 1
  /** Damped 0..1 gunnery focus, driven by `setAimFocus`. */
  private aimBlend = 0
  private aimTargetBlend = 0
  private aimSide: -1 | 1 = 1
  /** Damped recoil/impact shake, 0..1, decays at exp(-12 dt). */
  private shakeIntensity = 0
  private shakePhase = 0

  private readonly camPos = new Vector3()
  private readonly camLook = new Vector3()
  private readonly camUp = new Vector3(0, 1, 0)
  private camFov = BASE_FOV
  private aimMinFov: number

  private readonly forward = new Vector3()
  private readonly right = new Vector3()
  private readonly origin = new Vector3()
  private readonly targetPos = new Vector3()
  private readonly targetLook = new Vector3()
  private readonly targetUp = new Vector3(0, 1, 0)
  private readonly upScratch = new Vector3()
  private readonly aimUp = new Vector3()
  private readonly viewDelta = new Vector3()
  private readonly viewDir = new Vector3()
  private readonly shakeRight = new Vector3()
  private readonly heelQuat = new Quaternion()

  constructor(aspect = 1) {
    const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1
    this.camera = new PerspectiveCamera(BASE_FOV, safeAspect, CAMERA_NEAR, CAMERA_FAR)
    this.camera.up.copy(WORLD_UP)
    this.aimMinFov = minimumAimFov(safeAspect)
  }

  /** Returns true when the preset actually changed. Invalid ids are ignored like Godot's. */
  setPreset(preset: string): boolean {
    if (!isCameraPreset(preset) || preset === this.activePreset) return false
    this.activePreset = preset
    this.orbitYaw = 0
    this.orbitPitch = 0
    this.aimBlend = 0
    this.aimTargetBlend = 0
    this.shakeIntensity = 0
    this.shakePhase = 0
    // Jump straight to the new rig instead of sweeping the camera across the ocean.
    this.started = false
    return true
  }

  getPreset(): CameraPreset {
    return this.activePreset
  }

  /** Free-look orbit offset for the chase camera, in logic/CSS pixels from a look drag. */
  addOrbitDrag(deltaX: number, deltaY: number): void {
    if (this.activePreset !== 'chase') return
    this.orbitYaw = wrapCameraOrbitYaw(this.orbitYaw - deltaX * ORBIT_YAW_PER_PIXEL)
    this.orbitPitch = clamp(
      this.orbitPitch - deltaY * ORBIT_PITCH_PER_PIXEL,
      ORBIT_PITCH_MIN,
      ORBIT_PITCH_MAX,
    )
  }

  resetOrbit(): void {
    this.orbitYaw = 0
    this.orbitPitch = 0
  }

  getOrbitYaw(): number {
    return this.orbitYaw
  }

  getOrbitPitch(): number {
    return this.orbitPitch
  }

  /**
   * Which beam the `broadside` preset frames: +1 starboard, -1 port. Called by the gunnery
   * auto-side solver so the beam view always looks at the side the guns will fire at.
   */
  setBroadsideSide(side: -1 | 1): void {
    const next: -1 | 1 = side < 0 ? -1 : 1
    if (next === this.broadsideSide) return
    this.broadsideSide = next
    // Changing beams while in the beam preset would sweep the camera through the hull.
    if (this.activePreset === 'broadside') this.started = false
  }

  /**
   * Gunnery focus. The chase camera looks across the selected side. Narrow screens widen
   * the field of view to keep the projected guide in frame.
   */
  setAimFocus(aiming: boolean, side: -1 | 1): void {
    this.aimTargetBlend = aiming ? 1 : 0
    this.aimSide = side < 0 ? -1 : 1
  }

  /** Queue a damped recoil/impact shake; repeated hits stack up to the 1.0 clamp. */
  addShake(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return
    this.shakeIntensity = Math.min(1, this.shakeIntensity + amount)
  }

  /** Make the next `update()` jump to its target instead of damping from the last frame. */
  snap(): void {
    this.started = false
    this.aimBlend = 0
    this.aimTargetBlend = 0
    this.shakeIntensity = 0
    this.shakePhase = 0
  }

  /**
   * Resize the projection. `width`/`height` are CSS pixels; unlike Godot's portrait probe this
   * is the real aspect ratio, so Three's projection matrix stays correct in portrait.
   */
  resize(width: number, height: number): void {
    this.setAspect(Math.max(1, width) / Math.max(1, height))
  }

  setAspect(aspect: number): void {
    if (!Number.isFinite(aspect) || aspect <= 0) return
    if (Math.abs(this.camera.aspect - aspect) < 1e-6) return
    this.aimMinFov = minimumAimFov(aspect)
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
  }

  /**
   * Position the camera from the interpolated hull transform.
   *
   * `hull` is the ship's world matrix (column-major, Three `Matrix4.elements`), `hullLength`
   * and `hullDraft` come from the live ship config, `speedMs` and `heelDeg` from telemetry.
   * `frameDt` is the rendered frame delta; the sim clock never enters the camera.
   */
  update(
    hull: Matrix4,
    hullLength: number,
    hullDraft: number,
    speedMs: number,
    heelDeg: number,
    frameDt: number,
  ): void {
    const e = hull.elements
    const length = Math.max(hullLength, MIN_LENGTH)
    const deck = Math.max(0.55, hullDraft * 0.72)
    const portrait = this.camera.aspect < 1 ? PORTRAIT_SCALE : 1
    const dt = clamp(frameDt, MIN_DT, MAX_DT)

    // Gunnery focus blends smoothly so entering/leaving the aim never snaps the chase framing.
    this.aimBlend += (this.aimTargetBlend - this.aimBlend) * (1 - Math.exp(-AIM_DAMPING * dt))
    if (this.aimTargetBlend === 0 && this.aimBlend < 0.0005) this.aimBlend = 0

    // Horizontal bow direction; a degenerate (vertical/zero) hull basis falls back to -Z.
    this.forward.set(-(e[8] ?? 0), 0, -(e[10] ?? 0))
    if (this.forward.lengthSq() < 1e-6) this.forward.set(0, 0, -1)
    this.forward.normalize()
    this.right.set(-this.forward.z, 0, this.forward.x)
    this.origin.set(e[12] ?? 0, e[13] ?? 0, e[14] ?? 0)

    if (this.activePreset === 'helm') {
      // Captain's eye behind the wheel: rigidly attached, so the deck and the sails heel.
      this.targetPos.set(0, deck + 1.85, length * 0.42).applyMatrix4(hull)
      this.targetLook.set(0, deck + 0.95, -length * 0.85).applyMatrix4(hull)
      this.targetUp.set(e[4] ?? 0, e[5] ?? 1, e[6] ?? 0)
      if (this.targetUp.lengthSq() < 1e-8) this.targetUp.copy(WORLD_UP)
      else this.targetUp.normalize()
      this.camPos.copy(this.targetPos)
      this.camLook.copy(this.targetLook)
      this.camUp.copy(this.targetUp)
      this.camFov = HELM_FOV
      this.started = true
      this.applyShake(dt, length)
      this.applyCamera()
      return
    }

    let targetFov: number
    if (this.activePreset === 'broadside') {
      // Level-horizon beam view of the gun line. `beam` points at the firing side; the camera
      // sits on the OPPOSITE beam looking across the deck toward it. With side = +1 (starboard
      // guns) that puts the camera on the port beam, so the frame holds your starboard battery
      // and the starboard targets beyond it (side = -1 mirrors for the port battery).
      const beam = this.broadsideSide
      this.targetPos.copy(this.origin).addScaledVector(this.right, -length * 1.1 * portrait * beam)
      this.targetPos.y += deck + 4.4
      this.targetLook.copy(this.origin).addScaledVector(this.right, length * 1.6 * beam)
      this.targetLook.y += deck + 0.6
      this.targetUp.copy(WORLD_UP)
      targetFov = BROADSIDE_FOV + Math.max(0, this.aimMinFov - BROADSIDE_FOV) * this.aimBlend
    } else if (this.activePreset === 'overview') {
      // Elevated quarter so the hull, rig and wake all read in one frame.
      this.targetPos
        .copy(this.origin)
        .addScaledVector(this.forward, -length * 2.2 * portrait)
        .addScaledVector(this.right, length * 1.2 * portrait)
      this.targetPos.y += length * 1.55 * portrait
      this.targetLook.copy(this.origin).addScaledVector(this.forward, length * 0.55)
      this.targetUp.copy(WORLD_UP)
      targetFov = OVERVIEW_FOV
    } else {
      // Chase: stern-quarter follow with 25% of the heel fed into the camera up vector, so the
      // sea state is felt without tilting the whole horizon.
      const speedRatio = clamp(speedMs / 14, 0, 1)
      const aimDist = 1 + AIM_DIST_SCALE * this.aimBlend
      const dist = (1.65 * length + 2.4 * speedRatio) * portrait * aimDist
      const portraitLift = portrait > 1 ? PORTRAIT_CHASE_LIFT : 1
      const height =
        (0.42 * length + 0.5 * speedRatio) * portraitLift +
        AIM_HEIGHT_BOOST * length * this.aimBlend
      const baseAngle = Math.atan2(-this.forward.x, -this.forward.z)
      // When aiming in chase view, blend smoothly from the player's current orbit to an explicit,
      // elevated opposite-beam vantage for the active firing side (using shortest-angle wrap so an
      // already-orbited camera never spins backward into empty ocean).
      const chaseYaw = CHASE_STERN_QUARTER + this.orbitYaw
      const aimTargetYaw = -this.aimSide * (portrait > 1 ? PORTRAIT_AIM_YAW : AIM_TARGET_YAW)
      const aimForward = portrait > 1 ? PORTRAIT_AIM_FORWARD : AIM_LOOK_FORWARD
      const yawDelta = wrapCameraOrbitYaw(aimTargetYaw - chaseYaw)
      const angle = baseAngle + chaseYaw + yawDelta * this.aimBlend
      const pitch = this.orbitPitch + (AIM_TARGET_PITCH - this.orbitPitch) * this.aimBlend
      const horizontal = dist * Math.cos(pitch)
      this.targetPos.copy(this.origin)
      this.targetPos.x += Math.sin(angle) * horizontal
      this.targetPos.y += height + dist * Math.sin(pitch) * 0.9
      this.targetPos.z += Math.cos(angle) * horizontal
      this.targetLook
        .copy(this.origin)
        .addScaledVector(this.forward, length * (0.35 + (aimForward - 0.35) * this.aimBlend))
      // Keep the larger canvas and wind pennants in frame, with space on the right for
      // phone telemetry. Orbit the framing offset with the camera, and remove it during aim.
      const framing = length * (1 - this.aimBlend)
      const offset = (portrait > 1 ? 0.183 : 0.09) * framing
      this.targetLook.x += Math.cos(angle) * offset
      this.targetLook.z -= Math.sin(angle) * offset
      this.targetLook.y += deck * 1.4 + (portrait > 1 ? 0 : 0.145) * framing
      this.heelQuat.setFromAxisAngle(this.forward, degToRad(heelDeg) * CHASE_HEEL_FEED)
      this.targetUp.copy(WORLD_UP).applyQuaternion(this.heelQuat)
      if (this.aimBlend > 0.001) {
        // Aim focus: frame across the firing beam and widen/zoom out so the whole ship, aiming
        // arc and target corridor stay clearly visible over the deck.
        this.targetLook.addScaledVector(
          this.right,
          AIM_LOOK_BIAS * length * this.aimBlend * this.aimSide,
        )
        const sailingFov = BASE_FOV + speedRatio * 11
        targetFov =
          sailingFov + Math.max(AIM_FOV_WIDEN, this.aimMinFov - sailingFov) * this.aimBlend
      } else {
        targetFov = BASE_FOV + speedRatio * 11
      }
    }

    if (!this.started) {
      this.camPos.copy(this.targetPos)
      this.camLook.copy(this.targetLook)
      this.camUp.copy(this.targetUp)
      this.camFov = targetFov
      this.started = true
    } else {
      this.camPos.lerp(this.targetPos, 1 - Math.exp(-POSITION_DAMPING * dt))
      this.camLook.lerp(this.targetLook, 1 - Math.exp(-LOOK_DAMPING * dt))
      this.upScratch.copy(this.camUp).lerp(this.targetUp, 1 - Math.exp(-UP_DAMPING * dt))
      if (this.upScratch.lengthSq() > 1e-4) this.camUp.copy(this.upScratch).normalize()
      this.camFov += (targetFov - this.camFov) * (1 - Math.exp(-FOV_DAMPING * dt))
    }
    this.applyShake(dt, length)
    this.applyCamera()
  }

  /**
   * Damped recoil/impact shake. Allocation-free: reuses `viewDelta` and `shakeRight` and only
   * offsets the look target by a fraction of the hull length, so pitch/roll reads without
   * moving the camera itself (and without disturbing the orbit state).
   */
  private applyShake(dt: number, length: number): void {
    if (this.shakeIntensity <= 0.001) {
      this.shakeIntensity = 0
      return
    }
    this.shakePhase += dt * SHAKE_FREQ
    this.shakeIntensity *= Math.exp(-SHAKE_DAMPING * dt)
    if (this.shakeIntensity < 0.001) {
      this.shakeIntensity = 0
      return
    }
    const amp =
      this.shakeIntensity * SHAKE_LOOK_BIAS * clamp(length, SHAKE_MIN_LENGTH, SHAKE_MAX_LENGTH)
    this.viewDelta.copy(this.camLook).sub(this.camPos)
    this.shakeRight.crossVectors(this.viewDelta, this.camUp)
    if (this.shakeRight.lengthSq() < 1e-8) return
    this.shakeRight.normalize()
    const pitch = Math.sin(this.shakePhase) * amp
    const roll = Math.sin(this.shakePhase * 0.73 + 1.9) * amp * 0.8
    this.camLook.addScaledVector(this.camUp, pitch)
    this.camLook.addScaledVector(this.shakeRight, roll)
  }

  /** Writes the damped state to the perspective camera; reuses all scratch vectors. */
  private applyCamera(): void {
    const camera = this.camera
    camera.position.copy(this.camPos)

    if (Math.abs(camera.fov - this.camFov) > 0.001) {
      camera.fov = this.camFov
      camera.updateProjectionMatrix()
    }

    this.viewDelta.copy(this.camLook).sub(this.camPos)
    if (this.viewDelta.lengthSq() < 1e-6) {
      camera.up.copy(this.camUp)
      return
    }

    this.viewDir.copy(this.viewDelta).normalize()
    if (this.camUp.lengthSq() < 1e-4) this.aimUp.copy(WORLD_UP)
    else this.aimUp.copy(this.camUp).normalize()
    // Reject an up vector parallel to the view direction (lookAt would degenerate).
    if (Math.abs(this.viewDir.dot(this.aimUp)) > 0.999) {
      this.aimUp.crossVectors(this.viewDir, WORLD_RIGHT)
      if (this.aimUp.lengthSq() < 1e-6) this.aimUp.set(0, 0, 1)
      else this.aimUp.normalize()
    }

    camera.up.copy(this.aimUp)
    camera.lookAt(this.camLook)
  }
}
