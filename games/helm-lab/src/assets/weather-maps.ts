// CPU bakes are shared across ship swaps. Each view owns its own pair of GPU textures.
import { createRng, type ResourceScope } from '@lab/core'
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three/webgpu'

const SEA = 256
const WIDTH = 2048
const HEIGHT = 320
let ripples: Uint8Array | undefined
let clouds: Uint8Array | undefined

export function createWeatherMaps(scope: ResourceScope) {
  function map(name: string, data: Uint8Array, width: number, height: number) {
    const result = scope.track(new DataTexture(data, width, height))
    result.name = name
    result.wrapS = RepeatWrapping
    result.magFilter = LinearFilter
    result.minFilter = LinearFilter
    result.needsUpdate = true
    return result
  }
  ripples ??= bakeRipples()
  clouds ??= bakeBank()
  const sea = map('Cross seas', ripples, SEA, SEA)
  sea.wrapT = RepeatWrapping
  sea.minFilter = LinearMipmapLinearFilter
  sea.generateMipmaps = true
  return { sea, bank: map('Trade clouds', clouds, WIDTH, HEIGHT) }
}

function byte(x: number) {
  return Math.max(0, Math.min(255, Math.round(x * 255)))
}

// The red and green channels hold signed wave slopes. Blue is the distance between the two
// nearest cell boundaries (a network of light in shallow water), alpha breaks up spray and foam.
function bakeRipples() {
  const rng = createRng(0x5ea)
  const pixels = new Uint8Array(SEA * SEA * 4)
  const field = new Float32Array(SEA * SEA)
  const swell = new Float32Array(SEA * SEA)
  // Integer wave vectors guarantee an exact tile, including the derivatives at the wrap.
  for (let i = 0; i < 54; i++) {
    const k = 3 * 2 ** (i / 13)
    const angle = rng.range(-1.2, 1.2)
    const dx = (Math.round(k * Math.cos(angle)) * 2 * Math.PI) / SEA
    const dy = (Math.round(k * Math.sin(angle)) * 2 * Math.PI) / SEA
    const phase = rng.range(0, 2 * Math.PI)
    // Advance a unit phasor along a scanline. This avoids a sine per texel per octave at boot.
    const stepSin = Math.sin(dx)
    const stepCos = Math.cos(dx)
    const height = 1 / k
    const gain = Math.sqrt(height)
    for (let y = 0, p = 0; y < SEA; y++) {
      let wave = Math.sin(phase + dy * y)
      let cosine = Math.cos(phase + dy * y)
      for (let x = 0; x < SEA; x++, p++) {
        field[p] = (field[p] ?? 0) + wave * height
        swell[p] = (swell[p] ?? 0) + wave * gain
        const next = wave * stepCos + cosine * stepSin
        cosine = cosine * stepCos - wave * stepSin
        wave = next
      }
    }
  }
  const count = 12
  const cells = Float32Array.from({ length: count * count * 2 }, () => rng.range(0.08, 0.92))
  const sample = (x: number, y: number) => field[(x & (SEA - 1)) + (y & (SEA - 1)) * SEA] ?? 0
  for (let y = 0, p = 0; y < SEA; y++) {
    for (let x = 0; x < SEA; x++, p++) {
      // Stagger the caustic lattice relative to the wrap and use independent distortions
      // for the two axes so bright cell boundaries do not cluster along tile edges.
      const u = (x * count) / SEA + 0.33 + sample(x, y) * 0.34
      const v = (y * count) / SEA + 0.33 + sample(y + SEA / 4, x) * 0.34
      let first = Infinity
      let second = Infinity
      for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) {
        for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
          const id = (((i + count) % count) + ((j + count) % count) * count) * 2
          const d = (i + (cells[id] ?? 0) - u) ** 2 + (j + (cells[id + 1] ?? 0) - v) ** 2
          second = Math.min(second, Math.max(first, d))
          first = Math.min(first, d)
        }
      }
      pixels[p * 4] = byte(0.5 + (sample(x + 1, y) - sample(x - 1, y)) * 0.97)
      pixels[p * 4 + 1] = byte(0.5 + (sample(x, y + 1) - sample(x, y - 1)) * 1.22)
      pixels[p * 4 + 2] = byte(Math.exp(-11 * (Math.sqrt(second) - Math.sqrt(first))))
      pixels[p * 4 + 3] = byte(0.5 + (swell[p] ?? 0) * 0.125)
    }
  }
  return pixels
}

