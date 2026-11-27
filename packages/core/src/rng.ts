export interface Rng {
  next(): number
  range(min: number, max: number): number
  int(min: number, max: number): number
  chance(probability: number): boolean
  pick<T>(items: readonly T[]): T
}

/** Deterministic Mulberry32 PRNG. Never use Math.random() in sim.ts. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0

  function next(): number {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return {
    next,
    range(min: number, max: number): number {
      return min + next() * (max - min)
    },
    int(min: number, max: number): number {
      return Math.floor(min + next() * (max - min + 1))
    },
    chance(probability: number): boolean {
      return next() < probability
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) {
        throw new Error('Cannot pick from an empty array')
      }
      const index = Math.floor(next() * items.length)
      const item = items[index]
      if (item === undefined) {
        throw new Error('Unexpected undefined element during pick')
      }
      return item
    },
  }
}

/** Stable FNV-1a 32-bit hex hash of a plain JSON-serializable state snapshot. */
export function hashState(value: unknown): string {
  const str = JSON.stringify(value)
  let hash = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}
