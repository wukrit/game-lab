import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { distanceVec3, lengthVec3, TAU, vec3 } from '../src/sim/math.ts'
import { WaveSample } from '../src/sim/types.ts'
import {
  BASE_AMPS,
  BASE_QS,
  baseAmp,
  baseQ,
  buildParams,
  buildWaveShaderPayload,
  DETAIL_DIRS,
  DETAIL_HARMONICS,
  DETAIL_SLOPES,
  DIRS,
  dir,
  effectiveAmp,
  evalForward,
  FOAM_HARMONIC,
  HARMONICS,
  harmonic,
  harmonicOmega,
  JACOBIAN_LIMIT,
  MAX_STEEPNESS,
  MOTTLE_HARMONIC,
  omega,
  PARAM_STRIDE,
  PENNANT_HARMONICS,
  qScale,
  SAIL_FLUTTER_HARMONIC,
  sampleFast,
  sampleSurface,
  WAVE_COUNT,
  WAVE_LOOP_PERIOD,
  wavelength,
  waveNumber,
  wrapTime,
} from '../src/sim/waves.ts'

/**
 * Port of `games/helm-lab/tests/pure/test_waves.gd`: the pinned JONSWAP table and exact
 * deep-water harmonics, the exact 120 s loop wrap, the fp1+nr2 surface inversion against the
 * forward displacement, the packed fast sampler against the full sampler, the Jacobian
 * steepness clamp, finite outputs at both sea extremes and the shader uniform payload.
 */

function near(actual: number, expected: number, eps: number, label: string): void {
  expect(
    Math.abs(actual - expected),
    `${label} (got ${actual} expected ${expected})`,
  ).toBeLessThanOrEqual(eps)
}

function at<T>(items: readonly T[], index: number, label: string): T {
  const value = items[index]
  if (value === undefined) throw new Error(`${label}: missing index ${index}`)
  return value
}

/** Any cosmetic rate must sit on an exact integer harmonic of the 120 s loop. */
function expectHarmonic(omegaValue: number, label: string): void {
  const h = (omegaValue * WAVE_LOOP_PERIOD) / TAU
  near(h, Math.round(h), 0.000001, `${label} is an exact loop harmonic`)
}