// Orthographically rasterize overlapping cloud towers into a tiled strip. Retain the closest
// lobe per texel so the lit crowns can sit in front of the shaded anvil behind them. Red is
// diffuse light, green is the side slope for sun azimuth, blue is the silver lining.
function bakeBank() {
  const rng = createRng(0xc10d)
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4)
  const depth = new Float32Array(WIDTH * HEIGHT).fill(-Infinity)
  function puff(cx: number, cy: number, z: number, w: number, h: number) {
    for (let y = Math.max(0, Math.ceil(cy - h)); y <= Math.min(HEIGHT - 1, cy + h); y++) {
      const ny = (y - cy) / h
      const span = w * Math.sqrt(Math.max(0, 1 - ny * ny))
      for (let x = Math.ceil(cx - span); x <= cx + span; x++) {
        const nx = (x - cx) / w
        const nz = Math.sqrt(Math.max(0, 1 - ny * ny - nx * nx))
        const d = z + nz * Math.min(w, h)
        const k = y * WIDTH + ((x + WIDTH) % WIDTH)
        if (d <= (depth[k] ?? 0)) continue
        depth[k] = d
        pixels[k * 4] = byte(0.34 + ny * 0.36 + nz * 0.19 + Math.min(y / 200, 1) * 0.21)
        pixels[k * 4 + 1] = byte(0.5 + nx * 0.5)
        pixels[k * 4 + 2] = byte((1 - nz) ** 2 * Math.max(0, ny + 0.45))
        pixels[k * 4 + 3] = 255
      }
    }
  }
  function tower(x: number, base: number, size: number) {
    puff(x, base, 0, size * 1.52, size * 0.26)
    for (let j = 0; j < 13; j++) {
      const t = rng.range(-1.12, 1.12)
      const r = size * rng.range(0.22, 0.58) * (1 - Math.abs(t) * 0.4)
      const cx = x + size * t
      const cy = base + (1 - Math.abs(t)) * size * rng.range(0.36, 1.04)
      const z = rng.range(-0.25, 0.45) * size
      // Connect the rising columns to their flat base, even for a small high crown.
      if (cy - r > base) puff(cx, (base + cy) / 2, z - r, r * 0.94, (cy - base) * 0.79)
      puff(cx, cy, z, r * 1.15, Math.min(r, cy - base * 0.45))
      for (let i = 0; i < 12; i++) {
        const angle = rng.range(-0.36, Math.PI + 0.36)
        const radius = rng.range(0.12, 0.39) * r
        puff(
          cx + r * Math.cos(angle) * 1.04,
          cy + r * Math.sin(angle) * 0.91,
          z + r * 0.14,
          radius * 1.23,
          radius,
        )
      }
    }
    for (let i = 0; i < 9; i++) {
      puff(
        x + rng.range(-1.76, 1.76) * size,
        base + rng.range(-0.23, 0.3) * size,
        size * 0.72,
        rng.range(0.11, 0.52) * size,
        rng.range(0.025, 0.065) * size,
      )
    }
  }
  for (let x = 0; x < WIDTH; x += 112) tower(x, 24, rng.range(15, 48))
  tower(95, 65, 118)
  tower(324, 58, 61)
  tower(550, 38, 43)
  tower(811, 69, 138)
  tower(941, 55, 88)
  tower(1190, 42, 47)
  tower(1473, 58, 91)
  tower(1750, 42, 49)
  tower(1928, 47, 71)
  return pixels
}
