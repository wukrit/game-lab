export type ShadowQuality = 'off' | 'low' | 'med' | 'high'
export type BenchMode = 'full' | 'quick'

export interface LabUrlParams {
  forceWebGL: boolean
  seed: number
  paused: boolean
  debug: boolean
  touch: boolean
  t: number | null
  scenario: string | null
  /** Render-scale / device-pixel-ratio cap override, clamped to 0.5..3. */
  rs: number | null
  shadowq: ShadowQuality | null
  bench: BenchMode | null
  preset: string | null
}

const SHADOW_QUALITIES: readonly ShadowQuality[] = ['off', 'low', 'med', 'high']

function parseShadowQuality(raw: string | null): ShadowQuality | null {
  if (raw === null) return null
  const normalized = raw.toLowerCase() === 'medium' ? 'med' : raw.toLowerCase()
  return SHADOW_QUALITIES.find((quality) => quality === normalized) ?? null
}

function parseBenchMode(raw: string | null): BenchMode | null {
  if (raw === null) return null
  const normalized = raw.toLowerCase()
  if (normalized === '1' || normalized === 'true' || normalized === 'full') return 'full'
  if (normalized === 'quick') return 'quick'
  return null
}

function parseOptionalString(raw: string | null): string | null {
  return raw !== null && raw.length > 0 ? raw : null
}

export function parseLabParams(search?: string): LabUrlParams {
  const raw = search ?? (typeof window !== 'undefined' ? window.location.search : '')
  const params = new URLSearchParams(raw)

  const seedRaw = params.get('seed')
  const parsedSeed = seedRaw !== null ? Number.parseInt(seedRaw, 10) : 1
  const seed = Number.isFinite(parsedSeed) ? parsedSeed : 1

  const tRaw = params.get('t')
  const parsedT = tRaw !== null ? Number.parseFloat(tRaw) : Number.NaN
  const t = Number.isFinite(parsedT) ? parsedT : null

  const rsRaw = params.get('rs')
  const parsedRs = rsRaw !== null ? Number.parseFloat(rsRaw) : Number.NaN
  const rs = Number.isFinite(parsedRs) ? Math.min(3, Math.max(0.5, parsedRs)) : null

  return {
    forceWebGL: params.get('forceWebGL') === '1' || params.get('forceWebGL') === 'true',
    seed,
    paused: params.get('paused') === '1' || params.get('paused') === 'true',
    debug: params.get('debug') === '1' || params.get('debug') === 'true',
    touch: params.get('touch') === '1' || params.get('touch') === 'true',
    t,
    scenario: params.get('scenario'),
    rs,
    shadowq: parseShadowQuality(params.get('shadowq')),
    bench: parseBenchMode(params.get('bench')),
    preset: parseOptionalString(params.get('preset')),
  }
}
