// Extra joinery is authored in the local coordinates of each Forma scene. Generate it once
// when the GLB loads and include it in the ordinary material merges, including instanced buoys.
import {
  BoxGeometry,
  type BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Quaternion,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three/webgpu'
import type { FormaAssetKey, FormaPart, FormaShipPreset } from './forma-assets.ts'

type Point = [number, number, number]
const UP = new Vector3(0, 1, 0)
const TAU = 2 * Math.PI

export function dressFormaModel(key: FormaAssetKey, parts: FormaPart[]): void {
  const add = (name: string, material: string, source: BufferGeometry, at: Point) => {
    const geometry = source.toNonIndexed()
    source.dispose()
    geometry.deleteAttribute('uv')
    geometry.translate(...at)
    parts.push({ name: `${name}__${material}`, part: name, material, geometry })
  }
  const box = (mat: string, at: Point, size: Point, angle = 0) =>
    add('joinery', mat, new BoxGeometry(...size).rotateZ(angle), at)
  const post = (
    mat: string,
    at: Point,
    bottom: number,
    top: number,
    h: number,
    prefix = 'joinery',
  ) => add(prefix, mat, new CylinderGeometry(top, bottom, h, 12), at)
  const rope = (mat: string, a: Point, b: Point, r: number, prefix = 'joinery') => {
    const start = new Vector3(...a)
    const delta = new Vector3(...b).sub(start)
    const centre = start.addScaledVector(delta, 0.5)
    const strut = new CylinderGeometry(r, r, delta.length(), 6, 1, true)
    strut.applyQuaternion(new Quaternion().setFromUnitVectors(UP, delta.normalize()))
    add(prefix, mat, strut, centre.toArray())
  }
  const ring = (
    mat: string,
    at: Point,
    r: number,
    wire: number,
    flat = false,
    prefix = 'joinery',
  ) => add(prefix, mat, new TorusGeometry(r, wire, 5, 16).rotateX(flat ? Math.PI / 2 : 0), at)
  const bounds = (part: FormaPart) => {
    const g = part.geometry
    g.computeBoundingBox()
    const b = g.boundingBox
    if (!b) throw new Error(`Missing bounds on ${part.name}`)
    return {
      center: b.getCenter(new Vector3()),
      size: b.getSize(new Vector3()),
      top: b.max.y,
      back: b.max.z,
    }
  }

  // Sweep the lower rubbing strake along the outer skin at each hull station.
  // The port and starboard halves of the imported hulls aren't exactly symmetric.
  function trimHull(hull: FormaPart) {
    const { size } = bounds(hull)
    const half = size.z / 2
    const positions = hull.geometry.getAttribute('position')
    const thickness = 0.038 + 0.005 * size.x
    for (const side of [-1, 1]) {
      const contour = new Map<number, Vector3>()
      for (let i = 0; i < positions.count; i++) {
        const j = i % 3 === 2 ? i - 2 : i + 1
        const z = positions.getZ(i)
        // Ignore longitudinal edges and the triangulation down each side.
        if (Math.abs(z - positions.getZ(j)) > 0.001) continue
        const t = z / half
        const y = 0.112 + size.y * (t < 0 ? 0.172 : 0.06) * t ** 4
        const dy = positions.getY(j) - positions.getY(i)
        if (Math.abs(dy) < 0.001) continue
        const f = (y - positions.getY(i)) / dy
        if (f < 0 || f > 1) continue
        const x = positions.getX(i) + f * (positions.getX(j) - positions.getX(i))
        const station = Math.round(z * 1000)
        if (side * x > side * (contour.get(station)?.x ?? 0))
          contour.set(station, new Vector3(x, y, z))
      }
      const points = Array.from(contour.values()).sort((a, b) => a.z - b.z)
      if (points.length < 2) continue
      const line = new CatmullRomCurve3(points)
      add('wale', 'trim', new TubeGeometry(line, points.length * 3, thickness, 6), [0, 0, 0])
      add('wale', 'brass', new TubeGeometry(line, points.length * 3, thickness * 0.4, 5), [
        side * thickness * 0.85,
        thickness * 0.29,
        0,
      ])
    }

    // Swept head rails, ending in a carved scroll under the bowsprit.
    const cheek = parts.find((p) => p.part === 'bow_cheek_s')
    if (!cheek) return
    const { center, top, back, size: cheekSize } = bounds(cheek)
    const root = center.x + cheekSize.x / 2 - 0.055
    const end = -half * 1.095
    const height = top * 0.9
    const knee = new CatmullRomCurve3([
      new Vector3(0, 0, -half + 0.04),
      new Vector3(0, height * 0.48, -half * 1.026),
      new Vector3(0, height * 0.68, -half * 1.067),
      new Vector3(0, height, end),
    ])
    add('stem', 'trim', new TubeGeometry(knee, 12, 0.073 * top, 8), [0, 0, 0])
    for (const side of [-1, 1]) {
      const curve = (lower: boolean) =>
        new CatmullRomCurve3([
          new Vector3(side * root, top * (lower ? 0.67 : 0.91), back - 0.04),
          new Vector3(side * (root * 0.44), top * (lower ? 0.61 : 0.88), -half * 0.837),
          new Vector3(side * size.x * 0.041, top * (lower ? 0.6 : 0.812), -half),
          new Vector3(side * 0.05, height * (lower ? 0.86 : 1), end + (lower ? 0.064 : 0)),
        ])
      const rail = curve(false),
        base = curve(true)
      add('headrail', 'trim', new TubeGeometry(rail, 18, thickness * 1.25, 6), [0, 0, 0])
      add('headrail', 'brass', new TubeGeometry(rail, 18, thickness * 0.54, 6), [
        0,
        thickness * 1.12,
        0,
      ])
      add('headrail', 'hull_light', new TubeGeometry(base, 18, thickness * 0.74, 6), [0, 0, 0])
      for (const t of [0.16, 0.39, 0.63, 0.83])
        rope(
          'trim',
          base.getPointAt(t).toArray(),
          rail.getPointAt(t + 0.04).toArray(),
          thickness * 0.7,
        )
      add(
        'scroll',
        'brass',
        new TorusGeometry(top * 0.073, thickness * 0.57, 5, 12).rotateY(Math.PI / 2),
        [side * top * 0.062, height, end],
      )
    }
  }

  function fleet(preset: FormaShipPreset) {
    // The legacy lantern cages were solid cylinders enclosing the lens. Replace those shells
    // with an open basket. Read each anchor from the model so all three transoms stay fitted.
    const gallery = parts.find((p) => p.part === 'stern_gallery')
    if (!gallery) return
    const hull = parts.find((p) => p.part === 'hull')
    if (hull) trimHull(hull)
    const { center, size, back } = bounds(gallery)
    const breadth = size.x
    const z = back + 0.032
    const y = center.y - 0.72
    const trim = preset === 'galleon' ? 'brass' : 'hull_light'
    const quarterdeck = parts.find((p) => p.part === 'quarterdeck')
    const quarter = quarterdeck ? bounds(quarterdeck) : undefined
    // Keep the hoop and barrel in the same frame when clearing the upper deck.
    if (quarter) {
      const end = quarter.back - quarter.size.z
      for (const part of parts) {
        if (/^barrel_(band_)?[ps]$/.test(part.part)) {
          const d = bounds(part)
          part.geometry.translate(0, 0, Math.min(0, end - d.center.z - 0.313))
        }
      }
    }
    for (const part of parts.slice()) {
      if (part.part.startsWith('qd_step_')) {
        parts.splice(parts.indexOf(part), 1)
        part.geometry.dispose()
      } else if (part.part.startsWith('lantern_cage_')) {
        const { center: c } = bounds(part)
        parts.splice(parts.indexOf(part), 1)
        part.geometry.dispose()
        post('trim', [c.x, c.y - 0.16, c.z], 0.09, 0.135, 0.065)
        post('brass', [c.x, c.y + 0.17, c.z], 0.145, 0.068, 0.095)
        for (const s of [-1, 1])
          for (const t of [-1, 1]) {
            post('iron', [c.x + s * 0.067, c.y, c.z + t * 0.067], 0.012, 0.012, 0.32)
          }
      } else if (/^stern_window_\d/.test(part.part)) {
        const { center: c, size: d, back: f } = bounds(part)
        box('trim', [c.x, c.y, f + 0.01], [d.x + 0.1, 0.32, 0.09])
        box('window', [c.x, c.y, f + 0.059], [d.x, 0.234, 0.025])
        for (const s of [-1, 0, 1]) {
          box('brass', [c.x + (s * d.x) / 2, c.y, f + 0.082], [0.022, 0.27, 0.029])
        }
        for (const s of [-1, 1])
          box(trim, [c.x, c.y + s * 0.134, f + 0.075], [d.x + 0.05, 0.03, 0.05])
      } else if (part.part === 'forecastle' || part.part === 'quarterdeck') {
        // Step down from the raised deck to the planks. Leave room for the
        // capstan on the centreline and the barrels either side of the aft steps.
        const { center: c, size: d, top, back } = bounds(part)
        const fore = part.part === 'forecastle'
        const depth = fore ? back : back - d.z
        const rise = d.y - 0.034
        const steps = Math.ceil(rise / 0.173)
        const width = fore ? Math.min(0.67, d.x * 0.263) : Math.min(1.06, d.x * 0.284)
        for (const x of fore ? [-d.x * 0.327, d.x * 0.327] : [0]) {
          for (let i = 0; i < steps; i++) {
            const h = rise * (1 - i / steps)
            const z = depth + (fore ? 1 : -1) * (i + 0.46) * 0.157
            box('trim', [x, top - rise + h / 2 - 0.024, z], [width - 0.03, h, 0.164])
            box('timber', [x, top - rise + h, z], [width, 0.046, 0.184])
            for (const side of [-1, 1])
              box(
                'brass',
                [x + side * (width / 2 - 0.051), top - rise + h + 0.024, z],
                [0.044, 0.008, 0.101],
              )
          }
        }
        for (const side of [-1, 1]) {
          const x = side * (d.x / 2 - 0.082)
          box('trim', [x, c.y, depth], [0.116, d.y, 0.082])
          box('trim', [x / 2, c.y - d.y * 0.35, depth], [d.x * 0.5, 0.05, 0.065])
        }
      } else if (part.part === 'capstan_top') {
        const { center: c, top } = bounds(part)
        post('brass', [c.x, top - 0.034, c.z], 0.342, 0.344, 0.038)
        post('timber', [c.x, top + 0.016, c.z], 0.26, 0.249, 0.043)
        post('brass', [c.x, top + 0.038, c.z], 0.092, 0.064, 0.055)
        for (let i = 0; i < 3; i++)
          ring('rope', [c.x, top - 0.323 - i * 0.047, c.z], 0.3, 0.033, true)
      } else if (part.part === 'cabin_trunk_cap' && preset === 'sloop') {
        const { center: c, top } = bounds(part)
        box('timber', [c.x, top + 0.038, c.z], [0.846, 0.092, 0.952])
        box('window', [c.x, top + 0.092, c.z], [0.686, 0.032, 0.788])
        for (const x of [-0.333, 0, 0.333]) box('trim', [x, top + 0.115, c.z], [0.042, 0.034, 0.82])
        for (const z of [-0.387, 0, 0.387])
          box('brass', [0, top + 0.119, c.z + z], [0.694, 0.035, 0.026])
      } else if (part.part === 'hatch_grate') {
        const { center: c, size: d, top } = bounds(part)
        for (let i = -3; i <= 3; i++)
          box('timber', [(i * d.x) / 8, top + 0.014, c.z], [0.048, 0.032, d.z])
        for (let i = -3; i <= 3; i++)
          box('trim', [0, top + 0.028, c.z + (i * d.z) / 8], [d.x, 0.036, 0.045])
      } else if (/^barrel_[ps]$/.test(part.part)) {
        const { center: c, top } = bounds(part)
        for (const offset of [-0.25, 0.244])
          post('iron', [c.x, c.y + offset, c.z], 0.273, 0.273, 0.042)
        post('deck_dark', [c.x, top + 0.009, c.z], 0.214, 0.214, 0.02)
        post('brass', [c.x + 0.104, top + 0.031, c.z], 0.04, 0.04, 0.024)
      } else if (part.part === 'rope_coil') {
        const { center: c, top } = bounds(part)
        for (let j = 0; j < 3; j++)
          ring('rope', [c.x, top + j * 0.029, c.z], 0.135 + j * 0.041, 0.023, true)
      }
    }
    // Curved stern valance with a raised eight-point brass wind rose and stepped gilding.
    box('hull_dark', [0, y, z - 0.11], [breadth * 0.82, 0.41, 0.19])
    box('accent', [0, y, z], [breadth * 0.8, 0.25, 0.042])
    for (const side of [-1, 1]) {
      for (const row of [-1, 1]) {
        box(
          'brass',
          [side * breadth * 0.2, y + row * 0.133, z + 0.026],
          [breadth * 0.4, 0.036, 0.045],
        )
      }
      for (let i = 0; i < 3; i++) {
        const x = (0.23 + i * 0.067) * breadth * side
        box(trim, [x, y, z + 0.035], [0.08, 0.08, 0.039], Math.PI / 4)
      }
      const out = breadth * side
      rope('brass', [out * 0.35, y - 0.14, z], [out * 0.455, y + 0.24, z - 0.04], 0.037)
      rope('trim', [out * 0.405, y - 0.13, z - 0.031], [out * 0.468, center.y, z - 0.045], 0.057)
    }
    const radius = breadth * 0.058 + 0.07
    add(
      'medallion',
      'hull_dark',
      new CylinderGeometry(radius, radius, 0.09, 24).rotateX(Math.PI / 2),
      [0, y, z + 0.055],
    )
    ring('brass', [0, y, z + 0.1], radius * 0.92, 0.022)
    for (let j = 0; j < 8; j++) {
      const a = (TAU * j) / 8
      const l = radius * (j % 2 === 0 ? 0.99 : 0.66)
      add('windrose', 'brass', new CylinderGeometry(0, 0.19 * radius, l, 4).rotateZ(a), [
        (-Math.sin(a) * l) / 2,
        y + (Math.cos(a) * l) / 2,
        z + 0.114,
      ])
    }
    // Wrap the lower rubbing strip across the transom, with a pair of
    // diagonal knees beneath the gallery. Leave the moving rudder clear.
    if (hull) {
      const { size: d, back: f } = bounds(hull)
      const low = 0.112 + d.y * 0.06
      const w = breadth * 0.45
      box('trim', [0, low, f + 0.012], [w * 2, 0.105, 0.082])
      box('brass', [0, low + 0.011, f + 0.059], [w * 2, 0.022, 0.025])
      for (const side of [-1, 1]) {
        rope(
          'trim',
          [w * side * 0.655, low, f + 0.022],
          [w * side * 0.775, y - 0.12, z - 0.074],
          0.074,
        )
        box('brass', [w * side * 0.655, low + 0.032, f + 0.102], [0.1, 0.1, 0.028], Math.PI / 4)
      }
    }
    // Tie the lamps, window bays and lower frieze together. A coved canopy
    // wraps the stern, with tapered pilasters and a deep sill at either end.
    const lintel = center.y + 0.113
    box('trim', [0, center.y - 0.283, z - 0.158], [breadth * 0.93, 0.54, 0.22])
    box('trim', [0, lintel, z - 0.272], [breadth + 0.114, 0.087, 0.65])
    box('timber', [0, lintel + 0.055, z - 0.276], [breadth + 0.14, 0.045, 0.69])
    box(trim, [0, lintel + 0.058, z + 0.069], [breadth + 0.14, 0.045, 0.042])
    // Low rail around the lantern walk. Keep the open bays wide enough for
    // the lanterns to stay distinct in the chase camera.
    const rail = lintel + 0.245
    const half = breadth * 0.49
    const bays = preset === 'sloop' ? 6 : preset === 'brigantine' ? 8 : 10
    box('trim', [0, rail, z + 0.023], [half * 2 + 0.08, 0.055, 0.062])
    for (let j = 0; j <= bays; j++) {
      const x = half * ((j * 2) / bays - 1)
      box('trim', [x, rail - 0.086, z + 0.023], [0.036, 0.18, 0.042])
      if (j === 0 || j === bays) {
        box('trim', [x, rail, z - 0.259], [0.055, 0.055, 0.62])
        box('trim', [x, rail - 0.086, z - 0.541], [0.052, 0.18, 0.052])
        post('brass', [x, rail + 0.024, z + 0.023], 0.066, 0.032, 0.097)
      }
    }
    for (const lamp of parts.filter((p) => p.part.startsWith('lantern_post_'))) {
      const { center: c } = bounds(lamp)
      post('trim', [c.x, lintel + 0.132, c.z], 0.108, 0.057, 0.143)
      post('brass', [c.x, lintel + 0.204, c.z], 0.067, 0.069, 0.04)
    }
    const cabin = parts.find(
      (p) => p.part === (preset === 'brigantine' ? 'brig_poop' : 'aftercastle'),
    )
    if (cabin) {
      const { center: c, size: d, back: f, top } = bounds(cabin)
      const windowY = top - d.y * 0.33
      const w = d.x * 0.19
      box('trim', [0, windowY, f + 0.028], [d.x + 0.034, d.y * 0.64, 0.072])
      for (const side of [-1, 1]) {
        const x = d.x * side * 0.243
        box('window', [x, windowY, f + 0.069], [w, d.y * 0.41, 0.044])
        for (const bar of [-1, 0, 1])
          box('brass', [x + bar * w * 0.5, windowY, f + 0.092], [0.031, d.y * 0.48, 0.042])
        for (const h of [-1, 1])
          box(trim, [x, windowY + h * d.y * 0.224, f + 0.089], [w + 0.06, 0.044, 0.06])
        box('accent', [side * d.x * 0.415, windowY, f + 0.093], [0.177, 0.177, 0.054], Math.PI / 4)
        box('trim', [side * (d.x / 2 + 0.012), top - 0.038, c.z], [0.097, 0.091, d.z])
        box('trim', [side * (d.x / 2 + 0.012), c.y, c.z - d.z * 0.48], [0.094, d.y, 0.092])
      }
    }
    for (const side of [-1, 1]) {
      const x = side * (breadth * 0.5 - 0.061)
      box('trim', [x, center.y - 0.16, z - 0.308], [0.147, 0.52, 0.55])
      post('timber', [x, center.y - 0.176, z - 0.01], 0.069, 0.103, 0.47)
      for (const offset of [-0.38, 0.019])
        post('brass', [x, center.y + offset, z - 0.01], 0.105, 0.109, 0.053)
      rope(
        'trim',
        [side * breadth * 0.395, y - 0.15, z - 0.165],
        [x, center.y - 0.35, z - 0.056],
        0.088,
      )
      box(
        'hull_dark',
        [side * breadth * 0.195, center.y - 0.31, z - 0.043],
        [breadth * 0.278, 0.403, 0.057],
      )
    }
  }

  function fittings() {
    // Rebuild the flat wheel and mast cap in their original local axes. Prefixes keep the
    // replacement pieces with the moving helm and the individual mast instances.
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]
      if (part && (part.part.startsWith('wheel_') || part.part === 'mast_top')) {
        part.geometry.dispose()
        parts.splice(i, 1)
      }
    }
    const wheelRing = (mat: string, radius: number, y: number, thickness: number) =>
      add('wheel_ring', mat, new TorusGeometry(radius, thickness, 8, 32).rotateX(Math.PI / 2), [
        0,
        y,
        0,
      ])
    wheelRing('trim', 0.43, 0, 0.047)
    for (const y of [-0.038, 0.038]) wheelRing('brass', 0.446, y, 0.009)
    post('trim', [0, 0, 0], 0.126, 0.126, 0.135, 'wheel_hub')
    post('brass', [0, 0, 0], 0.092, 0.092, 0.156, 'wheel_cap')
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8
      const radial = (r: number): Point => [r * Math.cos(a), 0, -r * Math.sin(a)]
      rope('trim', radial(0.105), radial(0.48), 0.023, 'wheel_spoke')
      const grip = new CylinderGeometry(0.036, 0.022, 0.14, 8).rotateZ(-Math.PI / 2).rotateY(a)
      add('wheel_grip', 'trim', grip, radial(0.535))
      const collar = new CylinderGeometry(0.034, 0.032, 0.022, 8).rotateZ(-Math.PI / 2).rotateY(a)
      add('wheel_collar', 'brass', collar, radial(0.546))
      post('brass', radial(0.425), 0.021, 0.021, 0.107, 'wheel_stud')
    }
    post('trim', [0, -0.095, 0], 0.21, 0.32, 0.12, 'mast_top_basket')
    ring('brass', [0, 0.14, 0], 0.38, 0.035, true, 'mast_top_rim')
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8
      rope(
        'trim',
        [0.2 * Math.cos(a), -0.14, 0.2 * Math.sin(a)],
        [0.38 * Math.cos(a), 0.14, 0.38 * Math.sin(a)],
        0.043,
        'mast_top_rib',
      )
    }
    for (const side of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        add(
          'yard_binding',
          'trim',
          new CylinderGeometry(0.075, 0.075, 0.009, 8).rotateZ(Math.PI / 2),
          [side * (0.4 + j * 0.031), 0, 0],
        )
      }
    }
    for (const [kind, r, h] of [
      ['slalom', 0.62, 1.35],
      ['gate', 0.7, 1.45],
      ['channel', 0.58, 1.4],
    ] as const) {
      const prefix = `buoy_${kind}_`
      post('metal', [0, 0.16, 0], r + 0.07, r + 0.045, 0.14, `${prefix}bumper`)
      post('white', [0, 0.47, 0], r * 0.97, r * 0.91, 0.18, `${prefix}stripe`)
      for (let j = 0; j < 4; j++) {
        const a = (TAU * j) / 4
        rope(
          'metal',
          [0.24 * Math.cos(a), h, 0.24 * Math.sin(a)],
          [0, h + 0.51, 0],
          0.034,
          `${prefix}brace`,
        )
      }
      ring('metal', [0, h + 0.31, 0], 0.15, 0.024, true, `${prefix}hoop`)
    }
  }

  function coast() {
    if (key === 'lighthouse') {
      // The original three glass boxes sit clear of the taper. Replace them
      // with the inset circular windows below, and seat the door in its plinth.
      for (const part of parts.slice()) {
        if (!part.part.startsWith('lh_window_')) continue
        parts.splice(parts.indexOf(part), 1)
        part.geometry.dispose()
      }
      post('stone', [0, 2.37, 0], 3.37, 3.24, 0.24)
      post('white', [0, 2.55, 0], 2.48, 2.25, 0.25)
      for (const y of [4.9, 7.4, 9.9, 12.4, 14.85]) {
        const radius = 2.15 - (y - 2.4) * 0.058
        post('white', [0, y, 0], radius + 0.078, radius + 0.063, 0.109)
      }
      for (const sign of [-1, 1]) {
        box('stone', [sign * 0.491, 0.831, -3.24], [0.21, 1.64, 0.43])
        box('iron', [sign * 0.238, 1.137, -3.39], [0.34, 0.063, 0.069])
      }
      box('trim', [0, 0.838, -3.241], [0.812, 1.68, 0.19])
      box('stone', [0, 1.7, -3.274], [1.48, 0.26, 0.54])
      box('iron', [0, 1.93, -3.43], [0.39, 0.24, 0.17])
      box('lamp', [0, 1.985, -3.516], [0.24, 0.208, 0.095])
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8
        const radial = (d: number, h: number): Point => [Math.sin(a) * d, h, Math.cos(a) * d]
        rope('iron', radial(1.42, 13.78), radial(1.92, 14.99), 0.085)
        rope('iron', radial(1.93, 15.06), radial(1.93, 15.81), 0.047)
        rope('iron', radial(1.25, 16.58), radial(0.08, 17.92), 0.042)
      }
      post('iron', [0, 15.052, 0], 1.98, 2, 0.12)
      ring('iron', [0, 15.82, 0], 1.93, 0.058, true)
      post('iron', [0, 16.55, 0], 1.33, 1.34, 0.13)
      post('iron', [0, 14.74, 0], 1.42, 1.79, 0.3)
      post('brass', [0, 18.14, 0], 0.14, 0.08, 0.94)
      for (let i = 0; i < 4; i++) {
        const h = 3.65 + i * 2.57
        const radius = 2.08 - i * 0.144
        for (let side = 0; side < 4; side++) {
          const a = (side * TAU) / 4
          add(
            'porthole',
            'iron',
            new CylinderGeometry(0.28, 0.28, 0.11, 12).rotateX(Math.PI / 2).rotateY(a),
            [radius * Math.sin(a), h, radius * Math.cos(a)],
          )
          add('porthole_lip', 'brass', new TorusGeometry(0.266, 0.045, 5, 12).rotateY(a), [
            (radius + 0.065) * Math.sin(a),
            h,
            (radius + 0.065) * Math.cos(a),
          ])
        }
      }
      for (let j = 0; j < 3; j++)
        box('stone', [0, 0.063 + j * 0.061, -4.21 + j * 0.42], [1.74, 0.137 + j * 0.122, 0.47])
    } else if (key === 'fort') {
      // Projecting stones cast a broken shadow around the parapet. The entry
      // gets a recessed double door, an arch of voussoirs and timber braces.
      for (let j = 0; j < 12; j++) {
        const a = (j * TAU) / 12
        add('corbel', 'stone', new BoxGeometry(0.44, 0.71, 0.69).rotateY(a), [
          -8.5 + 3.32 * Math.sin(a),
          13.54,
          8.5 + 3.32 * Math.cos(a),
        ])
      }
      for (let i = 0; i < 11; i++) {
        const a = ((i + 0.5) * Math.PI) / 11
        box(
          'stone',
          [Math.cos(a) * 1.58, 1.94 + Math.sin(a) * 1.58, -9.49],
          [i === 5 ? 0.73 : 0.45, 0.413, 0.548],
          a,
        )
      }
      for (const sign of [-1, 1]) {
        box('timber', [sign * 0.612, 1.393, -9.372], [1.214, 2.774, 0.064])
        box('trim', [sign * 0.609, 1.36, -9.45], [0.117, 2.46, 0.118], sign * 0.462)
        for (const y of [0.29, 1.44, 2.49])
          box('iron', [sign * 0.621, y, -9.49], [1.183, 0.136, 0.134])
        for (let i = 0; i < 4; i++)
          box('stone', [sign * 1.54, 0.246 + i * 0.493, -9.5], [0.51, 0.474, 0.55])
      }
      for (const h of [5.4, 10.4, 13.94]) post('stone', [-8.5, h, 8.5], 3.64, 3.71, 0.31)
      for (let j = 0; j < 8; j++) {
        const a = (j * TAU) / 8
        add('tower_arch', 'trim', new BoxGeometry(0.49, 1.54, 0.28).rotateY(a), [
          -8.5 + 3.42 * Math.sin(a),
          11.87,
          8.5 + 3.42 * Math.cos(a),
        ])
      }
      for (const side of [-1, 1]) {
        box('trim', [side * 5, 3.08, -9.36], [6.72, 0.17, 0.23])
        box('flag', [side * 2.45, 3.22, -9.52], [0.96, 2.18, 0.12])
        box('stone', [side * 2.45, 3.31, -9.61], [0.54, 0.54, 0.08], Math.PI / 4)
      }
    } else if (key === 'jetty') {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const z = 14.99 - (i * 30) / 7
          post('trim', [side * 1.92, 1.54, z], 0.176, 0.161, 1.03)
          post('iron', [side * 1.92, 1.94, z], 0.18, 0.18, 0.13)
          if (i === 5) continue
          for (let j = 0; j < 5; j++) {
            const knot = (u: number): Point => [
              side * 1.92,
              1.89 - 0.4 * Math.sin(u * Math.PI),
              z - (u * 30) / 7,
            ]
            rope('trim', knot(j / 5), knot((j + 1) / 5), 0.042)
          }
        }
        box('trim', [side * 1.45, 2.97, -13.64], [1.13, 1.09, 0.13])
        box('lamp', [side * 1.45, 2.97, -13.56], [0.91, 0.87, 0.061])
        box('trim', [side * 1.45, 2.97, -13.5], [0.09, 0.92, 0.08])
      }
      box('trim', [0, 2.45, -13.62], [1.4, 2.49, 0.21])
      post('iron', [1.34, 4.26, 14.4], 0.39, 0.095, 0.29)
    } else if (key === 'hulk' || key === 'wreck') {
      const hulk = key === 'hulk'
      const spar = hulk ? 'hulk_spar' : 'wreck_spar'
      const ribs = hulk ? 'hulk_timber' : 'wreck_rib'
      const step = hulk ? 1.6 : 0.85
      for (const side of [-1, 1])
        for (let i = 0; i < 6; i++) {
          const x = side * (1.63 - 0.031 * (i - 2) ** 2)
          const z = i * 1.67 - 4.4
          rope(
            ribs,
            [x * 0.8, step - 0.5, z],
            [x, step + 0.33 + 0.24 * Math.sin(i * 7 + side), z + 0.23],
            0.113,
          )
        }
      if (hulk) {
        rope(spar, [0.1, 4.61, -1.36], [0.03, 3.42, -3.6], 0.038)
        rope(spar, [0.03, 3.42, -3.6], [0, 1.6, -6.2], 0.038)
      } else {
        rope(spar, [0, 0, 0], [0.66, 2.1, 4.65], 0.127)
        rope(spar, [0.58, 1.93, 4.16], [-1.12, 2.2, 4.81], 0.074)
      }
    }
  }

  if (key === 'sloop' || key === 'brigantine' || key === 'galleon') fleet(key)
  else if (key === 'fittings') fittings()
  else coast()
}
