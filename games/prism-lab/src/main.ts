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
import {
  createPrismSim,
  getLookPreset,
  LOOK_LABELS,
  LOOK_PRESETS,
  type LookPreset,
  serializePrismSim,
  stepPrismSim,
} from './sim.ts'
import defaultTuning from './tuning.json'
import { type CameraPreset, createPrismView } from './view.ts'

const GAME_SLUG = 'prism-lab'

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement
  const timeEl = document.getElementById('time')
  const lookEl = document.getElementById('look-name')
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
  const audio = new AudioBank({
    pulse: [0.55, 0.02, 440, 0.02, 0.14, 0.32, 0, 1.1, 3, 0, 180, 0.06],
    switchLook: [0.45, 0.02, 620, 0.01, 0.05, 0.1, 1, 1.3, 0, 0, 140, 0.03],
  })

  let pendingYaw = 0
  let pendingPitch = 0

  // Smooth touch look + action buttons on mobile (?touch=1 on desktop)
  const touch = attachTouchControls({
    input,
    joystick: false,
    onLook(dx, dy) {
      pendingYaw -= dx * 0.008
      pendingPitch += dy * 0.006
    },
    buttons: [
      { label: 'Pulse', code: 'Space', variant: 'secondary' },
      { label: 'Look', code: 'KeyL', variant: 'primary' },
    ],
  })

  // Mouse drag orbit on desktop
  let dragging = false
  let lastPointerX = 0
  let lastPointerY = 0
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return
    dragging = true
    lastPointerX = e.clientX
    lastPointerY = e.clientY
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging || e.pointerType === 'touch') return
    pendingYaw -= (e.clientX - lastPointerX) * 0.007
    pendingPitch += (e.clientY - lastPointerY) * 0.005
    lastPointerX = e.clientX
    lastPointerY = e.clientY
  }
  const onPointerUp = () => {
    dragging = false
  }
  canvas.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)

  let sim = createPrismSim(params.seed, params.scenario ?? 'default', params.t ?? 0)
  let view = createPrismView(labRenderer.renderer, window.innerWidth, window.innerHeight, tuning)
  let orbitActive = false
  let debugHandle: { update(): void; dispose(): void } | null = null

  const updateHud = () => {
    if (timeEl) timeEl.textContent = sim.elapsed.toFixed(2)
    if (lookEl) lookEl.textContent = LOOK_LABELS[getLookPreset(sim)]
  }

  const renderFrame = () => {
    debugHandle?.update()
    view.render(sim, tuning, orbitActive)
  }

  const loop = new FixedLoop({
    renderer: labRenderer.renderer,
    paused: params.paused,
    onFixedUpdate(dt) {
      if (input.wasPressed('KeyP')) {
        loop.setPaused(!loop.isPaused())
      }
      if (input.wasPressed('KeyR')) {
        void resetGame({ seed: sim.seed, scenario: sim.scenario })
        input.flushFrame()
        return
      }

      let selectLook: LookPreset | undefined
      for (let i = 0; i < LOOK_PRESETS.length; i++) {
        if (input.wasPressed(`Digit${i + 1}`)) {
          selectLook = LOOK_PRESETS[i]
        }
      }
      const cycleLook = input.wasPressed('KeyL')
      const triggerPulse = input.wasPressed('Space')

      stepPrismSim(
        sim,
        {
          yawDelta: pendingYaw,
          pitchDelta: pendingPitch,
          cycleLook,
          selectLook,
          triggerPulse,
        },
        dt,
      )
      pendingYaw = 0
      pendingPitch = 0

      if (triggerPulse) audio.play('pulse')
      if (cycleLook || selectLook) audio.play('switchLook')

      updateHud()
      input.flushFrame()
    },
    onRender() {
      renderFrame()
    },
  })

  async function resetGame(opts?: { seed?: number; scenario?: string }) {
    view.dispose()
    sim = createPrismSim(opts?.seed ?? params.seed, opts?.scenario ?? 'default', params.t ?? 0)
    view = createPrismView(labRenderer.renderer, window.innerWidth, window.innerHeight, tuning)
    pendingYaw = 0
    pendingPitch = 0
    loop.resetAccumulator()
    updateHud()
    renderFrame()
    return serializePrismSim(sim)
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
      scenarios: ['default', ...LOOK_PRESETS],
    }),
    getState: () => serializePrismSim(sim),
    step(frames, virtualInput) {
      input.setVirtual(virtualInput)
      loop.stepFrames(frames)
      input.setVirtual(undefined)
      return serializePrismSim(sim)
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
    canvas.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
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
