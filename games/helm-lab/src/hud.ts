// Port of games/helm-lab/main.gd's HUD: the compact top-left card, its custom-drawn wind & sail
// rose, the point-of-sail chip, hoist/stamina micro-bars, preset banner and loading splash.
//
// Every value the DOM depends on is reduced to an integer (or enum) first and compared with the
// previously written one, so an unchanged frame writes no text, no style and no colour. The rose
// mirrors `WindRose.set_state`'s thresholds exactly (0.5 deg, 0.02 ratio, integer row effort) and
// repaints only when one of those moves. Canvas backing stores are HiDPI-scaled and re-synced
// whenever the CSS size changes (56 px desktop, 44 px at <= 520 px wide).
//
// Usage:
//   const hud = createHelmHud()
//   hud.setBackend(renderer.backend)
//   hud.hideSplash()                       // first rendered frame
//   hud.showBanner('SLOOP')                // ship / scenario / camera switch
//   hud.update(sim.telemetry, config, scenarioId, cameraPreset, paused, tick, dt)

import { clamp, degToRad, radToDeg, TAU } from './sim/math.ts'
import type { ScenarioId, ShipConfig, Telemetry } from './sim/types.ts'

export interface HudGunneryState {
  /** +1 starboard, -1 port. */
  side: -1 | 1
  /** 0..1 reload progress for the gun pill. */
  reloadProgress: number
  /** Gunports flooded: the pill reads AWASH in red. */
  awash: boolean
  aiming: boolean
  /** Solved range, metres. */
  rangeM: number
  targetLocked: boolean
  targetsDestroyed: number
  targetsTotal: number
}

export interface HelmHud {
  showBanner(text: string): void
  setBackend(backend: string): void
  hideSplash(): void
  /** Dirty-checked gunnery row; unchanged frames perform zero DOM writes. */
  setGunnery(state: HudGunneryState): void
  update(
    telemetry: Telemetry,
    config: ShipConfig,
    scenarioId: ScenarioId,
    cameraPreset: string,
    paused: boolean,
    tick: number,
    dt: number,
    forceDebug?: boolean,
  ): void
}

const BANNER_SECONDS = 1.6
const SPLASH_FADE_MS = 480
const TELEMETRY_PUBLISH_SECONDS = 0.1

/**
 * One-way, throttled telemetry channel for the touch cockpit (10 Hz, zero per-frame DOM cost).
 */
export const HELM_TELEMETRY_EVENT = 'helm-lab:telemetry'

export interface HelmTelemetryFrame {
  speedKnots: number
  windRelDeg: number
  windSpeedKnots: number
  heelDeg: number
  driftDeg: number
  sailHoist: number
  sailStage: string
  pointOfSail: string
  rudderAngleRad: number
  ukc: number
  aground: boolean
  anchored: boolean
  backed: boolean
  irons: boolean
  rowStamina: number
  autoTrim: boolean
  presetName: string
  cameraPreset: string
  paused: boolean
}
const HUD_POINT_UNKNOWN = -1
const HUD_SAIL_PLAIN = 0
const HUD_SAIL_DRAG = 1
const HUD_SAIL_FIGHTING = 2
const HUD_SAIL_REEFED = 3
const HUD_SAIL_FULL = 4

const COLOR_TEXT = '#eef6ff'
const COLOR_META = '#c4d8df'
const COLOR_PRESET = '#ffda8d'
const COLOR_SAIL = '#c4d8df'
const COLOR_WIND = '#8be3f4'
const COLOR_BACKEND = '#8fdcff'

interface PointStyle {
  readonly color: string
  readonly background: string
  readonly border: string
}

