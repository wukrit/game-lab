import {
  attachGameBridge,
  type BenchOptions,
  type BenchSegmentStats,
  createWebGPURenderer,
  FixedLoop,
  InputManager,
  parseLabParams,
  readRendererMetrics,
  type ShadowQuality,
  type VirtualInputState,
} from '@lab/core'
import {
  isFormaShipPreset,
  loadShipFormaAssets,
  preloadCommonFormaAssets,
} from './assets/forma-assets.ts'
import { createHelmAudio } from './audio.ts'
import {
  computeBenchStats,
  getBenchDescription,
  getBenchSegment,
  sampleBenchInput,
} from './bench-plan.ts'
import { createHelmHud } from './hud.ts'
import { attachMobileHelmControls, type MobileHelmControls } from './mobile-controls.ts'
import { createHelmWorld, type HelmWorld, initRapier } from './sim/world.ts'
import {
  getPresetConfig,
  PRESET_IDS,
  parseScenarioId,
  SCENARIO_IDS,
  type ScenarioId,
  type ShipPresetId,
} from './sim.ts'
import defaultTuning from './tuning.json'
import { CAMERA_PRESETS, type CameraPreset, createHelmView, type HelmView } from './view.ts'

const GAME_SLUG = 'helm-lab'
const FIXED_DT = 1 / 60

interface BenchSnapshot {
  seed: number
  scenario: ScenarioId
  preset: ShipPresetId
  camera: CameraPreset
  gizmos: boolean
  plankShading: boolean
  muted: boolean
  autoTrim: boolean
  anchorDown: boolean
  rowSteady: boolean
  paused: boolean
}

function resolvePreset(raw: string | null, fallback: string): ShipPresetId {
  if (raw !== null && isFormaShipPreset(raw)) return raw
  if (isFormaShipPreset(fallback)) return fallback
  return 'sloop'
}

