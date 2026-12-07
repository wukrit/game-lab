import { clamp, fposmod, lengthSqVec3, normalizeVec3, vec2, vec3, vec4 } from './math.ts'
import type { Vec2, Vec3, Vec4, WaveSample } from './types.ts'

/**
 * Pure six-wave JONSWAP Gerstner field, shared 1:1 with the ocean shader.
 *
 * Six deep-water components sit on exact integer harmonics of TAU / 120 s, so the whole sea
 * repeats every WAVE_LOOP_PERIOD. Dispersion is exact deep water, k = omega^2 / g.
 */

export const WAVE_LOOP_PERIOD = 120
export const WAVE_COUNT = 6
export const MAX_STEEPNESS = 2.5
export const JACOBIAN_LIMIT = 0.7
export const GRAVITY = 9.81

/** Packed per-wave stride: [dir.x, dir.z, amp_eff, k, q_eff, omega]. */
export const PARAM_STRIDE = 6

export const DIRS: readonly Vec2[] = [
  vec2(0.860162, 0.510021),
  vec2(0.927184, 0.374607),
  vec2(0.766044, 0.642788),
  vec2(-0.348957, 0.937139),
  vec2(0.990268, 0.139173),
  vec2(0.451232, -0.892407),
]
export const BASE_AMPS: readonly number[] = [0.4, 0.26, 0.18, 0.12, 0.08, 0.05]
export const BASE_QS: readonly number[] = [1.4, 1.3, 1.2, 1.1, 1.0, 0.9]
export const HARMONICS: readonly number[] = [23, 26, 29, 33, 38, 44]

export const DETAIL_HARMONICS: readonly number[] = [56, 71, 89]
export const DETAIL_DIRS: readonly Vec2[] = [
  vec2(0.891007, 0.45399),
  vec2(0.99863, -0.052336),
  vec2(0.766044, 0.642788),
]
export const DETAIL_SLOPES: readonly number[] = [0.045, 0.04, 0.035]
export const DETAIL_STEEPNESS_CAP = 1.5
export const MOTTLE_HARMONIC = 2
export const FOAM_HARMONIC = 21
export const SAIL_FLUTTER_HARMONIC = 267
export const PENNANT_HARMONICS: readonly number[] = [211, 337]

export const NEWTON_MIN_DET = 0.05
export const NEWTON_STEPS = 2

export function dir(index: number): Vec2 {
  const value = DIRS[index]
  if (!value) throw new RangeError(`wave index ${index} out of range`)
  return value
}

export function baseAmp(index: number): number {
  const value = BASE_AMPS[index]
  if (value === undefined) throw new RangeError(`wave index ${index} out of range`)
  return value
}

export function baseQ(index: number): number {
  const value = BASE_QS[index]
  if (value === undefined) throw new RangeError(`wave index ${index} out of range`)
  return value
}

export function harmonic(index: number): number {
  const value = HARMONICS[index]
  if (value === undefined) throw new RangeError(`wave index ${index} out of range`)
  return value
}

/** Angular frequency of any exact harmonic of the loop period. */
export function harmonicOmega(h: number): number {
  return (h * (Math.PI * 2)) / WAVE_LOOP_PERIOD
}

export function omega(index: number): number {
  return harmonicOmega(harmonic(index))
}

/** Exact deep-water dispersion k = omega^2 / g. */
export function waveNumber(index: number): number {
  const w = omega(index)
  return (w * w) / GRAVITY
}

export function wavelength(index: number): number {
  return (Math.PI * 2) / waveNumber(index)
}

export function effectiveAmp(index: number, seaState: number): number {
  return baseAmp(index) * clamp(seaState, 0, MAX_STEEPNESS)
}

/** Global steepness scale so the summed Gerstner Jacobian never exceeds JACOBIAN_LIMIT. */
export function qScale(seaState: number): number {
  const steepness = clamp(seaState, 0, MAX_STEEPNESS)
  let jacobian = 0
  for (let i = 0; i < WAVE_COUNT; i++) {
    jacobian += baseQ(i) * waveNumber(i) * baseAmp(i) * steepness
  }
  if (jacobian > JACOBIAN_LIMIT) return JACOBIAN_LIMIT / jacobian
  return 1
}

/** Hoists the wave table for one sea state: six stride-6 entries. */
export function buildParams(seaState: number): Float64Array {
  const params = new Float64Array(WAVE_COUNT * PARAM_STRIDE)
  const steepness = clamp(seaState, 0, MAX_STEEPNESS)
  const stackScale = qScale(seaState)
  for (let i = 0; i < WAVE_COUNT; i++) {
    const offset = i * PARAM_STRIDE
    const waveDir = dir(i)
    params[offset] = waveDir.x
    params[offset + 1] = waveDir.y
    params[offset + 2] = baseAmp(i) * steepness
    params[offset + 3] = waveNumber(i)
    params[offset + 4] = baseQ(i) * stackScale
    params[offset + 5] = omega(i)
  }
  return params
}

