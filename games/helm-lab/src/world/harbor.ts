import { Facets } from './life-models.ts'

// Waterfront coordinates run along the pier (+X out to sea) and across the quay (+Z).
const oak = 0x854735,
  dark = 0x422f32,
  trim = 0xffe5ac,
  glass = 0xffc952,
  teal = 0x207381,
  red = 0xb9412e

const iron = 0x191c2a,
  rope = 0xd5aa68
type P = [number, number, number]

export const FLAG_MAST_Z = -20.7

class Workshop extends Facets {
  block(c: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    const l = x - w / 2,
      r = x + w / 2,
      b = y - h / 2,
      t = y + h / 2,
      a = z - d / 2,
      f = z + d / 2
    this.quad(c, [l, t, a], [l, t, f], [r, t, f], [r, t, a])
    this.quad(c, [l, b, f], [l, b, a], [r, b, a], [r, b, f])
    this.quad(c, [l, b, f], [r, b, f], [r, t, f], [l, t, f])
    this.quad(c, [r, b, a], [l, b, a], [l, t, a], [r, t, a])
    this.quad(c, [r, b, f], [r, b, a], [r, t, a], [r, t, f])
    this.quad(c, [l, b, a], [l, b, f], [l, t, f], [l, t, a])
  }
  // Round spars and ropes share a single batch with the woodwork.
  spar(c: number, a: P, b: P, r: number, sides = 5) {
    const [x, y, z] = a
    const dx = b[0] - x,
      dy = b[1] - y,
      dz = b[2] - z
    const l = Math.hypot(dx, dy, dz),
      flat = Math.hypot(dx, dz)
    const ux = flat ? dz / flat : 1,
      uz = flat ? -dx / flat : 0
    const point = (p: P, i: number): P => {
      const t = (i * 2 * Math.PI) / sides,
        u = Math.cos(t) * r,
        v = (Math.sin(t) * r) / l
      return [
        p[0] + u * ux + v * dy * uz,
        p[1] + v * (dz * ux - dx * uz),
        p[2] + u * uz - v * dy * ux,
      ]
    }
    for (let i = 0; i < sides; i++)
      this.quad(c, point(a, i), point(a, i + 1), point(b, i + 1), point(b, i))
  }

  cask(x: number, y: number, z: number) {
    const stave = (h: number, r: number, i: number): P => [
      x + r * Math.cos((i * Math.PI) / 4),
      y + h,
      z + r * Math.sin((i * Math.PI) / 4),
    ]
    for (let i = 0; i < 8; i++) {
      const wood = i % 2 ? 0xaf6637 : 0x97512c
      for (const [h, r, h2, r2, c] of [
        [0, 0.45, 0.64, 0.56, wood],
        [0.64, 0.56, 1.24, 0.45, wood],
        [0.17, 0.5, 0.29, 0.53, iron],
        [0.94, 0.53, 1.07, 0.5, iron],
      ] as const) {
        this.quad(c, stave(h, r, i), stave(h2, r2, i), stave(h2, r2, i + 1), stave(h, r, i + 1))
      }
      this.tri(0xd49759, [x, y + 1.24, z], stave(1.24, 0.46, i), stave(1.24, 0.46, i + 1))
    }
  }

