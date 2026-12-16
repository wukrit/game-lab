import { describe, expect, test } from 'bun:test'
import { ResourceScope } from '@lab/core'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import {
  Box3,
  ClampToEdgeWrapping,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  Triangle,
  Vector3,
} from 'three/webgpu'
import manifest from '../assets/baku/manifest.json'
import { flattenGltfParts, type ModelPart } from '../src/assets/model-assets.ts'
import { nominalDims } from '../src/assets/ship-layout.ts'
import { createWeatherMaps } from '../src/assets/weather-maps.ts'
import { harborLayout, QUAY_DEPTH, QUAY_HEIGHT, QUAY_WIDTH } from '../src/sim/harbor.ts'
import { contourPoint, wallSegments } from '../src/sim/island-shape.ts'
import { createScenarioSpec } from '../src/sim/scenarios.ts'
import { surveyPassage } from '../src/sim/voyage.ts'
import { CLIFF_U, IslandBuilder, landmarkPadRadius } from '../src/world/island-builder.ts'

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
      expect(bank.generateMipmaps).toBe(true)
      expect(bank.minFilter).toBe(LinearMipmapLinearFilter)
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

function compatible({ geometry }: ModelPart) {
  const pos = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  return (
    geometry.index === null &&
    Object.keys(geometry.attributes).every((key) =>
      ['position', 'normal', 'color'].includes(key),
    ) &&
    pos.count > 0 &&
    pos.count % 3 === 0 &&
    pos.count === normal.count &&
    pos.array.every(Number.isFinite) &&
    normal.array.every(Number.isFinite)
  )
}

async function readModel(key: string, scope: ResourceScope) {
  const path = new URL(`../assets/baku/${key}.glb`, import.meta.url)
  const bytes = await Bun.file(path).arrayBuffer()
  const { scene } = await new GLTFLoader().parseAsync(bytes, '')
  scope.trackObject(scene)
  const parts = flattenGltfParts(scene)
  for (const p of parts) scope.track(p.geometry)
  return parts
}

describe('Baku model library', () => {
  for (const [file, entry] of Object.entries(manifest)) {
    test(`${file} matches the export and keeps its paint and flat geometry`, async () => {
      const scope = new ResourceScope()
      try {
        const bytes = await Bun.file(
          new URL(`../assets/baku/${file}`, import.meta.url),
        ).arrayBuffer()
        expect(bytes.byteLength).toBe(entry.bytes)
        expect(new Bun.CryptoHasher('sha256').update(bytes).digest('hex')).toBe(entry.sha256)
        const parts = await readModel(file.slice(0, -4), scope)
        expect(parts.length).toBeGreaterThan(0)
        expect(new Set(parts.map((p) => p.name)).size).toBe(parts.length)
        expect(parts.every(compatible)).toBe(true)
        for (const { material, geometry } of parts) {
          expect(material).not.toBe('')
          const paint = geometry.getAttribute('color')
          if (material === 'painted' || (file === 'targets.glb' && material === 'white')) {
            expect(paint.itemSize).toBe(3)
            expect(paint.count).toBe(geometry.getAttribute('position').count)
            expect(paint.array.every(Number.isFinite)).toBe(true)
          }
        }
      } finally {
        scope.dispose()
      }
    })
  }
  for (const preset of ['sloop', 'brigantine', 'galleon'] as const) {
    test(`${preset} exposes one true hull for the rig and rowlock queries`, async () => {
      const scope = new ResourceScope()
      try {
        const parts = await readModel(`ship_${preset}`, scope)
        const hulls = parts.filter((p) => p.name === 'hull__hull')
        expect(hulls).toHaveLength(1)
        const geometry = hulls[0]?.geometry
        if (!geometry) throw new Error('Hull missing')
        geometry.computeBoundingBox()
        const box = geometry.boundingBox
        if (!box) throw new Error('Hull bounds missing')
        const dims = nominalDims(preset)
        expect(box.min.z).toBeCloseTo(-dims.length / 2)
        expect(box.max.z).toBeCloseTo(dims.length / 2)
        expect(box.min.y).toBeCloseTo(-dims.draft)
        expect(box.max.x - box.min.x).toBeCloseTo(dims.beam, 1)
        expect(new Set(parts.map((p) => p.material)).size).toBe(15)
        expect(parts.some((p) => p.material === 'window')).toBe(true)
        expect(parts.some((p) => p.material === 'lamp')).toBe(true)
      } finally {
        scope.dispose()
      }
    })
  }
  test('rig, scenery and target attachment names match the game', async () => {
    const scope = new ResourceScope()
    try {
      for (const [key, ids] of Object.entries({
        scenery: [
          'market',
          'wharf',
          'sweep',
          'gull',
          'dolphin',
          'trader',
          'ferry',
          'lantern',
          'bottle',
          'float',
          'glints',
        ],
        targets: ['barge', 'kegs', 'watch-nest', 'fort-battery', 'hulk', 'pennant'],
        fittings: [
          'mast_spar',
          'mast_top',
          'mast_step',
          'mast_partners',
          'mast_cap',
          'mast_crosstree',
          'mast_collar',
          'helmstand',
          'wheel',
          'oarport_ring',
          'yard',
          'rudder',
          'rudder_gudgeon',
          'buoy_gate',
          'buoy_slalom',
          'buoy_channel',
        ],
      })) {
        const parts = await readModel(key, scope)
        for (const id of ids) expect(parts.some((p) => p.part === id)).toBe(true)
      }
    } finally {
      scope.dispose()
    }
  })
})