describe('helm-lab waves', () => {
  test('pinned JONSWAP constants, harmonics and dispersion', () => {
    near(WAVE_LOOP_PERIOD, 120, 0, 'wave loop period is 120 s')
    expect(WAVE_COUNT, 'the sea is six JONSWAP components').toBe(6)
    near(MAX_STEEPNESS, 2.5, 0, 'steepness clamps at 2.5')
    near(JACOBIAN_LIMIT, 0.7, 0, 'the Jacobian limit is 0.70')

    const harmonics = [23, 26, 29, 33, 38, 44]
    const dirs = [
      { x: 0.860162, y: 0.510021 },
      { x: 0.927184, y: 0.374607 },
      { x: 0.766044, y: 0.642788 },
      { x: -0.348957, y: 0.937139 },
      { x: 0.990268, y: 0.139173 },
      { x: 0.451232, y: -0.892407 },
    ]
    const amps = [0.4, 0.26, 0.18, 0.12, 0.08, 0.05]
    const qs = [1.4, 1.3, 1.2, 1.1, 1.0, 0.9]
    for (let i = 0; i < WAVE_COUNT; i++) {
      const h = at(harmonics, i, 'harmonics')
      expect(harmonic(i), `wave ${i} uses harmonic ${h}`).toBe(h)
      const w = omega(i)
      near(w, (h * TAU) / 120, 0.0000001, `wave ${i} omega is its harmonic`)
      near(harmonicOmega(h), w, 0.0000001, `wave ${i} omega comes from harmonicOmega`)
      const expectedDir = at(dirs, i, 'dirs')
      near(dir(i).x, expectedDir.x, 0.000001, `wave ${i} direction x is pinned`)
      near(dir(i).y, expectedDir.y, 0.000001, `wave ${i} direction z is pinned`)
      near(lengthVec2(dir(i)), 1, 0.00001, `wave ${i} direction is normalized`)
      near(baseAmp(i), at(amps, i, 'amps'), 0, `wave ${i} base amplitude is pinned`)
      near(baseQ(i), at(qs, i, 'qs'), 0, `wave ${i} base steepness is pinned`)
      near(waveNumber(i), (w * w) / 9.81, 0.0000001, `wave ${i} k = omega^2 / g`)
      near(waveNumber(i) * wavelength(i), TAU, 0.000001, `wave ${i} k * L = TAU`)
      near(
        wavelength(i),
        (TAU * 9.81) / (w * w),
        0.000001,
        `wave ${i} wavelength follows deep-water dispersion`,
      )
    }
    near(effectiveAmp(0, 1), 0.4, 0, 'sea state 1 uses the base amplitude')
    near(effectiveAmp(0, 10), 0.4 * 2.5, 0, 'sea state clamps at 2.5')
    near(harmonicOmega(56), (56 * TAU) / 120, 0.0000001, 'detail harmonics share the loop')
    near(qScale(0), 1, 0, 'flat water needs no steepness clamp')
    near(qScale(1), 1, 0, 'sea state 1 needs no steepness clamp')
    expect(qScale(MAX_STEEPNESS), 'the steepest sea damps the stacked Q').toBeLessThan(1)
    expect(qScale(MAX_STEEPNESS), 'the steepest sea keeps a usable Q').toBeGreaterThan(0)
    let stacked = 0
    for (let i = 0; i < WAVE_COUNT; i++) {
      stacked += baseQ(i) * qScale(MAX_STEEPNESS) * waveNumber(i) * baseAmp(i) * MAX_STEEPNESS
    }
    near(stacked, JACOBIAN_LIMIT, 0.0000001, 'the stacked Jacobian sits on the 0.70 limit')
    near(at(DETAIL_SLOPES, 0, 'slopes'), 0.045, 0, 'detail wave 0 slope is pinned')
    near(at(DETAIL_SLOPES, 1, 'slopes'), 0.04, 0, 'detail wave 1 slope is pinned')
    near(at(DETAIL_SLOPES, 2, 'slopes'), 0.035, 0, 'detail wave 2 slope is pinned')
    near(at(BASE_AMPS, 0, 'amps'), 0.4, 0, 'base amp table matches accessor')
    near(at(BASE_QS, 0, 'qs'), 1.4, 0, 'base Q table matches accessor')
    near(at(HARMONICS, 0, 'harmonics'), 23, 0, 'harmonic table matches accessor')
    near(at(DIRS, 0, 'dirs').x, 0.860162, 0, 'direction table matches accessor')
  })

  test('the wave field repeats every 120 s exactly', () => {
    near(wrapTime(3.25), 3.25, 0.0000001, 'wrap keeps small times')
    near(wrapTime(120 * 50 + 3.25), 3.25, 0.00001, 'wrap folds 50 wave loops')
    near(wrapTime(-1), 119, 0.00001, 'wrap folds negative time')
    const early = evalForward(3, -7, wrapTime(3.25), 1)
    const late = evalForward(3, -7, wrapTime(3.25 + 120 * 50), 1)
    expect(distanceVec3(early, late), 'the wave field repeats every 120 s').toBeLessThan(0.001)
  })

  test('ocean shader payload carries the six waves and three details', () => {
    const payload = buildWaveShaderPayload(1)
    for (let i = 0; i < WAVE_COUNT; i++) {
      expect(Object.hasOwn(payload.uniforms, `w${i}_a`), `shader payload has w${i}_a`).toBe(true)
      expect(Object.hasOwn(payload.uniforms, `w${i}_b`), `shader payload has w${i}_b`).toBe(true)
    }
    const a0 = payload.w0_a
    const b0 = payload.w0_b
    near(a0.x, dir(0).x, 0.000001, 'shader w0 dir x')
    near(a0.y, dir(0).y, 0.000001, 'shader w0 dir z')
    near(a0.z, effectiveAmp(0, 1), 0.000001, 'shader w0 effective amplitude')
    near(a0.w, waveNumber(0), 0.000001, 'shader w0 wave number')
    near(b0.x, baseQ(0), 0.000001, 'shader w0 effective Q')
    near(b0.y, omega(0), 0.000001, 'shader w0 omega')
    expect(
      Object.hasOwn(payload.uniforms, 'd0') &&
        Object.hasOwn(payload.uniforms, 'd1') &&
        Object.hasOwn(payload.uniforms, 'd2'),
      'shader payload has d0..d2',
    ).toBe(true)
    expect(Object.hasOwn(payload.uniforms, 'd_omega'), 'shader payload has d_omega').toBe(true)
    const d0 = payload.d0
    const d1 = payload.d1
    const d2 = payload.d2
    near(d0.x, at(DETAIL_DIRS, 0, 'detail dirs').x, 0.000001, 'shader d0 dir x')
    near(d0.y, at(DETAIL_DIRS, 0, 'detail dirs').y, 0.000001, 'shader d0 dir z')
    near(d0.z, at(DETAIL_SLOPES, 0, 'slopes'), 0.000001, 'shader d0 slope at sea state 1')
    const w0 = harmonicOmega(at(DETAIL_HARMONICS, 0, 'detail harmonics'))
    near(d0.w, (w0 * w0) / 9.81, 0.000001, 'shader d0 wave number is dispersive')
    near(d1.z, at(DETAIL_SLOPES, 1, 'slopes'), 0.000001, 'shader d1 slope at sea state 1')
    near(d2.z, at(DETAIL_SLOPES, 2, 'slopes'), 0.000001, 'shader d2 slope at sea state 1')
    const steep = buildWaveShaderPayload(9)
    near(
      steep.d0.z,
      at(DETAIL_SLOPES, 0, 'slopes') * 1.5,
      0.000001,
      'detail slopes saturate at steepness 1.5',
    )
  })

  test('fp1+nr2 inversion recovers the forward height within 1 cm', () => {
    const sample = new WaveSample()
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 4; j++) {
        const x0 = -12 + i * 6
        const z0 = -9 + j * 6
        const forward = evalForward(x0, z0, 7.5, 1)
        sampleSurface(forward.x, forward.z, 7.5, 1, sample)
        near(sample.height, forward.y, 0.01, 'fp1+nr2 inversion recovers the forward height')
        near(lengthVec3(sample.normal), 1, 0.0001, 'analytical normal is unit length')
        expect(sample.normal.y, 'analytical normal points up on unbroken water').toBeGreaterThan(
          0.1,
        )
        expect(Number.isNaN(sample.velocity.y), 'surface velocity is finite').toBe(false)
        const steepForward = evalForward(x0, z0, 7.5, 2.5)
        sampleSurface(steepForward.x, steepForward.z, 7.5, 2.5, sample)
        near(sample.height, steepForward.y, 0.02, 'inversion holds in a steep squall')
      }
    }
  })

  test('packed fast sampler matches the full sampler to 1e-9', () => {
    const full = new WaveSample()
    const fast = new WaveSample()
    const presetNormal = vec3(0.5, 0.5, Math.SQRT1_2)
    for (const state of [1, 2.5]) {
      const params = buildParams(state)
      expect(params.length, 'packed table holds six stride-6 entries').toBe(
        WAVE_COUNT * PARAM_STRIDE,
      )
      for (let i = 0; i < 9; i++) {
        for (let j = 0; j < 9; j++) {
          const x = -44 + i * 11
          const z = -44 + j * 11
          sampleSurface(x, z, 21.5, state, full)
          fast.normal = presetNormal
          sampleFast(params, x, z, 21.5, fast)
          near(fast.height, full.height, 0.000000001, 'fast height matches the full sample')
          near(fast.velocity.x, full.velocity.x, 0.000000001, 'fast vx matches the full sample')
          near(fast.velocity.y, full.velocity.y, 0.000000001, 'fast vy matches the full sample')
          near(fast.velocity.z, full.velocity.z, 0.000000001, 'fast vz matches the full sample')
          expect(fast.normal, "sampleFast leaves the caller's normal alone").toBe(presetNormal)
        }
      }
    }
  })

  test('every cosmetic rate is an exact harmonic of the loop', () => {
    for (let i = 0; i < WAVE_COUNT; i++) expectHarmonic(omega(i), `wave ${i} omega`)
    const payload = buildWaveShaderPayload(1)
    const dOmega = payload.d_omega
    near(
      dOmega.x,
      harmonicOmega(at(DETAIL_HARMONICS, 0, 'detail harmonics')),
      0.000001,
      'detail wave 0 omega is its exact harmonic',
    )
    near(
      dOmega.y,
      harmonicOmega(at(DETAIL_HARMONICS, 1, 'detail harmonics')),
      0.000001,
      'detail wave 1 omega is its exact harmonic',
    )
    near(
      dOmega.z,
      harmonicOmega(at(DETAIL_HARMONICS, 2, 'detail harmonics')),
      0.000001,
      'detail wave 2 omega is its exact harmonic',
    )
    expectHarmonic(payload.mottle_omega, 'mottle omega')
    expectHarmonic(payload.foam_omega, 'foam omega')
    expectHarmonic(harmonicOmega(SAIL_FLUTTER_HARMONIC), 'sail flutter omega')
    expectHarmonic(harmonicOmega(MOTTLE_HARMONIC), 'mottle constant omega')
    expectHarmonic(harmonicOmega(FOAM_HARMONIC), 'foam constant omega')
    expectHarmonic(harmonicOmega(at(DETAIL_HARMONICS, 0, 'detail harmonics')), 'detail constant 0')
    expectHarmonic(harmonicOmega(at(DETAIL_HARMONICS, 1, 'detail harmonics')), 'detail constant 1')
    expectHarmonic(harmonicOmega(at(DETAIL_HARMONICS, 2, 'detail harmonics')), 'detail constant 2')
    expect(PENNANT_HARMONICS.length, 'the pennant has two sway harmonics').toBe(2)
    for (let i = 0; i < PENNANT_HARMONICS.length; i++) {
      expectHarmonic(
        harmonicOmega(at(PENNANT_HARMONICS, i, 'pennant harmonics')),
        `pennant sway ${i} omega`,
      )
    }
  })

  test('the Gerstner Jacobian clamps at 0.70 without inflating Q', () => {
    const payload = buildWaveShaderPayload(2.5)
    let jacobian = 0
    for (let i = 0; i < WAVE_COUNT; i++) {
      const a = payload.waves[i]?.a
      const b = payload.waves[i]?.b
      if (!a || !b) throw new Error(`missing wave ${i}`)
      jacobian += b.x * a.w * a.z
    }
    expect(
      jacobian,
      `the Gerstner Jacobian never exceeds 0.70 (got ${jacobian})`,
    ).toBeLessThanOrEqual(JACOBIAN_LIMIT + 0.00001)
    expect(jacobian, 'the steepest sea actually reaches the limit').toBeGreaterThan(
      JACOBIAN_LIMIT - 0.0001,
    )
    expect(qScale(2.5), 'steepness scaling never inflates Q').toBeLessThanOrEqual(1)
    near(buildWaveShaderPayload(0).w0_a.z, 0, 0, 'flat water zeroes the effective amplitude')
    near(qScale(0), 1, 0, 'flat water needs no steepness clamp')
  })

  test('surface samples stay finite at both sea extremes', () => {
    const sample = new WaveSample()
    for (const state of [0, 1, 2.5]) {
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 7; j++) {
          const x = -60 + i * 20
          const z = -60 + j * 20
          sampleSurface(x, z, 63.75, state, sample)
          expect(
            Number.isNaN(sample.height) || !Number.isFinite(sample.height),
            'height finite',
          ).toBe(false)
          expect(Number.isNaN(sample.normal.y), 'normal is finite').toBe(false)
          expect(Number.isNaN(sample.velocity.x), 'velocity is finite').toBe(false)
        }
      }
    }
  })

  // The GDScript suite greps ocean/sail/pennant .gdshader files for a literal u_time multiplier.
  // This port carries the same contract in TS: every clock multiplier must be an omega uniform
  // derived from an exact integer harmonic of TAU / 120 s, never a numeric literal.
  test('shader sources scale uTime only by exact loop harmonics', () => {
    const shaderDir = new URL('../src/shaders/', import.meta.url)
    const literalMultipliers = [
      /(?<![\w.])uTime\s*\.\s*mul\s*\(\s*[-+]?(?:\d|\.\d)/g,
      /(?<![\w.])\d+(?:\.\d+)?\s*\*\s*uTime/g,
    ]
    const uniformMultipliers = [
      /uTime\s*\.\s*mul\s*\(\s*([A-Za-z_][\w.]*)\s*\)/g,
      /([A-Za-z_][\w.]*)\s*\.\s*mul\s*\(\s*uTime\s*\)/g,
    ]
    let totalUsages = 0
    for (const name of ['ocean', 'sail', 'pennant'] as const) {
      const source = readFileSync(new URL(`${name}.ts`, shaderDir), 'utf8')
      expect(source.includes('uTime'), `${name} has a uTime uniform`).toBe(true)
      for (const regex of literalMultipliers) {
        expect(
          [...source.matchAll(regex)].length,
          `${name} must not multiply uTime by a numeric literal`,
        ).toBe(0)
      }
      let usages = 0
      for (const regex of uniformMultipliers) usages += [...source.matchAll(regex)].length
      expect(usages, `${name} drives the clock through omega uniforms`).toBeGreaterThan(0)
      totalUsages += usages
    }
    expect(totalUsages, 'all three shaders animate on the sim clock').toBeGreaterThanOrEqual(3)

    const sail = readFileSync(new URL('sail.ts', shaderDir), 'utf8')
    expect(
      /const FLUTTER_OMEGA = \(267 \* \(Math\.PI \* 2\)\) \/ 120/.test(sail),
      'sail flutter is harmonic 267 of TAU / 120 s',
    ).toBe(true)
    const pennant = readFileSync(new URL('pennant.ts', shaderDir), 'utf8')
    expect(
      /const OMEGA_A = \(211 \* \(Math\.PI \* 2\)\) \/ 120/.test(pennant),
      'pennant flap is harmonic 211 of TAU / 120 s',
    ).toBe(true)
    expect(
      /const OMEGA_B = \(337 \* \(Math\.PI \* 2\)\) \/ 120/.test(pennant),
      'pennant shiver is harmonic 337 of TAU / 120 s',
    ).toBe(true)
    const ocean = readFileSync(new URL('ocean.ts', shaderDir), 'utf8')
    for (const token of ['uDetailOmega', 'uMottleOmega', 'uFoamOmega', 'uSurfOmega']) {
      expect(ocean.includes(token), `ocean drives uTime through ${token}`).toBe(true)
    }
  })
})

function lengthVec2(v: { x: number; y: number }): number {
  return Math.sqrt(v.x * v.x + v.y * v.y)
}
