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
import { clamp, degToRad, TAU } from './sim/math.ts'

export const CAMERA_PRESETS = ['chase', 'helm', 'broadside', 'overview'] as const
export type CameraPreset = (typeof CAMERA_PRESETS)[number]

export const CAMERA_NEAR = 0.15
/** The ocean clipmap reaches 1280 m, so the far plane keeps every drawn island inside. */
export const CAMERA_FAR = 1000
export const BASE_FOV = 55
export const HELM_FOV = 62
export const BROADSIDE_FOV = 46
export const OVERVIEW_FOV = 50

const PORTRAIT_SCALE = 1.3
const PORTRAIT_CHASE_LIFT = 1.15
const CHASE_STERN_QUARTER = 0.42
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

  private readonly camPos = new Vector3()
  private readonly camLook = new Vector3()
  private readonly camUp = new Vector3(0, 1, 0)
  private camFov = BASE_FOV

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
  private readonly heelQuat = new Quaternion()

  constructor(aspect = 1) {
    const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1
    this.camera = new PerspectiveCamera(BASE_FOV, safeAspect, CAMERA_NEAR, CAMERA_FAR)
    this.camera.up.copy(WORLD_UP)
  }

  /** Returns true when the preset actually changed. Invalid ids are ignored like Godot's. */
  setPreset(preset: string): boolean {
    if (!isCameraPreset(preset) || preset === this.activePreset) return false
    this.activePreset = preset
    this.orbitYaw = 0
    this.orbitPitch = 0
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

  /** Make the next `update()` jump to its target instead of damping from the last frame. */
  snap(): void {
    this.started = false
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
      this.applyCamera()
      return
    }

    let targetFov: number
    if (this.activePreset === 'broadside') {
      // Level-horizon beam view: the gun-line angle against the horizon is the read.
      this.targetPos.copy(this.origin).addScaledVector(this.right, length * 1.05 * portrait)
      this.targetPos.y += deck + 2.6
      this.targetLook.copy(this.origin)
      this.targetLook.y += deck + 0.7
      this.targetUp.copy(WORLD_UP)
      targetFov = BROADSIDE_FOV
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
      const dist = (1.65 * length + 2.4 * speedRatio) * portrait
      const portraitLift = portrait > 1 ? PORTRAIT_CHASE_LIFT : 1
      const height = (0.42 * length + 0.5 * speedRatio) * portraitLift
      const baseAngle = Math.atan2(-this.forward.x, -this.forward.z)
      const angle = baseAngle + CHASE_STERN_QUARTER + this.orbitYaw
      const horizontal = dist * Math.cos(this.orbitPitch)
      this.targetPos.copy(this.origin)
      this.targetPos.x += Math.sin(angle) * horizontal
      this.targetPos.y += height + dist * Math.sin(this.orbitPitch) * 0.9
      this.targetPos.z += Math.cos(angle) * horizontal
      this.targetLook.copy(this.origin).addScaledVector(this.forward, length * 0.35)
      this.targetLook.y += deck * 1.4
      this.heelQuat.setFromAxisAngle(this.forward, degToRad(heelDeg) * CHASE_HEEL_FEED)
      this.targetUp.copy(WORLD_UP).applyQuaternion(this.heelQuat)
      targetFov = BASE_FOV + speedRatio * 11
    }

    const dt = clamp(frameDt, MIN_DT, MAX_DT)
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
    this.applyCamera()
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
