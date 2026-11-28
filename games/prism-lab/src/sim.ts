export const LOOK_PRESETS = ['iridescent', 'toon', 'ps1', 'synthwave'] as const
export type LookPreset = (typeof LOOK_PRESETS)[number]

export const LOOK_LABELS: Record<LookPreset, string> = {
  iridescent: 'Iridescent',
  toon: 'Cel Toon',
  ps1: 'Retro PS1',
  synthwave: 'Synthwave',
}

export interface PrismSimInput {
  yawDelta?: number
  pitchDelta?: number
  triggerPulse?: boolean
  cycleLook?: boolean
  selectLook?: LookPreset
}

export interface PrismSimState {
  seed: number
  scenario: string
  tick: number
  elapsed: number
  lookIndex: number
  yaw: number
  pitch: number
  pulse: number
  pulseCount: number
}

function lookIndexFromScenario(scenario: string): number {
  const idx = LOOK_PRESETS.indexOf(scenario as LookPreset)
  return Math.max(idx, 0)
}

export function getLookPreset(state: PrismSimState): LookPreset {
  return LOOK_PRESETS[state.lookIndex % LOOK_PRESETS.length] ?? 'iridescent'
}

export function createPrismSim(seed = 1, scenario = 'default', initialTime = 0): PrismSimState {
  return {
    seed,
    scenario,
    tick: 0,
    elapsed: initialTime,
    lookIndex: lookIndexFromScenario(scenario),
    yaw: 0.35,
    pitch: 0.28,
    pulse: 0,
    pulseCount: 0,
  }
}

export function stepPrismSim(state: PrismSimState, input: PrismSimInput, dt: number): void {
  state.tick += 1
  state.elapsed += dt

  if (input.yawDelta) {
    state.yaw += input.yawDelta
  }
  if (input.pitchDelta) {
    state.pitch = Math.max(-0.35, Math.min(1.15, state.pitch + input.pitchDelta))
  }
  if (input.selectLook) {
    const idx = LOOK_PRESETS.indexOf(input.selectLook)
    if (idx >= 0) state.lookIndex = idx
  } else if (input.cycleLook) {
    state.lookIndex = (state.lookIndex + 1) % LOOK_PRESETS.length
  }
  if (input.triggerPulse) {
    state.pulse = 1
    state.pulseCount += 1
  } else if (state.pulse > 0) {
    state.pulse = Math.max(0, state.pulse - dt * 1.65)
  }
}

export function serializePrismSim(state: PrismSimState): Record<string, unknown> {
  return {
    seed: state.seed,
    scenario: state.scenario,
    tick: state.tick,
    elapsed: Number(state.elapsed.toFixed(4)),
    look: getLookPreset(state),
    pulse: Number(state.pulse.toFixed(3)),
    pulseCount: state.pulseCount,
    yaw: Number(state.yaw.toFixed(3)),
    pitch: Number(state.pitch.toFixed(3)),
  }
}
