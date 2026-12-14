import './helm-layouts.css'
import { isTouchEnvironment } from '@lab/core'
import * as art from './assets/instruments.ts'
import { overCancel } from './drag-cancel.ts'
import { HELM_TELEMETRY_EVENT, type HelmTelemetryFrame } from './hud.ts'
import { attachSailControl } from './sail-control.ts'
import { WEATHER_MODES, type WeatherMode } from './sim/weather.ts'
import { wheelDrag } from './wheel-drag.ts'

export type TouchBroadsideSide = -1 | 1

export interface MobileHelmSnapshot {
  /** Crew stamina 0..1. */
  stamina: number
  /** Auto-trim state for the TRIM tile. */
  autoTrim: boolean
  /** Authoritative anchor latch from the sim (reconciled after a local tap settles). */
  anchor: boolean
  /** Backed canvas (B / BACK held or braced) for feedback. */
  backed: boolean
  /** In irons: paints the stage word amber and hints at oars. */
  irons: boolean
  /** 0 idle, 1 STEADY, 2 HARD, as echoed by the sim. */
  rowEffort: number
  /** Crew is winded: red stamina bar. */
  rowWinded: boolean
  speedKnots?: number
  windRelDeg?: number
  sailHoist?: number
  sailStage?: string
  pointOfSail?: string
  aground?: boolean
  heelDeg?: number
  driftDeg?: number
  windSpeedKnots?: number
  presetName?: string
  cameraPreset?: string
  backend?: string
  muted?: boolean
  holdCourse?: boolean
  holdMode?: 'off' | 'heading' | 'rudder'
  rudderAngleRad?: number
  ukc?: number
}

export interface MobileHelmInput {
  /** -1 port .. +1 starboard; 0 when the track is released and the helm is not lashed. */
  helm: number
  /** +1 hoist, -1 reef, 0 holding, derived from the selected sail stage. */
  hoistAxis: number
  /** Absolute sail target 0..1 (`FURL` 0, `REEF` 0.35, `FIGHT` 0.65, `FULL` 1). */
  hoistTarget: number
  /** The latched bow anchor. */
  anchor: boolean
  /** Backed canvas held. */
  back: boolean
  /** 0 idle, 1 STEADY, 2 HARD pull. */
  rowEffort: number
  /** The helm is lashed (`HOLD`), so a released wheel keeps its angle. */
  holdCourse: boolean
  /** A finger is steering the wheel right now (or the helm is lashed). */
  helmTouched: boolean
  /** A finger is steering the helm wheel. */
  activeHelm: boolean
  /** Any helm, sail, aim or look pointer is down. */
  anyActive: boolean
}

export interface MobileGunneryAimState {
  aiming: boolean
  elevationDeg: number
  screenAimDeg: number
  side: TouchBroadsideSide
}

export interface MobileGunneryHudState {
  side: TouchBroadsideSide
  manualSideOverride: boolean
  reloadProgress: number
  aimX: number
  aimY: number
  awash: boolean
  rangeM: number
  targetLocked: boolean
  targetsDestroyed?: number
  targetsTotal?: number
}

export interface MobileHelmActions {
  onLook(dx: number, dy: number): void
  onToggleTrim(): void
  onCycleCamera(): void
  onCycleShip(): void
  weatherMode?: WeatherMode
  fixedHour?: number | null
  onSkyChange?(mode: WeatherMode, hour: number | null): void
  onReset(): void
  musicEnabled: () => boolean
  onToggleMusic: () => void
  onToggleMute?: () => void
  onToggleHold?: () => void
  onUiTick?: () => void
  onAimTick?: (engaged: boolean) => void
  onToggleSide?: () => void
  onAimChange?: (aim: MobileGunneryAimState) => void
  onFireBroadside?: (aim: MobileGunneryAimState) => void
}

export interface MobileHelmControls {
  readonly active: boolean
  read(dt: number): MobileHelmInput
  snapshot(state: MobileHelmSnapshot): void
  setGunneryState(state: MobileGunneryHudState): void
  cancelAim(): void
  setAtRest(anchor: boolean, hoist: number): void
  resetState(): void
  dispose(): void
}