  // Plank shacks with overhanging, salt-warped shingle roofs and a loft window.
  shack(x: number, z: number, paint: number, tiles: number[], tall: boolean) {
    const top = tall ? 6.3 : 5.1,
      peak = top + (tall ? 3.9 : 2.7),
      w = tall ? 3.8 : 3.2
    this.block(paint, x - 3, (top + 1.6) / 2, z, 6, top - 1.6, 2 * w)
    for (const face of [x, x - 6]) {
      this.tri(paint, [face, top, z - w], [face, peak, z - 0.42], [face, top, z + w])
      this.block(dark, face, (top + 1.6) / 2, z, 0.28, top - 1.6, 0.29)
      this.block(dark, face, top, z, 0.32, 0.32, 2 * w + 0.36)
      for (const side of [-1, 1]) {
        const end = z + side * w
        this.block(dark, face, (top + 1.6) / 2, end, 0.32, top - 1.45, 0.32)
        this.spar(dark, [face, top - 1.2, end], [face, top, end - side * 1.23], 0.14)
        this.spar(oak, [face, top, end], [face, peak, z - 0.42], 0.21)
        const windowZ = z + side * w * 0.56
        this.block(dark, face, 3.5, windowZ, 0.34, 1.62, 1.43)
        this.block(glass, face, 3.5, windowZ, 0.39, 1.28, 1.09)
        this.block(iron, face, 3.5, windowZ, 0.43, 1.34, 0.1)
        this.block(iron, face, 3.6, windowZ, 0.44, 0.1, 1.19)
        this.block(oak, face, 2.65, windowZ, 0.63, 0.17, 1.7)
      }
    }
    // Broad, uneven courses tuck under each other at the ridge.
    for (const side of [-1, 1]) {
      function roof(u: number, v: number): P {
        return [
          x + 1.04 - u * 7.92,
          peak + 0.3 - (peak - top + 1.32) * v + 0.66 * v * v - 0.38 * Math.sin(u * Math.PI),
          z - 0.42 + (side * (w + 0.91) + 0.42) * v,
        ]
      }
      for (let i = 0; i < 8; i++) {
        const a = i / 8,
          b = a + 0.125
        for (let j = 0; j < 4; j++) {
          const v = j / 4,
            end = v + 0.25
          this.quad(
            tiles[(i * 7 + j * 3 + i * j) % tiles.length] ?? red,
            roof(a, v),
            roof(a, end),
            roof(b, end),
            roof(b, v),
          )
          if (j === 3) this.spar(dark, roof(a, end), roof(b, end), 0.15)
        }
        if (side === 1) this.spar(oak, roof(a, 0), roof(b, 0), 0.18)
      }
      for (const u of [0, 1]) this.spar(0xbe753e, roof(u, 0), roof(u, 1), 0.2)
    }
    this.block(dark, x + 0.15, 2.88, z, 0.25, 2.56, 1.44)
    this.block(oak, x + 0.32, 2.78, z, 0.13, 2.33, 1.09)
    const eye = (r: number, i: number, d: number): P => [
      x + d,
      top + 1.09 + r * Math.sin((i * Math.PI) / 5),
      z - 0.26 + r * Math.cos((i * Math.PI) / 5),
    ]
    for (let i = 0; i < 10; i++) {
      this.tri(glass, eye(0, i, 0.26), eye(0.44, i, 0.26), eye(0.44, i + 1, 0.26))
      this.quad(
        dark,
        eye(0.44, i, 0.26),
        eye(0.68, i, 0.23),
        eye(0.68, i + 1, 0.23),
        eye(0.44, i + 1, 0.26),
      )
    }
  }

