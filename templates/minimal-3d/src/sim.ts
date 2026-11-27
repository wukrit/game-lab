import { createRng, type Rng } from '@lab/core'

export interface SimInput {
  moveX: number
  moveZ: number
}

export interface SimTuning {
  moveSpeed: number
  arenaHalfSize: number
  collectRadius: number
}

export interface SimState {
  seed: number
  scenario: string
  tick: number
  elapsed: number
  score: number
  playerX: number
  playerZ: number
  playerYaw: number
  targetX: number
  targetZ: number
  collectedThisTick: boolean
}

export interface SimContext {
  state: SimState
  rng: Rng
}

function spawnTarget(rng: Rng, halfSize: number, avoidX: number, avoidZ: number): [number, number] {
  const margin = Math.max(1.5, halfSize - 1.2)
  for (let i = 0; i < 16; i++) {
    const x = rng.range(-margin, margin)
    const z = rng.range(-margin, margin)
    if (Math.hypot(x - avoidX, z - avoidZ) > 2.5) {
      return [x, z]
    }
  }
  return [margin * 0.6, -margin * 0.6]
}

export function createSim(seed = 1, scenario = 'default', tuning?: Partial<SimTuning>): SimContext {
  const rng = createRng(seed)
  const halfSize = tuning?.arenaHalfSize ?? 7.2
  const [targetX, targetZ] =
    scenario === 'close-target' ? [0, -2.4] : spawnTarget(rng, halfSize, 0, 0)

  return {
    rng,
    state: {
      seed,
      scenario,
      tick: 0,
      elapsed: 0,
      score: 0,
      playerX: 0,
      playerZ: 0,
      playerYaw: 0,
      targetX,
      targetZ,
      collectedThisTick: false,
    },
  }
}

export function stepSim(ctx: SimContext, input: SimInput, dt: number, tuning: SimTuning): void {
  const s = ctx.state
  s.tick += 1
  s.elapsed += dt
  s.collectedThisTick = false

  const len = Math.hypot(input.moveX, input.moveZ)
  if (len > 0) {
    const nx = input.moveX / len
    const nz = input.moveZ / len
    s.playerX = Math.max(
      -tuning.arenaHalfSize,
      Math.min(tuning.arenaHalfSize, s.playerX + nx * tuning.moveSpeed * dt),
    )
    s.playerZ = Math.max(
      -tuning.arenaHalfSize,
      Math.min(tuning.arenaHalfSize, s.playerZ + nz * tuning.moveSpeed * dt),
    )
    s.playerYaw = Math.atan2(-nx, -nz)
  }

  const dist = Math.hypot(s.playerX - s.targetX, s.playerZ - s.targetZ)
  if (dist <= tuning.collectRadius) {
    s.score += 1
    s.collectedThisTick = true
    const [tx, tz] = spawnTarget(ctx.rng, tuning.arenaHalfSize, s.playerX, s.playerZ)
    s.targetX = tx
    s.targetZ = tz
  }
}

export function serializeSim(state: SimState): Record<string, unknown> {
  return {
    seed: state.seed,
    scenario: state.scenario,
    tick: state.tick,
    elapsed: Number(state.elapsed.toFixed(4)),
    score: state.score,
    player: {
      x: Number(state.playerX.toFixed(4)),
      z: Number(state.playerZ.toFixed(4)),
      yaw: Number(state.playerYaw.toFixed(4)),
    },
    target: {
      x: Number(state.targetX.toFixed(4)),
      z: Number(state.targetZ.toFixed(4)),
    },
  }
}