describe('Helm Lab island models', () => {
  test('both detail levels share the complete bent coastline on every island', async () => {
    const scope = new ResourceScope()
    try {
      const path = new URL('../assets/baku/island_props.glb', import.meta.url)
      const { scene } = await new GLTFLoader().parseAsync(await Bun.file(path).arrayBuffer(), '')
      scope.trackObject(scene)
      const props = flattenGltfParts(scene)
      for (const part of props) scope.track(part.geometry)
      for (const kind of ['palm', 'bush'])
        for (let i = 0; i < 4; i++) {
          for (const level of ['near', 'shared', 'far']) {
            expect(props.some((p) => p.part === `${kind}${i}_${level}`)).toBe(true)
          }
        }
      let swaying = false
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
        const flex = close.getAttribute('palmFlex')
        expect(flex.count).toBe(pos.count)
        expect(flex.array.every((x) => x >= 0 && x <= 1)).toBe(true)
        if (flex.array.some((x) => x > 0.25)) swaying = true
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
      expect(swaying).toBe(true)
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
  test('both town decks meet the pier and stay clear of terrain and props at either distance', async () => {
    const scope = new ResourceScope()
    try {
      const scene = createScenarioSpec('open-sea')
      const props = await readModel('island_props', scope)
      const towns = await readModel('scenery', scope)
      for (const jetty of scene.landmarks.filter((l) => l.kind === 'jetty')) {
        const quay = harborLayout(jetty)
        const island = scene.islands.find((i) => i.id === quay.islandId)
        const port = surveyPassage(scene).ports.find((p) => p.id === quay.islandId)
        const town = towns.find(
          (t) => t.part === (quay.islandId === 'smugglers-key' ? 'wharf' : 'market'),
        )
        if (!island || !port || !town) throw new Error('Missing port')
        // Locate the actual edge of the painted boards relative to the berth.
        const pos = town.geometry.getAttribute('position')
        let edge = -Infinity
        for (let i = 0; i < pos.count; i++) {
          if (Math.abs(pos.getY(i) - QUAY_HEIGHT) < 0.001) edge = Math.max(edge, pos.getX(i))
        }
        const sign = Math.sin(jetty.yaw)
        expect(port.x + sign * edge).toBeCloseTo(quay.x + (sign * QUAY_DEPTH) / 2, 3)
        expect(quay.quayOffset + QUAY_DEPTH / 2).toBeCloseTo(quay.pierOffset - quay.length / 2)
        expect(quay.pierOffset + quay.length / 2).toBeCloseTo(jetty.size.z / 2)

        const builder = new IslandBuilder(island)
        if (quay.islandId === 'smugglers-key') {
          const light = scene.landmarks.find((l) => l.kind === 'lighthouse')
          if (!light) throw new Error('Missing lighthouse')
          builder.addPlateau(
            { x: light.pos.x - island.pos.x, y: light.pos.z - island.pos.z },
            landmarkPadRadius(light.kind),
          )
        }
        builder.reserveQuay(quay)
        const { close, distant } = builder.bakeLevels(props)
        scope.track(close)
        scope.track(distant)
        // Both draw ranges share this buffer. Test whole triangles, including
        // broad hillside faces whose corners can all fall outside the landing.
        const vertices = close.getAttribute('position')
        const clearance = new Box3().setFromCenterAndSize(
          new Vector3(quay.x - island.pos.x, QUAY_HEIGHT + 8, quay.z - island.pos.z),
          new Vector3(QUAY_DEPTH, 16, QUAY_WIDTH),
        )
        const face = new Triangle()
        let hits = 0
        for (let i = 0; i < vertices.count; i += 3) {
          face.setFromAttributeAndIndices(vertices, i, i + 1, i + 2)
          if (clearance.intersectsTriangle(face)) hits++
        }
        expect(hits, quay.islandId).toBe(0)
      }
    } finally {
      scope.dispose()
    }
  })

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
    test(`${key ? 'Wharf' : 'Market'} builds as one finite mesh with the flag above the roofline`, async () => {
      const scope = new ResourceScope()
      try {
        const dock = (await readModel('scenery', scope)).find(
          (p) => p.part === (key ? 'wharf' : 'market'),
        )?.geometry
        if (!dock) throw new Error('Missing town')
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
        scope.dispose()
      }
    })
  }
})