function rgba(r: number, g: number, b: number, a: number): string {
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`
}

function pointStyle(r: number, g: number, b: number): PointStyle {
  return {
    color: rgba(r, g, b, 1),
    background: rgba(r, g, b, 0.2),
    border: rgba(r, g, b, 0.7),
  }
}

const POINT_DEFAULT = pointStyle(0.61, 0.69, 0.8)
const POINT_STYLES: Record<number, PointStyle> = {
  1: pointStyle(0.95, 0.32, 0.28), // AGROUND
  2: pointStyle(0.941, 0.322, 0.322), // WINDED
  3: pointStyle(1.0, 0.541, 0.302), // PULL
  4: pointStyle(0.29, 0.871, 0.502), // ROW
  5: pointStyle(0.965, 0.769, 0.325), // FURLED (gold)
  6: pointStyle(0.965, 0.769, 0.325), // ANCHOR (gold)
  7: pointStyle(0.961, 0.604, 0.169), // BACKED (amber)
  8: pointStyle(0.961, 0.604, 0.169), // HOVE TO (amber)
  9: pointStyle(0.941, 0.322, 0.322), // IRONS
  10: pointStyle(0.31, 0.847, 1.0), // CLOSE (cyan)
  11: pointStyle(0.29, 0.871, 0.502), // BEAM (green)
  12: pointStyle(0.29, 0.871, 0.502), // BROAD (green)
  13: pointStyle(0.31, 0.847, 1.0), // RUN (cyan)
}

const HOIST_NORMAL = 'rgba(79, 217, 255, 0.85)'
const HOIST_FULL = 'rgba(245, 196, 84, 0.9)'
const HOIST_LOW = 'rgba(224, 107, 92, 0.85)'
const STAMINA_COLORS = [
  'rgba(74, 222, 128, 0.88)',
  'rgba(255, 138, 77, 0.92)',
  'rgba(240, 82, 82, 0.9)',
] as const

const RING_IDLE = '#ebbd78'
const RING_ROW = 'rgba(74, 222, 128, 0.65)'
const RING_PULL = 'rgba(255, 138, 77, 0.78)'
const RING_WINDED = 'rgba(240, 82, 82, 0.72)'
const ROSE_BG = 'rgba(8, 18, 31, 0.74)'
const HULL_FILL = 'rgba(222, 237, 255, 0.9)'
const HULL_EDGE = 'rgba(13, 23, 36, 0.9)'
const TRUE_WIND = 'rgba(79, 217, 255, 0.9)'

function elementById(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (element === null) throw new Error(`helm-hud: missing #${id}`)
  return element
}

function canvasById(id: string): HTMLCanvasElement {
  const element = document.getElementById(id)
  if (!(element instanceof HTMLCanvasElement)) throw new Error(`helm-hud: missing canvas #${id}`)
  return element
}

/** Maps the displayed point-of-sail chip to an int code, exactly like `_hud_point_code`. */
function pointCode(telemetry: Telemetry): number {
  if (telemetry.aground) return 1
  if (telemetry.rowWinded && telemetry.rowEffort > 0) return 2
  if (telemetry.rowEffort >= 2) return 3
  if (telemetry.rowEffort === 1) return 4
  switch (telemetry.pointOfSail) {
    case '':
    case 'FURLED':
      return 5
    case 'ANCHOR':
      return 6
    case 'BACKED':
      return 7
    case 'HOVE TO':
      return 8
    case 'IRONS':
      return 9
    case 'CLOSE':
      return 10
    case 'BEAM':
      return 11
    case 'BROAD':
      return 12
    case 'RUN':
      return 13
    default:
      return HUD_POINT_UNKNOWN
  }
}

function pointLabel(telemetry: Telemetry, code: number): string {
  switch (code) {
    case 1:
      return 'AGROUND'
    case 2:
      return 'WINDED'
    case 3:
      return 'PULL'
    case 4:
      return 'ROW'
    case 5:
      return 'FURLED'
    case 6:
      return 'ANCHOR'
    case 7:
      return 'BACKED'
    case 8:
      return 'HOVE TO'
    case 9:
      return 'IRONS'
    case 10:
      return 'CLOSE'
    case 11:
      return 'BEAM'
    case 12:
      return 'BROAD'
    case 13:
      return 'RUN'
    default: {
      const point = telemetry.pointOfSail.toUpperCase()
      return point.length === 0 ? 'FURLED' : point
    }
  }
}

function sailCode(telemetry: Telemetry): number {
  if (telemetry.rowEffort > 0 && telemetry.rowSailDragPenalty >= 0.22) return HUD_SAIL_DRAG
  switch (telemetry.reefStage) {
    case 'FIGHTING':
      return HUD_SAIL_FIGHTING
    case 'REEFED':
      return HUD_SAIL_REEFED
    case 'FULL':
      return HUD_SAIL_FULL
    default:
      return HUD_SAIL_PLAIN
  }
}

