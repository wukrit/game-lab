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
import { createPhysicsSim } from './sim.ts'
import defaultTuning from './tuning.json'
import { type CameraPreset, createPhysicsView } from './view.ts'

const GAME_SLUG = '__SLUG__'

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement
  const knockedEl = document.getElementById('knocked')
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
    buttons: [
      { label: 'Reset', code: 'KeyR', variant: 'secondary' },
      { label: 'Hop', code: 'Space', variant: 'primary' },
    ],
  })
  const audio = new AudioBank()

  let sim = await createPhysicsSim(params.seed, params.scenario ?? 'default', tuning)
  let view = createPhysicsView(window.innerWidth, window.innerHeight, sim.getCrateBodies().length)
  let orbitActive = false
  let prevKnocked = 0
  let debugHandle: { update(): void; dispose(): void } | null = null

  const updateHud = () => {
    if (knockedEl) knockedEl.textContent = String(sim.knockedCount)
  }

  const renderFrame = () => {
    view.sync(sim, orbitActive)
    debugHandle?.update()
    labRenderer.renderer.render(view.scene, view.camera)
  }

  const loop = new FixedLoop({
    renderer: labRenderer.renderer,
    paused: params.paused,
    onFixedUpdate(dt) {
      if (input.wasPressed('KeyR')) {
        void resetGame({ seed: sim.seed, scenario: sim.scenario })
        input.flushFrame()
        return
      }
      const jump = input.wasPressed('Space')
      if (jump) audio.play('jump')
      sim.step(
        {
          moveX: input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight'], 'x'),
          moveZ: input.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown'], 'y'),
          jump,
        },
        dt,
        tuning,
      )
      if (sim.knockedCount > prevKnocked) {
        audio.play('hit')
      }
      prevKnocked = sim.knockedCount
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
    sim.dispose()
    sim = await createPhysicsSim(nextSeed, nextScenario, tuning)
    view = createPhysicsView(window.innerWidth, window.innerHeight, sim.getCrateBodies().length)
    prevKnocked = 0
    loop.resetAccumulator()
    updateHud()
    renderFrame()
    return sim.serialize()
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
      scenarios: ['default', 'tall-tower'],
    }),
    getState: () => sim.serialize(),
    step(frames, virtualInput) {
      input.setVirtual(virtualInput)
      loop.stepFrames(frames)
      input.setVirtual(undefined)
      return sim.serialize()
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
    sim.dispose()
    input.dispose()
    audio.dispose()
    labRenderer.dispose()
  })
}

void boot()
