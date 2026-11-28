import {
  attachGameBridge,
  createWebGPURenderer,
  FixedLoop,
  InputManager,
  parseLabParams,
  readRendererMetrics,
} from '@lab/core'
import { createDrivingAudio } from './audio.ts'
import { attachMobileDrivingControls } from './mobile-controls.ts'
import {
  createVehicleSim,
  type DriveInput,
  getPresetConfig,
  parseScenarioId,
  SCENARIO_IDS,
  serializeVehicleSim,
  type VehicleConfig,
  type VehiclePresetId,
} from './sim.ts'
import defaultTuning from './tuning.json'
import { CAMERA_PRESETS, type CameraPreset, createVehicleView } from './view.ts'

const GAME_SLUG = 'apex-lab'
const PRESET_ORDER: readonly VehiclePresetId[] = ['street-grip', 'drift-coupe', 'baja-buggy']

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement
  const speedEl = document.getElementById('speed')
  const gearEl = document.getElementById('gear')
  const rpmEl = document.getElementById('rpm-fill') as HTMLElement | null
  const presetEl = document.getElementById('preset-label')
  const driftEl = document.getElementById('drift-label')
  const backendEl = document.getElementById('backend')
  const wheelEls = [0, 1, 2, 3].map((i) => document.getElementById(`w-${i}`) as HTMLElement | null)

  const params = parseLabParams()
  const errors: string[] = []
  const tuning: VehicleConfig = { ...defaultTuning }

  const labRenderer = await createWebGPURenderer({
    canvas,
    onError: (msg) => errors.push(msg),
  })
  if (backendEl) backendEl.textContent = labRenderer.backend

  const input = new InputManager()
  const audio = createDrivingAudio()

  let currentScenario = parseScenarioId(params.scenario)
  let sim = await createVehicleSim(params.seed, currentScenario, tuning)
  let view = createVehicleView(
    window.innerWidth,
    window.innerHeight,
    sim.scenarioSpec,
    sim.wheelSpecs,
    tuning,
  )
  let latestSnap = sim.getSnapshot()
  let orbitActive = false
  let gizmosVisible = params.debug
  view.gizmos.setVisible(gizmosVisible)
  view.snapCamera(latestSnap)

  let debugHandle: { pane: { refresh(): void }; update(): void; dispose(): void } | null = null

  const cycleCamera = () => {
    const idx = CAMERA_PRESETS.indexOf(view.getCameraPreset())
    const next = CAMERA_PRESETS[(idx + 1) % CAMERA_PRESETS.length] ?? 'chase'
    orbitActive = false
    view.setCameraPreset(next)
    view.snapCamera(latestSnap)
  }

  const selectPreset = async (id: VehiclePresetId) => {
    Object.assign(tuning, getPresetConfig(id))
    debugHandle?.pane.refresh()
    await resetGame({ seed: sim.seed, scenario: currentScenario })
  }

  const cyclePreset = () => {
    const idx = PRESET_ORDER.indexOf(tuning.preset as VehiclePresetId)
    const next = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length] ?? 'street-grip'
    void selectPreset(next)
  }

  const mobile = attachMobileDrivingControls({
    onCycleCamera: cycleCamera,
    onCyclePreset: cyclePreset,
    onReset: () => void resetGame({ seed: sim.seed, scenario: currentScenario }),
  })

  const updateHud = () => {
    const t = latestSnap.telemetry
    if (speedEl) speedEl.textContent = String(Math.round(t.speedKmh))
    if (gearEl) gearEl.textContent = t.direction === 'REV' ? 'R' : String(t.gear)
    if (rpmEl) rpmEl.style.width = `${Math.round((t.rpm / 7200) * 100)}%`
    if (presetEl) presetEl.textContent = tuning.preset
    if (driftEl) driftEl.textContent = `Drift ${Math.round(Math.abs(t.driftAngleDeg))}°`

    for (let i = 0; i < 4; i++) {
      const el = wheelEls[i]
      const w = latestSnap.wheels[i]
      if (!el || !w) continue
      el.style.width = `${Math.round(w.compressionRatio * 100)}%`
      el.style.background = !w.grounded
        ? '#64748b'
        : w.combinedSlip > 1.15
          ? '#f43f5e'
          : w.compressionRatio > 0.72
            ? '#f59e0b'
            : '#4ade80'
    }
  }

  const readDriveInput = (dt: number): DriveInput => {
    const kbSteer = input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight'])
    const kbThrottle = input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0
    const kbBrake = input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0
    const kbHandbrake = input.isDown('Space') ? 1 : 0

    if (mobile.active) {
      const m = mobile.read(dt)
      const hasKb = kbSteer !== 0 || kbThrottle > 0 || kbBrake > 0 || kbHandbrake > 0
      if (!hasKb) return m
    }

    return {
      steer: kbSteer,
      throttle: kbThrottle,
      brake: kbBrake,
      handbrake: kbHandbrake,
      digitalSteer: true,
    }
  }

  const renderFrame = (alpha = 1, frameDt = 1 / 60) => {
    view.sync(latestSnap, alpha, frameDt, orbitActive)
    debugHandle?.update()
    labRenderer.renderer.render(view.scene, view.camera)
  }

  const loop = new FixedLoop({
    renderer: labRenderer.renderer,
    paused: params.paused,
    onFixedUpdate(dt) {
      if (input.wasPressed('KeyR')) {
        void resetGame({ seed: sim.seed, scenario: currentScenario })
        input.flushFrame()
        return
      }
      if (input.wasPressed('KeyC')) cycleCamera()
      if (input.wasPressed('KeyG')) {
        gizmosVisible = !gizmosVisible
        view.gizmos.setVisible(gizmosVisible)
      }
      if (input.wasPressed('KeyM')) {
        audio.setMuted(!audio.isMuted())
      }
      if (input.wasPressed('Digit1')) void selectPreset('street-grip')
      if (input.wasPressed('Digit2')) void selectPreset('drift-coupe')
      if (input.wasPressed('Digit3')) void selectPreset('baja-buggy')

      latestSnap = sim.step(readDriveInput(dt), dt)
      audio.update(latestSnap.telemetry)
      updateHud()
      input.flushFrame()
    },
    onRender(alpha, frameDt) {
      renderFrame(alpha, frameDt)
    },
  })

  async function resetGame(opts?: { seed?: number; scenario?: string }) {
    const nextSeed = opts?.seed ?? params.seed
    currentScenario = parseScenarioId(opts?.scenario ?? currentScenario)
    const prevCamera = view.getCameraPreset()

    view.dispose()
    sim.dispose()
    sim = await createVehicleSim(nextSeed, currentScenario, tuning)
    view = createVehicleView(
      window.innerWidth,
      window.innerHeight,
      sim.scenarioSpec,
      sim.wheelSpecs,
      tuning,
    )
    view.setCameraPreset(prevCamera)
    view.gizmos.setVisible(gizmosVisible)
    latestSnap = sim.getSnapshot()
    view.snapCamera(latestSnap)
    loop.resetAccumulator()
    updateHud()
    renderFrame(1, 0)
    return serializeVehicleSim(latestSnap)
  }

  const onResize = () => {
    labRenderer.resize(window.innerWidth, window.innerHeight)
    view.resize(window.innerWidth, window.innerHeight)
  }
  window.addEventListener('resize', onResize)

  if (import.meta.env.DEV && (window.innerWidth > 640 || params.debug)) {
    const { attachDebugTools } = await import('@lab/debug')
    const gizmoState = { showGizmos: gizmosVisible }
    debugHandle = attachDebugTools({
      slug: GAME_SLUG,
      renderer: labRenderer.renderer,
      camera: view.camera,
      canvas,
      tuning: tuning as unknown as Record<string, number | boolean | string>,
      enableInspector: params.debug,
      onTuningChange() {
        sim.applyLiveConfig(tuning)
      },
      onOrbitToggle(enabled) {
        orbitActive = enabled
      },
      extend(pane) {
        pane.addBinding(gizmoState, 'showGizmos', { label: '3D Gizmos (G)' }).on('change', (ev) => {
          gizmosVisible = ev.value
          view.gizmos.setVisible(ev.value)
        })
        const presetFolder = pane.addFolder({ title: 'Car Presets', expanded: true })
        for (const id of PRESET_ORDER) {
          presetFolder.addButton({ title: id }).on('click', () => {
            void selectPreset(id)
          })
        }
        const camFolder = pane.addFolder({ title: 'Camera Views', expanded: false })
        for (const cam of CAMERA_PRESETS) {
          camFolder.addButton({ title: cam }).on('click', () => {
            orbitActive = false
            view.setCameraPreset(cam)
            view.snapCamera(latestSnap)
            renderFrame(1, 0)
          })
        }
      },
    })
  }

  updateHud()
  renderFrame(1, 0)
  loop.start()

  const detachBridge = attachGameBridge({
    slug: GAME_SLUG,
    backend: labRenderer.backend,
    ready: Promise.resolve(),
    describe: () => ({
      slug: GAME_SLUG,
      cameras: [...CAMERA_PRESETS],
      scenarios: [...SCENARIO_IDS],
    }),
    getState: () => serializeVehicleSim(latestSnap),
    step(frames, virtualInput) {
      input.setVirtual(virtualInput)
      loop.stepFrames(frames)
      input.setVirtual(undefined)
      return serializeVehicleSim(latestSnap)
    },
    reset: (opts) => resetGame(opts),
    setCameraView(preset) {
      if (CAMERA_PRESETS.includes(preset as CameraPreset)) {
        orbitActive = false
        view.setCameraPreset(preset as CameraPreset)
        view.snapCamera(latestSnap)
        renderFrame(1, 0)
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
    mobile.dispose()
    view.dispose()
    sim.dispose()
    input.dispose()
    audio.dispose()
    labRenderer.dispose()
  })
}

void boot()
