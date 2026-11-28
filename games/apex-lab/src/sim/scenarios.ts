import type {
  DrivingScenarioId,
  ScenarioSpec,
  SlalomCone,
  StaticBoxProp,
  SurfacePatch,
  SurfaceType,
} from './types.ts'

export const SURFACE_PROPS: Record<SurfaceType, { mu: number; rollingDrag: number }> = {
  asphalt: { mu: 1.0, rollingDrag: 0.014 },
  wet: { mu: 0.68, rollingDrag: 0.018 },
  dirt: { mu: 0.56, rollingDrag: 0.036 },
  ice: { mu: 0.22, rollingDrag: 0.009 },
}

function buildProvingGroundProps(): {
  boxes: StaticBoxProp[]
  surfaces: SurfacePatch[]
  cones: SlalomCone[]
} {
  const boxes: StaticBoxProp[] = []

  // 1. Launch ramp + landing table + down-ramp on the right straight (x = 18)
  boxes.push(
    {
      kind: 'ramp',
      pos: { x: 18, y: 0.45, z: -26 },
      rot: { x: 0.14, y: 0, z: 0 },
      halfExtents: { x: 4.5, y: 0.45, z: 7.5 },
      color: '#d97736',
    },
    {
      kind: 'table',
      pos: { x: 18, y: 0.9, z: -43 },
      rot: { x: 0, y: 0, z: 0 },
      halfExtents: { x: 4.5, y: 0.9, z: 9.5 },
      color: '#394b66',
    },
    {
      kind: 'ramp',
      pos: { x: 18, y: 0.45, z: -61 },
      rot: { x: -0.11, y: 0, z: 0 },
      halfExtents: { x: 4.5, y: 0.45, z: 8.5 },
      color: '#4e688f',
    },
  )

  // 2. Washboard & speed-bump gauntlet on the left straight (x = -18)
  for (let i = 0; i < 6; i++) {
    boxes.push({
      kind: 'bump',
      pos: { x: -18, y: 0.055, z: -12 - i * 3.4 },
      rot: { x: 0, y: 0, z: 0 },
      halfExtents: { x: 3.4, y: 0.055, z: 0.55 },
      color: '#eab308',
    })
  }
  // Three taller staggered articulation bumps to show independent left/right suspension travel
  for (let i = 0; i < 3; i++) {
    const side = i % 2 === 0 ? -1.4 : 1.4
    boxes.push({
      kind: 'bump',
      pos: { x: -18 + side, y: 0.09, z: -38 - i * 7.5 },
      rot: { x: 0, y: 0, z: 0 },
      halfExtents: { x: 1.9, y: 0.09, z: 1.4 },
      color: '#f97316',
    })
  }

  // 3. Banked berm along the far north arc (z = -84)
  for (let i = -3; i <= 3; i++) {
    boxes.push({
      kind: 'bank',
      pos: { x: i * 15, y: 1.1, z: -84 },
      rot: { x: -0.22, y: 0, z: 0 },
      halfExtents: { x: 7.8, y: 0.6, z: 5.5 },
      color: '#334663',
    })
  }

  // 4. Low arena perimeter walls (220m x 180m)
  const gx = 110
  const gz = 90
  boxes.push(
    {
      kind: 'barrier',
      pos: { x: 0, y: 0.8, z: -gz },
      rot: { x: 0, y: 0, z: 0 },
      halfExtents: { x: gx, y: 0.8, z: 0.8 },
      color: '#475569',
    },
    {
      kind: 'barrier',
      pos: { x: 0, y: 0.8, z: gz },
      rot: { x: 0, y: 0, z: 0 },
      halfExtents: { x: gx, y: 0.8, z: 0.8 },
      color: '#475569',
    },
    {
      kind: 'barrier',
      pos: { x: -gx, y: 0.8, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
      halfExtents: { x: 0.8, y: 0.8, z: gz },
      color: '#475569',
    },
    {
      kind: 'barrier',
      pos: { x: gx, y: 0.8, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
      halfExtents: { x: 0.8, y: 0.8, z: gz },
      color: '#475569',
    },
  )

  // Surface friction test patches (asphalt is default everywhere else)
  const surfaces: SurfacePatch[] = [
    {
      surface: 'wet',
      minX: 36,
      maxX: 54,
      minZ: -55,
      maxZ: 15,
      mu: SURFACE_PROPS.wet.mu,
      rollingDrag: SURFACE_PROPS.wet.rollingDrag,
      color: '#1e3a5f',
    },
    {
      surface: 'dirt',
      minX: -66,
      maxX: -36,
      minZ: -55,
      maxZ: 20,
      mu: SURFACE_PROPS.dirt.mu,
      rollingDrag: SURFACE_PROPS.dirt.rollingDrag,
      color: '#6b4c35',
    },
    {
      surface: 'ice',
      minX: 60,
      maxX: 82,
      minZ: -45,
      maxZ: 15,
      mu: SURFACE_PROPS.ice.mu,
      rollingDrag: SURFACE_PROPS.ice.rollingDrag,
      color: '#7dd3fc',
    },
  ]

  // Slalom cones along center-west corridor
  const cones: SlalomCone[] = []
  for (let i = 0; i < 8; i++) {
    cones.push({
      x: (i % 2 === 0 ? -1 : 1) * 2.8,
      z: -16 - i * 9.5,
    })
  }

  return { boxes, surfaces, cones }
}

export function createScenarioSpec(scenario: DrivingScenarioId): ScenarioSpec {
  const base = buildProvingGroundProps()

  switch (scenario) {
    case 'ramp-jump':
      return {
        id: scenario,
        spawnPos: { x: 18, y: 0.9, z: 14 },
        spawnYaw: 0,
        initialSpeedMs: 18,
        groundHalfX: 110,
        groundHalfZ: 90,
        ...base,
      }
    case 'bump-gauntlet':
      return {
        id: scenario,
        spawnPos: { x: -18, y: 0.9, z: 2 },
        spawnYaw: 0,
        initialSpeedMs: 10,
        groundHalfX: 110,
        groundHalfZ: 90,
        ...base,
      }
    case 'skidpad-drift':
      return {
        id: scenario,
        spawnPos: { x: 0, y: 0.9, z: 38 },
        spawnYaw: 0,
        initialSpeedMs: 14,
        groundHalfX: 110,
        groundHalfZ: 90,
        ...base,
      }
    default:
      return {
        id: 'proving-ground',
        spawnPos: { x: 0, y: 0.9, z: 12 },
        spawnYaw: 0,
        initialSpeedMs: 0,
        groundHalfX: 110,
        groundHalfZ: 90,
        ...base,
      }
  }
}

export function querySurfaceAt(
  spec: ScenarioSpec,
  x: number,
  z: number,
): { surface: SurfaceType; mu: number; rollingDrag: number } {
  for (const patch of spec.surfaces) {
    if (x >= patch.minX && x <= patch.maxX && z >= patch.minZ && z <= patch.maxZ) {
      return { surface: patch.surface, mu: patch.mu, rollingDrag: patch.rollingDrag }
    }
  }
  return {
    surface: 'asphalt',
    mu: SURFACE_PROPS.asphalt.mu,
    rollingDrag: SURFACE_PROPS.asphalt.rollingDrag,
  }
}
