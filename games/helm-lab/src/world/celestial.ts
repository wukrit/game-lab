import { setVec3, smoothstep, TAU, vec3 } from '../sim/math.ts'
import type { Vec3 } from '../sim/types.ts'

// Tilt each orbit about the east-west axis without distorting its speed.
function orbit(direction: Vec3, angle: number, peak: number) {
  const height = Math.sin(angle)
  setVec3(direction, Math.cos(angle), height * peak, -height * Math.sqrt(1 - peak * peak))
  return height
}

// Low, tilted east-to-west arcs keep both bodies visible from the deck.
// The simulation provides the hour and the fraction of the lunar cycle.
export class CelestialSky {
  readonly sun = vec3()
  readonly moon = vec3()
  readonly lunarLight = vec3()
  altitude = 0
  illumination = 0
  direct = 0

  update(hour: number, phase: number) {
    const arc = ((hour - 6) * TAU) / 24
    this.altitude = orbit(this.sun, arc, 0.33)
    // A waxing moon leads its nightly transit, a waning moon trails it.
    // Keep moonrise and moonset at dusk and dawn for short play sessions.
    const side = Math.sin(phase * TAU)
    const face = -Math.cos(phase * TAU)
    const transit = arc - Math.PI - this.altitude * (0.065 + side * 0.024)
    orbit(this.moon, transit, 0.24)

    // Light in the moon's local frame. Tilt the terminator a little so
    // crescents curve up from the horizon. +Z points toward the viewer.
    setVec3(this.lunarLight, side * Math.cos(0.32), -Math.abs(side) * Math.sin(0.32), face)
    this.illumination = (1 + face) / 2
    // Fade the single shadow caster out before it changes horizons.
    this.direct =
      smoothstep(0, 0.14, Math.abs(this.altitude)) * (this.altitude >= 0 ? 1 : this.illumination)
  }
}
