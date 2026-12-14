import { describe, expect, test } from 'bun:test'
import { ResourceScope } from '@lab/core'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ClampToEdgeWrapping, RepeatWrapping } from 'three/webgpu'
import { type FormaPart, flattenGltfParts } from '../src/assets/forma-assets.ts'
import { createWeatherMaps } from '../src/assets/weather-maps.ts'
import { dressFormaModel } from '../src/assets/woodwork.ts'

import { contourPoint, wallSegments } from '../src/sim/island-shape.ts'
import { createScenarioSpec } from '../src/sim/scenarios.ts'
import { villageModel } from '../src/world/harbor.ts'
import { CLIFF_U, IslandBuilder } from '../src/world/island-builder.ts'

describe('Helm Lab surface maps', () => {
  test('resets reuse the bakes and dispose each pair of textures independently', () => {
    const first = new ResourceScope()
    const second = new ResourceScope()
    const a = createWeatherMaps(first)
    const b = createWeatherMaps(second)
    let disposals = 0
    for (const key of ['sea', 'bank'] as const) {
      expect(a[key]).not.toBe(b[key])
      expect(a[key].image.data).toBe(b[key].image.data)
      for (const map of [a[key], b[key]])
        map.addEventListener('dispose', () => {
          disposals++
        })
    }
    first.dispose()
    expect(disposals).toBe(2)
    second.dispose()
    expect(disposals).toBe(4)
  })

  test('the cloud strip wraps in azimuth and clamps to clear sky overhead', () => {
    const scope = new ResourceScope()
    const { bank } = createWeatherMaps(scope)
    try {
      expect(bank.wrapS).toBe(RepeatWrapping)
      expect(bank.wrapT).toBe(ClampToEdgeWrapping)
      const { width, height, data } = bank.image
      const pixels = data as Uint8Array
      const top = 4 * width * (height - 1)
      // An opaque pixel on the clamped row would stretch all the way up to the zenith.
      expect(pixels.subarray(top).some((c, i) => i % 4 === 3 && c > 0)).toBe(false)
      expect(pixels.some((c, i) => i % 4 === 3 && c > 0)).toBe(true)
    } finally {
      scope.dispose()
    }
  })

  test('ripple and foam channels cross both tile seams without a jump', () => {
    const scope = new ResourceScope()
    const { sea } = createWeatherMaps(scope)
    try {
      expect(sea.wrapS).toBe(RepeatWrapping)
      expect(sea.wrapT).toBe(RepeatWrapping)
      expect(sea.generateMipmaps).toBe(true)
      const { width, height, data } = sea.image
      const pixels = data as Uint8Array
      for (const horizontal of [true, false]) {
        const n = horizontal ? width : height
        const rows = horizontal ? height : width
        const stride = horizontal ? 4 : 4 * width
        for (let channel = 0; channel < 4; channel++) {
          let interior = 0
          let wrap = 0
          for (let row = 0; row < rows; row++) {
            const start = (horizontal ? row * width : row) * 4 + channel
            const end = start + stride * (n - 1)
            wrap += Math.abs((pixels[start] ?? 0) - (pixels[end] ?? 0))
            for (let k = start; k < end; k += stride) {
              interior += Math.abs((pixels[k] ?? 0) - (pixels[k + stride] ?? 0))
            }
          }
          expect(interior).toBeGreaterThan(rows * n)
          expect(wrap).toBeLessThan((1.6 * interior) / (n - 1))
        }
      }
    } finally {
      scope.dispose()
    }
  })
})

function compatible({ geometry }: FormaPart) {
  const pos = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  return (
    geometry.index === null &&
    Object.keys(geometry.attributes).length === 2 &&
    pos.count > 0 &&
    pos.count % 3 === 0 &&
    pos.count === normal.count &&
    pos.array.every(Number.isFinite) &&
    normal.array.every(Number.isFinite)
  )
}

describe('Helm Lab model detail', () => {
  for (const key of [
    'sloop',
    'brigantine',
    'galleon',
    'fittings',
    'jetty',
    'lighthouse',
    'fort',
    'hulk',
    'wreck',
  ] as const) {
    test(`${key} accepts mergeable detail without changing the hull layout`, async () => {
      const fleet = key === 'sloop' || key === 'brigantine' || key === 'galleon'
      const path = new URL(`../assets/forma/${fleet ? 'ship_' : ''}${key}.glb`, import.meta.url)
      const { scene } = await new GLTFLoader().parseAsync(await Bun.file(path).arrayBuffer(), '')
      const scope = new ResourceScope()
      scope.trackObject(scene)
      const parts = flattenGltfParts(scene)
      const hull = parts.find((p) => p.name === 'hull__hull')
      const before = hull?.geometry.getAttribute('position').array.slice()
      const original = new Set(parts)
      try {
        dressFormaModel(key, parts)
        const added = parts.filter((p) => !original.has(p))
        expect(added.length).toBeGreaterThan(0)
        expect(added.every(compatible)).toBe(true)
        if (fleet) {
          expect(before).toBeDefined()
          expect(parts.filter((p) => p.name === 'hull__hull')).toHaveLength(1)
          expect(
            parts.find((p) => p.name === 'hull__hull')?.geometry.getAttribute('position').array,
          ).toEqual(before)
          expect(added.some((p) => p.part === 'windrose')).toBe(true)
          expect(parts.some((p) => p.part.startsWith('qd_step_'))).toBe(false)
          const wales = added.filter((p) => p.part === 'wale')
          expect(wales).toHaveLength(4)
          const hullGeometry = hull?.geometry
          if (!hullGeometry) throw new Error('Hull geometry missing')
          hullGeometry.computeBoundingBox()
          for (const part of wales) {
            part.geometry.computeBoundingBox()
            const box = part.geometry.boundingBox
            if (!box || !hullGeometry.boundingBox) throw new Error('Missing hull bounds')
            expect(box.min.z).toBeLessThanOrEqual(hullGeometry.boundingBox.min.z + 0.01)
            expect(box.max.z).toBeGreaterThanOrEqual(hullGeometry.boundingBox.max.z - 0.01)
            expect(box.min.x * box.max.x).toBeGreaterThan(0)
          }
          expect(parts.some((p) => p.part.startsWith('lantern_cage_'))).toBe(false)
        }
      } finally {
        for (const part of parts) scope.track(part.geometry)
        scope.dispose()
      }
    })
  }
})