function sailLabel(hoistPct: number, code: number): string {
  if (hoistPct < 6) return 'Sails down'
  switch (code) {
    case HUD_SAIL_DRAG:
      return `Sail ${hoistPct}% DRAG`
    case HUD_SAIL_FIGHTING:
      return `Sail ${hoistPct}% FIGHT`
    case HUD_SAIL_REEFED:
      return `Sail ${hoistPct}% REEF`
    case HUD_SAIL_FULL:
      return `Sail ${hoistPct}% FULL`
    default:
      return `Sail ${hoistPct}%`
  }
}

export function createHelmHud(): HelmHud {
  const roseCanvas = canvasById('wind-rose')
  const roseCtx = roseCanvas.getContext('2d')
  if (roseCtx === null) throw new Error('helm-hud: 2D canvas context unavailable')

  const speedEl = elementById('speed')
  const posChip = elementById('pos-chip')
  const backendPill = elementById('backend-pill')
  const hoistFill = elementById('hoist-fill')
  const staminaBar = elementById('stamina-bar')
  const staminaFill = elementById('stamina-fill')
  const metaRow = elementById('meta-row')
  const targetsPill = elementById('targets-pill')
  const gunPill = elementById('gun-pill')
  const presetName = elementById('preset-name')
  const sailText = elementById('sail-text')
  const windText = elementById('wind-text')
  const debugLine = elementById('debug-line')
  const banner = elementById('preset-banner')
  const splash = elementById('loading-splash')

  const isDev = typeof import.meta.env !== 'undefined' && import.meta.env.DEV === true
  if (isDev) debugLine.hidden = false

  let bannerTimer = 0
  let splashHidden = false
  let lastBackend = ''

  // Rose state: sentinels force the first paint, then the same thresholds as WindRose.
  let roseNoGo = -999
  let roseWindRel = -999
  let roseApparentRel = -999
  let roseYardDeg = -999
  let roseEfficiency = -999
  let roseHoist = -999
  let roseEffort = -1
  let roseWinded: boolean | null = null
  let roseIrons: boolean | null = null
  let roseDirty = true
  let roseCssSize = 0
  let roseDpr = 0

  const setRoseState = (telemetry: Telemetry, config: ShipConfig): void => {
    let changed = false
    if (Math.abs(config.no_go_deg - roseNoGo) > 0.5) {
      roseNoGo = config.no_go_deg
      changed = true
    }
    if (Math.abs(telemetry.trueWindRelDeg - roseWindRel) > 0.5) {
      roseWindRel = telemetry.trueWindRelDeg
      changed = true
    }
    if (Math.abs(telemetry.apparentWindRelDeg - roseApparentRel) > 0.5) {
      roseApparentRel = telemetry.apparentWindRelDeg
      changed = true
    }
    const yardDeg = radToDeg(telemetry.yardAngleRad)
    if (Math.abs(yardDeg - roseYardDeg) > 0.5) {
      roseYardDeg = yardDeg
      changed = true
    }
    if (Math.abs(telemetry.sailEfficiency - roseEfficiency) > 0.02) {
      roseEfficiency = telemetry.sailEfficiency
      changed = true
    }
    if (Math.abs(telemetry.sailHoist - roseHoist) > 0.02) {
      roseHoist = telemetry.sailHoist
      changed = true
    }
    if (telemetry.rowEffort !== roseEffort) {
      roseEffort = telemetry.rowEffort
      changed = true
    }
    if (telemetry.rowWinded !== roseWinded) {
      roseWinded = telemetry.rowWinded
      changed = true
    }
    const irons = telemetry.pointOfSail === 'IRONS'
    if (irons !== roseIrons) {
      roseIrons = irons
      changed = true
    }
    if (changed) roseDirty = true
  }

  const syncRoseCanvas = (): boolean => {
    const cssSize = roseCanvas.clientWidth > 8 ? roseCanvas.clientWidth : 56
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3)
    if (cssSize === roseCssSize && dpr === roseDpr) return false
    roseCssSize = cssSize
    roseDpr = dpr
    roseCanvas.width = Math.max(1, Math.round(cssSize * dpr))
    roseCanvas.height = Math.max(1, Math.round(cssSize * dpr))
    return true
  }

  const fillWedge = (
    startDeg: number,
    endDeg: number,
    centerX: number,
    centerY: number,
    radius: number,
    style: string,
  ): void => {
    roseCtx.beginPath()
    roseCtx.moveTo(centerX, centerY)
    const steps = 12
    for (let i = 0; i <= steps; i++) {
      const angle = degToRad(startDeg + ((endDeg - startDeg) * i) / steps)
      roseCtx.lineTo(centerX + Math.sin(angle) * radius, centerY - Math.cos(angle) * radius)
    }
    roseCtx.closePath()
    roseCtx.fillStyle = style
    roseCtx.fill()
  }

  const drawRose = (): void => {
    const size = roseCssSize
    const radius = size * 0.5 - 1
    if (radius <= 5) return
    const ctx = roseCtx
    const cx = size * 0.5
    const cy = size * 0.5
    const scaleX = roseCanvas.width / size
    const scaleY = roseCanvas.height / size
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0)
    ctx.clearRect(0, 0, size, size)

    const half = clamp(roseNoGo, 8, 85)
    const coreHalf = half * 0.72
    const dim = roseEffort > 0 ? 0.3 : 1

    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, TAU)
    ctx.fillStyle = ROSE_BG
    ctx.fill()

    // Two-tone no-go wedge: amber shoulder under the red irons core.
    fillWedge(-half, half, cx, cy, radius, `rgba(245, 166, 56, ${0.2 * dim})`)
    fillWedge(-coreHalf, coreHalf, cx, cy, radius, `rgba(240, 71, 71, ${0.28 * dim})`)

    ctx.beginPath()
    ctx.arc(cx, cy, radius - 1, degToRad(-90 - half), degToRad(-90 + half))
    ctx.strokeStyle = `rgba(245, 92, 92, ${0.66 * dim})`
    ctx.lineWidth = 1.6
    ctx.stroke()

    // In-irons escape chevrons point outward toward both close-hauled groove ticks.
    if (roseIrons === true && roseEffort === 0 && radius >= 24) {
      const chevRadius = radius * 0.76
      for (const sign of [-1, 1] as const) {
        const angle = sign * half * 0.56
        const radians = degToRad(angle)
        const tangent = degToRad(angle + sign * 90)
        const px = cx + Math.sin(radians) * chevRadius
        const py = cy - Math.cos(radians) * chevRadius
        const tx = Math.sin(tangent)
        const ty = -Math.cos(tangent)
        const rx = Math.sin(radians)
        const ry = -Math.cos(radians)
        ctx.strokeStyle = 'rgba(255, 209, 92, 0.92)'
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.moveTo(px - tx * 3 + rx * 2, py - ty * 3 + ry * 2)
        ctx.lineTo(px + tx * 2, py + ty * 2)
        ctx.moveTo(px - tx * 3 - rx * 2, py - ty * 3 - ry * 2)
        ctx.lineTo(px + tx * 2, py + ty * 2)
        ctx.stroke()
      }
    }

    // Outer ring colour follows the rowing state.
    let ringColor = RING_IDLE
    if (roseWinded === true) ringColor = RING_WINDED
    else if (roseEffort >= 2) ringColor = RING_PULL
    else if (roseEffort === 1) ringColor = RING_ROW
    ctx.beginPath()
    ctx.arc(cx, cy, radius - 0.5, 0, TAU)
    ctx.strokeStyle = ringColor
    ctx.lineWidth = roseEffort > 0 ? 1.3 : 1.2
    ctx.stroke()

    ctx.strokeStyle = 'rgba(255, 236, 191, 0.63)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let index = 0; index < 24; index++) {
      const angle = degToRad(15 * index)
      const inner = radius - (index % 3 === 0 ? 5 : 2.5)
      const sx = Math.sin(angle)
      const sy = -Math.cos(angle)
      ctx.moveTo(cx + sx * inner, cy + sy * inner)
      ctx.lineTo(cx + sx * (radius - 0.5), cy + sy * (radius - 0.5))
    }
    ctx.stroke()

    // Close-hauled groove ticks, highlighted while the apparent wind sits in the groove.
    const grooveDeg = clamp(roseNoGo + 6, 18, 88)
    const apparentAbs = Math.abs(roseApparentRel)
    const grooveDim = roseEffort > 0 ? 0.4 : 1
    for (const sign of [-1, 1] as const) {
      const angle = sign * grooveDeg
      const sameTack = roseApparentRel * sign > 0
      const inGroove =
        roseHoist > 0.08 &&
        roseEffort === 0 &&
        sameTack &&
        apparentAbs >= roseNoGo &&
        apparentAbs <= grooveDeg + 14
      const radians = degToRad(angle)
      const sx = Math.sin(radians)
      const sy = -Math.cos(radians)
      const inner = radius - (inGroove ? 6 : 4.5)
      ctx.strokeStyle = inGroove
        ? `rgba(115, 255, 184, ${grooveDim})`
        : `rgba(89, 230, 173, ${0.82 * grooveDim})`
      ctx.lineWidth = inGroove ? 2 : 1.5
      ctx.beginPath()
      ctx.moveTo(cx + sx * inner, cy + sy * inner)
      ctx.lineTo(cx + sx * (radius - 0.5), cy + sy * (radius - 0.5))
      ctx.stroke()
    }

    // Yard bar, rotated 90 deg + yard angle and tinted by efficiency.
    let yardColor = 'rgba(199, 230, 255, 0.55)'
    if (roseHoist > 0.05) {
      if (roseEfficiency >= 0.55) yardColor = 'rgba(245, 196, 84, 0.92)'
      else if (roseEfficiency < 0.28) yardColor = 'rgba(240, 82, 82, 0.92)'
    }
    const yardRadians = degToRad(90 + roseYardDeg)
    const yardX = Math.sin(yardRadians)
    const yardY = -Math.cos(yardRadians)
    const yardHalf = radius * 0.62
    ctx.strokeStyle = yardColor
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx - yardX * yardHalf, cy - yardY * yardHalf)
    ctx.lineTo(cx + yardX * yardHalf, cy + yardY * yardHalf)
    ctx.stroke()

    // Hull silhouette, bow up.
    const hullScale = radius * 0.3
    ctx.beginPath()
    ctx.moveTo(cx, cy - hullScale * 1.55)
    ctx.lineTo(cx + hullScale * 0.62, cy - hullScale * 0.15)
    ctx.lineTo(cx + hullScale * 0.5, cy + hullScale)
    ctx.lineTo(cx - hullScale * 0.5, cy + hullScale)
    ctx.lineTo(cx - hullScale * 0.62, cy - hullScale * 0.15)
    ctx.closePath()
    ctx.fillStyle = HULL_FILL
    ctx.fill()
    ctx.strokeStyle = HULL_EDGE
    ctx.lineWidth = 1.2
    ctx.stroke()

    // True wind: cyan arrow from the outer ring toward the bow.
    const windRadians = degToRad(roseWindRel)
    const windX = Math.sin(windRadians)
    const windY = -Math.cos(windRadians)
    const tailX = cx + windX * (radius * 0.94)
    const tailY = cy + windY * (radius * 0.94)
    const tipX = cx + windX * (radius * 0.36)
    const tipY = cy + windY * (radius * 0.36)
    ctx.strokeStyle = TRUE_WIND
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(tailX, tailY)
    ctx.lineTo(tipX, tipY)
    ctx.stroke()

    const forwardX = tipX - tailX
    const forwardY = tipY - tailY
    const forwardLength = Math.hypot(forwardX, forwardY)
    if (forwardLength > 0.001) {
      const fx = forwardX / forwardLength
      const fy = forwardY / forwardLength
      ctx.beginPath()
      ctx.moveTo(tipX, tipY)
      ctx.lineTo(tipX - fx * 4.5 + -fy * 2.6, tipY - fy * 4.5 + fx * 2.6)
      ctx.lineTo(tipX - fx * 4.5 - -fy * 2.6, tipY - fy * 4.5 - fx * 2.6)
      ctx.closePath()
      ctx.fillStyle = TRUE_WIND
      ctx.fill()
    }

    // Apparent wind: white dot with a faint ring.
    const apparentRadians = degToRad(roseApparentRel)
    const appX = cx + Math.sin(apparentRadians) * (radius * 0.68)
    const appY = cy - Math.cos(apparentRadians) * (radius * 0.68)
    ctx.beginPath()
    ctx.arc(appX, appY, 2.2, 0, TAU)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(appX, appY, 3.6, 0, TAU)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.lineWidth = 1
    ctx.stroke()
  }

  let hoistTenths = -1
  let hoistMode = -1
  const updateHoistBar = (ratio: number): void => {
    const clamped = clamp(ratio, 0, 1)
    const tenths = Math.round(clamped * 1000) / 10
    if (tenths !== hoistTenths) {
      hoistTenths = tenths
      hoistFill.style.width = `${tenths}%`
    }
    const mode = clamped > 0.88 ? 2 : clamped < 0.15 ? 1 : 0
    if (mode !== hoistMode) {
      hoistMode = mode
      hoistFill.style.background = mode === 2 ? HOIST_FULL : mode === 1 ? HOIST_LOW : HOIST_NORMAL
    }
  }

  let staminaVisible = false
  let staminaTenths = -1
  let staminaMode = -1
  const updateStaminaBar = (telemetry: Telemetry): void => {
    const ratio = clamp(telemetry.rowStamina, 0, 1)
    const wantVisible = telemetry.rowEffort > 0 || ratio < 0.995 || telemetry.rowWinded
    if (wantVisible !== staminaVisible) {
      staminaVisible = wantVisible
      staminaBar.hidden = !wantVisible
    }
    if (!wantVisible) return

    const tenths = Math.round(ratio * 1000) / 10
    if (tenths !== staminaTenths) {
      staminaTenths = tenths
      staminaFill.style.width = `${tenths}%`
    }
    const mode = telemetry.rowWinded ? 2 : telemetry.rowEffort >= 2 ? 1 : 0
    if (mode !== staminaMode) {
      staminaMode = mode
      staminaFill.style.background = STAMINA_COLORS[mode] ?? STAMINA_COLORS[0]
      staminaBar.classList.toggle('winded', telemetry.rowWinded)
    }
  }

  let lastSpeed = -999
  let lastPointCode = -999
  let lastPointRaw = ''
  let lastHoistPct = -1
  let lastHeel = -999
  let lastRoll = -999
  let lastWind = -999
  let lastSailCode = -999
  let lastStwVisible = false
  let lastStw = -999
  let lastShallow = false
  let lastUkcTenths = -999
  let lastDrift = -999
  let lastPreset = ''
  let lastChipStyle = ''
  let lastChipText = ''

  // Gunnery row: one composed key guards both pills, so a steady frame writes nothing.
  let lastGunKey = ''
  let lastTargetsKey = ''
  const paintGunneryHud = (state: HudGunneryState): void => {
    const side: -1 | 1 = state.side < 0 ? -1 : 1
    const pct = Math.round(clamp(state.reloadProgress, 0, 1) * 100)
    const ready = !state.awash && pct >= 100
    const rangeRounded = state.aiming ? Math.max(0, Math.round(state.rangeM)) : -1
    const key = `${side}|${pct}|${state.awash ? 1 : 0}|${state.targetLocked ? 1 : 0}|${rangeRounded}`
    if (key !== lastGunKey) {
      lastGunKey = key
      const sideLabel = side < 0 ? 'PORT' : 'STBD'
      const arrow = side < 0 ? '◀ ' : ''
      const tail = side > 0 ? ' ▶' : ''
      gunPill.textContent = state.awash
        ? `${sideLabel} AWASH`
        : rangeRounded >= 0
          ? `${arrow}${sideLabel}${tail} · ${rangeRounded}m`
          : ready
            ? `${arrow}${sideLabel}${tail} · READY`
            : `${arrow}${sideLabel}${tail} · ${pct}%`
      const mode = state.awash ? 'awash' : ready ? 'ready' : 'reloading'
      gunPill.className = `hud-pill ${mode}${state.targetLocked ? ' locked' : ''}`
    }

    const destroyed = Math.max(0, Math.round(state.targetsDestroyed))
    const total = Math.max(0, Math.round(state.targetsTotal))
    const targetsKey = `${destroyed}/${total}`
    if (targetsKey !== lastTargetsKey) {
      lastTargetsKey = targetsKey
      targetsPill.textContent = `TARGETS ${destroyed}/${total}`
    }
  }

  let debugFrame = 0
  let lastDebugTick = Number.NEGATIVE_INFINITY
  let lastDebugScenario = ''
  let lastDebugCamera = ''
  let lastDebugPaused: boolean | null = null
  let lastDebugText = ''

  const updateDebugLine = (
    scenarioId: ScenarioId,
    cameraPreset: string,
    paused: boolean,
    tick: number,
    dt: number,
    force: boolean,
  ): void => {
    if (!isDev) return
    debugFrame += 1
    // A forced repaint (screenshot after `step()` / camera / reset) and a tick that jumped by
    // more than the rate limit both make the 15-frame throttle unsafe: show the exact tick.
    const tickJumped = Math.abs(tick - lastDebugTick) >= 15
    const stateChanged =
      scenarioId !== lastDebugScenario ||
      cameraPreset !== lastDebugCamera ||
      paused !== lastDebugPaused
    if (!force && !tickJumped && debugFrame < 15 && !stateChanged) return
    debugFrame = 0
    lastDebugTick = tick
    lastDebugScenario = scenarioId
    lastDebugCamera = cameraPreset
    lastDebugPaused = paused
    const millis = (Math.max(dt, 0) * 1000).toFixed(1)
    const next = `${scenarioId} · ${cameraPreset} · tick ${Math.round(tick)} · ${millis}ms · ${paused ? 'PAUSED' : 'LIVE'}`
    if (next !== lastDebugText) {
      lastDebugText = next
      debugLine.textContent = next
    }
  }

  let telemetryClock = TELEMETRY_PUBLISH_SECONDS
  const publishTelemetry = (
    telemetry: Telemetry,
    config: ShipConfig,
    cameraPreset: string,
    paused: boolean,
    dt: number,
  ): void => {
    telemetryClock += Math.max(dt, 0)
    if (telemetryClock < TELEMETRY_PUBLISH_SECONDS) return
    telemetryClock = 0
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
    const frame: HelmTelemetryFrame = {
      speedKnots: telemetry.speedKnots,
      windRelDeg: telemetry.apparentWindRelDeg,
      windSpeedKnots: telemetry.trueWindSpeedKnots,
      heelDeg: telemetry.heelDeg,
      driftDeg: Math.abs(telemetry.leewayDeg),
      sailHoist: telemetry.sailHoist,
      sailStage: telemetry.reefStage,
      pointOfSail: telemetry.pointOfSail,
      rudderAngleRad: telemetry.rudderAngleRad,
      ukc: telemetry.ukc,
      aground: telemetry.aground,
      anchored: telemetry.anchorDown,
      backed: telemetry.sailBacked,
      irons: telemetry.pointOfSail === 'IRONS',
      rowStamina: telemetry.rowStamina,
      autoTrim: telemetry.autoTrim,
      presetName: config.preset,
      cameraPreset,
      paused,
    }
    window.dispatchEvent(
      new CustomEvent<HelmTelemetryFrame>(HELM_TELEMETRY_EVENT, { detail: frame }),
    )
  }

  return {
    showBanner(text: string) {
      banner.textContent = text
      banner.classList.remove('visible')
      // Restart the fade-in when a second switch lands while the pill is still up.
      void banner.offsetWidth
      banner.classList.add('visible')
      window.clearTimeout(bannerTimer)
      bannerTimer = window.setTimeout(() => {
        banner.classList.remove('visible')
      }, BANNER_SECONDS * 1000)
    },

    setBackend(backend: string) {
      const label = backend.toLowerCase().includes('webgpu') ? 'WEBGPU' : 'WEBGL2'
      if (label === lastBackend) return
      lastBackend = label
      backendPill.textContent = label
      backendPill.style.color = COLOR_BACKEND
    },

    setGunnery(state: HudGunneryState) {
      paintGunneryHud(state)
    },

    hideSplash() {
      if (splashHidden) return
      splashHidden = true
      splash.classList.add('hidden')
      window.setTimeout(() => {
        splash.hidden = true
      }, SPLASH_FADE_MS)
    },

    update(telemetry, config, scenarioId, cameraPreset, paused, tick, dt, forceDebug = false) {
      setRoseState(telemetry, config)
      const resized = syncRoseCanvas()
      if (resized || roseDirty) {
        roseDirty = false
        drawRose()
      }

      // Bars self-throttle on their own rounded values; they stay live every frame.
      updateHoistBar(telemetry.sailHoist)
      updateStaminaBar(telemetry)

      const speedInt = Math.round(telemetry.speedKnots)
      const hoistPct = Math.round(clamp(telemetry.sailHoist, 0, 1) * 100)
      const code = pointCode(telemetry)
      const heelInt = Math.round(telemetry.heelDeg)
      const rollInt = Math.round(telemetry.rollRateDegS)
      const windInt = Math.round(telemetry.trueWindSpeedKnots)
      const sail = sailCode(telemetry)
      const stwVisible = Math.abs(telemetry.speedKnots - telemetry.stwKnots) >= 0.25
      const stwInt = Math.round(telemetry.stwKnots)
      const shallow = telemetry.aground || telemetry.ukc < config.hull_draft * 2
      const ukcTenths = Math.round(Math.max(telemetry.ukc, 0) * 10)
      const driftInt = Math.round(Math.abs(telemetry.leewayDeg))
      const unknownPoint = code === HUD_POINT_UNKNOWN
      const pointRawChanged = unknownPoint && telemetry.pointOfSail !== lastPointRaw

      const signalled =
        speedInt !== lastSpeed ||
        code !== lastPointCode ||
        pointRawChanged ||
        hoistPct !== lastHoistPct ||
        heelInt !== lastHeel ||
        rollInt !== lastRoll ||
        windInt !== lastWind ||
        sail !== lastSailCode ||
        stwVisible !== lastStwVisible ||
        (stwVisible && stwInt !== lastStw) ||
        shallow !== lastShallow ||
        (shallow && ukcTenths !== lastUkcTenths) ||
        (!shallow && driftInt !== lastDrift) ||
        config.preset !== lastPreset

      if (signalled) {
        lastSpeed = speedInt
        lastPointCode = code
        lastPointRaw = unknownPoint ? telemetry.pointOfSail : ''
        lastHoistPct = hoistPct
        lastHeel = heelInt
        lastRoll = rollInt
        lastWind = windInt
        lastSailCode = sail
        lastStwVisible = stwVisible
        lastStw = stwInt
        lastShallow = shallow
        lastUkcTenths = ukcTenths
        lastDrift = driftInt
        lastPreset = config.preset

        if (speedEl.textContent !== `${speedInt}`) speedEl.textContent = `${speedInt}`
        speedEl.style.color = COLOR_TEXT

        const chipText = pointLabel(telemetry, code)
        if (chipText !== lastChipText) {
          lastChipText = chipText
          posChip.textContent = chipText
        }
        const style = POINT_STYLES[code] ?? POINT_DEFAULT
        const styleKey = `${style.color}|${style.background}|${style.border}`
        if (styleKey !== lastChipStyle) {
          lastChipStyle = styleKey
          posChip.style.color = style.color
          posChip.style.background = style.background
          posChip.style.borderColor = style.border
        }

        sailText.textContent = sailLabel(hoistPct, sail)
        sailText.style.color = COLOR_SAIL
        windText.textContent = `Wind ${windInt}kt`
        windText.style.color = COLOR_WIND
        presetName.textContent = config.preset
        presetName.style.color = COLOR_PRESET

        const rollText = rollInt > 0 ? `+${rollInt}` : `${rollInt}`
        const stwText = stwVisible ? `STW ${stwInt}` : ''
        let tailText: string
        if (shallow) {
          const ukcText = `UKC ${Math.max(telemetry.ukc, 0).toFixed(1)}m`
          tailText = stwText.length === 0 ? ukcText : `${ukcText} | ${stwText}`
        } else {
          const driftText = `Drift ${driftInt}°`
          tailText = stwText.length === 0 ? driftText : `${driftText} | ${stwText}`
        }
        metaRow.textContent = `Heel ${heelInt}°  ·  Roll ${rollText}°/s  ·  ${tailText}`
        metaRow.style.color = COLOR_META
      }

      updateDebugLine(scenarioId, cameraPreset, paused, tick, dt, forceDebug)
      publishTelemetry(telemetry, config, cameraPreset, paused, dt)
    },
  }
}
