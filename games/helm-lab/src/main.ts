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
import { Vector3 } from 'three/webgpu'
import {
  disposeAllModelCaches,
  isModelShipPreset,
  loadShipModel,
  preloadCommonModels,
} from './assets/model-assets.ts'
import { createHelmAudio } from './audio.ts'
import {
  computeBenchStats,
  getBenchDescription,
  getBenchSegment,
  sampleBenchInput,
} from './bench-plan.ts'
import { screenToTraverse } from './camera.ts'
import { createChart } from './chart.ts'
import { attachCombatHud } from './combat-hud.ts'
import { createHelmHud } from './hud.ts'
import { Keepsake } from './keepsake.ts'
import { attachMobileHelmControls, type MobileHelmControls } from './mobile-controls.ts'
import { Voyage } from './sim/voyage.ts'
import { WEATHER_MODES, type WeatherMode } from './sim/weather.ts'
import { createHelmWorld, type HelmWorld, initRapier } from './sim/world.ts'
import {
  type BroadsideSide,
  clamp,
  DEFAULT_ELEVATION_DEG,
  getPresetConfig,
  HelmHoldController,
  MAX_ELEVATION_DEG,
  MAX_TRAVERSE_DEG,
  MIN_ELEVATION_DEG,
  PRESET_IDS,
  parseScenarioId,
  resolveAutoSide,
  SCENARIO_IDS,
  type ScenarioId,
  type ShipPresetId,
} from './sim.ts'
import defaultTuning from './tuning.json'
import {
  CAMERA_PRESETS,
  type CameraPreset,
  type CannonFxAimPreview,
  createHelmView,
  type HelmView,
} from './view.ts'
import { disposeIslandMeshCache } from './world/island-builder.ts'

declare const __LAB_BRIDGE__: boolean
const ENABLE_BRIDGE =
  import.meta.env.DEV || (typeof __LAB_BRIDGE__ !== 'undefined' && __LAB_BRIDGE__)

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
  if (raw !== null && isModelShipPreset(raw)) return raw
  if (isModelShipPreset(fallback)) return fallback
  return 'sloop'
}

interface HelmBootHook {
  stage(label: string): void
  fail(error: unknown): void
  done(): void
}

function bootHook(): HelmBootHook | undefined {
  return (window as unknown as { __HELM_BOOT__?: HelmBootHook }).__HELM_BOOT__
}

