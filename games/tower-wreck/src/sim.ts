import RAPIER from '@dimforge/rapier3d-compat'
import { createRng } from '@lab/core'

export type TowerScenario = 'default' | 'tall-tower' | 'twin-pillars'
export type BlockKind = 'crate' | 'beam' | 'crown'

export interface PhysicsInput {
  moveX: number
  moveZ: number
  dash: boolean
}

export interface PhysicsTuning {
  pushForce: number
  dashImpulse: number
  dashLift: number
  dashCooldown: number
  gravity: number
  crateRestitution: number
}

export interface BlockSpec {
  id: number
  kind: BlockKind
  hx: number
  hy: number
  hz: number
  colorIndex: number
}

export interface BodySnapshot {
  id: number
  x: number
  y: number
  z: number
  qx: number
  qy: number
  qz: number
  qw: number
  knocked: boolean
}

interface TrackedBlock {
  spec: BlockSpec
  body: RAPIER.RigidBody
  originX: number
  originY: number
  originZ: number
  knocked: boolean
}

export interface StepEvents {
  dashed: boolean
  newlyKnocked: number
  crownJustToppled: boolean
}

export interface TowerSim {
  readonly seed: number
  readonly scenario: TowerScenario
  tick: number
  elapsed: number
  score: number
  combo: number
  knockedCount: number
  crownDown: boolean
  boostCharge: number
  lastEvents: StepEvents
  step(input: PhysicsInput, dt: number, tuning: PhysicsTuning): StepEvents
  getPlayerBody(): BodySnapshot
  getBlockSpecs(): readonly BlockSpec[]
  getBlockBodies(): BodySnapshot[]
  serialize(): Record<string, unknown>
  dispose(): void
}

let rapierReady: Promise<void> | null = null

export function initRapier(): Promise<void> {
  if (!rapierReady) {
    rapierReady = RAPIER.init()
  }
  return rapierReady
}

function readBody(id: number, body: RAPIER.RigidBody, knocked: boolean): BodySnapshot {
  const t = body.translation()
  const r = body.rotation()
  return { id, x: t.x, y: t.y, z: t.z, qx: r.x, qy: r.y, qz: r.z, qw: r.w, knocked }
}

function buildTowerBlueprint(
  scenario: TowerScenario,
): Array<{ kind: BlockKind; x: number; y: number; z: number; hx: number; hy: number; hz: number }> {
  const layout: Array<{
    kind: BlockKind
    x: number
    y: number
    z: number
    hx: number
    hy: number
    hz: number
  }> = []

  if (scenario === 'tall-tower') {
    for (let row = 0; row < 5; row++) {
      const y = 0.52 + row * 1.04
      if (row % 2 === 0) {
        layout.push(
          { kind: 'crate', x: -0.7, y, z: -2.6, hx: 0.48, hy: 0.5, hz: 0.48 },
          { kind: 'crate', x: 0.7, y, z: -2.6, hx: 0.48, hy: 0.5, hz: 0.48 },
        )
      } else {
        layout.push({ kind: 'beam', x: 0, y, z: -2.6, hx: 1.35, hy: 0.32, hz: 0.52 })
      }
    }
    layout.push({ kind: 'crown', x: 0, y: 5.95, z: -2.6, hx: 0.45, hy: 0.45, hz: 0.45 })
    return layout
  }

  if (scenario === 'twin-pillars') {
    for (const side of [-2.2, 2.2]) {
      for (let row = 0; row < 3; row++) {
        layout.push({
          kind: 'crate',
          x: side,
          y: 0.52 + row * 1.04,
          z: -2.8,
          hx: 0.55,
          hy: 0.5,
          hz: 0.55,
        })
      }
    }
    layout.push(
      { kind: 'beam', x: 0, y: 3.46, z: -2.8, hx: 2.9, hy: 0.3, hz: 0.58 },
      { kind: 'crate', x: -0.8, y: 4.28, z: -2.8, hx: 0.46, hy: 0.48, hz: 0.46 },
      { kind: 'crate', x: 0.8, y: 4.28, z: -2.8, hx: 0.46, hy: 0.48, hz: 0.46 },
      { kind: 'crown', x: 0, y: 4.35, z: -2.8, hx: 0.48, hy: 0.48, hz: 0.48 },
    )
    return layout
  }

  // Default: 3-tier interlocking castle + golden crown
  for (let col = -1; col <= 1; col++) {
    layout.push({ kind: 'crate', x: col * 1.35, y: 0.52, z: -2.4, hx: 0.5, hy: 0.5, hz: 0.5 })
  }
  layout.push(
    { kind: 'beam', x: -0.7, y: 1.36, z: -2.4, hx: 1.25, hy: 0.28, hz: 0.54 },
    { kind: 'beam', x: 0.7, y: 1.36, z: -2.4, hx: 1.25, hy: 0.28, hz: 0.54 },
    { kind: 'crate', x: -0.85, y: 2.18, z: -2.4, hx: 0.48, hy: 0.5, hz: 0.48 },
    { kind: 'crate', x: 0.85, y: 2.18, z: -2.4, hx: 0.48, hy: 0.5, hz: 0.48 },
    { kind: 'beam', x: 0, y: 3.02, z: -2.4, hx: 1.45, hy: 0.28, hz: 0.52 },
    { kind: 'crown', x: 0, y: 3.82, z: -2.4, hx: 0.46, hy: 0.46, hz: 0.46 },
  )
  return layout
}