  stall(x: number, z: number, c: number, fish: boolean) {
    const w = 3.45
    for (const side of [-1, 1]) {
      this.spar(oak, [x + 3, 1.4, z + side * w], [x + 3, 4.63, z + side * w], 0.12)
      this.spar(dark, [x, 1.55, z + side * w], [x, 5.72, z + side * w], 0.16)
    }
    for (let i = 0; i < 7; i++) {
      const a = z - w + (i * w * 2) / 7,
        b = a + (w * 2) / 7
      const cloth = i % 2 ? trim : c
      for (const [p, q, r, s] of [
        [0, 5.65, 1.5, 4.61],
        [1.5, 4.61, 3.15, 4.34],
      ] as const) {
        this.quad(cloth, [x + p, q, a], [x + p, q, b], [x + r, s, b], [x + r, s, a])
      }
      this.tri(cloth, [x + 3.15, 4.34, a], [x + 3.15, 4.34, b], [x + 3.24, 3.75, (a + b) / 2])
    }
    this.block(oak, x + 2, 2.04, z, 1.37, 1.1, 6.25)
    this.block(dark, x + 2, 2.62, z, 1.49, 0.16, 6.61)
    for (let i = -2; i <= 2; i++) {
      if (!fish) {
        this.cask(x + 1, 2.64, z + i * 1.13)
        continue
      }
      const a = z + i * 1.16,
        sz = i % 2 ? 0.69 : 0.58
      this.spar(dark, [x + 2, 4.55, a], [x + 2, 3.91, a], 0.04, 3)
      this.tri(teal, [x + 2, 3.57, a], [x + 2, 4.02, a - 0.33], [x + 2, 4.02, a + 0.33])
      this.quad(
        0x9cdbce,
        [x + 2, 3.76, a],
        [x + 2, 3.33, a + 0.32],
        [x + 2, 3.49 - sz, a],
        [x + 2, 3.33, a - 0.32],
      )
    }
  }
  // A common rig carries the local flag. Its emblem moves with the cloth.
  hoistFlag(x: number, z: number, h: number, key: boolean) {
    this.spar(oak, [x, 1.1, z], [x, h + 0.66, z], 0.21, 8)
    this.spar(dark, [x, h - 5, z - 3.8], [x, h - 4.4, z + 3.5], 0.12)
    for (const side of [-1, 1]) {
      this.spar(iron, [x, h - 0.6, z], [x - 1.8, 1.62, z + side * 4.1], 0.065)
      this.spar(dark, [x, h - 2, z], [x, h - 4.7 + side * 0.3, z + side * 3.1], 0.05)
    }
    for (const y of [h - 0.15, h - 4.52, h - 5, 2.5, 2.85])
      this.spar(rope, [x, y - 0.14, z], [x, y + 0.14, z], 0.245, 8)
    const flag = (u: number, v: number): P => [
      x + 0.32 * Math.sin(Math.max(0, u - 4.5) * 1.8),
      h - v - 0.28 * Math.sin(Math.max(0, u - 4.5) * 1.6) - 0.11 * u,
      z - u,
    ]
    const field = key ? 0x163778 : 0x007866
    const gold = 0xffc342
    const height = 3.86
    for (let i = 0; i < 11; i++) {
      const a = i * 0.5,
        b = a + 0.5
      const stripe = i === 0 ? trim : field
      this.quad(stripe, flag(a, 0), flag(b, 0), flag(b, height), flag(a, height))
    }
    if (key) {
      // The lighthouse station flies a swallowtail with a split fly.
      this.tri(field, flag(5.5, 0), flag(7.25, 0), flag(5.5, height / 2))
      this.tri(field, flag(5.5, height), flag(7.25, height), flag(5.5, height / 2))
    } else {
      this.quad(field, flag(5.5, 0), flag(6, 0), flag(6, height), flag(5.5, height))
      this.quad(trim, flag(6, 0), flag(6.45, 0), flag(6.45, height), flag(6, height))
    }
    // The central panel stays flat, so each side can carry the same sewn design.
    for (const face of [-1, 1]) {
      const at = (u: number, v: number, layer = 1): P => {
        const p = flag(3.12 + u, v)
        p[0] += face * 0.045 * layer
        return p
      }
      if (key) {
        // White tower, red band, two shafts of lantern light.
        for (const dir of [-1, 1])
          this.tri(gold, at(0.5 * dir, 1.13), at(2.12 * dir, 0.49), at(2.12 * dir, 1.71))
        this.tri(red, at(-0.7, 0.86), at(0, 0.2), at(0.7, 0.86))
        this.quad(gold, at(-0.31, 0.92), at(0.31, 0.92), at(0.31, 1.37), at(-0.31, 1.37))
        this.quad(trim, at(-0.47, 1.49), at(0.47, 1.49), at(0.78, 3.3), at(-0.78, 3.3))
        this.quad(red, at(-0.56, 2.01, 2), at(0.56, 2.01, 2), at(0.63, 2.48, 2), at(-0.63, 2.48, 2))
        this.quad(
          trim,
          at(-1.22, 3.16, 2),
          at(1.22, 3.16, 2),
          at(1.22, 3.48, 2),
          at(-1.22, 3.48, 2),
        )
      } else {
        // A swimming turtle, seen from above. Keep the flippers broad at phone size.
        for (const dir of [-1, 1]) {
          this.quad(
            gold,
            at(dir * 0.44, 1.14),
            at(dir * 1.26, 0.72),
            at(dir * 1.93, 0.93),
            at(dir * 0.86, 1.86),
          )
          this.tri(gold, at(dir * 0.42, 2.57), at(dir * 1.01, 2.27), at(dir * 1.42, 3.32))
        }
        const shell = (scale: number, i: number, layer: number) =>
          at(
            scale * Math.cos((i * Math.PI) / 4),
            2.01 + 1.18 * scale * Math.sin((i * Math.PI) / 4),
            layer,
          )
        for (let i = 0; i < 8; i++) {
          this.tri(gold, at(0, 2.01, 2), shell(1, i, 2), shell(1, i + 1, 2))
          this.tri(0x075753, at(0, 2.01, 3), shell(0.61, i, 3), shell(0.61, i + 1, 3))
        }
        this.quad(gold, at(-0.26, 0.21), at(0.26, 0.21), at(0.39, 1.01), at(-0.39, 1.01))
        this.tri(gold, at(-0.22, 3.02), at(0.22, 3.02), at(0, 3.58))
      }
    }
  }