const MIRROR_KEY = 'helm-lab:hud-mirror'
const ROW_HOLD_THRESHOLD_SEC = 0.25
const TAP_MAX_MS = 160
const TAP_MAX_PX = 10
const TRAVERSE_PER_PX = 0.28
const ELEVATION_PER_PX = 0.16
const TRAVERSE_LIMIT_DEG = 18
const ELEVATION_MIN_DEG = 2
const ELEVATION_MAX_DEG = 24
const ELEVATION_DEFAULT_DEG = 13
const IDLE_INPUT: MobileHelmInput = {
  helm: 0,
  hoistAxis: 0,
  hoistTarget: 0,
  anchor: false,
  back: false,
  rowEffort: 0,
  holdCourse: false,
  helmTouched: false,
  activeHelm: false,
  anyActive: false,
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function readMirrorPreference(): boolean {
  try {
    return window.localStorage?.getItem(MIRROR_KEY) === 'left'
  } catch {
    return false
  }
}

function writeMirrorPreference(mirrored: boolean): void {
  try {
    window.localStorage?.setItem(MIRROR_KEY, mirrored ? 'left' : 'right')
  } catch {
    // Private mode / disabled storage: the mirror still works for this session.
  }
}

const TILE_ICONS: Record<string, string> = {
  cam: `
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <rect x="1.4" y="4" width="11.2" height="8.2" rx="2" stroke="currentColor" stroke-width="1.3"/>
    <path d="M4.6 4l1-1.9h2.8L9.4 4" stroke="currentColor" stroke-width="1.3"/>
    <circle cx="7" cy="8.1" r="2.2" stroke="currentColor" stroke-width="1.3"/>
  </svg>`,
  ship: `
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M1.8 9.6h10.4l-1.4 2.4H3.2L1.8 9.6Z" stroke="currentColor" stroke-width="1.3"/>
    <path d="M7 1.6v8M7 1.6c2 .6 3.4 2 3.9 4.4H7" stroke="currentColor" stroke-width="1.3"/>
  </svg>`,
  trim: `
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M1.5 4h11M1.5 7h11M1.5 10h11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
    <circle cx="4.6" cy="4" r="1.4" stroke="currentColor" stroke-width="1.2"/>
    <circle cx="9.4" cy="7" r="1.4" stroke="currentColor" stroke-width="1.2"/>
    <circle cx="6" cy="10" r="1.4" stroke="currentColor" stroke-width="1.2"/>
  </svg>`,
  mirror: `
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M7 1.4v11.2" stroke="currentColor" stroke-width="1.2" stroke-dasharray="1.6 2"/>
    <path d="M5.2 3.3L1.8 7l3.4 3.7Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M8.8 3.3L12.2 7l-3.4 3.7Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
  </svg>`,
  audio: `
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M2 5.5h2.2L7.5 3v8L4.2 8.5H2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M9.6 5.2a2.6 2.6 0 0 1 0 3.6M11.2 3.6a4.8 4.8 0 0 1 0 6.8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
  </svg>`,
  reset: `
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M12.2 7a5.2 5.2 0 1 1-1.7-3.9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M12.4 1.6v2.9h-2.9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
}

/**
 * Mobile helm overlay used by helm-lab. Auto-enables on a touch device or `?touch=1`; the
 * inactive handle stays inert so desktop/keyboard input is untouched.
 */
export function attachMobileHelmControls(actions: MobileHelmActions): MobileHelmControls {
  const active = isTouchEnvironment()
  if (!active || typeof document === 'undefined') {
    return {
      active: false,
      read: () => IDLE_INPUT,
      snapshot() {},
      setGunneryState() {},
      cancelAim() {},
      setAtRest() {},
      resetState() {},
      dispose() {},
    }
  }

  const cleanups: Array<() => void> = []
  const root = document.createElement('div')
  root.className = 'hh-root'
  // --- Local state -------------------------------------------------------------------------

  let helmValue = 0
  let lashedHelm = 0
  let helmPointer: number | null = null
  let helmStartX = 0
  let helmStartValue = 0
  let holdActive = false
  let holdMode: 'off' | 'rudder' | 'heading' = 'off'
  let sailTarget = 0
  let sailTouched = false
  let anchorDown = false
  let anchorTapAge = 999
  let snapshotSeen = false
  let rowHeld = false
  let rowHoldSec = 0
  let rowPromoted = false
  let rowSteady = false
  let lookPointer: number | null = null
  let lookX = 0
  let lookY = 0
  let mirror = readMirrorPreference()
  let drawerOpen = false
  let muted = false
  let backendLabel = 'WEBGPU'
  let side: TouchBroadsideSide = 1
  let gunneryDestroyed = 0
  let gunneryTotal = 7

  // Aim state
  let aiming = false
  let aimPointer: number | null = null
  let cancelZone: DOMRect | null = null
  let aimX = 50,
    aimY = 40
  let aimStartX = 0
  let aimStartY = 0
  let aimMoved = false
  let aimStartElev = ELEVATION_DEFAULT_DEG
  let aimDownAt = 0
  let elevationDeg = ELEVATION_DEFAULT_DEG
  let screenAimDeg = 0
  let reload = 1
  let gunneryAwash = false
  let gunneryRange: number | null = null
  let targetLocked = false

  const feedback: MobileHelmSnapshot = {
    stamina: 1,
    autoTrim: true,
    anchor: false,
    backed: false,
    irons: false,
    rowEffort: 0,
    rowWinded: false,
  }

  root.innerHTML = `${art.DEFINITIONS}
  <div class="hh-scrim"></div>
  <div class="hh-wind-wrap">${art.WIND}</div>
  <div class="hh-topright">
    <div class="hh-target" id="combat-score">${art.TARGET}</div>
    <button class="hh-menu" type="button" data-hh-ui aria-label="Chart table" aria-expanded="false">${art.MENU}</button>
  </div>
  <div class="hh-deck">
    <button type="button" class="hh-micro hh-anchor-btn" data-hh-ui aria-label="Anchor">${art.badge('Anchor')}</button>
    <button type="button" class="hh-micro hh-oars-btn" data-hh-ui aria-label="Row">${art.badge('Row')}<progress max="1" aria-label="Stamina" hidden></progress></button>
    <button type="button" class="hh-micro hh-hold" data-hh-ui aria-label="Hold course">${art.badge('Hold')}</button>
    <div class="hh-wheel" role="slider" data-hh-ui aria-label="Steer" aria-valuemin="-1" aria-valuemax="1" aria-valuenow="0">${art.WHEEL}</div>
    <div id="combat-arc" class="hh-arc">
      <button class="hh-batt" type="button" data-hh-ui>${art.SIDE}</button>
      <button class="hh-aim-hit" data-hh-ui type="button" aria-label="Fire. Hold to aim, release on Cancel to stop.">${art.FIRE}</button>
      <div class="hh-cancel" data-hh-ui>${art.CANCEL}</div>
    </div>
  </div>
  <div class="hh-reticle">${art.RETICLE}<span class="hh-reticle-label"></span></div>
  <div class="hh-aim-note" role="status">Release to cancel</div>`

  function part<T extends Element = HTMLElement>(selector: string): T {
    const node = root.querySelector<T>(selector)
    if (!node) throw new Error(`Missing helm control ${selector}`)
    return node
  }
  const menuButton = part('.hh-menu')
  const speedValue = part<SVGTextElement>('.hh-tele-speed')
  const stageWord = part<SVGTextElement>('.hh-stage-word')
  const windArrow = part<SVGGElement>('.hh-wind-arrow')
  const windSpeedVal = part<SVGTextElement>('.hh-wind-speed')
  const targetText = part<SVGTextElement>('.hh-target text')
  const wheel = part('.hh-wheel')
  const wheelBody = part<SVGGElement>('.hh-wheel-body')
  const holdButton = part('.hh-hold')
  const holdWord = part<SVGTextElement>('.hh-hold text')
  const anchorButton = part('.hh-anchor-btn')
  const oarsButton = part('.hh-oars-btn')
  const staminaBar = part<HTMLProgressElement>('.hh-oars-btn progress')
  const battery = part('.hh-batt')
  const sideText = part<SVGTextElement>('.hh-batt text')
  const aimHit = part('.hh-aim-hit')
  const fireLabel = part<SVGTextElement>('.hh-aim-hit text')
  const puckReload = part<SVGCircleElement>('.hh-puck-reload')
  const cancelTarget = part('.hh-cancel')
  const reticle = part('.hh-reticle')
  const reticleLabel = part('.hh-reticle-label')
  const sail = attachSailControl(root, selectStage)
  part('.hh-deck').append(sail.host)

  // --- chart-table drawer -------------------------------------------------------------------

  const backdrop = document.createElement('div')
  backdrop.className = 'hh-backdrop'
  backdrop.setAttribute('data-hh-ui', '')

  const drawer = document.createElement('div')
  drawer.className = 'hh-drawer'
  drawer.setAttribute('data-hh-ui', '')
  drawer.setAttribute('role', 'dialog')
  drawer.setAttribute('aria-label', 'Chart table')
  drawer.setAttribute('aria-hidden', 'true')

  const drawerHead = document.createElement('div')
  drawerHead.className = 'hh-drawer-head'
  const drawerTitle = document.createElement('b')
  drawerTitle.textContent = 'CHART TABLE'
  const drawerHint = document.createElement('span')
  drawerHint.textContent = 'TAP ⋯ TO CLOSE'
  drawerHead.append(drawerTitle)
  drawerHead.append(drawerHint)
  const drawerGrid = document.createElement('div')
  drawerGrid.className = 'hh-drawer-grid'

  interface Tile {
    key: string
    label: string
    value: HTMLElement
  }
  const tiles: Tile[] = []
  const tileDefs: Array<{ key: string; label: string }> = [
    { key: 'cam', label: 'CAM' },
    { key: 'ship', label: 'SHIP' },
    { key: 'trim', label: 'TRIM' },
    { key: 'mirror', label: 'MIRROR' },
    { key: 'audio', label: 'AUDIO' },
    { key: 'reset', label: 'RESET' },
  ]
  for (const def of tileDefs) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'hh-tile'
    button.dataset.tile = def.key
    button.setAttribute('data-hh-ui', '')
    const iconMarkup = TILE_ICONS[def.key]
    if (iconMarkup) button.innerHTML = iconMarkup
    const textWrap = document.createElement('span')
    const label = document.createElement('b')
    label.textContent = def.label
    const value = document.createElement('i')
    value.textContent = ''
    textWrap.append(label, value)
    button.appendChild(textWrap)
    drawerGrid.appendChild(button)
    tiles.push({ key: def.key, label: def.label, value })
  }

  const musicButton = document.createElement('button')
  musicButton.type = 'button'
  musicButton.className = 'hh-music'
  musicButton.setAttribute('data-hh-ui', '')
  musicButton.onclick = () => {
    actions.onToggleMusic()
    paintDrawer()
  }
  const drawerFoot = document.createElement('div')
  drawerFoot.className = 'hh-drawer-foot'
  const footBackend = document.createElement('b')
  footBackend.textContent = 'WEBGPU'
  const footHeel = document.createElement('span')
  const footDrift = document.createElement('span')
  const footWind = document.createElement('span')
  drawerFoot.append(footBackend, footHeel, footDrift, footWind)

  const skyControls = document.createElement('div')
  skyControls.className = 'hh-atmosphere'
  const choose = (title: string, values: Record<string, string>, value: string) => {
    const label = document.createElement('label')
    label.textContent = title
    const select = document.createElement('select')
    for (const [key, text] of Object.entries(values)) select.add(new Option(text, key))
    select.value = value
    label.append(select)
    skyControls.append(label)
    return select
  }
  const weatherSelect = choose(
    'WEATHER',
    {
      auto: 'Changing',
      clear: 'Clear sky',
      cloudy: 'Clouds',
      shower: 'Rain',
      mist: 'Mist',
      storm: 'Storm',
    },
    actions.weatherMode ?? 'auto',
  )
  const times: Record<string, string> = {
    cycle: 'Day & night',
    '6.5': 'Sunrise',
    '11.0': 'Daylight',
    '17.0': 'Golden hour',
    '22.0': 'Moonlight',
  }
  const hourKey =
    actions.fixedHour == null
      ? 'cycle'
      : String(
          Number.isInteger(actions.fixedHour) ? actions.fixedHour.toFixed(1) : actions.fixedHour,
        )
  times[hourKey] ??= `${hourKey} h`
  const timeSelect = choose('LIGHT', times, hourKey)
  function changeSky() {
    actions.onSkyChange?.(
      WEATHER_MODES.find((v) => v === weatherSelect.value) ?? 'auto',
      timeSelect.value === 'cycle' ? null : Number(timeSelect.value),
    )
  }
  weatherSelect.onchange = timeSelect.onchange = changeSky
  drawer.append(drawerHead, drawerGrid, skyControls, musicButton, drawerFoot)
  root.append(backdrop, drawer)

  // --- Painting (all dirty-checked) ----------------------------------------------------------

  let lastSpeedText = ''
  let lastStageKey = ''
  let lastWindDeg = Number.NaN
  let lastWindSpeedText = ''
  let lastSideKey = ''
  let lastBatteryKey = ''
  let lastWheelDeg = Number.NaN
  let lastHoldKey = ''
  let lastOarsKey = ''
  let lastTargetText = ''
  let lastReticleKey = ''
  let lastDrawerKey = ''
  let lastFootKey = ''

  function paintTelemetry() {
    const text = `${(feedback.speedKnots ?? 0).toFixed(1)} kt`
    if (lastSpeedText !== text) {
      lastSpeedText = text
      speedValue.textContent = text
    }
    const warning = feedback.aground
      ? 'GROUNDED'
      : feedback.backed
        ? 'REVERSE'
        : feedback.irons
          ? 'INTO WIND'
          : feedback.pointOfSail === 'HOVE TO'
            ? 'DRIFTING'
            : ''
    if (warning !== lastStageKey) {
      lastStageKey = warning
      stageWord.textContent = warning || 'SPEED'
      stageWord.classList.toggle('hh-warning', !!warning)
    }
    const windDeg = Math.round(feedback.windRelDeg ?? 0)
    if (windDeg !== lastWindDeg) {
      lastWindDeg = windDeg
      windArrow.setAttribute('transform', `rotate(${windDeg})`)
    }
    const windSpeedText = `${Math.round(feedback.windSpeedKnots ?? 0)} kt`
    if (windSpeedText !== lastWindSpeedText) {
      lastWindSpeedText = windSpeedText
      windSpeedVal.textContent = windSpeedText
    }
  }

  function paintBattery() {
    const name = side === -1 ? 'Left' : 'Right'
    if (name !== lastSideKey) {
      lastSideKey = name
      sideText.textContent = name
      sideText.setAttribute('x', side === -1 ? '11' : '-11')
      battery.setAttribute('aria-label', `Switch side, currently ${name}`)
      battery.setAttribute('aria-pressed', String(side === -1))
    }
    const progress = Math.min(99, Math.round(reload * 100))
    const text = gunneryAwash ? 'Wait' : reload < 0.999 ? `${progress}%` : 'FIRE'
    if (text !== lastBatteryKey) {
      lastBatteryKey = text
      fireLabel.textContent = text
      puckReload.setAttribute(
        'stroke-dashoffset',
        String(gunneryAwash || reload >= 0.999 ? 100 : 100 - progress),
      )
      aimHit.setAttribute('aria-disabled', String(gunneryAwash || reload < 0.999))
    }
  }
  function paintWheel() {
    const degrees = Math.round(helmValue * 135)
    if (degrees === lastWheelDeg) return
    lastWheelDeg = degrees
    wheelBody.setAttribute('transform', `rotate(${degrees})`)
    wheel.setAttribute('aria-valuenow', helmValue.toFixed(2))
  }
  function paintHold() {
    const key = `${holdActive}|${holdMode}`
    if (lastHoldKey === key) return
    lastHoldKey = key
    holdButton.setAttribute('aria-pressed', String(holdActive))
    holdButton.setAttribute(
      'aria-label',
      holdActive ? (holdMode === 'heading' ? 'Holding course' : 'Holding turn') : 'Hold course',
    )
    holdWord.textContent = holdActive ? 'Held' : 'Hold'
  }
  function paintSail() {
    sail.update(sailTouched ? sailTarget : (feedback.sailHoist ?? sailTarget))
  }
  function currentEffort() {
    return rowHeld && rowPromoted ? 2 : rowSteady ? 1 : 0
  }
  function paintOars() {
    const active = currentEffort() > 0 || feedback.rowEffort > 0
    const stamina = Math.round(clamp(feedback.stamina, 0, 1) * 100)
    const key = `${active}|${stamina}|${feedback.rowWinded}`
    if (key === lastOarsKey) return
    lastOarsKey = key
    oarsButton.setAttribute('aria-pressed', String(active))
    staminaBar.hidden = stamina === 100 && !feedback.rowWinded
    staminaBar.value = stamina / 100
    staminaBar.classList.toggle('hh-tired', feedback.rowWinded)
  }
  function paintTargets() {
    const text = `${gunneryDestroyed} / ${gunneryTotal}`
    if (text !== lastTargetText) {
      lastTargetText = text
      targetText.textContent = text
    }
  }
  function paintAim() {
    if (!aiming) return
    const range = `${Math.round(gunneryRange ?? 0)} m`
    const key = `${range}|${targetLocked}|${aimX}|${aimY}`
    if (key === lastReticleKey) return
    lastReticleKey = key
    reticle.style.left = `${aimX}%`
    reticle.style.top = `${aimY}%`
    reticleLabel.textContent = range
    reticle.classList.toggle('hh-locked', targetLocked)
  }

  function paintDrawer(): void {
    const heel = Math.round(feedback.heelDeg ?? 0)
    const drift = Math.round(feedback.driftDeg ?? 0)
    const windSpeed = Math.round(feedback.windSpeedKnots ?? 0)
    const backend = feedback.backend ?? backendLabel
    const footKey = `${backend}|${heel}|${drift}|${windSpeed}`
    if (footKey !== lastFootKey) {
      lastFootKey = footKey
      footBackend.textContent = backend.toUpperCase()
      footHeel.textContent = `Heel ${heel}°`
      footDrift.textContent = `Drift ${drift}°`
      footWind.textContent = `Wind ${windSpeed}kt`
    }
    if (!drawerOpen) return
    const preset = (feedback.presetName ?? 'sloop').toUpperCase()
    const camera = (feedback.cameraPreset ?? 'chase').toUpperCase()
    const trim = feedback.autoTrim ? 'AUTO ON' : 'MANUAL'
    const mirrorText = mirror ? 'LEFT HAND' : 'RIGHT HAND'
    const audio = muted ? 'MUTED' : 'SOUND ON'
    const music = actions.musicEnabled()
    const key = `${music}|${camera}|${preset}|${trim}|${mirrorText}|${audio}`
    if (key === lastDrawerKey) return
    lastDrawerKey = key
    musicButton.textContent = music ? '♫  Music on · Two Shores' : '♫  Music off'
    musicButton.setAttribute('aria-pressed', String(music))
    for (const tile of tiles) {
      let value = ''
      switch (tile.key) {
        case 'cam':
          value = camera
          break
        case 'ship':
          value = preset
          break
        case 'trim':
          value = trim
          break
        case 'mirror':
          value = mirrorText
          break
        case 'audio':
          value = audio
          break
        default:
          value = 'RESTART'
      }
      tile.value.textContent = value
    }
  }

  function paintAll(): void {
    paintTelemetry()
    paintBattery()
    paintWheel()
    paintHold()
    paintSail()
    paintOars()
    paintTargets()
    paintAim()
    paintDrawer()
  }

  // --- Drawer --------------------------------------------------------------------------------

  function setDrawer(open: boolean): void {
    if (drawerOpen === open) return
    drawerOpen = open
    drawer.classList.toggle('hh-open', open)
    backdrop.classList.toggle('hh-open', open)
    menuButton.classList.toggle('hh-open', open)
    menuButton.setAttribute('aria-expanded', String(open))
    drawer.setAttribute('aria-hidden', String(!open))
    if (open) {
      sail.reset()
      endAim(false)
      lastDrawerKey = ''
      paintDrawer()
    }
    actions.onUiTick?.()
  }

  // --- Input helpers -------------------------------------------------------------------------

  function toggleMute(): void {
    if (actions.onToggleMute) {
      actions.onToggleMute()
      muted = !muted
    } else {
      // No mute callback wired yet: the keyboard binding still owns `M`, so press it virtually.
      const down = new KeyboardEvent('keydown', { code: 'KeyM', bubbles: true })
      const up = new KeyboardEvent('keyup', { code: 'KeyM', bubbles: true })
      window.dispatchEvent(down)
      window.dispatchEvent(up)
      muted = !muted
    }
    lastDrawerKey = ''
    paintDrawer()
    actions.onUiTick?.()
  }

  function toggleHold(): void {
    holdActive = !holdActive
    holdMode = holdActive ? (actions.onToggleHold ? 'heading' : 'rudder') : 'off'
    if (holdActive) {
      lashedHelm = helmValue
    } else {
      helmValue = 0
      lashedHelm = 0
      paintWheel()
    }
    actions.onToggleHold?.()
    paintHold()
    actions.onUiTick?.()
    navigator.vibrate?.(8)
  }

  function toggleSide(): void {
    side = side === 1 ? -1 : 1
    actions.onToggleSide?.()
    paintBattery()
    paintAim()
    actions.onUiTick?.()
    navigator.vibrate?.(6)
  }

  function selectStage(target: number): void {
    if (sailTouched && sailTarget === target) return
    sailTouched = true
    sailTarget = target
    paintSail()
    actions.onUiTick?.()
  }

  // --- ⑤ wheel pointer -----------------------------------------------------------------------

  const onWheelDown = (event: PointerEvent): void => {
    if (helmPointer !== null) return
    event.preventDefault()
    helmPointer = event.pointerId
    helmStartX = event.clientX
    helmStartValue = holdActive ? lashedHelm : helmValue
    try {
      wheel.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic events may not own a capturable pointer.
    }
    paintWheel()
  }
  const onWheelMove = (event: PointerEvent): void => {
    if (event.pointerId !== helmPointer) return
    event.preventDefault()
    const points = event.getCoalescedEvents?.() ?? []
    const sample = points.length > 0 ? points[points.length - 1] : event
    if (!sample) return
    const next = wheelDrag(helmStartValue, helmStartX, sample.clientX, innerWidth)
    const value = Math.abs(next) < 0.05 ? 0 : next
    if (Math.abs(value - helmValue) < 0.0005) return
    helmValue = value
    if (holdActive) lashedHelm = value
    paintWheel()
  }
  const onWheelUp = (event: PointerEvent): void => {
    if (event.pointerId !== helmPointer) return
    helmPointer = null
    try {
      wheel.releasePointerCapture(event.pointerId)
    } catch {
      // Already released after a cancel.
    }
    if (!holdActive) {
      helmValue = 0
      paintWheel()
    }
  }
  const onWheelCancel = (event: PointerEvent): void => {
    if (event.pointerId !== helmPointer) return
    helmPointer = null
    if (!holdActive) helmValue = 0
    paintWheel()
  }
  wheel.addEventListener('pointerdown', onWheelDown)
  wheel.addEventListener('pointermove', onWheelMove)
  wheel.addEventListener('pointerup', onWheelUp)
  wheel.addEventListener('pointercancel', onWheelCancel)
  wheel.addEventListener('lostpointercapture', onWheelCancel)
  cleanups.push(() => {
    wheel.removeEventListener('pointerdown', onWheelDown)
    wheel.removeEventListener('pointermove', onWheelMove)
    wheel.removeEventListener('pointerup', onWheelUp)
    wheel.removeEventListener('pointercancel', onWheelCancel)
    wheel.removeEventListener('lostpointercapture', onWheelCancel)
  })

  // --- HOLD / menu / battery -----------------------------------------------------------------

  const onHoldDown = (event: PointerEvent): void => {
    event.preventDefault()
    toggleHold()
  }
  holdButton.addEventListener('pointerdown', onHoldDown)
  cleanups.push(() => holdButton.removeEventListener('pointerdown', onHoldDown))

  const onMenuDown = (event: PointerEvent): void => {
    event.preventDefault()
    setDrawer(!drawerOpen)
  }
  menuButton.addEventListener('pointerdown', onMenuDown)
  cleanups.push(() => menuButton.removeEventListener('pointerdown', onMenuDown))

  const onBatteryDown = (event: PointerEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    if (!aiming) toggleSide()
  }
  battery.addEventListener('pointerdown', onBatteryDown)
  cleanups.push(() => battery.removeEventListener('pointerdown', onBatteryDown))

  const onBackdropDown = (event: PointerEvent): void => {
    event.preventDefault()
    setDrawer(false)
  }
  backdrop.addEventListener('pointerdown', onBackdropDown)
  cleanups.push(() => backdrop.removeEventListener('pointerdown', onBackdropDown))

  const onEscape = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      if (drawerOpen) setDrawer(false)
      if (sail.active) sail.reset()
    }
  }
  document.addEventListener('keydown', onEscape)
  cleanups.push(() => document.removeEventListener('keydown', onEscape))

  // --- Drawer tiles ---------------------------------------------------------------------------

  const onTileDown = (event: PointerEvent): void => {
    event.preventDefault()
    const target = event.currentTarget
    if (!(target instanceof HTMLElement)) return
    switch (target.dataset.tile) {
      case 'cam':
        actions.onCycleCamera()
        break
      case 'ship':
        actions.onCycleShip()
        break
      case 'trim':
        actions.onToggleTrim()
        break
      case 'mirror':
        applyMirror(!mirror, true)
        break
      case 'audio':
        toggleMute()
        break
      case 'reset':
        actions.onReset()
        break
      default:
        break
    }
    lastDrawerKey = ''
    paintDrawer()
    actions.onUiTick?.()
    navigator.vibrate?.(6)
  }
  for (const tile of drawerGrid.querySelectorAll<HTMLElement>('.hh-tile')) {
    tile.addEventListener('pointerdown', onTileDown)
    cleanups.push(() => tile.removeEventListener('pointerdown', onTileDown))
  }

  let anchorPointer: number | null = null
  const onAnchorDown = (event: PointerEvent): void => {
    if (anchorPointer !== null) return
    event.preventDefault()
    anchorPointer = event.pointerId
    anchorDown = !anchorDown
    anchorTapAge = 0
    if (anchorDown) rowSteady = false
    paintAnchor()
    paintOars()
    actions.onUiTick?.()
    navigator.vibrate?.(8)
  }
  const onAnchorUp = (): void => {
    anchorPointer = null
  }
  anchorButton.addEventListener('pointerdown', onAnchorDown)
  anchorButton.addEventListener('pointerup', onAnchorUp)
  anchorButton.addEventListener('pointercancel', onAnchorUp)
  cleanups.push(() => {
    anchorButton.removeEventListener('pointerdown', onAnchorDown)
    anchorButton.removeEventListener('pointerup', onAnchorUp)
    anchorButton.removeEventListener('pointercancel', onAnchorUp)
  })

  let oarsPointer: number | null = null
  const onOarsDown = (event: PointerEvent): void => {
    if (oarsPointer !== null) return
    event.preventDefault()
    oarsPointer = event.pointerId
    if (anchorDown) {
      anchorDown = false
      anchorTapAge = 0
      paintAnchor()
    }
    rowHeld = true
    rowHoldSec = 0
    rowPromoted = false
    paintOars()
    navigator.vibrate?.(8)
  }
  const onOarsUp = (event: PointerEvent): void => {
    if (event.pointerId !== oarsPointer) return
    oarsPointer = null
    if (!rowHeld) return
    rowHeld = false
    if (!rowPromoted) rowSteady = !rowSteady
    rowHoldSec = 0
    rowPromoted = false
    paintOars()
    actions.onUiTick?.()
  }
  const onOarsCancel = (event: PointerEvent): void => {
    if (event.pointerId !== oarsPointer) return
    oarsPointer = null
    rowHeld = false
    rowHoldSec = 0
    rowPromoted = false
    paintOars()
  }
  oarsButton.addEventListener('pointerdown', onOarsDown)
  oarsButton.addEventListener('pointerup', onOarsUp)
  oarsButton.addEventListener('pointercancel', onOarsCancel)
  oarsButton.addEventListener('lostpointercapture', onOarsCancel)
  cleanups.push(() => {
    oarsButton.removeEventListener('pointerdown', onOarsDown)
    oarsButton.removeEventListener('pointerup', onOarsUp)
    oarsButton.removeEventListener('pointercancel', onOarsCancel)
    oarsButton.removeEventListener('lostpointercapture', onOarsCancel)
  })

  function paintAnchor(): void {
    if (anchorButton.getAttribute('aria-pressed') !== String(anchorDown))
      anchorButton.setAttribute('aria-pressed', String(anchorDown))
  }

  // --- ④ aim pointer (2-axis polar drag) ------------------------------------------------------

  function emitAimChange(): void {
    actions.onAimChange?.({ aiming, elevationDeg, screenAimDeg, side })
  }

  function endAim(fire: boolean): void {
    if (aimPointer === null) return
    const pointer = aimPointer
    // Invalidate the gesture first. Neither a later lift nor lost capture may fire it.
    aimPointer = null
    cancelZone = null
    aiming = false
    if (aimHit.hasPointerCapture(pointer)) aimHit.releasePointerCapture(pointer)
    root.classList.remove('hh-aiming', 'hh-cancelling')
    actions.onAimTick?.(false)
    if (fire) {
      const drag = aimMoved || performance.now() - aimDownAt >= TAP_MAX_MS
      fireBroadside({ aiming: drag, elevationDeg, screenAimDeg: drag ? screenAimDeg : 0, side })
    }
    screenAimDeg = 0
    elevationDeg = ELEVATION_DEFAULT_DEG
    emitAimChange()
    paintAim()
    paintBattery()
  }

  function fireBroadside(aim: MobileGunneryAimState): void {
    actions.onFireBroadside?.(aim)
    actions.onUiTick?.()
    navigator.vibrate?.(12)
  }

  function applyAim(clientX: number, clientY: number): void {
    if (
      !aimMoved &&
      (Math.abs(clientX - aimStartX) > TAP_MAX_PX || Math.abs(clientY - aimStartY) > TAP_MAX_PX)
    ) {
      aimMoved = true
    }
    // Only the view-to-ship conversion depends on the active side.
    const curveDelta = clientX - aimStartX
    const radialDelta = -(clientY - aimStartY)
    const nextScreenAim = clamp(
      curveDelta * TRAVERSE_PER_PX,
      -TRAVERSE_LIMIT_DEG,
      TRAVERSE_LIMIT_DEG,
    )
    const nextElevation = clamp(
      aimStartElev + radialDelta * ELEVATION_PER_PX,
      ELEVATION_MIN_DEG,
      ELEVATION_MAX_DEG,
    )
    if (
      Math.abs(nextScreenAim - screenAimDeg) < 0.01 &&
      Math.abs(nextElevation - elevationDeg) < 0.01
    ) {
      return
    }
    screenAimDeg = nextScreenAim
    elevationDeg = nextElevation
    emitAimChange()
    paintAim()
  }

  const onAimDown = (event: PointerEvent): void => {
    if (
      sail.active ||
      aimPointer !== null ||
      event.button !== 0 ||
      !document.body.classList.contains('combat-open')
    )
      return
    event.preventDefault()
    aimPointer = event.pointerId
    aimStartX = event.clientX
    aimStartY = event.clientY
    aimMoved = false
    aimStartElev = elevationDeg
    aimDownAt = performance.now()
    aiming = true
    root.classList.add('hh-aiming')
    cancelZone = cancelTarget.getBoundingClientRect()
    emitAimChange()
    paintAim()
    paintBattery()
    try {
      aimHit.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic events may not own a capturable pointer.
    }
    actions.onAimTick?.(true)
  }

  function cancelAt(event: PointerEvent) {
    return cancelZone !== null && overCancel(cancelZone, event.clientX, event.clientY)
  }
  const onAimMove = (event: PointerEvent) => {
    if (event.pointerId !== aimPointer) return
    event.preventDefault()
    const cancel = cancelAt(event)
    root.classList.toggle('hh-cancelling', cancel)
    if (!cancel) applyAim(event.clientX, event.clientY)
  }
  const onAimUp = (event: PointerEvent) => {
    if (event.pointerId !== aimPointer) return
    const cancel = cancelAt(event)
    if (!cancel) applyAim(event.clientX, event.clientY)
    endAim(!cancel)
    if (cancel) navigator.vibrate?.(8)
  }
  const onAimCancel = (event: PointerEvent): void => {
    if (event.pointerId !== aimPointer) return
    endAim(false)
  }
  aimHit.addEventListener('pointerdown', onAimDown)
  aimHit.addEventListener('pointermove', onAimMove)
  aimHit.addEventListener('pointerup', onAimUp)
  aimHit.addEventListener('pointercancel', onAimCancel)
  aimHit.addEventListener('lostpointercapture', onAimCancel)
  cleanups.push(() => {
    aimHit.removeEventListener('pointerdown', onAimDown)
    aimHit.removeEventListener('pointermove', onAimMove)
    aimHit.removeEventListener('pointerup', onAimUp)
    aimHit.removeEventListener('pointercancel', onAimCancel)
    aimHit.removeEventListener('lostpointercapture', onAimCancel)
  })

  // --- Empty-area look drag (GUI-first) -------------------------------------------------------

  function isUiTarget(target: EventTarget | null): boolean {
    if (typeof Element === 'undefined') return false
    return target instanceof Element && target.closest('[data-hh-ui]') !== null
  }

  const onLookDown = (event: PointerEvent) => {
    if (lookPointer !== null) return
    if (isUiTarget(event.target) || sail.active || drawerOpen) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    lookPointer = event.pointerId
    lookX = event.clientX
    lookY = event.clientY
  }
  const onLookMove = (event: PointerEvent) => {
    if (event.pointerId !== lookPointer) return
    const dx = event.clientX - lookX
    const dy = event.clientY - lookY
    lookX = event.clientX
    lookY = event.clientY
    if (dx !== 0 || dy !== 0) {
      event.preventDefault()
      actions.onLook(dx, dy)
    }
  }
  const onLookUp = (event: Event) => {
    if ((event as PointerEvent).pointerId === lookPointer) lookPointer = null
  }

  window.addEventListener('pointerdown', onLookDown, { capture: true, passive: false })
  window.addEventListener('pointermove', onLookMove, { passive: false })
  window.addEventListener('pointerup', onLookUp)
  window.addEventListener('pointercancel', onLookUp)
  cleanups.push(() => {
    window.removeEventListener('pointerdown', onLookDown, { capture: true })
    window.removeEventListener('pointermove', onLookMove)
    window.removeEventListener('pointerup', onLookUp)
    window.removeEventListener('pointercancel', onLookUp)
  })

  // --- Throttled telemetry from the desktop HUD -----------------------------------------------

  const onTelemetry = (event: Event): void => {
    const detail = (event as CustomEvent<HelmTelemetryFrame>).detail
    if (!detail) return
    feedback.speedKnots = detail.speedKnots
    feedback.windRelDeg = detail.windRelDeg
    feedback.windSpeedKnots = detail.windSpeedKnots
    feedback.heelDeg = detail.heelDeg
    feedback.driftDeg = detail.driftDeg
    feedback.sailHoist = detail.sailHoist
    feedback.sailStage = detail.sailStage
    feedback.pointOfSail = detail.pointOfSail
    feedback.rudderAngleRad = detail.rudderAngleRad
    feedback.ukc = detail.ukc
    feedback.aground = detail.aground
    feedback.backed = detail.backed
    feedback.irons = detail.irons
    feedback.stamina = detail.rowStamina
    feedback.autoTrim = detail.autoTrim
    feedback.presetName = detail.presetName
    feedback.cameraPreset = detail.cameraPreset
    if (!sailTouched) sailTarget = detail.sailHoist
    paintAll()
  }
  window.addEventListener(HELM_TELEMETRY_EVENT, onTelemetry)
  cleanups.push(() => window.removeEventListener(HELM_TELEMETRY_EVENT, onTelemetry))

  // --- Mirror ---------------------------------------------------------------------------------

  function applyMirror(mirrored: boolean, persist: boolean): void {
    mirror = mirrored
    root.classList.toggle('is-mirrored', mirror)
    if (persist) writeMirrorPreference(mirror)
    lastReticleKey = ''
    lastDrawerKey = ''
    paintAim()
    paintDrawer()
    actions.onUiTick?.()
  }

  // --- Held-state cancellation ----------------------------------------------------------------

  function clearHeld(): void {
    endAim(false)
    sail.reset()
    rowHeld = false
    rowHoldSec = 0
    rowPromoted = false
    oarsPointer = null
    anchorPointer = null
    helmPointer = null
    if (!holdActive) {
      helmValue = 0
    }
    lookPointer = null
    paintAll()
  }

  const onVisibilityChange = () => {
    if (document.hidden) clearHeld()
  }
  const onWindowBlur = () => {
    clearHeld()
  }
  const onResize = clearHeld
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('resize', onResize)
  window.addEventListener('orientationchange', onResize)
  cleanups.push(() => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('blur', onWindowBlur)
    window.removeEventListener('resize', onResize)
    window.removeEventListener('orientationchange', onResize)
  })

  // --- Mount -----------------------------------------------------------------------------------

  const backendPill = document.getElementById('backend-pill')
  const backendText = backendPill?.textContent?.trim()
  if (backendText) backendLabel = backendText

  root.classList.toggle('is-mirrored', mirror)
  document.body.classList.add('helm-touch-active')
  cleanups.push(() => document.body.classList.remove('helm-touch-active'))
  document.body.appendChild(root)
  paintAll()

  return {
    active: true,
    cancelAim() {
      endAim(false)
    },
    read(dt = 1 / 60) {
      const step = Math.max(0, dt)
      anchorTapAge = Math.min(999, anchorTapAge + step)

      if (rowHeld) {
        rowHoldSec += step
        if (!rowPromoted && rowHoldSec >= ROW_HOLD_THRESHOLD_SEC) {
          rowPromoted = true
          paintOars()
        }
      }

      // Follow the hull's actual hoist. The three ships set canvas at different rates.
      const delta = sailTarget - (feedback.sailHoist ?? sailTarget)
      // Ease through the final 2% to avoid oscillating across a stage at full speed.
      const hoistAxis = sailTouched ? clamp(delta / 0.02, -1, 1) : 0

      const effort = currentEffort()
      const helm = helmPointer !== null ? helmValue : holdActive ? lashedHelm : 0
      return {
        helm,
        hoistAxis,
        hoistTarget: sailTarget,
        anchor: anchorDown,
        back: sail.back,
        rowEffort: effort,
        holdCourse: holdActive,
        helmTouched: helmPointer !== null || holdActive,
        activeHelm: helmPointer !== null,
        anyActive:
          helmPointer !== null ||
          aimPointer !== null ||
          sail.active ||
          rowHeld ||
          oarsPointer !== null ||
          anchorPointer !== null ||
          lookPointer !== null,
      }
    },
    snapshot(state) {
      feedback.stamina = clamp(state.stamina, 0, 1)
      feedback.autoTrim = state.autoTrim
      feedback.anchor = state.anchor
      feedback.backed = state.backed
      feedback.irons = state.irons
      feedback.rowEffort = state.rowEffort
      feedback.rowWinded = state.rowWinded
      if (state.speedKnots !== undefined) feedback.speedKnots = state.speedKnots
      if (state.windRelDeg !== undefined) feedback.windRelDeg = state.windRelDeg
      if (state.sailHoist !== undefined) feedback.sailHoist = state.sailHoist
      if (state.sailStage !== undefined) feedback.sailStage = state.sailStage
      if (state.pointOfSail !== undefined) feedback.pointOfSail = state.pointOfSail
      if (state.aground !== undefined) feedback.aground = state.aground
      if (state.heelDeg !== undefined) feedback.heelDeg = state.heelDeg
      if (state.driftDeg !== undefined) feedback.driftDeg = state.driftDeg
      if (state.windSpeedKnots !== undefined) feedback.windSpeedKnots = state.windSpeedKnots
      if (state.presetName !== undefined) feedback.presetName = state.presetName
      if (state.cameraPreset !== undefined) feedback.cameraPreset = state.cameraPreset
      if (state.backend !== undefined) feedback.backend = state.backend
      if (state.muted !== undefined) muted = state.muted
      if (state.rudderAngleRad !== undefined) feedback.rudderAngleRad = state.rudderAngleRad
      if (state.ukc !== undefined) feedback.ukc = state.ukc
      if (state.holdCourse !== undefined && state.holdCourse !== holdActive) {
        holdActive = state.holdCourse
        if (!holdActive && helmPointer === null) helmValue = lashedHelm = 0
      }
      if (state.holdMode !== undefined) holdMode = state.holdMode
      if (!snapshotSeen) {
        snapshotSeen = true
        anchorDown = state.anchor
      } else if (anchorTapAge > 0.5 && state.anchor !== anchorDown) {
        // A stale frame must not undo a tap, but a change made elsewhere (keyboard anchor on a
        // ?touch=1 desktop) settles once the local tap has had time to reach the sim.
        anchorDown = state.anchor
      }
      paintAnchor()
      paintAll()
    },
    setGunneryState(state) {
      side = state.side
      const nextReload = clamp(state.reloadProgress, 0, 1)
      if (Math.abs(nextReload - reload) > 0.001) reload = nextReload
      aimX = state.aimX
      aimY = state.aimY
      gunneryAwash = state.awash
      gunneryRange = state.rangeM > 0 ? state.rangeM : null
      targetLocked = state.targetLocked
      gunneryDestroyed = Math.max(0, Math.round(state.targetsDestroyed ?? gunneryDestroyed))
      gunneryTotal = Math.max(1, Math.round(state.targetsTotal ?? gunneryTotal))
      paintBattery()
      paintTargets()
      paintAim()
      paintDrawer()
    },
    resetState() {
      // Pause / benchmark entry: drop fingers and centre the helm, but keep the deliberate
      // latches (anchor, oars, lashed helm, sail stage) because the same vessel resumes.
      clearHeld()
      setDrawer(false)
    },
    setAtRest(anchor, hoist) {
      holdActive = false
      lashedHelm = 0
      holdMode = 'off'
      anchorDown = anchor
      anchorTapAge = 0
      sailTouched = false
      sailTarget = hoist
      feedback.sailHoist = hoist
      rowSteady = false
      feedback.rowEffort = 0
      clearHeld()
      paintAnchor()
    },
    dispose() {
      clearHeld()
      for (const cleanup of cleanups) cleanup()
      root.remove()
      document.body.classList.remove('helm-touch-active')
    },
  }
}
