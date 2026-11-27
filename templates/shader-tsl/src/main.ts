import {
  attachGameBridge,
  attachTouchControls,
  createWebGPURenderer,
  FixedLoop,
  InputManager,
  parseLabParams,
  readRendererMetrics,
} from '@lab/core'
import { createShaderSim, serializeShaderSim, stepShaderSim } from './sim.ts'
import defaultTuning from './tuning.json'
import { type CameraPreset, createShaderView } from './view.ts'

const GAME_SLUG = '__SLUG__'

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement
  const timeEl = document.getElementById('time')
  const backendEl = document.getElementById('backend')
  const params = parseLabParams()
  const errors: string[] = []
  const tuning = { ...defaultTuning }

  const labRenderer = await createWebGPURenderer({
    canvas,
    shadows: false,
    onError: (msg) => errors.push(msg),
  })
  if (backendEl) backendEl.textContent = labRenderer.backend
  const input = new InputManager()
  const touch = attachTouchControls({
    input,
    joystick: false,
    buttons: [
      { label: 'Reset', code: 'KeyR', variant: 'secondary' },
      { label: 'Pause', code: 'Space', variant: 'primary' },
    ],
  })

  let sim = createShaderSim(params.seed, params.scenario ?? 'default', params.t ?? 0)
  let view = createShaderView(labRenderer.renderer, window.innerWidth, window.innerHeight, tuning)
  let orbitActive = false
  let debugHandle: { update(): void; dispose(): void } | null = null

  const updateHud = () => {
    if (timeEl) timeEl.textContent = sim.elapsed.toFixed(2)
  }

  const renderFrame = () => {
    debugHandle?.update()
    view.render(sim, tuning, orbitActive)
  }

  const loop = new FixedLoop({
    renderer: labRenderer.renderer,
    paused: params.paused,
    onFixedUpdate(dt) {
      if (input.wasPressed('Space')) {
        loop.setPaused(!loop.isPaused())
      }
      if (input.wasPressed('KeyR')) {
        void resetGame({ seed: sim.seed, scenario: sim.scenario })
        input.flushFrame()
        return
      }
      stepShaderSim(sim, dt)
      updateHud()
      input.flushFrame()
    },
    onRender() {
      renderFrame()
    },
  })

  async function resetGame(opts?: { seed?: number; scenario?: string }) {
    view.dispose()
    sim = createShaderSim(opts?.seed ?? params.seed, opts?.scenario ?? 'default', params.t ?? 0)
    view = createShaderView(labRenderer.renderer, window.innerWidth, window.innerHeight, tuning)
    loop.resetAccumulator()
    updateHud()
    renderFrame()
    return serializeShaderSim(sim)
  }

  const onResize = () => {
    labRenderer.resize(window.innerWidth, window.innerHeight)
    view.resize(window.innerWidth, window.innerHeight)
  }
  window.addEventListener('resize', onResize)

  if (import.meta.env.DEV) {
    const { attachDebugTools } = await import('@lab/debug')
    debugHandle = attachDebugTools({
      slug: GAME_SLUG,
      renderer: labRenderer.renderer,
      camera: view.camera,
      canvas,
      tuning,
      enableInspector: params.debug,
      onOrbitToggle(enabled) {
        orbitActive = enabled
      },
    })
  }

  updateHud()
  renderFrame()
  loop.start()

  const detachBridge = attachGameBridge({
    slug: GAME_SLUG,
    backend: labRenderer.backend,
    ready: Promise.resolve(),
    describe: () => ({
      slug: GAME_SLUG,
      cameras: ['hero', 'overview'],
      scenarios: ['default'],
    }),
    getState: () => serializeShaderSim(sim),
    step(frames) {
      loop.stepFrames(frames)
      return serializeShaderSim(sim)
    },
    reset: (opts) => resetGame(opts),
    setCameraView(preset) {
      if (preset === 'hero' || preset === 'overview') {
        orbitActive = false
        view.setCameraPreset(preset as CameraPreset)
        renderFrame()
      }
    },
    getMetrics: () => readRendererMetrics(labRenderer.renderer),
    getErrors: () => [...errors],
  })

  window.addEventListener('beforeunload', () => {
    detachBridge()
    window.removeEventListener('resize', onResize)
    loop.stop()
    debugHandle?.dispose()
    touch.dispose()
    view.dispose()
    input.dispose()
    labRenderer.dispose()
  })
}

void boot()