function reportBootStage(label: string): void {
  bootHook()?.stage(label)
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
  const query = new URLSearchParams(location.search)
  const voyageSeed = () =>
    query.has('seed') ? params.seed : (crypto.getRandomValues(new Uint32Array(1))[0] ?? 1)
  let weatherMode: WeatherMode = WEATHER_MODES.find((v) => v === query.get('weather')) ?? 'auto'
  const hour = Number(query.get('hour'))
  let fixedHour = query.has('hour') && hour >= 0 && hour < 24 ? hour : null
  function setSky(sim: HelmWorld['sim']) {
    sim.weather.mode = weatherMode
    sim.weather.fixedHour = fixedHour
    sim.refreshWind()
  }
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
  let furlPending = false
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
  let activeSide: BroadsideSide = -1
  let manualSideOverride: BroadsideSide | null = null
  let lastOverrideOrbitYaw = 0
  let aimElevationDeg = DEFAULT_ELEVATION_DEG
  let screenAimDeg = 0
  let mouseAiming = false
  let mouseAimPointerId = -1
  let mouseAimStartX = 0
  let mouseAimStartY = 0
  let mouseAimStartElev = DEFAULT_ELEVATION_DEG
  let touchAiming = false
  let touchAimStartElev = DEFAULT_ELEVATION_DEG
  let virtualFireLatch = false
  let lastPreviewRangeM = 85
  let lastPreviewLocked = false
  let lastMobileHelm = 0
  const helmHold = new HelmHoldController()
  let debugHandle: { pane: { refresh(): void }; update(): void; dispose(): void } | null = null
  let loop: FixedLoop | null = null
  let mobile: MobileHelmControls | null = null

  const hud = createHelmHud()
  reportBootStage('Initializing renderer…')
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

  const pendingBootAssets = new Set(['common GLBs', `${currentPreset} GLB`, 'Rapier WASM'])
  const updateAssetStage = (): void => {
    reportBootStage(`Loading ${[...pendingBootAssets].join(', ')}…`)
  }
  updateAssetStage()
  await Promise.all([
    preloadCommonModels().then(() => {
      pendingBootAssets.delete('common GLBs')
      updateAssetStage()
    }),
    loadShipModel(currentPreset).then(() => {
      pendingBootAssets.delete(`${currentPreset} GLB`)
      updateAssetStage()
    }),
    initRapier().then(() => {
      pendingBootAssets.delete('Rapier WASM')
      updateAssetStage()
    }),
  ])

  reportBootStage('Building world…')
  let world: HelmWorld = await createHelmWorld(voyageSeed(), currentScenario, tuning)
  const gift = new Keepsake()
  let voyage = new Voyage(world.scenario)
  setSky(world.sim)
  reportBootStage('Building 3D view…')
  let view: HelmView = createHelmView(world, {
    gift,
    voyage,
    shadowQuality: params.shadowq ?? 'high',
    pixelRatio: resolvePixelRatio(),
  })
  view.resize(window.innerWidth, window.innerHeight, resolvePixelRatio())
  view.setGizmosVisible(gizmosVisible)
  view.setPlankShading(plankShading)

  const input = new InputManager()
  const audio = createHelmAudio()
  audio.setMuted(muted)

  function resolvePixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, params.rs ?? 2)
  }

  const getState = (): Record<string, unknown> => ({
    ...world.serialize(),
    voyage: {
      ...voyage.snapshot(),
      pennantEarned: gift.earned,
      pennantFlying: gift.flying,
      chartOpen: chart.active,
    },
    weather: { ...world.sim.weather.local, mode: weatherMode, seed: world.seed },
    physicsTicks: world.getPhysicsTickCount(),
    maxBuoyDisplacement: world.getMaxBuoyDisplacement(),
    camera: view.getCameraPreset(),
    gizmos: gizmosVisible,
    muted,
    autoTrim,
    anchorDown,
    paused: paused || chart.active,
    combatOpen: combat.expanded,
    audioUnlocked: audio.unlocked,
    musicPlaying: audio.musicPlaying,
    musicEnabled: audio.musicEnabled,
    aiming: mouseAiming || touchAiming,
    activeSide,
    aimElevationDeg,
    shotsFired: world.gunnery.shotsFired,
    targetsHit: world.gunnery.targetsHit,
    targetsDestroyed: world.gunnery.targetsDestroyed,
    targetsTotal: world.gunnery.targets.length,
    portReload: world.gunnery.portReload,
    starboardReload: world.gunnery.starboardReload,
  })

  const impact = new Vector3()
  const syncGunneryAimAndUi = (): void => {
    const isAiming = mouseAiming || touchAiming
    const orbitYaw = view.getOrbitYaw()
    if (!isAiming) {
      if (manualSideOverride !== null && Math.abs(orbitYaw - lastOverrideOrbitYaw) > 0.45) {
        manualSideOverride = null
      }
      activeSide = resolveAutoSide(
        orbitYaw,
        activeSide,
        world.getHullState(),
        world.gunnery.targets,
        manualSideOverride,
      )
    }
    view.setBroadsideSide(activeSide)

    const reloadProgress = activeSide < 0 ? world.gunnery.portReload : world.gunnery.starboardReload
    const awash = activeSide < 0 ? world.gunnery.portAwash : world.gunnery.starboardAwash
    const showBand = isAiming || (combat.expanded && view.getCameraPreset() === 'broadside')

    if (showBand) {
      const preview = world.computeAimPreview(
        activeSide,
        aimElevationDeg,
        isAiming ? screenToTraverse(activeSide, screenAimDeg) : 0,
      )
      if (touchAiming) impact.copy(preview.landingPos).project(view.camera)
      lastPreviewRangeM = preview.rangeM
      lastPreviewLocked = preview.lockedTargetId !== null
      const fxPreview: CannonFxAimPreview = {
        visible: true,
        origin: preview.origin,
        dir: preview.dir,
        landingPos: preview.landingPos,
        rangeM: preview.rangeM,
        bandHalfWidthM: preview.bandHalfWidthM,
        awash: awash || preview.awash,
        reloading: reloadProgress < 0.999,
        locked: lastPreviewLocked,
        arcPoints: preview.arcPoints,
      }
      view.setAimPreview(fxPreview)
    } else {
      lastPreviewLocked = false
      view.setAimPreview(null)
    }

    view.setAimFocus(isAiming, activeSide)
    hud.setGunnery({
      side: activeSide,
      reloadProgress,
      awash,
      aiming: isAiming,
      rangeM: lastPreviewRangeM,
      targetLocked: lastPreviewLocked,
      targetsDestroyed: world.gunnery.targetsDestroyed,
      targetsTotal: world.gunnery.targets.length,
    })

    if (!virtualMode && mobile !== null && mobile.active) {
      mobile.setGunneryState({
        side: activeSide,
        manualSideOverride: manualSideOverride !== null,
        reloadProgress,
        aimX: touchAiming ? Math.round(clamp(50 + impact.x * 50, 8, 92) * 10) / 10 : 50,
        aimY: touchAiming ? Math.round(clamp(50 - impact.y * 50, 20, 70) * 10) / 10 : 40,
        awash,
        rangeM: lastPreviewRangeM,
        targetLocked: lastPreviewLocked,
        targetsDestroyed: world.gunnery.targetsDestroyed,
        targetsTotal: world.gunnery.targets.length,
      })
    }
  }

  const triggerFire = (side: BroadsideSide, elevationDeg: number, screenDeg: number): boolean => {
    const fired = world.fireBroadside(side, elevationDeg, screenToTraverse(side, screenDeg))
    if (fired) {
      view.addCameraShake(0.28)
    } else {
      audio.playDryFire()
      const awash = side < 0 ? world.gunnery.portAwash : world.gunnery.starboardAwash
      if (awash) {
        hud.showBanner(side < 0 ? 'LEFT GUNS FLOODED' : 'RIGHT GUNS FLOODED')
      }
    }
    return fired
  }

  const toggleBroadsideSide = (): void => {
    const next: BroadsideSide = activeSide < 0 ? 1 : -1
    manualSideOverride = next
    lastOverrideOrbitYaw = view.getOrbitYaw()
    activeSide = next
    view.setBroadsideSide(activeSide)
    hud.showBanner(activeSide < 0 ? 'LEFT CANNONS' : 'RIGHT CANNONS')
  }

  const updateHud = (forceDebug = false): void => {
    chart.update()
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
    syncGunneryAimAndUi()
  }

  const renderFrame = (alpha = 1, frameDt = FIXED_DT, forceDebug = false): void => {
    syncGunneryAimAndUi()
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
    keepVoyage?: boolean
  }): Promise<Record<string, unknown>> {
    if (resetting) return getState()
    resetting = true
    cancelAim()
    chart.reset()
    const nextSeed = opts?.seed ?? world.seed
    currentScenario = parseScenarioId(opts?.scenario ?? currentScenario)
    const previousCamera = view.getCameraPreset()
    const previousGizmos = gizmosVisible
    const previousPlank = plankShading
    try {
      await loadShipModel(currentPreset)
      view.dispose()
      world.dispose()
      world = await createHelmWorld(nextSeed, currentScenario, tuning)
      if (!opts?.keepVoyage) voyage = new Voyage(world.scenario)
      setSky(world.sim)
      view = createHelmView(world, {
        gift,
        voyage,
        shadowQuality: benchShadowq ?? params.shadowq ?? 'high',
        pixelRatio: resolvePixelRatio(),
      })
      view.resize(window.innerWidth, window.innerHeight, resolvePixelRatio())
      view.setCameraPreset(previousCamera)
      view.setGizmosVisible(previousGizmos)
      view.setPlankShading(previousPlank)
      view.snapCamera(world)
      manualSideOverride = null
      lastMobileHelm = 0
      helmHold.reset()
      anchorDown = false
      anchorSplashPending = false
      furlPending = false
      rowSteady = false
      mobile?.setAtRest(false, world.getTelemetry().sailHoist)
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
    await resetGame({ seed: world.seed, scenario: currentScenario, keepVoyage: true })
    debugHandle?.pane.refresh()
  }

  const pressOneShots = (): boolean => {
    if (input.wasPressed('KeyN')) {
      chart.toggle()
      return true
    }
    if (input.wasPressed('Enter')) {
      chart.interact()
      if (chart.active) return true
    }
    if (input.wasPressed('KeyR')) {
      void resetGame({ seed: voyageSeed(), scenario: currentScenario })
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
    if (input.wasPressed('KeyJ')) {
      audio.toggleMusic()
      hud.showBanner(audio.musicEnabled ? 'Music on' : 'Music off')
    }
    if (input.wasPressed('KeyM')) {
      muted = !muted
      audio.setMuted(muted)
    }
    if (input.wasPressed('KeyP')) {
      paused = !paused
      if (paused) cancelAim()
      loop?.setPaused(paused)
    }
    if (input.wasPressed('KeyT')) autoTrim = !autoTrim
    if (input.wasPressed('KeyX')) rowSteady = !rowSteady
    if (combat.expanded && input.wasPressed('KeyF') && !paused) {
      triggerFire(activeSide, aimElevationDeg, 0)
    }
    if (combat.expanded && input.wasPressed('KeyV')) toggleBroadsideSide()
    if (combat.expanded && input.wasPressed('BracketLeft')) {
      aimElevationDeg = clamp(aimElevationDeg - 1.5, MIN_ELEVATION_DEG, MAX_ELEVATION_DEG)
    }
    if (combat.expanded && input.wasPressed('BracketRight')) {
      aimElevationDeg = clamp(aimElevationDeg + 1.5, MIN_ELEVATION_DEG, MAX_ELEVATION_DEG)
    }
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
        const liveHelm = snapshot.activeHelm ? snapshot.helm : 0
        lastMobileHelm = liveHelm
        helm = helmHold.step(liveHelm, snapshot.activeHelm, world.getTelemetry().headingDeg, dt)
        hoistAxis = snapshot.hoistAxis
        back = snapshot.back
        anchor = snapshot.anchor
        anchorDown = snapshot.anchor
        if (snapshot.rowEffort > 0) rowEffort = snapshot.rowEffort
      } else if (keyboardHelm !== 0 && helmHold.engaged) {
        helmHold.disengage()
      }
    }

    if (virtualMode) {
      const fireDown = virtualDown('KeyF')
      if (fireDown && !virtualFireLatch) {
        triggerFire(activeSide, aimElevationDeg, 0)
      }
      virtualFireLatch = fireDown
    } else {
      virtualFireLatch = false
    }

    if (anchor && !lastAnchorSent) anchorSplashPending = true
    lastAnchorSent = anchor
    world.setInput(
      helm,
      hoistAxis,
      furlPending ? 0 : -1,
      trimAxis,
      autoTrim,
      anchor,
      back,
      rowEffort,
    )
    furlPending = false
    world.stepTick()
    chart.step()
    view.advanceEffects(world, dt)

    for (const event of world.gunnery.lastEvents) {
      if (event.kind === 'muzzle') {
        audio.playCannonShot(event.caliber)
        view.addCameraShake(0.14)
      } else if (event.kind === 'water-splash') {
        audio.playCannonSplash(1)
      } else if (event.kind === 'terrain-hit') {
        audio.playCannonSplash(0.55)
      } else if (event.kind === 'target-hit') {
        audio.playTargetHit(false)
        view.addCameraShake(0.22)
        const label = (event.targetLabel ?? 'TARGET').toUpperCase()
        hud.showBanner(`HIT ${label} (${event.remainingHp ?? 0}/${event.maxHp ?? 0})`)
      } else if (event.kind === 'target-destroyed') {
        audio.playTargetHit(true)
        view.addCameraShake(0.55)
        const label = (event.targetLabel ?? 'TARGET').toUpperCase()
        hud.showBanner(
          `${label} DESTROYED (${world.gunnery.targetsDestroyed}/${world.gunnery.targets.length})`,
        )
      }
    }

    const telemetry = world.getTelemetry()
    const splash = anchorSplashPending
    anchorSplashPending = false
    audio.update(
      {
        weather: world.sim.weather.local,
        elapsed: world.sim.elapsed,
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
        speedKnots: telemetry.speedKnots,
        windRelDeg: telemetry.apparentWindRelDeg,
        sailHoist: telemetry.sailHoist,
        sailStage: telemetry.reefStage,
        pointOfSail: telemetry.pointOfSail,
        aground: telemetry.aground,
        heelDeg: telemetry.heelDeg,
        driftDeg: Math.abs(telemetry.leewayDeg),
        windSpeedKnots: telemetry.trueWindSpeedKnots,
        presetName: world.config.preset,
        cameraPreset: view.getCameraPreset(),
        backend: labRenderer.backend,
        muted,
        holdCourse: helmHold.engaged,
        holdMode: helmHold.mode,
        rudderAngleRad: telemetry.rudderAngleRad,
        ukc: telemetry.ukc,
      })
    }
  }

  reportBootStage('Mounting touch controls…')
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
    weatherMode,
    fixedHour,
    onSkyChange(mode, time) {
      weatherMode = mode
      fixedHour = time
      setSky(world.sim)
    },
    onReset() {
      void resetGame({ seed: voyageSeed(), scenario: currentScenario })
    },
    musicEnabled: () => audio.musicEnabled,
    onToggleMusic: () => audio.toggleMusic(),
    onToggleMute() {
      muted = !muted
      audio.setMuted(muted)
    },
    onToggleHold() {
      const engaged = helmHold.toggle(lastMobileHelm, world.getTelemetry().headingDeg)
      hud.showBanner(
        engaged
          ? helmHold.mode === 'rudder'
            ? 'HOLD · TURN LOCKED'
            : 'HOLD · COURSE LOCKED'
          : 'HELM FREE',
      )
    },
    onUiTick() {
      audio.playUiTick()
    },
    onAimTick(engaged) {
      audio.playAimTick(engaged)
    },
    onAimChange(state) {
      if (state.aiming && !touchAiming) touchAimStartElev = aimElevationDeg
      touchAiming = state.aiming
      aimElevationDeg = state.aiming
        ? clamp(state.elevationDeg, MIN_ELEVATION_DEG, MAX_ELEVATION_DEG)
        : touchAimStartElev
      screenAimDeg = state.aiming
        ? clamp(state.screenAimDeg, -MAX_TRAVERSE_DEG, MAX_TRAVERSE_DEG)
        : 0
    },
    onFireBroadside({ elevationDeg, screenAimDeg: screenDeg }) {
      if (combat.expanded && !paused && !resetting) triggerFire(activeSide, elevationDeg, screenDeg)
    },
    onToggleSide() {
      toggleBroadsideSide()
    },
  })

  const chart = createChart({
    gift,
    celebrate: () => audio.celebrate(),
    showHarbor: () => renderFrame(1, 0, true),
    depart: () => view.snapCamera(world),
    world: () => world,
    voyage: () => voyage,
    tick: () => audio.playUiTick(),
    recover: () => audio.playTreasure(),
    banner: (message) => hud.showBanner(message),
    pauseChart(open) {
      if (open) {
        mobile?.resetState()
        orbitingMouse = false
        cancelMouseAim()
      }
      input.flushFrame()
      loop?.setPaused(open || paused)
    },
    stopShip(anchor) {
      anchorDown = anchor
      rowSteady = false
      helmHold.reset()
      lastMobileHelm = 0
      furlPending = true
      mobile?.setAtRest(anchor, 0)
      if (voyage.docked) {
        lastAnchorSent = false
        anchorSplashPending = false
        view.snapCamera(world)
      }
    },
  })

  const cancelMouseAim = (): void => {
    if (!mouseAiming) return
    const pointer = mouseAimPointerId
    mouseAiming = false
    mouseAimPointerId = -1
    aimElevationDeg = mouseAimStartElev
    screenAimDeg = 0
    if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
  }

  function cancelAim(): void {
    mobile?.cancelAim()
    cancelMouseAim()
  }

  const combat = attachCombatHud(cancelAim, () => audio.playUiTick())
  // Process this before pointerup, even if both events land between simulation ticks.
  const onCancelKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && (mouseAiming || touchAiming)) {
      event.preventDefault()
      cancelAim()
    }
  }

  loop = new FixedLoop({
    renderer: labRenderer.renderer,
    fixedDt: FIXED_DT,
    paused,
    onFixedUpdate(dt) {
      if (resetting || chart.active) {
        input.flushFrame()
        return
      }
      if (!virtualMode && !benchRunning && pressOneShots()) return
      if (!benchRunning) applyLiveInput(dt)
      input.flushFrame()
    },
    onRender(alpha, frameDt) {
      if (chart.active || resetting) return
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
    if (event.button === 2) {
      orbitingMouse = true
      canvas.setPointerCapture(event.pointerId)
      return
    }
    if (
      event.button === 0 &&
      combat.expanded &&
      !mobile?.active &&
      event.pointerType !== 'touch' &&
      !resetting &&
      !paused &&
      !orbitActive &&
      !benchRunning
    ) {
      mouseAiming = true
      mouseAimPointerId = event.pointerId
      mouseAimStartX = event.clientX
      mouseAimStartY = event.clientY
      mouseAimStartElev = aimElevationDeg
      screenAimDeg = 0
      canvas.setPointerCapture(event.pointerId)
    }
  }
  const onPointerMove = (event: PointerEvent): void => {
    if (orbitingMouse && (event.buttons & 2) !== 0 && !paused) {
      view.orbitCamera(event.movementX, event.movementY)
      return
    }
    if (mouseAiming && event.pointerId === mouseAimPointerId && !paused) {
      const dx = event.clientX - mouseAimStartX
      const dy = event.clientY - mouseAimStartY
      aimElevationDeg = clamp(mouseAimStartElev - dy * 0.12, MIN_ELEVATION_DEG, MAX_ELEVATION_DEG)
      screenAimDeg = clamp(dx * 0.18, -MAX_TRAVERSE_DEG, MAX_TRAVERSE_DEG)
    }
  }
  const onPointerUp = (event: PointerEvent): void => {
    if (event.button === 2) {
      orbitingMouse = false
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
      return
    }
    if (mouseAiming && event.pointerId === mouseAimPointerId) {
      const firedElev = aimElevationDeg
      const firedScreenDeg = screenAimDeg
      mouseAiming = false
      mouseAimPointerId = -1
      screenAimDeg = 0
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
      if (!paused) triggerFire(activeSide, firedElev, firedScreenDeg)
    }
  }
  const onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === mouseAimPointerId) cancelMouseAim()
  }
  const onWheel = (event: WheelEvent): void => {
    if (!combat.expanded || paused || orbitActive) return
    const step = event.deltaY < 0 ? 0.75 : -0.75
    aimElevationDeg = clamp(aimElevationDeg + step, MIN_ELEVATION_DEG, MAX_ELEVATION_DEG)
  }
  const onContextMenu = (event: MouseEvent): void => event.preventDefault()
  const onBlur = (): void => {
    orbitingMouse = false
    cancelMouseAim()
    rowSteady = false
    mobile?.resetState()
  }
  const onVisibilityChange = (): void => {
    if (document.hidden) onBlur()
  }

  window.addEventListener('resize', onResize)
  window.addEventListener('keydown', onCancelKey)
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('lostpointercapture', onPointerCancel)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerCancel)
  canvas.addEventListener('wheel', onWheel, { passive: true })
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

        const skies = pane.addFolder({ title: 'Weather & light', expanded: false })
        const preview = { weather: weatherMode, hour: fixedHour ?? -1 }
        skies
          .addBinding(preview, 'weather', {
            label: 'Weather',
            options: {
              Changing: 'auto',
              Clear: 'clear',
              Cloudy: 'cloudy',
              Rain: 'shower',
              Mist: 'mist',
              Storm: 'storm',
            },
          })
          .on('change', ({ value }) => {
            weatherMode = value
            setSky(world.sim)
          })
        skies
          .addBinding(preview, 'hour', {
            label: 'Light',
            options: {
              'Day & night': -1,
              Sunrise: 6.5,
              Daylight: 11,
              'Golden hour': 17,
              Moonlight: 22,
            },
          })
          .on('change', ({ value }) => {
            fixedHour = value === -1 ? null : value
            setSky(world.sim)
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

  // Constructing the dev orbit controls points the camera at the world origin.
  // Restore the ship frame before drawing, including paused starts away from home waters.
  view.snapCamera(world)
  reportBootStage('Rendering first frame…')
  updateHud()
  renderFrame(1, 0)
  bootHook()?.done()
  hud.hideSplash()
  loop.start()
  resolveReady()

  const setBenchOptions = (options: BenchOptions): void => {
    if (options.preset !== undefined && isModelShipPreset(options.preset)) {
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

  const detachBridge = ENABLE_BRIDGE
    ? attachGameBridge({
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
          if (resetting || chart.active) return getState()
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
    : undefined

  window.addEventListener('beforeunload', () => {
    detachBridge?.()
    window.removeEventListener('resize', onResize)
    window.removeEventListener('keydown', onCancelKey)
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('lostpointercapture', onPointerCancel)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerCancel)
    canvas.removeEventListener('wheel', onWheel)
    canvas.removeEventListener('contextmenu', onContextMenu)
    window.removeEventListener('blur', onBlur)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    loop?.stop()
    debugHandle?.dispose()
    chart.dispose()
    combat.dispose()
    mobile?.dispose()
    view.dispose()
    world.dispose()
    input.dispose()
    audio.dispose()
    disposeIslandMeshCache()
    disposeAllModelCaches()
    labRenderer.dispose()
  })
}

void boot().catch((error: unknown) => {
  console.error('helm-lab: boot failed', error)
  bootHook()?.fail(error)
})