export function wrapTime(elapsed: number): number {
  if (WAVE_LOOP_PERIOD <= 0) return 0
  return fposmod(elapsed, WAVE_LOOP_PERIOD)
}

export function effectiveSeaState(baseSeaState: number, overrideValue: number): number {
  if (overrideValue >= 0) return overrideValue
  return baseSeaState
}

function forwardOffset(params: Float64Array, x0: number, z0: number, wrappedT: number): Vec3 {
  let dispX = 0
  let dispY = 0
  let dispZ = 0
  for (let i = 0; i < WAVE_COUNT; i++) {
    const offset = i * PARAM_STRIDE
    const dirX = params[offset] ?? 0
    const dirZ = params[offset + 1] ?? 0
    const amp = params[offset + 2] ?? 0
    const k = params[offset + 3] ?? 0
    const q = params[offset + 4] ?? 0
    const w = params[offset + 5] ?? 0
    const theta = k * (dirX * x0 + dirZ * z0) - w * wrappedT
    const qa = q * amp
    const cosTheta = Math.cos(theta)
    dispX += qa * dirX * cosTheta
    dispY += amp * Math.sin(theta)
    dispZ += qa * dirZ * cosTheta
  }
  return vec3(dispX, dispY, dispZ)
}

/** Forward Gerstner displacement: the surface point reached by the undisplaced (x0, z0). */
export function evalForward(x0: number, z0: number, wrappedT: number, seaState: number): Vec3 {
  const offset = forwardOffset(buildParams(seaState), x0, z0, wrappedT)
  return vec3(x0 + offset.x, offset.y, z0 + offset.z)
}

/**
 * fp1+nr2 horizontal inversion: one cosine-only fixed-point pass, then two Newton-Raphson
 * steps on the 2x2 Gerstner Jacobian. Returns the undisplaced (x0, z0) reaching (x, z).
 */
function invert(params: Float64Array, x: number, z: number, wrappedT: number): Vec2 {
  let px = x
  let pz = z
  let dispX = 0
  let dispZ = 0
  for (let i = 0; i < WAVE_COUNT; i++) {
    const offset = i * PARAM_STRIDE
    const dirX = params[offset] ?? 0
    const dirZ = params[offset + 1] ?? 0
    const amp = params[offset + 2] ?? 0
    const k = params[offset + 3] ?? 0
    const q = params[offset + 4] ?? 0
    const w = params[offset + 5] ?? 0
    const theta = k * (dirX * x + dirZ * z) - w * wrappedT
    const qa = q * amp
    const cosTheta = Math.cos(theta)
    dispX += qa * dirX * cosTheta
    dispZ += qa * dirZ * cosTheta
  }
  px = x - dispX
  pz = z - dispZ

  for (let step = 0; step < NEWTON_STEPS; step++) {
    dispX = 0
    dispZ = 0
    let sxx = 0
    let sxz = 0
    let szz = 0
    for (let i = 0; i < WAVE_COUNT; i++) {
      const offset = i * PARAM_STRIDE
      const dirX = params[offset] ?? 0
      const dirZ = params[offset + 1] ?? 0
      const amp = params[offset + 2] ?? 0
      const k = params[offset + 3] ?? 0
      const q = params[offset + 4] ?? 0
      const w = params[offset + 5] ?? 0
      const theta = k * (dirX * px + dirZ * pz) - w * wrappedT
      const sinTheta = Math.sin(theta)
      const cosTheta = Math.cos(theta)
      const qa = q * amp
      const qak = qa * k
      dispX += qa * dirX * cosTheta
      dispZ += qa * dirZ * cosTheta
      sxx += qak * dirX * dirX * sinTheta
      sxz += qak * dirX * dirZ * sinTheta
      szz += qak * dirZ * dirZ * sinTheta
    }
    const j00 = 1 - sxx
    const j01 = -sxz
    const j11 = 1 - szz
    const det = j00 * j11 - j01 * j01
    if (det >= NEWTON_MIN_DET) {
      const fx = px + dispX - x
      const fz = pz + dispZ - z
      px -= (j11 * fx - j01 * fz) / det
      pz -= (-j01 * fx + j00 * fz) / det
    }
  }
  return vec2(px, pz)
}