export async function createTowerSim(
  seed = 1,
  scenario: TowerScenario = 'default',
  tuning: PhysicsTuning,
): Promise<TowerSim> {
  await initRapier()
  const rng = createRng(seed)
  const world = new RAPIER.World({ x: 0, y: tuning.gravity, z: 0 })
  world.timestep = 1 / 60

  // Arena plinth (20m x 20m)
  const floorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0))
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.5, 10).setFriction(0.85), floorBody)

  // Subtle low bumpers only on the player's side/back so blocks can still fly off the far edges
  const backBumper = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0.35, 9.7),
  )
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.4, 0.3).setRestitution(0.5), backBumper)

  const playerBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 1.0, 4.6)
      .setLinearDamping(0.45)
      .setAngularDamping(0.35)
      .setCcdEnabled(true),
  )
  world.createCollider(
    RAPIER.ColliderDesc.ball(0.72).setRestitution(0.28).setDensity(2.6).setFriction(0.8),
    playerBody,
  )

  const blueprint = buildTowerBlueprint(scenario)
  const blocks: TrackedBlock[] = blueprint.map((item, idx) => {
    const jitterX = item.kind === 'crown' ? 0 : rng.range(-0.025, 0.025)
    const jitterZ = item.kind === 'crown' ? 0 : rng.range(-0.025, 0.025)
    const x = item.x + jitterX
    const z = item.z + jitterZ
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, item.y, z)
        .setLinearDamping(0.15)
        .setAngularDamping(0.2),
    )
    const density = item.kind === 'crown' ? 1.4 : item.kind === 'beam' ? 0.9 : 1.0
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(item.hx, item.hy, item.hz)
        .setRestitution(tuning.crateRestitution)
        .setDensity(density)
        .setFriction(0.75),
      body,
    )
    return {
      spec: {
        id: idx + 1,
        kind: item.kind,
        hx: item.hx,
        hy: item.hy,
        hz: item.hz,
        colorIndex: idx % 3,
      },
      body,
      originX: x,
      originY: item.y,
      originZ: z,
      knocked: false,
    }
  })

  let tick = 0
  let elapsed = 0
  let score = 0
  let combo = 0
  let comboTimer = 0
  let knockedCount = 0
  let crownDown = false
  let dashCooldownRemaining = 0
  let aimX = 0
  let aimZ = -1
  let lastEvents: StepEvents = { dashed: false, newlyKnocked: 0, crownJustToppled: false }

  return {
    seed,
    scenario,
    get tick() {
      return tick
    },
    set tick(v) {
      tick = v
    },
    get elapsed() {
      return elapsed
    },
    set elapsed(v) {
      elapsed = v
    },
    get score() {
      return score
    },
    set score(v) {
      score = v
    },
    get combo() {
      return combo
    },
    set combo(v) {
      combo = v
    },
    get knockedCount() {
      return knockedCount
    },
    set knockedCount(v) {
      knockedCount = v
    },
    get crownDown() {
      return crownDown
    },
    set crownDown(v) {
      crownDown = v
    },
    get boostCharge() {
      return dashCooldownRemaining <= 0
        ? 1
        : Math.max(0, 1 - dashCooldownRemaining / Math.max(0.05, tuning.dashCooldown))
    },
    get lastEvents() {
      return lastEvents
    },
    step(input, dt, activeTuning) {
      tick += 1
      elapsed += dt
      world.gravity = { x: 0, y: activeTuning.gravity, z: 0 }
      world.timestep = dt

      if (dashCooldownRemaining > 0) {
        dashCooldownRemaining = Math.max(0, dashCooldownRemaining - dt)
      }
      if (comboTimer > 0) {
        comboTimer = Math.max(0, comboTimer - dt)
        if (comboTimer === 0) combo = 0
      }

      const len = Math.hypot(input.moveX, input.moveZ)
      if (len > 0.05) {
        const nx = input.moveX / Math.max(1, len)
        const nz = input.moveZ / Math.max(1, len)
        aimX = nx / Math.hypot(nx, nz)
        aimZ = nz / Math.hypot(nx, nz)
        playerBody.applyImpulse(
          { x: nx * activeTuning.pushForce * dt, y: 0, z: nz * activeTuning.pushForce * dt },
          true,
        )
      }

      let dashed = false
      if (input.dash && dashCooldownRemaining <= 0) {
        dashed = true
        dashCooldownRemaining = activeTuning.dashCooldown
        playerBody.applyImpulse(
          {
            x: aimX * activeTuning.dashImpulse,
            y: activeTuning.dashLift,
            z: aimZ * activeTuning.dashImpulse,
          },
          true,
        )
      }

      world.step()

      // Respawn player sphere on plinth if it falls off the edge
      const pPos = playerBody.translation()
      if (pPos.y < -4) {
        playerBody.setTranslation({ x: 0, y: 1.4, z: 5.8 }, true)
        playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
        playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
      }

      let newlyKnocked = 0
      let crownJustToppled = false
      for (const b of blocks) {
        if (b.knocked) continue
        const pos = b.body.translation()
        const dist = Math.hypot(pos.x - b.originX, pos.z - b.originZ)
        const dropped = b.originY - pos.y > 0.7 || pos.y < -0.5
        if (dist > 1.25 || dropped) {
          b.knocked = true
          knockedCount += 1
          newlyKnocked += 1
          combo += 1
          comboTimer = 1.6
          const basePoints = b.spec.kind === 'crown' ? 500 : 100
          score += basePoints * Math.min(4, combo)
          if (b.spec.kind === 'crown') {
            crownDown = true
            crownJustToppled = true
          }
        }
      }

      lastEvents = { dashed, newlyKnocked, crownJustToppled }
      return lastEvents
    },
    getPlayerBody: () => readBody(0, playerBody, false),
    getBlockSpecs: () => blocks.map((b) => b.spec),
    getBlockBodies: () => blocks.map((b) => readBody(b.spec.id, b.body, b.knocked)),
    serialize() {
      const p = readBody(0, playerBody, false)
      return {
        seed,
        scenario,
        tick,
        elapsed: Number(elapsed.toFixed(4)),
        score,
        combo,
        knockedCount,
        totalBlocks: blocks.length,
        crownDown,
        player: {
          x: Number(p.x.toFixed(3)),
          y: Number(p.y.toFixed(3)),
          z: Number(p.z.toFixed(3)),
        },
      }
    },
    dispose() {
      world.free()
    },
  }
}
