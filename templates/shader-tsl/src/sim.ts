export interface ShaderSimState {
  seed: number
  scenario: string
  tick: number
  elapsed: number
}

export function createShaderSim(seed = 1, scenario = 'default', initialTime = 0): ShaderSimState {
  return {
    seed,
    scenario,
    tick: 0,
    elapsed: initialTime,
  }
}

export function stepShaderSim(state: ShaderSimState, dt: number): void {
  state.tick += 1
  state.elapsed += dt
}

export function serializeShaderSim(state: ShaderSimState): Record<string, unknown> {
  return {
    seed: state.seed,
    scenario: state.scenario,
    tick: state.tick,
    elapsed: Number(state.elapsed.toFixed(4)),
  }
}