function nextAnimationFrame(): Promise<number> {
  return new Promise((resolve) => {
    requestAnimationFrame((timestamp) => resolve(timestamp))
  })
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas')
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('helm-lab: #game-canvas is missing')
  }

  const params = parseLabParams()
  const errors: string[] = []
  const tuning = { ...defaultTuning }
  let currentPreset = resolvePreset(params.preset, tuning.preset)
  Object.assign(tuning, getPresetConfig(currentPreset))

  let currentScenario = parseScenarioId(params.scenario)
  let paused = params.paused
  let orbitActive = false
  let gizmosVisible = params.debug && import.meta.env.DEV
  let plankShading = true
  let autoTrim = true
  let anchorDown = false
  let rowSteady = false
  let muted = false
  let anchorSplashPending = false
  let lastAnchorSent = false
  let resetting = false
  let virtualMode = false
  let virtualKeys: VirtualInputState = {}
  let benchRunning = false
  let benchShadowq: ShadowQuality | null = null
  let benchGizmos = false
  let benchPlankShading = true
  let orbitingMouse = false
  let debugHandle: { pane: { refresh(): void }; update(): void; dispose(): void } | null = null
  let loop: FixedLoop | null = null
  let mobile: MobileHelmControls | null = null

  const hud = createHelmHud()
  const labRenderer = await createWebGPURenderer({
    canvas,
    shadows: params.shadowq !== 'off',
    onError: (message) => errors.push(message),
  })
  hud.setBackend(labRenderer.backend)

  let resolveReady: () => void = () => {}
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve
  })

  await Promise.all([preloadCommonFormaAssets(), loadShipFormaAssets(currentPreset), initRapier()])

  let world: HelmWorld = await createHelmWorld(params.seed, currentScenario, tuning)
  let view: HelmView = createHelmView(world, {
    shadowQuality: params.shadowq ?? 'high',
    pixelRatio: resolvePixelRatio(),
  })
  view.resize(window.innerWidth, window.innerHeight, resolvePixelRatio())
  view.setGizmosVisible(gizmosVisible)
  view.setPlankShading(plankShading)
  view.snapCamera(world)

  const input = new InputManager()
  const audio = createHelmAudio()
  audio.setMuted(muted)

  function resolvePixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, params.rs ?? 2)
  }

  const getState = (): Record<string, unknown> => ({
    ...world.serialize(),
    physicsTicks: world.getPhysicsTickCount(),
    maxBuoyDisplacement: world.getMaxBuoyDisplacement(),
    camera: view.getCameraPreset(),
    gizmos: gizmosVisible,
    muted,
    autoTrim,
    anchorDown,
    paused,
  })

  const updateHud = (forceDebug = false): void => {
    hud.update(
      world.getTelemetry(),
      world.config,
      currentScenario,
      view.getCameraPreset(),
      paused,
      world.sim.tick,
      FIXED_DT,
      forceDebug,
    )
  }

  const renderFrame = (alpha = 1, frameDt = FIXED_DT, forceDebug = false): void => {
    view.sync(world, alpha, frameDt, orbitActive, paused)
    debugHandle?.update()
    labRenderer.renderer.render(view.scene, view.camera)
    updateHud(forceDebug)
  }

  const cycleCamera = (): void => {
    const index = CAMERA_PRESETS.indexOf(view.getCameraPreset())
    const next = CAMERA_PRESETS[(index + 1) % CAMERA_PRESETS.length] ?? 'chase'
    orbitActive = false
    view.setCameraPreset(next)
    view.snapCamera(world)
    hud.showBanner(next.toUpperCase())
  }

  const cyclePreset = (): void => {
    const index = PRESET_IDS.indexOf(currentPreset)
    const next = PRESET_IDS[(index + 1) % PRESET_IDS.length] ?? 'sloop'
    void selectPreset(next)
  }

  async function resetGame(opts?: {
    seed?: number
    scenario?: string
  }): Promise<Record<string, unknown>> {
    if (resetting) return getState()
    resetting = true
    const nextSeed = opts?.seed ?? world.seed
    currentScenario = parseScenarioId(opts?.scenario ?? currentScenario)
    const previousCamera = view.getCameraPreset()
    const previousGizmos = gizmosVisible
    const previousPlank = plankShading
    try {
      await loadShipFormaAssets(currentPreset)
      view.dispose()
      world.dispose()
      world = await createHelmWorld(nextSeed, currentScenario, tuning)
      view = createHelmView(world, {
        shadowQuality: benchShadowq ?? params.shadowq ?? 'high',
        pixelRatio: resolvePixelRatio(),
      })
      view.resize(window.innerWidth, window.innerHeight, resolvePixelRatio())
      view.setCameraPreset(previousCamera)
      view.setGizmosVisible(previousGizmos)
      view.setPlankShading(previousPlank)
      view.snapCamera(world)
      lastAnchorSent = anchorDown
      loop?.resetAccumulator()
      updateHud(true)
      renderFrame(1, 0, true)
    } finally {
      resetting = false
    }
    return getState()
  }

  async function selectPreset(id: ShipPresetId): Promise<void> {
    if (resetting) return
    currentPreset = id
    Object.assign(tuning, getPresetConfig(id))
    hud.showBanner(id.toUpperCase())
    await resetGame({ seed: world.seed, scenario: currentScenario })
    debugHandle?.pane.refresh()
  }

  const pressOneShots = (): boolean => {
    if (input.wasPressed('KeyR')) {
      void resetGame({ seed: world.seed, scenario: currentScenario })
      input.flushFrame()
      return true
    }
    if (input.wasPressed('Digit1')) {
      void selectPreset('sloop')
      input.flushFrame()
      return true
    }
    if (input.wasPressed('Digit2')) {
      void selectPreset('brigantine')
      input.flushFrame()
      return true
    }
    if (input.wasPressed('Digit3')) {
      void selectPreset('galleon')
      input.flushFrame()
      return true
    }
    if (input.wasPressed('KeyC')) cycleCamera()
    if (input.wasPressed('KeyG')) {
      gizmosVisible = !gizmosVisible
      view.setGizmosVisible(gizmosVisible)
    }
    if (input.wasPressed('KeyM')) {
      muted = !muted
      audio.setMuted(muted)
    }
    if (input.wasPressed('KeyP')) {
      paused = !paused
      loop?.setPaused(paused)
    }
    if (input.wasPressed('KeyT')) autoTrim = !autoTrim
    if (input.wasPressed('KeyX')) rowSteady = !rowSteady
    if (input.wasPressed('Space')) {
      anchorDown = !anchorDown
      if (anchorDown) {
        anchorSplashPending = true
        rowSteady = false
      }
    }
    return false
  }

  const applyLiveInput = (dt: number): void => {
    const virtualDown = (code: string): boolean => {
      if (!virtualMode) return input.isDown(code)
      const value = virtualKeys[code]
      if (typeof value === 'boolean') return value
      if (typeof value === 'number') return value !== 0
      return false
    }
    const anyDown = (codes: readonly string[]): boolean => codes.some((code) => virtualDown(code))

    const keyboardHelm =
      (anyDown(['KeyA', 'ArrowLeft']) ? -1 : 0) + (anyDown(['KeyD', 'ArrowRight']) ? 1 : 0)
    const keyboardHoist =
      (anyDown(['KeyW', 'ArrowUp']) ? 1 : 0) + (anyDown(['KeyS', 'ArrowDown']) ? -1 : 0)
    const keyboardTrim = (anyDown(['KeyE']) ? 1 : 0) + (anyDown(['KeyQ']) ? -1 : 0)
    const keyboardBack = anyDown(['KeyB'])
    const keyboardRow = anyDown(['ShiftLeft', 'ShiftRight'])
    if (keyboardTrim !== 0) autoTrim = false

    let helm = keyboardHelm
    let hoistAxis = keyboardHoist
    const trimAxis = keyboardTrim
    let back = keyboardBack
    let rowEffort = rowSteady ? 1 : 0
    let anchor = anchorDown
    if (keyboardRow) rowEffort = 2

    if (!virtualMode && mobile?.active) {
      const snapshot = mobile.read(dt)
      const hasKeyboard =
        keyboardHelm !== 0 ||
        keyboardHoist !== 0 ||
        keyboardTrim !== 0 ||
        keyboardBack ||
        keyboardRow ||
        input.isDown('Space')
      if (!hasKeyboard) {
        helm = snapshot.helm
        hoistAxis = snapshot.hoistAxis
        back = snapshot.back
        anchor = snapshot.anchor
        anchorDown = snapshot.anchor
        if (snapshot.rowEffort > 0) rowEffort = snapshot.rowEffort
      }
    }

    if (anchor && !lastAnchorSent) anchorSplashPending = true
    lastAnchorSent = anchor
    world.setInput(helm, hoistAxis, -1, trimAxis, autoTrim, anchor, back, rowEffort)
    world.stepTick()
    view.advanceEffects(world, dt)

    const telemetry = world.getTelemetry()
    const splash = anchorSplashPending
    anchorSplashPending = false
    audio.update(
      {
        speedKnots: telemetry.speedKnots,
        apparentWindSpeedKnots: telemetry.apparentWindSpeedKnots,
        bowSlamImpact: telemetry.bowSlamImpact,
        rowStrokePulse: telemetry.rowStrokePulse,
        rowEffort: telemetry.rowEffort,
        anchorSplash: splash,
      },
      dt,
    )

    if (!virtualMode && mobile !== null && mobile.active) {
      mobile.snapshot({
        stamina: telemetry.rowStamina,
        autoTrim,
        anchor: anchorDown,
        backed: telemetry.sailBacked,
        irons: telemetry.pointOfSail === 'IRONS',
        rowEffort: telemetry.rowEffort,
        rowWinded: telemetry.rowWinded,
      })
    }
  }

  mobile = attachMobileHelmControls({
    onLook(deltaX, deltaY) {
      view.orbitCamera(deltaX, deltaY)
    },
    onToggleTrim() {
      autoTrim = !autoTrim
    },
    onCycleCamera() {
      cycleCamera()
    },
    onCycleShip() {
      cyclePreset()
    },
    onReset() {
      void resetGame({ seed: world.seed, scenario: currentScenario })
    },
  })

  loop = new FixedLoop({
    renderer: labRenderer.renderer,
    fixedDt: FIXED_DT,
    paused,
    onFixedUpdate(dt) {
      if (resetting) {
        input.flushFrame()
        return
      }
      if (!virtualMode && !benchRunning && pressOneShots()) return
      if (!benchRunning) applyLiveInput(dt)
      input.flushFrame()
    },
    onRender(alpha, frameDt) {
      if (paused && !virtualMode && !benchRunning) {
        // No fixed update runs while paused, but its one-shot keys must still work.
        pressOneShots()
        input.flushFrame()
      }
      renderFrame(alpha, frameDt)
    },
  })

  const onResize = (): void => {
    labRenderer.resize(window.innerWidth, window.innerHeight)
    view.resize(window.innerWidth, window.innerHeight, resolvePixelRatio())
    renderFrame(1, 0)
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 2) return
    orbitingMouse = true
    canvas.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent): void => {
    if (!orbitingMouse || (event.buttons & 2) === 0 || paused) return
    view.orbitCamera(event.movementX, event.movementY)
  }
  const onPointerUp = (event: PointerEvent): void => {
    if (event.button !== 2) return
    orbitingMouse = false
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
  }
  const onContextMenu = (event: MouseEvent): void => event.preventDefault()
  const onBlur = (): void => {
    orbitingMouse = false
    rowSteady = false
    mobile?.resetState()
  }
  const onVisibilityChange = (): void => {
    if (document.hidden) onBlur()
  }

  window.addEventListener('resize', onResize)
  canvas.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('contextmenu', onContextMenu)
  window.addEventListener('blur', onBlur)
  document.addEventListener('visibilitychange', onVisibilityChange)

  // The dev tuning pane sits top-right, exactly where the touch chip bar lives. On a touch
  // device it would cover TRIM / CAM / SHIP / RESET, so it only mounts when explicitly asked
  // for (`?debug=1`) or on a desktop-sized pointer device.
  if (
    import.meta.env.DEV &&
    (params.debug || (window.innerWidth > 640 && mobile?.active !== true))
  ) {
    const { attachDebugTools } = await import('@lab/debug')
    const paneState = { showGizmos: gizmosVisible, plankShading }
    debugHandle = attachDebugTools({
      slug: GAME_SLUG,
      renderer: labRenderer.renderer,
      camera: view.camera,
      canvas,
      tuning: tuning as unknown as Record<string, number | boolean | string>,
      enableInspector: params.debug,
      onTuningChange() {
        world.applyLiveConfig(tuning)
      },
      onOrbitToggle(enabled) {
        orbitActive = enabled
      },
      extend(pane) {
        pane
          .addBinding(paneState, 'showGizmos', { label: '3D Gizmos (G)' })
          .on('change', (event) => {
            gizmosVisible = event.value
            view.setGizmosVisible(event.value)
          })
        pane
          .addBinding(paneState, 'plankShading', { label: 'Plank Shading' })
          .on('change', (event) => {
            plankShading = event.value
            view.setPlankShading(event.value)
          })

        const presetFolder = pane.addFolder({ title: 'Ship Preset', expanded: true })
        for (const id of PRESET_IDS) {
          presetFolder.addButton({ title: id }).on('click', () => {
            void selectPreset(id)
          })
        }
        const scenarioFolder = pane.addFolder({ title: 'Scenarios', expanded: false })
        for (const id of SCENARIO_IDS) {
          scenarioFolder.addButton({ title: id }).on('click', () => {
            hud.showBanner(id.replaceAll('-', ' ').toUpperCase())
            void resetGame({ seed: world.seed, scenario: id })
          })
        }
        const cameraFolder = pane.addFolder({ title: 'Camera Views', expanded: false })
        for (const preset of CAMERA_PRESETS) {
          cameraFolder.addButton({ title: preset }).on('click', () => {
            orbitActive = false
            view.setCameraPreset(preset)
            view.snapCamera(world)
            renderFrame(1, 0)
          })
        }
      },
    })
  }

  updateHud()
  renderFrame(1, 0)
  hud.hideSplash()
  loop.start()
  resolveReady()

  const setBenchOptions = (options: BenchOptions): void => {
    if (options.preset !== undefined && isFormaShipPreset(options.preset)) {
      currentPreset = options.preset
      Object.assign(tuning, getPresetConfig(options.preset))
    }
    if (options.shadowq !== undefined) {
      const quality = options.shadowq.toLowerCase() === 'medium' ? 'med' : options.shadowq
      if (quality === 'off' || quality === 'low' || quality === 'med' || quality === 'high') {
        benchShadowq = quality
      }
    }
    if (options.gizmos !== undefined) {
      benchGizmos = options.gizmos
      view.setGizmosVisible(benchGizmos)
    }
    if (options.plankShading !== undefined) {
      benchPlankShading = options.plankShading
      view.setPlankShading(benchPlankShading)
    }
  }

  const runBenchSegment = async (segmentId: string): Promise<BenchSegmentStats> => {
    const segment = getBenchSegment(segmentId)
    if (segment === undefined) throw new Error(`helm-lab: unknown bench segment '${segmentId}'`)

    const snapshot: BenchSnapshot = {
      seed: world.seed,
      scenario: currentScenario,
      preset: currentPreset,
      camera: view.getCameraPreset(),
      gizmos: gizmosVisible,
      plankShading,
      muted,
      autoTrim,
      anchorDown,
      rowSteady,
      paused,
    }
    const wasRunning = loop !== null
    benchRunning = true
    loop?.stop()

    const frameTimes: number[] = []
    const simTimes: number[] = []
    try {
      await resetGame({ seed: segment.seed, scenario: segment.scenario })
      view.setCameraPreset(segment.camera)
      view.setGizmosVisible(segment.options?.gizmos ?? benchGizmos)
      view.setPlankShading(benchPlankShading)
      audio.setMuted(segment.options?.muted ?? muted)
      view.snapCamera(world)

      for (let warm = 0; warm < 10; warm++) {
        await nextAnimationFrame()
        world.stepTick(sampleBenchInput(segmentId, 0) as Record<string, unknown>, FIXED_DT)
        view.advanceEffects(world, FIXED_DT)
        view.sync(world, 1, FIXED_DT, false, false)
        labRenderer.renderer.render(view.scene, view.camera)
      }

      let previous = await nextAnimationFrame()
      for (let tick = 0; tick < segment.ticks; tick++) {
        const timestamp = await nextAnimationFrame()
        frameTimes.push(Math.max(0, timestamp - previous))
        previous = timestamp

        const cpuStart = performance.now()
        world.stepTick(sampleBenchInput(segmentId, tick) as Record<string, unknown>, FIXED_DT)
        view.advanceEffects(world, FIXED_DT)
        view.sync(world, 1, FIXED_DT, false, false)
        labRenderer.renderer.render(view.scene, view.camera)
        simTimes.push((performance.now() - cpuStart) * 1000)
        updateHud()
      }

      const stats: BenchSegmentStats & { finalState: Record<string, unknown> } = {
        ...computeBenchStats(
          segment.id,
          segment.ticks,
          frameTimes,
          simTimes,
          readRendererMetrics(labRenderer.renderer),
        ),
        // Captured before `finally` restores the pre-bench world (tick 0), so a report shows
        // the state the segment actually ended in instead of the reset one.
        finalState: world.serialize(),
      }
      return stats
    } finally {
      currentPreset = snapshot.preset
      Object.assign(tuning, getPresetConfig(snapshot.preset))
      await resetGame({ seed: snapshot.seed, scenario: snapshot.scenario })
      view.setCameraPreset(snapshot.camera)
      view.setGizmosVisible(snapshot.gizmos)
      view.setPlankShading(snapshot.plankShading)
      audio.setMuted(snapshot.muted)
      autoTrim = snapshot.autoTrim
      anchorDown = snapshot.anchorDown
      rowSteady = snapshot.rowSteady
      paused = snapshot.paused
      benchRunning = false
      if (wasRunning) {
        loop?.setPaused(paused)
        loop?.start()
      }
      loop?.resetAccumulator()
      renderFrame(1, 0)
    }
  }

  const detachBridge = attachGameBridge({
    slug: GAME_SLUG,
    backend: labRenderer.backend,
    ready,
    describe: () => ({
      slug: GAME_SLUG,
      cameras: [...CAMERA_PRESETS],
      scenarios: [...SCENARIO_IDS],
    }),
    getState,
    step(frames, virtualInput?: VirtualInputState) {
      if (resetting) return getState()
      virtualMode = true
      virtualKeys = virtualInput ? { ...virtualInput } : {}
      loop?.stepFrames(frames)
      virtualKeys = {}
      virtualMode = false
      // Screenshots after a bridge step must show the tick that just ran, not a throttled one.
      updateHud(true)
      return getState()
    },
    reset: (opts) => resetGame(opts),
    setCameraView(preset) {
      if (!CAMERA_PRESETS.includes(preset as CameraPreset)) return
      orbitActive = false
      view.setCameraPreset(preset as CameraPreset)
      view.snapCamera(world)
      renderFrame(1, 0, true)
    },
    getMetrics: () => readRendererMetrics(labRenderer.renderer),
    getErrors: () => [...errors],
    describeBench: () => getBenchDescription(),
    setBenchOptions,
    runBenchSegment,
  })

  window.addEventListener('beforeunload', () => {
    detachBridge()
    window.removeEventListener('resize', onResize)
    canvas.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    canvas.removeEventListener('contextmenu', onContextMenu)
    window.removeEventListener('blur', onBlur)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    loop?.stop()
    debugHandle?.dispose()
    mobile?.dispose()
    view.dispose()
    world.dispose()
    input.dispose()
    audio.dispose()
    labRenderer.dispose()
  })
}

void boot().catch((error: unknown) => {
  console.error('helm-lab: boot failed', error)
})
