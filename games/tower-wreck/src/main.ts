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
import { createTowerSim, type TowerScenario } from './sim.ts'
import defaultTuning from './tuning.json'
import { type CameraPreset, createTowerView } from './view.ts'

const GAME_SLUG = 'tower-wreck'

function parseScenario(raw: string | null | undefined): TowerScenario {
  if (raw === 'tall-tower' || raw === 'twin-pillars') return raw
  return 'default'
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement
  const scoreEl = document.getElementById('score')
  const knockedEl = document.getElementById('knocked')
  const boostEl = document.getElementById('boost-label')
  const backendEl = document.getElementById('backend')
  const bannerEl = document.getElementById('banner')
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
      { label: 'Dash', code: 'Space', variant: 'primary' },
    ],
  })
  const audio = new AudioBank()

  let sim = await createTowerSim(params.seed, parseScenario(params.scenario), tuning)
  let view = createTowerView(window.innerWidth, window.innerHeight, sim)
  let orbitActive = false
  let debugHandle: { update(): void; dispose(): void } | null = null

  const updateHud = () => {
    if (scoreEl) scoreEl.textContent = String(sim.score)
    if (knockedEl) knockedEl.textContent = `${sim.knockedCount}/${sim.getBlockSpecs().length}`
    if (boostEl) {
      boostEl.textContent =
        sim.boostCharge >= 1 ? 'Dash READY' : `Dash ${Math.round(sim.boostCharge * 100)}%`
    }
    if (bannerEl) {
      bannerEl.classList.toggle('visible', sim.crownDown)
    }
  }

  const renderFrame = (frameDt = 1 / 60) => {
    view.sync(sim, frameDt, tuning.shakeIntensity, orbitActive)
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
      if (input.wasPressed('Digit1')) {
        void resetGame({ seed: sim.seed, scenario: 'default' })
        input.flushFrame()
        return
      }
      if (input.wasPressed('Digit2')) {
        void resetGame({ seed: sim.seed, scenario: 'tall-tower' })
        input.flushFrame()
        return
      }
      if (input.wasPressed('Digit3')) {
        void resetGame({ seed: sim.seed, scenario: 'twin-pillars' })
        input.flushFrame()
        return
      }

      const events = sim.step(
        {
          moveX: input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight'], 'x'),
          moveZ: input.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown'], 'y'),
          dash: input.wasPressed('Space'),
        },
        dt,
        tuning,
      )

      if (events.dashed) {
        audio.play('jump')
        view.addTrauma(0.28)
      }
      if (events.crownJustToppled) {
        audio.play('explode')
        view.addTrauma(0.85)
        loop.triggerHitstop(0.055)
      } else if (events.newlyKnocked > 0) {
        audio.play('hit')
        view.addTrauma(Math.min(0.6, 0.25 * events.newlyKnocked))
        loop.triggerHitstop(0.025)
      }

      updateHud()
      input.flushFrame()
    },
    onRender(_alpha, frameDt) {
      renderFrame(frameDt)
    },
  })

  async function resetGame(opts?: { seed?: number; scenario?: string }) {
    const nextSeed = opts?.seed ?? params.seed
    const nextScenario = parseScenario(opts?.scenario ?? sim.scenario)
    view.dispose()
    sim.dispose()
    sim = await createTowerSim(nextSeed, nextScenario, tuning)
    view = createTowerView(window.innerWidth, window.innerHeight, sim)
    loop.resetAccumulator()
    updateHud()
    renderFrame(0)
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
  renderFrame(0)
  loop.start()

  const detachBridge = attachGameBridge({
    slug: GAME_SLUG,
    backend: labRenderer.backend,
    ready: Promise.resolve(),
    describe: () => ({
      slug: GAME_SLUG,
      cameras: ['gameplay', 'overview'],
      scenarios: ['default', 'tall-tower', 'twin-pillars'],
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
        renderFrame(0)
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