  bunting(x: number, z: number, count: number) {
    const cord = (i: number): P => [x, 6.35 - 1.42 * Math.sin((i * Math.PI) / count), z + i * 1.37]
    for (const end of [z, z + count * 1.37]) this.spar(oak, [x, 1.4, end], [x, 6.64, end], 0.095)
    for (let i = 0; i < count; i++) {
      const a = cord(i),
        b = cord(i + 1)
      this.spar(dark, a, b, 0.055, 3)
      this.tri([red, trim, teal, glass][i % 4] ?? red, a, b, [
        x + 0.24,
        (a[1] + b[1]) / 2 - 1.01,
        a[2] + 0.6,
      ])
    }
  }
}

export function villageModel(key: boolean) {
  const f = new Workshop()
  const quay = key ? -33 : -51
  // Narrow timber landing on driven piles. Gaps between buildings expose the island.
  f.block(dark, quay - 0.6, 1.19, -8, 12.3, 0.6, 31)
  for (let i = -15; i <= 15; i++) {
    const z = i - 8
    f.block(i % 2 ? 0xb37947 : 0xc58d5c, quay - 0.6, 1.5, z, 12.36, 0.24, 0.975)
    if (i % 3 === 0)
      for (const x of [quay - 5.8, quay + 5.35]) {
        f.spar(dark, [x, -3, z], [x, 2.18, z], 0.24)
        f.spar(rope, [x, 1.85, z], [x, 2.06, z], 0.26)
        if (i < 15) f.spar(oak, [x, -0.23, z], [x, 1.19, z + 3], 0.14)
      }
  }
  const rust = [0x963527, 0xb04b32, 0xb25432, 0x863a31]
  const green = [0x16444c, 0x206265, 0x267273, 0x21525c]
  if (key) {
    f.shack(quay, -16, 0xc67b40, rust, true)
    f.shack(quay - 1, 1.8, 0x934830, green, false)
    f.stall(quay + 0.4, -16, red, false)
    // The tower door is 1.4 m above the jetty, directly inland of the landing.
    for (let i = 0; i < 8; i++)
      f.block(
        i % 2 ? 0xac9381 : 0xa68970,
        quay - 3.8 - i * 0.46,
        1.57 + i * 0.18,
        -8,
        0.49,
        0.28,
        3.58,
      )
    for (const side of [-1, 1]) {
      const z = -8 + side * 1.67
      f.spar(dark, [quay - 3.7, 2.48, z], [quay - 7.1, 3.75, z], 0.093)
      for (const i of [0, 7])
        f.spar(
          oak,
          [quay - 3.8 - i * 0.46, 1.52 + i * 0.18, z],
          [quay - 3.8 - i * 0.46, 2.66 + i * 0.18, z],
          0.125,
        )
    }
    f.bunting(quay + 4.7, -6, 9)
  } else {
    f.shack(quay - 1, -16.9, 0xbb7648, green, false)
    f.shack(quay, -4, 0x9f5234, green, true)
    f.stall(quay + 0.3, -4, red, true)
    f.stall(quay - 1, 3.4, teal, true)
    f.bunting(quay + 4.4, -21, 9)
    // A fishing net drying between the piles at the end of the market.
    for (const z of [-19, -12]) f.spar(dark, [quay + 5.3, 1, z], [quay + 5.3, 4.86, z], 0.13)
    const knot = (i: number, j: number): P => [
      quay + 5.4,
      4.74 - j * 0.51 - 0.95 * Math.sin((i * Math.PI) / 10),
      -19 + i * 0.7,
    ]
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 4; j++) {
        f.spar(rope, knot(i, j), knot(i + 1, j + 1), 0.035, 3)
        f.spar(rope, knot(i, j + 1), knot(i + 1, j), 0.035, 3)
      }
      f.block(i % 2 ? red : trim, ...knot(i, 0), 0.28, 0.41, 0.3)
    }
  }
  f.hoistFlag(quay + 4.8, FLAG_MAST_Z, key ? 15.9 : 14.8, key)
  for (const x of [3, -13, quay + 8]) {
    f.spar(dark, [x, 1, -9.66], [x, 4.71, -9.66], 0.13)
    f.block(glass, x, 4.56, -9.66, 0.51, 0.82, 0.51)
    f.block(iron, x, 5, -9.66, 0.76, 0.17, 0.76)
    f.block(iron, x, 4.14, -9.66, 0.61, 0.12, 0.61)
    f.cask(x - 1.45, 1.12, -8.85)
    f.cask(x - 2.55, 1.12, -8.66)
    f.block(0xbe773c, x - 3.92, 1.76, -8.92, 1.4, 1.31, 1.36)
    for (const side of [-1, 1]) {
      f.spar(
        rope,
        [x - 3.92 - side * 0.62, 1.18, -8.21],
        [x - 3.92 + side * 0.62, 2.34, -8.21],
        0.075,
        4,
      )
      f.block(oak, x - 3.92 + side * 0.61, 1.76, -8.92, 0.15, 1.42, 1.5)
    }
  }
  return f.build()
}