describe('Helm Lab island models', () => {
  test('both detail levels share the complete bent coastline on every island', async () => {
    const scope = new ResourceScope()
    try {
      const path = new URL('../assets/forma/island_props.glb', import.meta.url)
      const { scene } = await new GLTFLoader().parseAsync(await Bun.file(path).arrayBuffer(), '')
      scope.trackObject(scene)
      const props = flattenGltfParts(scene)
      for (const part of props) scope.track(part.geometry)
      for (const spec of createScenarioSpec('open-sea').islands) {
        const { close, distant } = new IslandBuilder(spec).bakeLevels(props)
        scope.track(close)
        scope.track(distant)
        const pos = close.getAttribute('position')
        for (const name of ['position', 'normal', 'color']) {
          const buffer = close.getAttribute(name)
          expect(distant.getAttribute(name)).toBe(buffer)
          expect(buffer.count).toBe(pos.count)
          expect(buffer.array.every(Number.isFinite)).toBe(true)
        }
        const near = close.drawRange
        const far = distant.drawRange
        expect(near.start).toBe(0)
        expect(far.start % 3).toBe(0)
        expect(near.count % 3).toBe(0)
        expect(far.count % 3).toBe(0)
        expect(far.start + far.count).toBe(pos.count)
        expect(far.count).toBeLessThan(near.count)
        // Only triangles in this overlap are guaranteed visible at both distances.
        const shared = new Set<string>()
        for (let j = far.start; j < near.count; j++) shared.add(`${pos.getX(j)},${pos.getZ(j)}`)
        for (let j = 0; j < wallSegments(spec); j++) {
          const p = contourPoint(spec, j, CLIFF_U)
          expect(shared.has(`${Math.fround(p.x)},${Math.fround(p.y)}`)).toBe(true)
        }
      }
    } finally {
      scope.dispose()
    }
  })

  test('baking the same island and landmark pad twice preserves both sets of foliage', () => {
    const key = createScenarioSpec('open-sea').islands.find(
      (island) => island.id === 'smugglers-key',
    )
    if (!key) throw new Error('Missing lighthouse island')
    const scope = new ResourceScope()
    try {
      const bake = () => {
        const builder = new IslandBuilder(key)
        builder.addPlateau({ x: -18, y: -18 }, 5)
        const { close, distant } = builder.bakeLevels([])
        scope.track(close)
        scope.track(distant)
        return {
          near: close.drawRange,
          far: distant.drawRange,
          hashes: ['position', 'normal', 'color'].map((attr) =>
            Bun.hash(close.getAttribute(attr).array),
          ),
        }
      }
      expect(bake()).toEqual(bake())
    } finally {
      scope.dispose()
    }
  })
})

describe('The Sailmaker’s Silver waterfronts', () => {
  test('the lighthouse stands at the landward end of the Key pier and faces the water', () => {
    const { landmarks } = createScenarioSpec('open-sea')
    const tower = landmarks.find((l) => l.id === 'key-light')
    const pier = landmarks.find((l) => l.id === 'key-jetty')
    if (!tower || !pier) throw new Error('The lighthouse and pier belong together')
    const inlandX = pier.pos.x - (Math.sin(pier.yaw) * pier.size.z) / 2
    expect(Math.abs(tower.pos.z - pier.pos.z)).toBeLessThan(pier.size.x / 2)
    expect(Math.abs(tower.pos.x - inlandX)).toBeLessThan(3)
    expect(-Math.sin(tower.yaw)).toBeCloseTo(Math.sin(pier.yaw))
  })

  for (const key of [false, true]) {
    test(`${key ? 'Wharf' : 'Market'} builds as one finite mesh with the flag above the roofline`, () => {
      const dock = villageModel(key)
      try {
        const pos = dock.getAttribute('position')
        expect(pos.count).toBeGreaterThan(0)
        for (const attr of ['position', 'normal', 'color']) {
          const data = dock.getAttribute(attr)
          expect(data.count).toBe(pos.count)
          expect(data.array.every(Number.isFinite)).toBe(true)
        }
        dock.computeBoundingBox()
        expect(dock.boundingBox?.max.y).toBeGreaterThan(14)
        expect(dock.boundingBox?.max.y).toBeLessThan(18)
        expect(dock.groups).toHaveLength(0)
      } finally {
        dock.dispose()
      }
    })
  }
})