/** Height and orbital velocity at the undisplaced (px, pz), in one pass over the table. */
function heightVelocity(
  params: Float64Array,
  px: number,
  pz: number,
  wrappedT: number,
  out: WaveSample,
): void {
  let height = 0
  let velX = 0
  let velY = 0
  let velZ = 0
  for (let i = 0; i < WAVE_COUNT; i++) {
    const offset = i * PARAM_STRIDE
    const dirX = params[offset] ?? 0
    const dirZ = params[offset + 1] ?? 0
    const amp = params[offset + 2] ?? 0
    const k = params[offset + 3] ?? 0
    const q = params[offset + 4] ?? 0
    const w = params[offset + 5] ?? 0
    const theta = k * (dirX * px + dirZ * pz) - w * wrappedT
    const sinTheta = Math.sin(theta)
    const cosTheta = Math.cos(theta)
    const qa = q * amp
    height += amp * sinTheta
    velX += qa * dirX * w * sinTheta
    velY -= amp * w * cosTheta
    velZ += qa * dirZ * w * sinTheta
  }
  out.height = height
  out.velocity.x = velX
  out.velocity.y = velY
  out.velocity.z = velZ
}

/** Analytical normal = cross(dP/dz0, dP/dx0), pointing up on unbroken water. */
function normalAt(params: Float64Array, px: number, pz: number, wrappedT: number): Vec3 {
  const tangentX = vec3(1, 0, 0)
  const tangentZ = vec3(0, 0, 1)
  for (let i = 0; i < WAVE_COUNT; i++) {
    const offset = i * PARAM_STRIDE
    const dirX = params[offset] ?? 0
    const dirZ = params[offset + 1] ?? 0
    const amp = params[offset + 2] ?? 0
    const k = params[offset + 3] ?? 0
    const q = params[offset + 4] ?? 0
    const w = params[offset + 5] ?? 0
    const theta = k * (dirX * px + dirZ * pz) - w * wrappedT
    const sinTheta = Math.sin(theta)
    const cosTheta = Math.cos(theta)
    const ampK = amp * k
    const qAmpK = q * ampK
    tangentX.x -= qAmpK * dirX * dirX * sinTheta
    tangentX.y += ampK * dirX * cosTheta
    tangentX.z -= qAmpK * dirX * dirZ * sinTheta
    tangentZ.x -= qAmpK * dirX * dirZ * sinTheta
    tangentZ.y += ampK * dirZ * cosTheta
    tangentZ.z -= qAmpK * dirZ * dirZ * sinTheta
  }
  const normal = vec3(
    tangentZ.y * tangentX.z - tangentZ.z * tangentX.y,
    tangentZ.z * tangentX.x - tangentZ.x * tangentX.z,
    tangentZ.x * tangentX.y - tangentZ.y * tangentX.x,
  )
  if (lengthSqVec3(normal) < 0.000001) return vec3(0, 1, 0)
  return normalizeVec3(normal)
}

/**
 * Height + orbital velocity above world (x, z) from a prebuilt wave table. Skips the unused
 * analytical normal, so the eight buoyancy probes and the buoys stay cheap every tick.
 */
export function sampleFast(
  params: Float64Array,
  x: number,
  z: number,
  wrappedT: number,
  out: WaveSample,
): void {
  const inverted = invert(params, x, z, wrappedT)
  heightVelocity(params, inverted.x, inverted.y, wrappedT, out)
}

/** Full surface sample (height, orbital velocity and analytical normal) from the sea state. */
export function sampleSurface(
  x: number,
  z: number,
  wrappedT: number,
  seaState: number,
  out: WaveSample,
): void {
  const params = buildParams(seaState)
  const inverted = invert(params, x, z, wrappedT)
  heightVelocity(params, inverted.x, inverted.y, wrappedT, out)
  const normal = normalAt(params, inverted.x, inverted.y, wrappedT)
  out.normal.x = normal.x
  out.normal.y = normal.y
  out.normal.z = normal.z
}

export interface WaveShaderWave {
  /** wN_a = (dir.x, dir.z, effective amp, k). */
  a: Vec4
  /** wN_b = (effective Q, omega). */
  b: Vec2
}

export interface WaveShaderDetail {
  /** dN = (dir.x, dir.z, slope, k). */
  d: Vec4
  omega: number
}

