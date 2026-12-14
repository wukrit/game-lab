import type { ResourceScope } from '@lab/core'
import { float, texture, uniform } from 'three/tsl'
import {
  type Color,
  DataTexture,
  type DirectionalLight,
  type HemisphereLight,
  LinearFilter,
  type Node,
  Vector2,
  Vector3,
} from 'three/webgpu'
import { smoothstep } from '../sim/math.ts'
import { FRONT_SPEED, unitHash, type Weather, WeatherSample } from '../sim/weather.ts'
import { createFogUniforms, FOG_DENSITY, FOG_LIGHT_ENERGY, linearColor } from './fog.ts'
import type { OceanUniforms } from './ocean.ts'
import type { SkyHandle } from './sky.ts'

// A low-frequency map for the whole view. One sample gives every material the
// same patch of sky. Grid snapping keeps the field still while the camera pans.
const SIZE = 64,
  STEP = 14
export function createAtmosphere(scope: ResourceScope, weather: Weather) {
  const bytes = new Uint8Array(SIZE * SIZE * 4)
  const map = scope.track(new DataTexture(bytes, SIZE, SIZE))
  map.minFilter = map.magFilter = LinearFilter
  const origin = uniform(new Vector2())
  const fog = createFogUniforms()
  const wind = uniform(new Vector3())
  const night = uniform(0),
    sunset = uniform(0),
    wet = uniform(0),
    flash = uniform(0),
    clock = uniform(0),
    rain = uniform(0)
  const sample = new WeatherSample()
  const phase = unitHash(weather.seed, 184) * Math.PI * 2
  let next = -1,
    mode = ''
  const at = (xz: Node<'vec2'>) =>
    texture(
      map,
      xz
        .sub(origin)
        .div(SIZE * STEP)
        .add(0.5),
    ).level(float(0))
  function updateField(x: number, z: number, t: number) {
    if (t < next && mode === weather.mode) return
    mode = weather.mode
    next = t + 0.2
    const center = origin.value.set(Math.round(x / STEP) * STEP, Math.round(z / STEP) * STEP)
    let k = 0
    for (let j = 0; j < SIZE; j++)
      for (let i = 0; i < SIZE; i++) {
        const wx = center.x + (i + 0.5 - SIZE / 2) * STEP,
          wz = center.y + (j + 0.5 - SIZE / 2) * STEP
        weather.sample(wx, wz, t, sample)
        // Broken shadows within a front continue crossing islands and
        // sea even during a long stretch of fair weather.
        const a = wx - weather.east * t * FRONT_SPEED
        const b = wz - weather.south * t * FRONT_SPEED
        const lobe =
          Math.sin(a * 0.051 + phase) + Math.cos(b * 0.061) + 0.53 * Math.sin(a * 0.081 + b * 0.044)
        const shade = smoothstep(0.39, 1.75, lobe)
        bytes[k++] = Math.round((sample.cloud + (1 - sample.cloud) * 0.32 * shade) * 255)
        bytes[k++] = Math.round(sample.rain * 255)
        bytes[k++] = Math.round(sample.mist * 255)
        bytes[k++] = Math.round(sample.gust * 255)
      }
    map.needsUpdate = true
  }

  const hues = new Map<number, Vector3>()
  function hue(hex: number) {
    let c = hues.get(hex)
    if (!c) {
      c = linearColor(hex)
      hues.set(hex, c)
    }
    return c
  }
  const tint = new Vector3()
  function setLight(
    color: Color,
    day: number,
    overcast: number,
    amber: number,
    blue: number,
    grey: number,
  ) {
    tint
      .copy(hue(day))
      .lerp(hue(amber), sunset.value)
      .lerp(hue(overcast), grey)
      .lerp(hue(blue), night.value)
    color.setRGB(tint.x, tint.y, tint.z)
  }
  function update(
    x: number,
    z: number,
    t: number,
    sky: SkyHandle,
    sea: OceanUniforms,
    sun: DirectionalLight,
    fill: HemisphereLight,
  ) {
    updateField(x, z, t)
    const w = weather.local
    const dt = Math.max(0, t - clock.value)
    clock.value = t
    wet.value = Math.max(w.rain, wet.value * Math.exp(-dt / 18))
    flash.value = w.flash
    rain.value = w.rain
    const angle = (w.windToDeg * Math.PI) / 180
    wind.value.set(Math.sin(angle), 0, -Math.cos(angle)).multiplyScalar(w.windScale)
    // The sun and moon trade places in the dimmest part of twilight.
    const cycle = ((w.hour - 6) * Math.PI) / 12
    const altitude = Math.sin(cycle)
    const darkness = 1 - smoothstep(-0.29, 0.13, altitude)
    const gold = (1 - smoothstep(0.16, 0.57, Math.abs(altitude))) * (1 - darkness)
    const grey = Math.min(1, w.cloud * 0.54 + w.rain * 0.56 + w.mist * 0.18)
    night.value = darkness
    sunset.value = gold
    // Keep the horizon lighting continuous through both handovers. Slow
    // the moon's early arc so it stays in view over the forward quarter.
    const nightHour = (w.hour + 6) % 24
    const moonArc = smoothstep(0, 4, nightHour) * (1 - smoothstep(4, 12, nightHour))
    const direction = 3.54 - cycle + moonArc
    const y = 0.055 + (altitude >= 0 ? 0.45 : 0.22) * Math.abs(altitude)
    const flat = Math.sqrt(1 - y * y)
    const u = sky.uniforms
    u.uSunDir.value.set(Math.sin(direction) * flat, y, -Math.cos(direction) * flat)
    u.uSunFlat.value.set(Math.sin(direction), -Math.cos(direction))
    sea.uSunDir.value.copy(u.uSunDir.value)

    const horizon = fog.color.value
      .copy(hue(0xb4e5f5))
      .lerp(hue(0xffb57b), gold)
      .lerp(hue(0x637e96), grey)
      .lerp(hue(0xd4e3df), w.mist * (1 - w.rain) * 0.84)
      .lerp(hue(0x334e79), darkness)
      .multiplyScalar(FOG_LIGHT_ENERGY)
      .addScalar(w.flash * 0.18)
    fog.density.value =
      FOG_DENSITY +
      0.0034 * w.rain +
      0.0011 * w.cloud +
      0.008 * w.mist * (1 - w.rain) +
      0.00175 * darkness +
      0.0008 * gold
    sky.setStorm(grey)
    // Constant drift basis avoids jerking the cloud bank as local wind veers.
    sky.setClock(t, (Math.atan2(weather.east, -weather.south) * 180) / Math.PI, 0.24)
    u.uHorizon.value.copy(horizon)
    u.uSeaHaze.value.copy(horizon).multiplyScalar(0.88)
    const paint = (target: Vector3, dusk: number, cloud: number, moon: number) => {
      target.lerp(hue(dusk), gold).lerp(hue(cloud), grey).lerp(hue(moon), darkness)
    }
    paint(u.uZenith.value, 0x245996, 0x274363, 0x040c2b)
    paint(u.uMid.value, 0x7f9bc2, 0x46637b, 0x152e66)
    paint(u.uCloudShade.value, 0x565476, 0x1c2e49, 0x0d153c)
    paint(u.uCloudLit.value, 0xffd89e, 0x698799, 0x344b7c)
    paint(u.uCloudRim.value, 0xffe48a, 0x8296ac, 0x6fadcc)
    paint(u.uHazeCool.value, 0x7485a7, 0x345070, 0x1b3761)
    paint(u.uHazeWarm.value, 0xff9146, 0x576c7d, 0x335298)
    paint(u.uSunTint.value, 0xffc06a, 0xb6d7ff, 0x80aefa)
    const rise = smoothstep(0, 0.16, Math.abs(altitude))
    u.uSunDisc.value *= rise
    u.uHazeGlow.value = (1 + gold * 0.2 - grey * 0.75) * (1 - darkness * 0.65) * rise
    u.uWispy.value *= 1 - 0.54 * darkness
    sea.uHorizon.value.copy(horizon)
    sea.uZenith.value.copy(u.uZenith.value)
    sea.uSun.value.copy(u.uSunTint.value).multiplyScalar((1 - grey * 0.88) * rise)
    setLight(sun.color, 0xfff1d4, 0xb6d7ff, 0xffcc92, 0x88adff, grey)
    setLight(fill.color, 0x9ddafa, 0xacc9ea, 0xffdbb7, 0x819be9, grey)
    setLight(fill.groundColor, 0x456581, 0x5c7da4, 0x6786ac, 0x305c86, grey)
    sun.intensity = (1.12 + 0.28 * gold) * (1 - 0.69 * darkness) * (1 - grey * 0.67) * rise
    fill.intensity = 0.47 - 0.21 * darkness + 0.06 * grey + w.flash * 0.72
  }
  return { at, update, night, sunset, wet, wind, clock, flash, rain, fog }
}
export type Atmosphere = ReturnType<typeof createAtmosphere>
