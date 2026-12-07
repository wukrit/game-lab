// Port of games/helm-lab/helm_track.gd, sail_cluster.gd and main.gd's touch handling.
//
// Layout mirrors the Godot widgets: a bottom-left proportional helm track (PORT / STBD labels,
// centre notch, cyan puck, 0.06 deadzone, pointer-indexed drag, release centres) and a
// bottom-right five-button sail cluster with the exact 12 px gaps. The top-right chips are the
// shared LabTouchControls actions. Every control carries `data-hh-ui`, so the empty-area look
// drag can be GUI-first: a pointer that lands on the HUD, track or a button never orbits the
// camera, while every other pointer does.

import { isTouchEnvironment } from '@lab/core'

export interface MobileHelmSnapshot {
  /** Crew stamina 0..1; drives the thin bar inside ROW. */
  stamina: number
  /** Auto-trim state for the TRIM chip. */
  autoTrim: boolean
  /** Authoritative anchor latch from the sim (reconciled after a local tap settles). */
  anchor: boolean
  /** Backed canvas (B / BACK held or braced) for feedback. */
  backed: boolean
  /** In irons: paints ROW's amber border hint while idle. */
  irons: boolean
  /** 0 idle, 1 STEADY, 2 HARD, as echoed by the sim. */
  rowEffort: number
  /** Crew is winded: red ROW tint and WINDED label. */
  rowWinded: boolean
}

export interface MobileHelmInput {
  /** -1 port .. +1 starboard; 0 when the track is released. */
  helm: number
  /** +1 hoist, -1 reef, 0 neither. */
  hoistAxis: number
  /** The latched bow anchor. */
  anchor: boolean
  /** Backed canvas held. */
  back: boolean
  /** 0 idle, 1 STEADY, 2 HARD pull. */
  rowEffort: number
  /** A finger is steering the helm track. */
  activeHelm: boolean
  /** Any helm, sail or look pointer is down. */
  anyActive: boolean
}

export interface MobileHelmActions {
  onLook(dx: number, dy: number): void
  onToggleTrim(): void
  onCycleCamera(): void
  onCycleShip(): void
  onReset(): void
}

export interface MobileHelmControls {
  readonly active: boolean
  read(dt: number): MobileHelmInput
  snapshot(state: MobileHelmSnapshot): void
  resetState(): void
  dispose(): void
}

const STYLE_ID = 'helm-mobile-controls-style'
const ROW_HOLD_THRESHOLD_SEC = 0.25
const GAP = 12

