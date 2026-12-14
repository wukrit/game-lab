// Small vertex-colour models. Each species can share one draw across the bay.
import { BufferGeometry, Color, Float32BufferAttribute } from 'three/webgpu'

type P = [number, number, number]
type Section = [number, number, number, number] // z, y, half breadth, height radius
export class Facets {
  private readonly points: number[] = []
  private readonly colors: number[] = []
  tri(c: number, a: P, b: P, d: P) {
    const col = new Color(c)
    this.points.push(...a, ...b, ...d)
    for (let i = 0; i < 3; i++) this.colors.push(col.r, col.g, col.b)
  }
  quad(c: number, a: P, b: P, d: P, e: P) {
    this.tri(c, a, b, d)
    this.tri(c, a, d, e)
  }
  body(rings: Section[], back: number, flank: number, belly: number, segments = 10) {
    function point([z, y, w, h]: Section, i: number): P {
      const a = (i * 2 * Math.PI) / segments
      return [Math.sin(a) * w, y + h * Math.cos(a), z]
    }
    for (let n = 1; n < rings.length; n++) {
      const a = rings[n - 1],
        b = rings[n]
      if (!a || !b) continue
      for (let i = 0; i < segments; i++) {
        const up = Math.cos(((i + 0.5) * 2 * Math.PI) / segments)
        const color = up > 0.53 ? back : up < -0.42 ? belly : flank
        this.quad(color, point(a, i), point(b, i), point(b, i + 1), point(a, i + 1))
      }
    }
  }
  build() {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(this.points, 3))
    geo.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    geo.computeVertexNormals()
    return geo
  }
}

export function gullModel() {
  const f = new Facets()
  f.body(
    [
      [-0.54, 0.085, 0, 0.014],
      [-0.39, 0.1, 0.074, 0.09],
      [-0.31, 0.08, 0.1, 0.11],
      [-0.12, 0, 0.13, 0.14],
      [0.17, 0.01, 0.095, 0.085],
      [0.49, 0.04, 0.02, 0.03],
    ],
    0xc8d0d6,
    0xfffcf1,
    0xf8f1df,
    6,
  )
  for (const s of [-1, 1]) {
    f.tri(0xf4ae32, [0, 0.08, -0.67], [s * 0.06, 0.12, -0.47], [0, 0.057, -0.48])
    f.quad(
      0xd7e0ec,
      [0, 0.06, -0.24],
      [s * 0.56, 0.27, -0.16],
      [s * 0.58, 0.23, 0.105],
      [0, 0.034, 0.19],
    )
    f.quad(
      0xf6f5ee,
      [s * 0.56, 0.27, -0.16],
      [s * 0.94, 0.19, 0.05],
      [s * 0.91, 0.15, 0.21],
      [s * 0.58, 0.23, 0.105],
    )
    f.tri(0x283c52, [s * 0.94, 0.19, 0.05], [s * 1.22, 0.061, 0.36], [s * 0.91, 0.15, 0.21])
    f.tri(0xe3e6eb, [0, 0.03, 0.12], [s * 0.19, 0.09, 0.56], [0, 0.06, 0.48])
  }
  return f.build()
}

export function dolphinModel() {
  const f = new Facets()
  f.body(
    [
      [-1.53, 0.015, 0.022, 0.03],
      [-1.44, 0.022, 0.072, 0.06],
      [-1.23, 0.01, 0.12, 0.075],
      [-1.15, 0.085, 0.154, 0.14],
      [-0.91, 0.112, 0.206, 0.21],
      [-0.56, 0.097, 0.29, 0.302],
      [-0.24, 0.071, 0.31, 0.33],
      [0.18, 0.02, 0.267, 0.272],
      [0.7, -0.079, 0.146, 0.175],
      [1.1, -0.135, 0.089, 0.11],
      [1.35, -0.18, 0.027, 0.067],
    ],
    0x345a75,
    0x75a6b1,
    0xe0edf1,
  )
  for (const s of [-1, 1]) {
    f.quad(
      0x30566f,
      [s * 0.092, 0.29, -0.31],
      [0, 0.75, 0.29],
      [0, 0.41, 0.155],
      [s * 0.065, 0.19, 0.37],
    )
    f.tri(0x29495c, [s * 0.24, 0.03, -0.72], [s * 0.67, -0.33, -0.019], [s * 0.26, -0.068, -0.29])
    f.quad(
      0x446e88,
      [0, -0.14, 1.12],
      [s * 0.28, -0.098, 1.22],
      [s * 0.55, -0.115, 1.59],
      [0, -0.18, 1.37],
    )
    f.tri(0x122438, [s * 0.214, 0.14, -0.97], [s * 0.223, 0.18, -0.916], [s * 0.235, 0.129, -0.872])
  }
  return f.build()
}

export function traderModel() {
  const f = new Facets()
  f.body(
    [
      [-18, 3, 0, 0],
      [-12, 1, 2.8, 2.2],
      [-5, 0.5, 4.2, 2.9],
      [10, 0.8, 4, 3.3],
      [14, 2.2, 3, 2.6],
      [15, 2.8, 0, 0],
    ],
    0x553f36,
    0x624234,
    0x242e37,
    8,
  )
  for (const [z = 0, height = 0] of [
    [-8, 19],
    [0, 24],
    [8, 16],
  ]) {
    f.quad(
      0x312925,
      [0, 2, z - 0.18],
      [0, 2, z + 0.18],
      [0, height, z + 0.16],
      [0, height, z - 0.16],
    )
    for (let j = 0; j < 3; j++) {
      const y = 4 + ((height - 6) * j) / 3,
        h = (height - 6) / 3,
        w = 5.35 - j
      for (const s of [-1, 1]) {
        const dx = w * s
        f.quad(
          s > 0 ? 0xf9dfa4 : 0xe6bc83,
          [0, y, z - 1],
          [dx, y, z + dx * 0.6],
          [dx * 0.82, y + h - 0.4, z + dx * 0.48],
          [0, y + h - 0.4, z - 0.3],
        )
      }
    }
    f.tri(0xb94c28, [0, height, z], [0, height - 1.5, z], [1, height - 0.56, z + 4])
  }
  f.tri(0xf6dfa9, [0, 17, -8], [0, 4, -10], [0, 4, -19])
  return f.build()
}
