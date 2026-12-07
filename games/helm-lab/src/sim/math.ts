import type { Quat, Vec2, Vec3, Vec4 } from './types.ts'

/** Full turn in radians (Godot's TAU). */
export const TAU = Math.PI * 2

export function vec2(x = 0, y = 0): Vec2 {
  return { x, y }
}

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z }
}

export function vec4(x = 0, y = 0, z = 0, w = 0): Vec4 {
  return { x, y, z, w }
}

export function copyVec3(dst: Vec3, src: Vec3): Vec3 {
  dst.x = src.x
  dst.y = src.y
  dst.z = src.z
  return dst
}

export function cloneVec3(src: Vec3): Vec3 {
  return { x: src.x, y: src.y, z: src.z }
}

export function setVec3(dst: Vec3, x: number, y: number, z: number): Vec3 {
  dst.x = x
  dst.y = y
  dst.z = z
  return dst
}

export function addVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}

export function addVec3InPlace(dst: Vec3, src: Vec3): Vec3 {
  dst.x += src.x
  dst.y += src.y
  dst.z += src.z
  return dst
}

export function addScaledVec3InPlace(dst: Vec3, src: Vec3, scale: number): Vec3 {
  dst.x += src.x * scale
  dst.y += src.y * scale
  dst.z += src.z * scale
  return dst
}

export function subVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }
}

export function scaleVec3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s }
}

export function scaleVec3InPlace(v: Vec3, s: number): Vec3 {
  v.x *= s
  v.y *= s
  v.z *= s
  return v
}

export function negVec3(v: Vec3): Vec3 {
  return { x: -v.x, y: -v.y, z: -v.z }
}

export function dotVec3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

export function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  }
}

export function lengthSqVec3(v: Vec3): number {
  return v.x * v.x + v.y * v.y + v.z * v.z
}

export function lengthVec3(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z)
}

export function distanceVec3(a: Vec3, b: Vec3): number {
  return lengthVec3(subVec3(a, b))
}

export function normalizeVec3(v: Vec3): Vec3 {
  const length = lengthVec3(v)
  if (length === 0) return vec3()
  return { x: v.x / length, y: v.y / length, z: v.z / length }
}

export function normalizeVec3InPlace(v: Vec3): Vec3 {
  const length = lengthVec3(v)
  if (length === 0) return setVec3(v, 0, 0, 0)
  v.x /= length
  v.y /= length
  v.z /= length
  return v
}

export function lengthSqVec2(v: Vec2): number {
  return v.x * v.x + v.y * v.y
}

export function lengthVec2(v: Vec2): number {
  return Math.sqrt(v.x * v.x + v.y * v.y)
}

export function normalizeVec2(v: Vec2): Vec2 {
  const length = lengthVec2(v)
  if (length === 0) return vec2()
  return { x: v.x / length, y: v.y / length }
}

/** Component-wise scale of a Vector4, matching `Vector4 * float` in Godot. */
export function scaleVec4(v: Vec4, s: number): Vec4 {
  return { x: v.x * s, y: v.y * s, z: v.z * s, w: v.w * s }
}

/** 3x3 rotation basis stored as its three column axes (`basis.x`, `basis.y`, `basis.z`). */
export interface Basis {
  x: Vec3
  y: Vec3
  z: Vec3
}

/**
 * `Basis(quaternion)` exactly as Godot builds it: rows
 * `(1-(yy+zz), xy-wz, xz+wy)`, `(xy+wz, 1-(xx+zz), yz-wx)`, `(xz-wy, yz+wx, 1-(xx+yy))`,
 * with `s = 2 / length_squared`. The columns are the rotated X/Y/Z axes.
 */
export function basisFromQuat(q: Quat): Basis {
  const d = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w
  const s = 2 / d
  const xs = q.x * s
  const ys = q.y * s
  const zs = q.z * s
  const wx = q.w * xs
  const wy = q.w * ys
  const wz = q.w * zs
  const xx = q.x * xs
  const xy = q.x * ys
  const xz = q.x * zs
  const yy = q.y * ys
  const yz = q.y * zs
  const zz = q.z * zs
  return {
    x: vec3(1 - (yy + zz), xy + wz, xz - wy),
    y: vec3(xy - wz, 1 - (xx + zz), yz + wx),
    z: vec3(xz + wy, yz - wx, 1 - (xx + yy)),
  }
}

/** `basis * vector` (column-major axes). */
export function basisMulVec3(basis: Basis, v: Vec3): Vec3 {
  return {
    x: basis.x.x * v.x + basis.y.x * v.y + basis.z.x * v.z,
    y: basis.x.y * v.x + basis.y.y * v.y + basis.z.y * v.z,
    z: basis.x.z * v.x + basis.y.z * v.y + basis.z.z * v.z,
  }
}

/** `basis.inverse() * vector` for an orthonormal basis (transpose multiply). */
export function basisInverseMulVec3(basis: Basis, v: Vec3): Vec3 {
  return {
    x: basis.x.x * v.x + basis.x.y * v.y + basis.x.z * v.z,
    y: basis.y.x * v.x + basis.y.y * v.y + basis.y.z * v.z,
    z: basis.z.x * v.x + basis.z.y * v.y + basis.z.z * v.z,
  }
}

export const IDENTITY_QUAT: Readonly<Quat> = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })

export function identityQuat(): Quat {
  return { x: 0, y: 0, z: 0, w: 1 }
}

/** `Quaternion(axis, angle)`, normalizing the axis exactly as Godot does. */
export function quatFromAxisAngle(axis: Vec3, angle: number): Quat {
  const d = lengthVec3(axis)
  if (d === 0) return { x: 0, y: 0, z: 0, w: 0 }
  const sinAngle = Math.sin(angle * 0.5)
  const cosAngle = Math.cos(angle * 0.5)
  const s = sinAngle / d
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: cosAngle }
}

/** `quaternion * vector` via the standard t = 2 * cross(q.xyz, v) expansion. */
export function rotateVec3ByQuat(v: Vec3, q: Quat): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y)
  const ty = 2 * (q.z * v.x - q.x * v.z)
  const tz = 2 * (q.x * v.y - q.y * v.x)
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.trunc(value)))
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/**
 * Godot's `smoothstep(from, to, x)`: clamp `(x - from) / (to - from)` into 0..1 then apply the
 * cubic Hermite polynomial. Reversed edges (`from > to`) work by construction.
 */
export function smoothstep(from: number, to: number, x: number): number {
  const s = (x - from) / (to - from)
  const c = Math.min(Math.max(s, 0), 1)
  return c * c * (3 - 2 * c)
}

/** Godot's `sign`: -1, 0 or 1 (never -0). */
export function sign(value: number): number {
  if (value < 0) return -1
  if (value > 0) return 1
  return 0
}

/** Godot's `move_toward`. */
export function moveToward(from: number, to: number, delta: number): number {
  if (Math.abs(to - from) <= delta) return to
  return from + sign(to - from) * delta
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI
}

/** Godot's `fposmod`: always in [0, modulus). */
export function fposmod(value: number, modulus: number): number {
  return value - modulus * Math.floor(value / modulus)
}

/** Godot's `snappedf`: nearest multiple of `step`, ties toward +infinity. */
export function snapped(value: number, step: number): number {
  if (step === 0) return value
  return Math.floor(value / step + 0.5) * step
}

export function square(value: number): number {
  return value * value
}
