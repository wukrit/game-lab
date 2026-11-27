import {
  AudioBank,
  attachGameBridge,
  attachTouchControls,
  createWebGPURenderer,
  FixedLoop,
  InputManager,
  parseLabParams,
  readRendererMetrics,
} from '@lab/core'
import { createSim, serializeSim, stepSim } from './sim.ts'
import defaultTuning from './tuning.json'
import { type CameraPreset, createView } from './view.ts'

const GAME_SLUG = 'beacon-run'

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement
  const scoreEl = document.getElementById('score')
  const backendEl = document.getElementById('backend')
  const params = parseLabParams()
  const errors: string[] = []
  const tuning = { ...defaultTuning }

  const labRenderer = await createWebGPURenderer({
    canvas,
    onError: (msg) => errors.push(msg),
  })
  if (backendEl) backendEl.textContent = labRenderer.backend
  const input = new InputManager()
  const touch = attachTouchControls({
    input,
    joystick: true,
    buttons: [{ label: 'Reset', code: 'KeyR', variant: 'secondary' }],
  })
  const audio = new AudioBank()

  let simCtx = createSim(params.seed, params.scenario ?? 'default', tuning)
  let view = createView(window.innerWidth, window.innerHeight, tuning.fogDensity)
  let orbitActive = false
  let debugHandle: { update(): void; dispose(): void } | null = null

  const updateHud = () => {
    if (scoreEl) scoreEl.textContent = String(simCtx.state.score)
  }

  const readInput = () => ({
    moveX: input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight'], 'x'),
    moveZ: input.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown'], 'y'),
  })

  const renderFrame = () => {
    view.sync(simCtx.state, tuning, orbitActive)
    debugHandle?.update()
    labRenderer.renderer.render(view.scene, view.camera)
  }

  const loop = new FixedLoop({
    renderer: labRenderer.renderer,
    paused: params.paused,
    onFixedUpdate(dt) {
      if (input.wasPressed('KeyR')) {
        void resetGame({ seed: simCtx.state.seed, scenario: simCtx.state.scenario })
        input.flushFrame()
        return
      }
      stepSim(simCtx, readInput(), dt, tuning)
      if (simCtx.state.collectedThisTick) {
        audio.play('pickup')
      }
      updateHud()
      input.flushFrame()
    },
    onRender() {
      renderFrame()
    },
  })

  async function resetGame(opts?: { seed?: number; scenario?: string }) {
    const nextSeed = opts?.seed ?? params.seed
    const nextScenario = opts?.scenario ?? 'default'
    view.dispose()
    simCtx = createSim(nextSeed, nextScenario, tuning)
    view = createView(window.innerWidth, window.innerHeight, tuning.fogDensity)
    loop.resetAccumulator()
    updateHud()
    renderFrame()
    return serializeSim(simCtx.state)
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
      cameras: ['gameplay', 'overview'],
      scenarios: ['default', 'close-target'],
    }),
    getState: () => serializeSim(simCtx.state),
    step(frames, virtualInput) {
      input.setVirtual(virtualInput)
      loop.stepFrames(frames)
      input.setVirtual(undefined)
      return serializeSim(simCtx.state)
    },
    reset: (opts) => resetGame(opts),
    setCameraView(preset) {
      if (preset === 'gameplay' || preset === 'overview') {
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
    audio.dispose()
    labRenderer.dispose()
  })
}

void boot()