export function ferryModel() {
  const f = new Workshop()
  f.body(
    [
      [-7, 1.25, 0, 0],
      [-5, 0.5, 1.35, 1.2],
      [-2, 0.37, 1.82, 1.08],
      [4, 0.42, 1.75, 1.14],
      [5.6, 0.82, 1.32, 0.91],
      [5.65, 0.88, 0, 0],
    ],
    oak,
    teal,
    dark,
  )
  f.block(trim, 0, 1.47, 0, 3.3, 0.2, 9.6)
  f.block(0xeb9d44, 0, 2.28, 2, 2.77, 1.66, 4.6)
  f.block(0x1b6272, 0, 3.22, 2, 3.3, 0.32, 5.1)
  for (const side of [-1, 1])
    for (let j = 0; j < 3; j++) f.block(0x233744, side * 1.4, 2.46, j * 1.43 + 0.4, 0.1, 0.8, 1.09)
  f.block(dark, 0, 6.24, -1.45, 0.19, 9.8, 0.19)
  f.tri(trim, [0, 10.5, -1.76], [0, 2.3, -6.52], [0, 2.3, -1.76])
  f.tri(0xf8b731, [0, 10.3, -1.22], [0, 3.85, -1.22], [1.4, 4.45, 5.2])
  f.tri(red, [0, 11, -1.45], [0, 10.47, -1.45], [0, 10.6, 0.55])
  return f.build()
}
