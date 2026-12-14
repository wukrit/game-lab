import type { LandmarkSpec } from './types.ts'

// Both painted towns face along local +X, with the berth at their origin.
// The solid landmark runs all the way to shore, including beneath the town.
// Only the stretch between the outer edge of the quay and the sea needs planks.
export const PIER_OVERHANG = 6
export const QUAY_HEIGHT = 1.62
export const QUAY_DEPTH = 12.36
export const QUAY_WIDTH = 31

export function harborLayout(jetty: LandmarkSpec) {
  const key = jetty.id === 'key-jetty'
  const quayFromBerth = (key ? 33 : 51) + 0.6
  const length = PIER_OVERHANG + quayFromBerth - QUAY_DEPTH / 2
  const quayOffset = jetty.size.z / 2 - length - QUAY_DEPTH / 2
  return {
    islandId: key ? 'smugglers-key' : 'turtle-isle',
    length,
    pierOffset: (jetty.size.z - length) / 2,
    quayOffset,
    x: jetty.pos.x + Math.sin(jetty.yaw) * quayOffset,
    z: jetty.pos.z,
  }
}