export interface WaveShaderPayload {
  w0_a: Vec4
  w0_b: Vec2
  w1_a: Vec4
  w1_b: Vec2
  w2_a: Vec4
  w2_b: Vec2
  w3_a: Vec4
  w3_b: Vec2
  w4_a: Vec4
  w4_b: Vec2
  w5_a: Vec4
  w5_b: Vec2
  d0: Vec4
  d1: Vec4
  d2: Vec4
  d_omega: Vec3
  mottle_omega: number
  foam_omega: number
  waves: WaveShaderWave[]
  details: WaveShaderDetail[]
  dOmega: Vec3
  mottleOmega: number
  foamOmega: number
  /** Flat uniform map keyed exactly like the Godot ocean shader params. */
  uniforms: Record<string, Vec4 | Vec2 | Vec3 | number>
}

/**
 * Uniform payload for the ocean shader: `wN_a = (dir.x, dir.z, effective amp, k)`,
 * `wN_b = (effective Q, omega)`. `details` are the cosmetic detail waves
 * (dir.x, dir.z, slope, k) and `dOmega` carries their exact angular frequencies.
 */
export function buildWaveShaderPayload(seaState: number): WaveShaderPayload {
  const steepness = clamp(seaState, 0, MAX_STEEPNESS)
  const stackScale = qScale(seaState)
  const waves: WaveShaderWave[] = []
  const waveA: Vec4[] = []
  const waveB: Vec2[] = []
  for (let i = 0; i < WAVE_COUNT; i++) {
    const waveDir = dir(i)
    const amp = baseAmp(i) * steepness
    const a = vec4(waveDir.x, waveDir.y, amp, waveNumber(i))
    const b = vec2(baseQ(i) * stackScale, omega(i))
    waveA.push(a)
    waveB.push(b)
    waves.push({ a, b })
  }
  const detailSteepness = Math.min(steepness, DETAIL_STEEPNESS_CAP)
  const dOmega = vec3(
    harmonicOmega(DETAIL_HARMONICS[0] ?? 0),
    harmonicOmega(DETAIL_HARMONICS[1] ?? 0),
    harmonicOmega(DETAIL_HARMONICS[2] ?? 0),
  )
  const details: WaveShaderDetail[] = []
  const detailD: Vec4[] = []
  for (let j = 0; j < DETAIL_HARMONICS.length; j++) {
    const detailDir = DETAIL_DIRS[j]
    const detailSlope = DETAIL_SLOPES[j]
    if (!detailDir || detailSlope === undefined) continue
    const dWave = harmonicOmega(DETAIL_HARMONICS[j] ?? 0)
    const d = vec4(
      detailDir.x,
      detailDir.y,
      detailSlope * detailSteepness,
      (dWave * dWave) / GRAVITY,
    )
    detailD.push(d)
    details.push({ d, omega: dWave })
  }
  const mottleOmega = harmonicOmega(MOTTLE_HARMONIC)
  const foamOmega = harmonicOmega(FOAM_HARMONIC)
  const payload: WaveShaderPayload = {
    w0_a: waveA[0] ?? vec4(),
    w0_b: waveB[0] ?? vec2(),
    w1_a: waveA[1] ?? vec4(),
    w1_b: waveB[1] ?? vec2(),
    w2_a: waveA[2] ?? vec4(),
    w2_b: waveB[2] ?? vec2(),
    w3_a: waveA[3] ?? vec4(),
    w3_b: waveB[3] ?? vec2(),
    w4_a: waveA[4] ?? vec4(),
    w4_b: waveB[4] ?? vec2(),
    w5_a: waveA[5] ?? vec4(),
    w5_b: waveB[5] ?? vec2(),
    d0: detailD[0] ?? vec4(),
    d1: detailD[1] ?? vec4(),
    d2: detailD[2] ?? vec4(),
    d_omega: dOmega,
    mottle_omega: mottleOmega,
    foam_omega: foamOmega,
    waves,
    details,
    dOmega,
    mottleOmega,
    foamOmega,
    uniforms: {
      w0_a: waveA[0] ?? vec4(),
      w0_b: waveB[0] ?? vec2(),
      w1_a: waveA[1] ?? vec4(),
      w1_b: waveB[1] ?? vec2(),
      w2_a: waveA[2] ?? vec4(),
      w2_b: waveB[2] ?? vec2(),
      w3_a: waveA[3] ?? vec4(),
      w3_b: waveB[3] ?? vec2(),
      w4_a: waveA[4] ?? vec4(),
      w4_b: waveB[4] ?? vec2(),
      w5_a: waveA[5] ?? vec4(),
      w5_b: waveB[5] ?? vec2(),
      d0: detailD[0] ?? vec4(),
      d1: detailD[1] ?? vec4(),
      d2: detailD[2] ?? vec4(),
      d_omega: dOmega,
      mottle_omega: mottleOmega,
      foam_omega: foamOmega,
    },
  }
  return payload
}
