import { isTouchEnvironment } from '@lab/core'
import { clamp } from './sim/math.ts'
import type { DriveInput } from './sim/types.ts'

export interface MobileDrivingActions {
  onCycleCamera(): void
  onCyclePreset(): void
  onReset(): void
}

export interface MobileDrivingControls {
  readonly active: boolean
  read(dt: number): DriveInput
  dispose(): void
}

const STYLE_ID = 'apex-mobile-driving-style'

function ensureStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
.apex-touch-root {
  position: fixed;
  inset: 0;
  z-index: 25;
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: none;
}
.apex-top-actions {
  position: fixed;
  right: calc(12px + env(safe-area-inset-right, 0px));
  top: calc(12px + env(safe-area-inset-top, 0px));
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  max-width: 168px;
  gap: 6px;
  pointer-events: none;
}
.apex-chip-btn {
  pointer-events: auto;
  touch-action: none;
  height: 34px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(14, 20, 32, 0.72);
  color: #eef3fc;
  font: 600 11px/1 ui-sans-serif, system-ui, sans-serif;
  backdrop-filter: blur(6px);
}
.apex-chip-btn.active {
  border-color: rgba(97, 208, 255, 0.8);
  background: rgba(34, 96, 140, 0.75);
}
.apex-steer-track {
  position: fixed;
  left: calc(16px + env(safe-area-inset-left, 0px));
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  width: min(44vw, 240px);
  height: 84px;
  border-radius: 42px;
  border: 2px solid rgba(255, 255, 255, 0.28);
  background: rgba(12, 18, 28, 0.5);
  backdrop-filter: blur(6px);
  pointer-events: auto;
  touch-action: none;
  display: flex;
  align-items: center;
  justify-content: center;
}
.apex-steer-center {
  width: 2px;
  height: 26px;
  background: rgba(255, 255, 255, 0.24);
  border-radius: 2px;
}
.apex-steer-puck {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 58px;
  height: 58px;
  margin-left: -29px;
  margin-top: -29px;
  border-radius: 999px;
  border: 2px solid rgba(255, 255, 255, 0.75);
  background: rgba(97, 208, 255, 0.75);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  pointer-events: none;
}
.apex-pedals {
  position: fixed;
  right: calc(16px + env(safe-area-inset-right, 0px));
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  display: grid;
  grid-template-columns: auto auto;
  grid-template-rows: auto auto;
  gap: 12px;
  align-items: end;
  justify-items: end;
  pointer-events: none;
}
.apex-pedal {
  pointer-events: auto;
  touch-action: none;
  border-radius: 18px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  background: rgba(14, 20, 32, 0.62);
  color: #f3f7ff;
  font: 700 13px/1 ui-sans-serif, system-ui, sans-serif;
  letter-spacing: 0.04em;
  backdrop-filter: blur(6px);
  transition: transform 0.07s ease, background 0.07s ease;
}
.apex-pedal.pressed {
  transform: scale(0.94);
}
.apex-pedal-gas {
  grid-column: 2;
  grid-row: 2;
  width: 78px;
  height: 92px;
  border-color: rgba(74, 222, 128, 0.65);
  background: rgba(20, 83, 45, 0.56);
}
.apex-pedal-gas.pressed {
  background: rgba(34, 197, 94, 0.72);
}
.apex-pedal-brake {
  grid-column: 1;
  grid-row: 2;
  width: 72px;
  height: 78px;
  border-color: rgba(248, 113, 113, 0.65);
  background: rgba(127, 29, 29, 0.56);
}
.apex-pedal-brake.pressed {
  background: rgba(239, 68, 68, 0.72);
}
.apex-pedal-drift {
  grid-column: 2;
  grid-row: 1;
  width: 78px;
  height: 54px;
  border-radius: 14px;
  border-color: rgba(251, 191, 36, 0.75);
  background: rgba(146, 64, 14, 0.58);
}
.apex-pedal-drift.pressed {
  background: rgba(245, 158, 11, 0.8);
}
@media (max-width: 520px) {
  .apex-steer-track {
    width: 48vw;
    height: 78px;
  }
  .apex-pedal-gas {
    width: 66px;
    height: 82px;
  }
  .apex-pedal-brake {
    width: 62px;
    height: 70px;
  }
  .apex-pedal-drift {
    width: 66px;
    height: 48px;
  }
}
`
  document.head.appendChild(style)
}

/**
 * Mobile multi-touch driving overlay:
 * - Bottom-left proportional analog steering slider (smooth counter-steer)
 * - Bottom-right Gas / Brake pedals + tap-to-latch Drift (0.45s latch or hold)
 * - Optional Auto-Gas toggle chip for one-handed portrait driving + Cam/Car/Reset chips
 */
export function attachMobileDrivingControls(actions: MobileDrivingActions): MobileDrivingControls {
  const active = isTouchEnvironment()
  if (!active || typeof document === 'undefined') {
    return {
      active: false,
      read: () => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0 }),
      dispose() {},
    }
  }

  ensureStyles()

  const root = document.createElement('div')
  root.className = 'apex-touch-root'
  const cleanups: Array<() => void> = []

  let steerVal = 0
  let gasHeld = false
  let brakeHeld = false
  let driftHeld = false
  let driftLatchTimer = 0
  let autoGas = window.innerHeight > window.innerWidth // Default on in portrait, manual pedals in landscape

  // Top action chips
  const topBar = document.createElement('div')
  topBar.className = 'apex-top-actions'

  const makeChip = (label: string, onClick: () => void, initialActive = false) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `apex-chip-btn${initialActive ? ' active' : ''}`
    btn.textContent = label
    const onDown = (e: PointerEvent) => {
      e.preventDefault()
      onClick()
    }
    btn.addEventListener('pointerdown', onDown)
    cleanups.push(() => btn.removeEventListener('pointerdown', onDown))
    topBar.appendChild(btn)
    return btn
  }

  const autoBtn = makeChip(
    'AutoGas',
    () => {
      autoGas = !autoGas
      autoBtn.classList.toggle('active', autoGas)
    },
    autoGas,
  )
  makeChip('Car', actions.onCyclePreset)
  makeChip('Cam', actions.onCycleCamera)
  makeChip('Reset', actions.onReset)
  root.appendChild(topBar)

  // Left analog steering track
  const track = document.createElement('div')
  track.className = 'apex-steer-track'
  const centerLine = document.createElement('div')
  centerLine.className = 'apex-steer-center'
  const puck = document.createElement('div')
  puck.className = 'apex-steer-puck'
  track.append(centerLine, puck)
  root.appendChild(track)

  let steerPointer: number | null = null
  const updateSteerFromEvent = (clientX: number) => {
    const rect = track.getBoundingClientRect()
    const half = Math.max(24, rect.width * 0.5 - 28)
    const center = rect.left + rect.width * 0.5
    const norm = clamp((clientX - center) / half, -1, 1)
    steerVal = Math.abs(norm) < 0.06 ? 0 : norm
    puck.style.transform = `translate3d(${steerVal * half}px, 0, 0)`
  }

  const onSteerDown = (e: PointerEvent) => {
    if (steerPointer !== null) return
    e.preventDefault()
    steerPointer = e.pointerId
    track.setPointerCapture(e.pointerId)
    updateSteerFromEvent(e.clientX)
  }
  const onSteerMove = (e: PointerEvent) => {
    if (e.pointerId !== steerPointer) return
    e.preventDefault()
    updateSteerFromEvent(e.clientX)
  }
  const onSteerUp = (e: PointerEvent) => {
    if (e.pointerId !== steerPointer) return
    steerPointer = null
    steerVal = 0
    puck.style.transform = 'translate3d(0, 0, 0)'
  }

  track.addEventListener('pointerdown', onSteerDown)
  track.addEventListener('pointermove', onSteerMove)
  track.addEventListener('pointerup', onSteerUp)
  track.addEventListener('pointercancel', onSteerUp)
  cleanups.push(() => {
    track.removeEventListener('pointerdown', onSteerDown)
    track.removeEventListener('pointermove', onSteerMove)
    track.removeEventListener('pointerup', onSteerUp)
    track.removeEventListener('pointercancel', onSteerUp)
  })

  // Right pedals cluster
  const pedals = document.createElement('div')
  pedals.className = 'apex-pedals'

  const bindPedal = (label: string, cls: string, onChange: (down: boolean) => void) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `apex-pedal ${cls}`
    btn.textContent = label
    let pid: number | null = null
    const down = (e: PointerEvent) => {
      if (pid !== null) return
      e.preventDefault()
      pid = e.pointerId
      btn.setPointerCapture(e.pointerId)
      btn.classList.add('pressed')
      onChange(true)
      navigator.vibrate?.(8)
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pid) return
      pid = null
      btn.classList.remove('pressed')
      onChange(false)
    }
    btn.addEventListener('pointerdown', down)
    btn.addEventListener('pointerup', up)
    btn.addEventListener('pointercancel', up)
    cleanups.push(() => {
      btn.removeEventListener('pointerdown', down)
      btn.removeEventListener('pointerup', up)
      btn.removeEventListener('pointercancel', up)
    })
    pedals.appendChild(btn)
  }

  bindPedal('DRIFT', 'apex-pedal-drift', (down) => {
    driftHeld = down
    if (down) driftLatchTimer = 0.45
  })
  bindPedal('BRAKE', 'apex-pedal-brake', (down) => {
    brakeHeld = down
  })
  bindPedal('GAS', 'apex-pedal-gas', (down) => {
    gasHeld = down
  })

  root.appendChild(pedals)
  document.body.appendChild(root)

  return {
    active: true,
    read(dt) {
      if (driftLatchTimer > 0) {
        driftLatchTimer = Math.max(0, driftLatchTimer - dt)
      }
      const throttle = gasHeld ? 1 : autoGas && !brakeHeld ? 0.62 : 0
      const brake = brakeHeld ? 1 : 0
      const handbrake = driftHeld || driftLatchTimer > 0 ? 1 : 0
      return {
        steer: steerVal,
        throttle,
        brake,
        handbrake,
        digitalSteer: false,
      }
    },
    dispose() {
      for (const fn of cleanups) fn()
      root.remove()
    },
  }
}
