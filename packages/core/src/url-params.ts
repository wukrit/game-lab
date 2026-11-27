export interface LabUrlParams {
  forceWebGL: boolean
  seed: number
  paused: boolean
  debug: boolean
  touch: boolean
  t: number | null
  scenario: string | null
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

  return {
    forceWebGL: params.get('forceWebGL') === '1' || params.get('forceWebGL') === 'true',
    seed,
    paused: params.get('paused') === '1' || params.get('paused') === 'true',
    debug: params.get('debug') === '1' || params.get('debug') === 'true',
    touch: params.get('touch') === '1' || params.get('touch') === 'true',
    t,
    scenario: params.get('scenario'),
  }
}
