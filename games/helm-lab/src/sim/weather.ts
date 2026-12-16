// A travelling field in metres and simulation seconds. The ship, distant clouds,
// water and wildlife can all sample it without consuming a shared RNG stream.
import { clamp, degToRad, fposmod, lerp, smoothstep } from './math.ts'
import type { ScenarioSpec } from './types.ts'

export const WEATHER_MODES = ['auto', 'clear', 'cloudy', 'shower', 'mist', 'storm'] as const
export type WeatherMode = (typeof WEATHER_MODES)[number]
type Sky = Exclude<WeatherMode, 'auto'>
export const DAY_SECONDS = 660
export const LUNAR_DAYS = 8
const START_HOUR = 11
const MOONLIGHT_HOUR = 22
export const FRONT_SPEED = 10

export function unitHash(seed: number, index: number): number {
  let n = Math.imul(index, 0x9e3779b1) ^ seed
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function noise(seed: number, u: number): number {
  const i = Math.floor(u)
  return lerp(unitHash(seed, i), unitHash(seed, i + 1), smoothstep(0, 1, u - i))
}

export function gustFactor(elapsed: number, seed = 1): number {
  const slow = noise(seed, elapsed / 13.7)
  const fast = noise(seed ^ 0x45d9, elapsed / 4.8)
  return 1 + smoothstep(0, 5, elapsed) * ((slow - 0.5) * 0.19 + (fast - 0.5) * 0.095)
}

// Event weights. Time inside rain also depends on where the captain sails.
export function weatherKind(p: number): Sky {
  if (p < 0.45) return 'clear'
  if (p < 0.7) return 'cloudy'
  if (p < 0.85) return 'shower'
  if (p < 0.93) return 'mist'
  return 'storm'
}

const SKY: Record<Sky, { cloud: number; rain: number; mist: number; storm: number; wind: number }> =
  {
    clear: { cloud: 0.04, rain: 0, mist: 0, storm: 0, wind: 1 },
    cloudy: { cloud: 0.49, rain: 0, mist: 0, storm: 0, wind: 1.015 },
    shower: { cloud: 0.76, rain: 0.68, mist: 0.22, storm: 0, wind: 1.055 },
    mist: { cloud: 0.38, rain: 0, mist: 1, storm: 0, wind: 0.88 },
    storm: { cloud: 1, rain: 1, mist: 0.46, storm: 1, wind: 1.17 },
  }
export class WeatherSample {
  kind: Sky = 'clear'
  cloud = 0
  rain = 0
  mist = 0
  storm = 0
  gust = 0
  windScale = 1
  windToDeg = 0
  hour = 12
  moonPhase = 0
  flash = 0
  lightningId = -1
  lightningBearing = 0
  thunderDelay = 0
}

export class Weather {
  readonly local = new WeatherSample()
  mode: WeatherMode = 'auto'
  fixedHour: number | null = null
  readonly east: number
  readonly south: number
  private readonly phase: number
  private readonly firstMoon: number
  constructor(
    readonly seed: number,
    private readonly scenario: ScenarioSpec,
  ) {
    const angle = degToRad(scenario.windToDeg)
    this.east = Math.sin(angle)
    this.south = -Math.cos(angle)
    this.firstMoon = Math.floor(unitHash(seed, 7) * LUNAR_DAYS)
    this.phase = unitHash(seed, 237) * 6.283
  }

  private event(i: number): Sky {
    if (this.mode !== 'auto') return this.mode
    if (this.scenario.id === 'squall-waves') return 'storm'
    if (i === 0) return 'clear'
    // Pair draws on opposite sides of the distribution. Each remains
    // uniform, but we avoid long runs of identical skies on a short sail.
    const pair = Math.floor((i - 1) / 2)
    const draw = unitHash(this.seed ^ 0xc70a, pair * 2 + 1)
    const offset = 0.45 + 0.1 * unitHash(this.seed ^ 0x37e, pair)
    return weatherKind(i % 2 === 0 ? (draw + offset) % 1 : draw)
  }

  // Boundaries travel downwind. Bending each front across its width creates
  // pockets of rain that can miss the ship while still crossing a nearby island.
  sample(x: number, z: number, t: number, out: WeatherSample): WeatherSample {
    const along = x * this.east + z * this.south
    const across = z * this.east - x * this.south
    const bend = Math.sin(across * 0.009 + this.phase)
    const air = t - along / FRONT_SPEED
    const u = (air + 25 + 6 * bend + 4 * Math.sin(air * 0.028 + this.phase)) / 49
    const i = Math.floor(u)
    const f = u - i
    const a = this.event(i - 1),
      b = this.event(i)
    const blend = smoothstep(0, 0.32, f)
    const first = SKY[a],
      second = SKY[b]
    const broken = this.mode === 'auto' && this.scenario.id !== 'squall-waves'
    const band = broken
      ? smoothstep(-0.9, -0.25, Math.sin(across * 0.012 + air * 0.022 + this.phase))
      : 1
    const rain = lerp(first.rain, second.rain, blend) * band
    out.kind = blend < 0.5 ? a : b
    if (band < 0.22 && (out.kind === 'shower' || out.kind === 'storm')) out.kind = 'cloudy'
    out.cloud = lerp(first.cloud, second.cloud, blend) * (1 - 0.34 * (1 - band))
    out.rain = rain
    out.mist = lerp(first.mist, second.mist, blend)
    out.storm = lerp(first.storm, second.storm, blend) * band
    const gust = gustFactor(t, this.seed)
    const patch = noise(this.seed ^ 0x39c, air / 7.6 + bend * 0.35)
    // A strip of darker water runs 15 m ahead of the pressure change.
    const approach = noise(this.seed ^ 0x39c, (air + 1.5) / 7.6 + bend * 0.35)
    out.gust = clamp((approach - 0.32) * 1.65, 0, 1)
    out.windScale =
      lerp(first.wind, second.wind, blend) * gust +
      smoothstep(0, 6, t) * (0.065 * (patch - 0.5) + 0.068 * out.storm)
    // Most of a tropical storm's drama comes from the sky and sound.
    // Soften the tail above 17 knots. The test squall has its own higher wind setting.
    if (this.scenario.id === 'open-sea' && out.windScale > 1.12) {
      out.windScale = 1.12 + 0.15 * Math.tanh((out.windScale - 1.12) / 0.15)
    }
    if (this.scenario.id === 'squall-waves') out.windScale = gust
    out.windToDeg =
      this.scenario.windToDeg + (noise(this.seed ^ 0xab3, t / 24) - 0.5) * 10 * smoothstep(5, 21, t)
    const hours = START_HOUR + (t * 24) / DAY_SECONDS
    out.hour = this.fixedHour ?? hours % 24
    // Use unwrapped time so midnight never restarts the phase. Fixed light
    // previews hold the corresponding hour of the voyage's first night.
    const lunarHour = this.fixedHour === null ? hours : out.hour + (out.hour < 6 ? 24 : 0)
    out.moonPhase = fposmod((this.firstMoon + (lunarHour - MOONLIGHT_HOUR) / 24) / LUNAR_DAYS, 1)
    // A brief, single glow, followed by thunder scheduled on the same clock.
    const interval = Math.floor(t / 17)
    const strikeTime = interval * 17 + 3 + unitHash(this.seed, interval + 165) * 8
    const age = t - strikeTime
    out.lightningId = out.storm > 0.43 && age >= 0 && age < 0.38 ? interval : -1
    out.lightningBearing = unitHash(this.seed, interval + 745) * Math.PI * 2
    out.thunderDelay = 1.1 + unitHash(this.seed, interval + 311) * 2.6
    out.flash = out.lightningId < 0 ? 0 : out.storm * (1 - smoothstep(0.025, 0.38, age))
    return out
  }
}
