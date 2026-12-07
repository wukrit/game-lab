// Port of games/helm-lab/sail_palette.gd plus the shared canvas colour from view.gd.
// The three approved concept plates use one accent per class: crimson (sloop), teal
// (brigantine) and charcoal (galleon). The game keeps the plates' band placements where they
// read at play distance: two bands on the sloop, one broad band on the brigantine, two on the
// galleon. `baseCloth` is the single warm canvas shared by every class; the stripe and the
// masthead pennant both use the same accent instance in Godot, so they share one hex here too.

export type ShipPreset = 'sloop' | 'brigantine' | 'galleon'

export interface SailBand {
  /** Band centre in UV space (0 = yard, 1 = foot). */
  center: number
  /** Full band height in UV space; 0 disables the band. */
  width: number
}

export interface SailPalettePreset {
  preset: ShipPreset
  /** Warm off-white canvas every class shares (`Color.html("#e8dac0")` in view.gd). */
  baseCloth: string
  /** Accent stripe painted across the canvas. */
  stripe: string
  /** Hull stripe, canvas band and pennant colour are all this same value. */
  accent: string
  /** Glow colour for the pennant shader's emission channel. */
  emission: string
  bandA: SailBand
  bandB: SailBand
  headsails: number
  pennant: {
    color: string
    glow: string
  }
}

export const SAIL_CANVAS = '#e8dac0'

export const SAIL_PALETTES: Record<ShipPreset, SailPalettePreset> = {
  sloop: {
    preset: 'sloop',
    baseCloth: SAIL_CANVAS,
    stripe: '#c0392b',
    accent: '#c0392b',
    emission: '#7a1220',
    bandA: { center: 0.52, width: 0.24 },
    bandB: { center: 0.91, width: 0.1 },
    headsails: 2,
    pennant: { color: '#c0392b', glow: '#7a1220' },
  },
  brigantine: {
    preset: 'brigantine',
    baseCloth: SAIL_CANVAS,
    stripe: '#1f8a8a',
    accent: '#1f8a8a',
    emission: '#0c3b3b',
    bandA: { center: 0.5, width: 0.17 },
    bandB: { center: 0, width: 0 },
    headsails: 1,
    pennant: { color: '#1f8a8a', glow: '#0c3b3b' },
  },
  galleon: {
    preset: 'galleon',
    baseCloth: SAIL_CANVAS,
    stripe: '#26262e',
    accent: '#26262e',
    emission: '#101014',
    bandA: { center: 0.43, width: 0.11 },
    bandB: { center: 0.74, width: 0.11 },
    headsails: 1,
    pennant: { color: '#26262e', glow: '#101014' },
  },
}

const FALLBACK = SAIL_PALETTES.sloop

/** Resolve a preset name (including an unknown one) to its complete palette. */
export function sailPalette(preset: string): SailPalettePreset {
  return SAIL_PALETTES[preset as ShipPreset] ?? FALLBACK
}

export function accent(preset: string): string {
  return sailPalette(preset).accent
}

export function emission(preset: string): string {
  return sailPalette(preset).emission
}

export function bandA(preset: string): SailBand {
  return sailPalette(preset).bandA
}

export function bandB(preset: string): SailBand {
  return sailPalette(preset).bandB
}

export function headsails(preset: string): number {
  return sailPalette(preset).headsails
}
