import type { ResourceScope } from '@lab/core'
import { DataTexture, LinearFilter, RedFormat, RepeatWrapping } from 'three/webgpu'
import { unitHash } from '../sim/weather.ts'

// Cylindrical sky chart. Seven bright stars make the Dipper, three tightly
// spaced blue-white stars mark Orion's belt, and Cassiopeia forms a W.
export function createStarChart(scope: ResourceScope) {
  const width = 2048,
    height = 384
  const stars = new Uint8Array(width * height)
  function point(x: number, y: number, size: number, luminosity: number) {
    for (let j = Math.floor(y) - 4; j <= y + 4; j++)
      for (let i = Math.floor(x) - 4; i <= x + 4; i++) {
        if (j < 0 || j >= height) continue
        const d = ((i - x) ** 2 + (j - y) ** 2) / size ** 2
        const index = j * width + ((i + width) % width)
        stars[index] = Math.max(
          stars[index] ?? 0,
          luminosity * (0.84 * Math.exp(-d) + 0.16 * Math.exp(-d * 0.12)),
        )
      }
  }
  for (let i = 0; i < 1700; i++) {
    const b = unitHash(379, i)
    point(width * unitHash(531, i), height * unitHash(129, i), 0.29 + 0.32 * b, 50 + 140 * b * b)
  }
  const group = (x: number, y: number, points: number[][]) => {
    for (const [dx = 0, dy = 0] of points) point(x + dx, y + dy, 0.84, 255)
  }
  group(788, 112, [
    [0, 27],
    [21, 19],
    [39, 22],
    [60, 11],
    [93, 16],
    [88, -6],
    [61, -7],
  ])
  group(1126, 116, [
    [-24, 33],
    [19, 39],
    [-7, 6],
    [0, 2],
    [7, -2],
    [-18, -29],
    [23, -25],
  ])
  group(1680, 146, [
    [-35, 8],
    [-19, -9],
    [0, 5],
    [14, -16],
    [35, 13],
  ])
  const chart = scope.track(new DataTexture(stars, width, height, RedFormat))
  chart.minFilter = chart.magFilter = LinearFilter
  chart.wrapS = RepeatWrapping
  chart.needsUpdate = true
  return chart
}