const IDLE_INPUT: MobileHelmInput = {
  helm: 0,
  hoistAxis: 0,
  anchor: false,
  back: false,
  rowEffort: 0,
  activeHelm: false,
  anyActive: false,
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function ensureStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
.hh-root {
  position: fixed;
  inset: 0;
  z-index: 25;
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: none;
}
.hh-chips {
  position: fixed;
  top: calc(10px + env(safe-area-inset-top, 0px));
  right: calc(10px + env(safe-area-inset-right, 0px));
  left: calc(10px + env(safe-area-inset-left, 0px));
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  pointer-events: none;
}
.hh-chip {
  box-sizing: border-box;
  pointer-events: auto;
  touch-action: none;
  min-width: 44px;
  min-height: 44px;
  height: 44px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(10, 24, 38, 0.72);
  color: #eef3fc;
  font: 600 11px/1 ui-sans-serif, system-ui, sans-serif;
  letter-spacing: 0.06em;
  white-space: nowrap;
  backdrop-filter: blur(6px);
}
.hh-chip.hh-active {
  border-color: rgba(97, 208, 255, 0.85);
  background: rgba(34, 96, 140, 0.78);
  color: #e9fbff;
}
.hh-helm {
  box-sizing: border-box;
  position: fixed;
  left: max(14px, calc(env(safe-area-inset-left, 0px) + 8px));
  bottom: max(14px, calc(env(safe-area-inset-bottom, 0px) + 10px));
  width: clamp(132px, 42vw, 240px);
  height: 84px;
  border-radius: 42px;
  border: 2px solid rgba(115, 217, 255, 0.34);
  background: rgba(8, 18, 28, 0.55);
  backdrop-filter: blur(6px);
  pointer-events: auto;
  touch-action: none;
}
@media (max-width: 520px), (max-height: 500px) {
  .hh-helm {
    height: 78px;
    border-radius: 39px;
  }
}
.hh-helm-label {
  position: absolute;
  top: 7px;
  color: rgba(184, 222, 255, 0.5);
  font: 600 9px/1 ui-sans-serif, system-ui, sans-serif;
  letter-spacing: 0.08em;
  pointer-events: none;
}
.hh-helm-label-port {
  left: 13px;
}
.hh-helm-label-stbd {
  right: 13px;
}
.hh-helm-center {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 2px;
  height: 30px;
  margin-left: -1px;
  margin-top: -15px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.28);
  pointer-events: none;
}
.hh-helm-tick {
  position: absolute;
  top: 50%;
  width: 2px;
  height: 12px;
  margin-top: -6px;
  margin-left: -1px;
  border-radius: 2px;
  background: rgba(115, 217, 255, 0.45);
  pointer-events: none;
}
.hh-helm-tick-port {
  left: calc(50% - var(--hh-half, 40px));
}
.hh-helm-tick-stbd {
  left: calc(50% + var(--hh-half, 40px));
}
.hh-helm-puck {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 48px;
  height: 48px;
  margin-left: -24px;
  margin-top: -24px;
  border-radius: 999px;
  border: 2px solid rgba(255, 255, 255, 0.72);
  background: rgba(79, 216, 255, 0.6);
  box-shadow: 0 0 0 5px rgba(79, 216, 255, 0.16), 0 4px 16px rgba(0, 0, 0, 0.4);
  pointer-events: none;
}
.hh-helm-active .hh-helm-puck {
  background: rgba(79, 216, 255, 0.9);
}
.hh-cluster {
  position: fixed;
  right: max(16px, calc(env(safe-area-inset-right, 0px) + 8px));
  bottom: max(20px, calc(env(safe-area-inset-bottom, 0px) + 10px));
  width: 0;
  height: 0;
  pointer-events: none;
}
.hh-sail {
  box-sizing: border-box;
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border-radius: 16px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  color: #f3f7ff;
  font: 700 13px/1 ui-sans-serif, system-ui, sans-serif;
  letter-spacing: 0.04em;
  backdrop-filter: blur(6px);
  pointer-events: auto;
  touch-action: none;
  transition: transform 0.07s ease, background 0.07s ease, border-color 0.07s ease;
}
.hh-sail.hh-pressed {
  transform: scale(0.94);
}
.hh-anchor {
  border-radius: 18px;
}
.hh-hoist {
  border-color: rgba(74, 222, 128, 0.65);
  background: rgba(20, 83, 45, 0.56);
}
.hh-hoist.hh-pressed {
  background: rgba(34, 197, 94, 0.72);
}
.hh-reef {
  border-color: rgba(248, 150, 113, 0.65);
  background: rgba(127, 46, 29, 0.56);
}
.hh-reef.hh-pressed {
  background: rgba(239, 90, 68, 0.72);
}
.hh-anchor {
  border-color: rgba(246, 196, 83, 0.75);
  background: rgba(96, 80, 28, 0.58);
}
.hh-anchor.hh-active {
  background: rgba(245, 181, 11, 0.8);
}
.hh-back {
  border-color: rgba(251, 164, 66, 0.78);
  background: rgba(138, 78, 18, 0.58);
}
.hh-back.hh-pressed {
  background: rgba(244, 128, 18, 0.82);
}
.hh-row {
  border-color: rgba(125, 211, 252, 0.7);
  background: rgba(24, 58, 74, 0.58);
}
.hh-row.hh-pressed {
  background: rgba(34, 80, 102, 0.74);
}
.hh-row.hh-row-irons {
  border-color: rgba(251, 191, 36, 0.92);
}
.hh-row.hh-row-steady {
  border-color: rgba(74, 222, 128, 0.9);
  background: rgba(20, 110, 68, 0.76);
}
.hh-row.hh-row-hard {
  border-color: rgba(255, 138, 77, 0.95);
  background: rgba(186, 74, 24, 0.84);
}
.hh-row.hh-row-winded {
  border-color: rgba(248, 113, 113, 0.92);
  background: rgba(145, 34, 34, 0.78);
}
.hh-row.hh-row-winded.hh-pressed {
  background: rgba(175, 44, 44, 0.88);
}
.hh-row.hh-row-standby {
  border-color: rgba(74, 222, 128, 0.58);
  background: rgba(22, 82, 62, 0.54);
}
.hh-row-text {
  position: relative;
  z-index: 1;
  pointer-events: none;
}
.hh-row-bar {
  position: absolute;
  left: 9px;
  right: 9px;
  top: 5px;
  height: 3px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.16);
  overflow: hidden;
  pointer-events: none;
}
.hh-row-fill {
  display: block;
  height: 100%;
  width: 100%;
  border-radius: 2px;
  background: rgba(79, 229, 143, 0.95);
}
.hh-row-mark {
  position: absolute;
  left: 25%;
  top: 0;
  width: 1px;
  height: 100%;
  background: rgba(255, 242, 209, 0.85);
  display: none;
}
`
  document.head.appendChild(style)
}

interface HeldButton {
  el: HTMLButtonElement
  cancel(): void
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
      resetState() {},
      dispose() {},
    }
  }

  ensureStyles()

  const cleanups: Array<() => void> = []
  const root = document.createElement('div')
  root.className = 'hh-root'

  let helmValue = 0
  let helmHalf = 40
  let helmPointer: number | null = null
  let hoistHeld = false
  let reefHeld = false
  let backHeld = false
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

  const feedback: MobileHelmSnapshot = {
    stamina: 1,
    autoTrim: true,
    anchor: false,
    backed: false,
    irons: false,
    rowEffort: 0,
    rowWinded: false,
  }

  // --- Top-right chips ---------------------------------------------------------------------

  const chips = document.createElement('div')
  chips.className = 'hh-chips'
  chips.setAttribute('data-hh-ui', '')

  function makeChip(label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'hh-chip'
    button.textContent = label
    button.setAttribute('data-hh-ui', '')
    const handler = (event: PointerEvent) => {
      event.preventDefault()
      onClick()
      navigator.vibrate?.(6)
    }
    button.addEventListener('pointerdown', handler)
    cleanups.push(() => button.removeEventListener('pointerdown', handler))
    chips.appendChild(button)
    return button
  }

  const trimChip = makeChip('TRIM', () => {
    feedback.autoTrim = !feedback.autoTrim
    paintChips()
    actions.onToggleTrim()
  })
  makeChip('CAM', () => actions.onCycleCamera())
  makeChip('SHIP', () => actions.onCycleShip())
  makeChip('RESET', () => actions.onReset())
  root.appendChild(chips)

  // --- Bottom-left helm track --------------------------------------------------------------

  const helmTrack = document.createElement('div')
  helmTrack.className = 'hh-helm'
  helmTrack.setAttribute('data-hh-ui', '')
  helmTrack.setAttribute('role', 'slider')
  helmTrack.setAttribute('aria-label', 'Helm port to starboard')
  helmTrack.setAttribute('aria-valuemin', '-1')
  helmTrack.setAttribute('aria-valuemax', '1')
  helmTrack.setAttribute('aria-valuenow', '0')

  const portLabel = document.createElement('span')
  portLabel.className = 'hh-helm-label hh-helm-label-port'
  portLabel.textContent = 'PORT'
  const stbdLabel = document.createElement('span')
  stbdLabel.className = 'hh-helm-label hh-helm-label-stbd'
  stbdLabel.textContent = 'STBD'
  const centreNotch = document.createElement('span')
  centreNotch.className = 'hh-helm-center'
  const portTick = document.createElement('span')
  portTick.className = 'hh-helm-tick hh-helm-tick-port'
  const stbdTick = document.createElement('span')
  stbdTick.className = 'hh-helm-tick hh-helm-tick-stbd'
  const puck = document.createElement('span')
  puck.className = 'hh-helm-puck'
  helmTrack.append(portLabel, stbdLabel, centreNotch, portTick, stbdTick, puck)
  root.appendChild(helmTrack)

  function positionPuck(): void {
    puck.style.transform = `translate3d(${helmValue * helmHalf}px, 0, 0)`
    helmTrack.setAttribute('aria-valuenow', helmValue.toFixed(2))
  }

  function refreshHelm(): void {
    const width = helmTrack.getBoundingClientRect().width
    helmHalf = Math.max(24, (width > 0 ? width : 132) * 0.5 - 28)
    helmTrack.style.setProperty('--hh-half', `${helmHalf}px`)
    positionPuck()
  }

  function updateHelmFromX(clientX: number): void {
    const rect = helmTrack.getBoundingClientRect()
    const half = Math.max(24, rect.width * 0.5 - 28)
    helmHalf = half
    const centre = rect.left + rect.width * 0.5
    const norm = clamp((clientX - centre) / half, -1, 1)
    helmValue = Math.abs(norm) < 0.06 ? 0 : norm
    positionPuck()
  }

  function releaseHelm(): void {
    if (helmPointer !== null) {
      const pointerId = helmPointer
      helmPointer = null
      try {
        helmTrack.releasePointerCapture(pointerId)
      } catch {
        // Capture may already be gone after a cancel or a tab switch.
      }
    }
    helmValue = 0
    helmTrack.classList.remove('hh-helm-active')
    positionPuck()
  }

  const onHelmDown = (event: PointerEvent) => {
    if (helmPointer !== null) return
    event.preventDefault()
    helmPointer = event.pointerId
    try {
      helmTrack.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic events and a cancelled touch may not own a capturable pointer.
    }
    helmTrack.classList.add('hh-helm-active')
    updateHelmFromX(event.clientX)
  }
  const onHelmMove = (event: PointerEvent) => {
    if (event.pointerId !== helmPointer) return
    event.preventDefault()
    updateHelmFromX(event.clientX)
  }
  const onHelmUp = (event: PointerEvent) => {
    if (event.pointerId !== helmPointer) return
    releaseHelm()
  }
  helmTrack.addEventListener('pointerdown', onHelmDown)
  helmTrack.addEventListener('pointermove', onHelmMove)
  helmTrack.addEventListener('pointerup', onHelmUp)
  helmTrack.addEventListener('pointercancel', onHelmUp)
  cleanups.push(() => {
    helmTrack.removeEventListener('pointerdown', onHelmDown)
    helmTrack.removeEventListener('pointermove', onHelmMove)
    helmTrack.removeEventListener('pointerup', onHelmUp)
    helmTrack.removeEventListener('pointercancel', onHelmUp)
  })

  // --- Bottom-right sail cluster -----------------------------------------------------------

  const cluster = document.createElement('div')
  cluster.className = 'hh-cluster'
  cluster.setAttribute('data-hh-ui', '')

  const hoistButton = makeSailButton('hoist', 'HOIST')
  const reefButton = makeSailButton('reef', 'REEF')
  const anchorButton = makeSailButton('anchor', 'ANCHOR')
  const backButton = makeSailButton('back', 'BACK')
  const rowButton = makeSailButton('row', '')

  const rowBar = document.createElement('span')
  rowBar.className = 'hh-row-bar'
  const rowFill = document.createElement('span')
  rowFill.className = 'hh-row-fill'
  const rowMark = document.createElement('span')
  rowMark.className = 'hh-row-mark'
  rowBar.append(rowFill, rowMark)
  const rowText = document.createElement('span')
  rowText.className = 'hh-row-text'
  rowText.textContent = 'ROW'
  rowButton.append(rowBar, rowText)

  root.appendChild(cluster)

  function makeSailButton(id: string, label: string): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `hh-sail hh-${id}`
    button.textContent = label
    button.setAttribute('data-hh-ui', '')
    cluster.appendChild(button)
    return button
  }

  function bindHeld(
    button: HTMLButtonElement,
    onDown: () => void,
    onRelease: (cancelled: boolean) => void,
  ): HeldButton {
    let pointerId: number | null = null
    const release = (event: PointerEvent, cancelled: boolean) => {
      if (event.pointerId !== pointerId) return
      pointerId = null
      button.classList.remove('hh-pressed')
      onRelease(cancelled)
    }
    const down = (event: PointerEvent) => {
      if (pointerId !== null) return
      event.preventDefault()
      pointerId = event.pointerId
      try {
        button.setPointerCapture(event.pointerId)
      } catch {
        // Synthetic events and a cancelled touch may not own a capturable pointer.
      }
      button.classList.add('hh-pressed')
      onDown()
      navigator.vibrate?.(8)
    }
    const up = (event: PointerEvent) => release(event, false)
    const cancel = (event: PointerEvent) => release(event, true)
    button.addEventListener('pointerdown', down)
    button.addEventListener('pointerup', up)
    button.addEventListener('pointercancel', cancel)
    button.addEventListener('lostpointercapture', cancel)
    cleanups.push(() => {
      button.removeEventListener('pointerdown', down)
      button.removeEventListener('pointerup', up)
      button.removeEventListener('pointercancel', cancel)
      button.removeEventListener('lostpointercapture', cancel)
    })
    return {
      el: button,
      cancel() {
        const id = pointerId
        pointerId = null
        if (id !== null) {
          try {
            button.releasePointerCapture(id)
          } catch {
            // Already released.
          }
        }
        button.classList.remove('hh-pressed')
        onRelease(true)
      },
    }
  }

  const hoistHeldButton = bindHeld(
    hoistButton,
    () => {
      hoistHeld = true
    },
    () => {
      hoistHeld = false
    },
  )
  const reefHeldButton = bindHeld(
    reefButton,
    () => {
      reefHeld = true
    },
    () => {
      reefHeld = false
    },
  )
  const backHeldButton = bindHeld(
    backButton,
    () => {
      backHeld = true
    },
    () => {
      backHeld = false
    },
  )
  bindHeld(
    anchorButton,
    () => {
      anchorDown = !anchorDown
      anchorTapAge = 0
      // Anchored sweeps are pointless: drop the STEADY latch so it cannot resume silently
      // when the anchor is weighed.
      if (anchorDown) rowSteady = false
      paintAnchor()
      paintRow()
    },
    () => {},
  )
  bindHeld(
    rowButton,
    () => {
      rowHeld = true
      rowHoldSec = 0
      rowPromoted = false
      paintRow()
    },
    (cancelled) => {
      if (!rowHeld) return
      rowHeld = false
      // A promoted hold was a HARD pull, never a tap, so its release must not toggle STEADY;
      // a cancelled touch belongs to a system gesture and is dropped the same way.
      if (!cancelled && !rowPromoted) rowSteady = !rowSteady
      rowHoldSec = 0
      rowPromoted = false
      paintRow()
    },
  )

  // --- Painting ---------------------------------------------------------------------------

  function paintChips(): void {
    trimChip.classList.toggle('hh-active', feedback.autoTrim)
    trimChip.setAttribute('aria-pressed', String(feedback.autoTrim))
  }

  function paintAnchor(): void {
    anchorButton.classList.toggle('hh-active', anchorDown)
    anchorButton.setAttribute('aria-pressed', String(anchorDown))
  }

  function currentEffort(): number {
    let effort = rowSteady ? 1 : 0
    if (rowHeld && rowPromoted) effort = 2
    if (feedback.rowEffort > effort) effort = feedback.rowEffort
    return effort
  }

  function paintRow(): void {
    const effort = currentEffort()
    const winded = feedback.rowWinded
    const standby = rowSteady && effort === 0 && !winded
    const pressed = rowButton.classList.contains('hh-pressed')
    let className = 'hh-sail hh-row'
    if (winded) className += ' hh-row-winded'
    else if (effort >= 2) className += ' hh-row-hard'
    else if (effort === 1) className += ' hh-row-steady'
    else if (standby) className += ' hh-row-standby'
    else if (feedback.irons) className += ' hh-row-irons'
    if (pressed) className += ' hh-pressed'
    rowButton.className = className

    const narrow = window.innerWidth <= 520
    if (winded) {
      rowText.textContent = 'WINDED'
      rowText.style.fontSize = narrow ? '9px' : '10px'
    } else if (effort >= 2) {
      rowText.textContent = 'PULL'
      rowText.style.fontSize = '13px'
    } else {
      rowText.textContent = 'ROW'
      rowText.style.fontSize = '13px'
    }

    const showBar = effort > 0 || feedback.stamina < 0.995 || winded
    rowBar.style.display = showBar ? 'block' : 'none'
    rowFill.style.width = `${clamp(feedback.stamina, 0, 1) * 100}%`
    rowFill.style.background = winded
      ? 'rgba(242, 82, 82, 0.95)'
      : effort >= 2
        ? 'rgba(255, 158, 71, 0.95)'
        : 'rgba(79, 229, 143, 0.95)'
    rowMark.style.display = winded ? 'block' : 'none'
  }

  // --- Responsive layout ------------------------------------------------------------------

  function setRect(
    el: HTMLElement,
    left: number,
    top: number,
    width: number,
    height: number,
  ): void {
    el.style.left = `${left}px`
    el.style.top = `${top}px`
    el.style.width = `${width}px`
    el.style.height = `${height}px`
  }

  function layoutCluster(): void {
    const narrow = window.innerWidth <= 520
    const hoistW = narrow ? 66 : 78
    const hoistH = narrow ? 82 : 92
    const reefW = narrow ? 62 : 72
    const reefH = narrow ? 70 : 78
    const anchorW = narrow ? 64 : 78
    const anchorH = narrow ? 46 : 54
    const backW = narrow ? 56 : 72
    const backH = narrow ? 46 : 54

    setRect(hoistButton, -hoistW, -hoistH, hoistW, hoistH)
    setRect(anchorButton, -anchorW, -(hoistH + GAP + anchorH), anchorW, anchorH)
    setRect(rowButton, -anchorW, -(hoistH + GAP + anchorH + GAP + anchorH), anchorW, anchorH)
    setRect(reefButton, -(hoistW + GAP + reefW), -reefH, reefW, reefH)
    setRect(
      backButton,
      -(hoistW + GAP + reefW) + (reefW - backW),
      -(reefH + GAP + backH),
      backW,
      backH,
    )
    // ANCHOR is the longest sail-cluster label; a 64 px wide, 10 px chip keeps it clear of the
    // border on 320 px phones instead of pressing against it.
    anchorButton.style.fontSize = narrow ? '10px' : '13px'
    anchorButton.style.letterSpacing = narrow ? '0.02em' : '0.04em'
    anchorButton.style.minWidth = narrow ? '64px' : '78px'
    paintRow()
  }

  function onResize(): void {
    layoutCluster()
    refreshHelm()
  }

  // --- Empty-area look drag (GUI-first) ----------------------------------------------------

  function isUiTarget(target: EventTarget | null): boolean {
    if (typeof Element === 'undefined') return false
    return target instanceof Element && target.closest('[data-hh-ui]') !== null
  }

  const onLookDown = (event: PointerEvent) => {
    if (lookPointer !== null) return
    if (isUiTarget(event.target)) return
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
  const onLookUp = (event: PointerEvent) => {
    if (event.pointerId === lookPointer) lookPointer = null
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

  // --- Held-state cancellation -------------------------------------------------------------

  function clearHeld(): void {
    hoistHeldButton.cancel()
    reefHeldButton.cancel()
    backHeldButton.cancel()
    rowHeld = false
    rowHoldSec = 0
    rowPromoted = false
    releaseHelm()
    lookPointer = null
    paintRow()
  }

  const onVisibilityChange = () => {
    clearHeld()
  }
  const onWindowBlur = () => {
    clearHeld()
  }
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

  document.body.classList.add('helm-touch-active')
  cleanups.push(() => document.body.classList.remove('helm-touch-active'))
  document.body.appendChild(root)
  layoutCluster()
  refreshHelm()
  paintChips()
  paintAnchor()
  paintRow()

  return {
    active: true,
    read(dt = 1 / 60) {
      const step = Math.max(0, dt)
      anchorTapAge = Math.min(999, anchorTapAge + step)
      if (rowHeld) {
        rowHoldSec += step
        if (!rowPromoted && rowHoldSec >= ROW_HOLD_THRESHOLD_SEC) {
          rowPromoted = true
          paintRow()
        }
      }
      const baseEffort = rowSteady ? 1 : 0
      const rowEffort = rowHeld && rowPromoted ? 2 : baseEffort
      return {
        helm: helmPointer !== null ? helmValue : 0,
        hoistAxis: hoistHeld ? 1 : reefHeld ? -1 : 0,
        anchor: anchorDown,
        back: backHeld,
        rowEffort,
        activeHelm: helmPointer !== null,
        anyActive:
          helmPointer !== null ||
          hoistHeld ||
          reefHeld ||
          backHeld ||
          rowHeld ||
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
      if (!snapshotSeen) {
        snapshotSeen = true
        anchorDown = state.anchor
      } else if (anchorTapAge > 0.5 && state.anchor !== anchorDown) {
        // A stale frame must not undo a tap, but a change made elsewhere (keyboard anchor on
        // a ?touch=1 desktop) settles once the local tap has had time to reach the sim.
        anchorDown = state.anchor
      }
      paintChips()
      paintAnchor()
      paintRow()
    },
    resetState() {
      // Pause / benchmark entry: drop fingers and centre the helm, but keep the deliberate
      // latches (anchor, STEADY) because the same vessel resumes afterwards.
      clearHeld()
    },
    dispose() {
      clearHeld()
      for (const cleanup of cleanups) cleanup()
      root.remove()
    },
  }
}
