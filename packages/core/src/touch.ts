import type { InputManager } from './input.ts'
import { parseLabParams } from './url-params.ts'

export interface TouchButtonConfig {
  label: string
  code: string
  variant?: 'primary' | 'secondary'
}

export interface TouchControlsOptions {
  input: InputManager
  joystick?: boolean
  joystickRadius?: number
  deadzone?: number
  buttons?: readonly TouchButtonConfig[]
  onLook?: (dx: number, dy: number) => void
  /** Override auto-detection. Defaults to touch devices or `?touch=1`. */
  forceShow?: boolean
}

export interface TouchControlsHandle {
  readonly active: boolean
  dispose(): void
}

const STYLE_ID = 'lab-touch-controls-style'

function ensureStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
.lab-touch-root {
  position: fixed;
  inset: 0;
  z-index: 20;
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: none;
}
.lab-touch-zone-left {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 55%;
  pointer-events: auto;
  touch-action: none;
}
.lab-touch-zone-right {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 45%;
  pointer-events: auto;
  touch-action: none;
}
.lab-touch-stick-base {
  position: absolute;
  width: 112px;
  height: 112px;
  margin-left: -56px;
  margin-top: -56px;
  border-radius: 999px;
  border: 2px solid rgba(255, 255, 255, 0.28);
  background: rgba(14, 20, 32, 0.34);
  backdrop-filter: blur(4px);
  pointer-events: none;
  transition: opacity 0.14s ease;
}
.lab-touch-stick-knob {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 48px;
  height: 48px;
  margin-left: -24px;
  margin-top: -24px;
  border-radius: 999px;
  background: rgba(97, 208, 255, 0.72);
  border: 2px solid rgba(255, 255, 255, 0.7);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
}
.lab-touch-buttons {
  position: absolute;
  right: calc(18px + env(safe-area-inset-right, 0px));
  bottom: calc(22px + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 12px;
  pointer-events: none;
}
.lab-touch-btn {
  pointer-events: auto;
  touch-action: none;
  min-width: 68px;
  height: 68px;
  padding: 0 16px;
  border-radius: 999px;
  border: 2px solid rgba(255, 255, 255, 0.34);
  background: rgba(16, 22, 34, 0.56);
  color: #f3f7ff;
  font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
  letter-spacing: 0.03em;
  backdrop-filter: blur(6px);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.32);
  transition: transform 0.08s ease, background 0.08s ease;
}
.lab-touch-btn.primary {
  width: 78px;
  height: 78px;
  border-color: rgba(97, 208, 255, 0.7);
  background: rgba(34, 92, 136, 0.62);
}
.lab-touch-btn.secondary {
  min-width: 56px;
  height: 44px;
  border-radius: 12px;
  font-size: 12px;
}
.lab-touch-btn.pressed {
  transform: scale(0.92);
  background: rgba(97, 208, 255, 0.65);
}
`
  document.head.appendChild(style)
}

export function isTouchEnvironment(): boolean {
  if (typeof window === 'undefined') return false
  if (parseLabParams().touch) return true
  return (
    window.matchMedia?.('(pointer: coarse)').matches ||
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
  )
}

/**
 * Lightweight zero-dependency Pointer Events touch overlay:
 * - Left-half floating virtual thumbstick feeding `input.setStick(x, y)`
 * - Configurable right-side action buttons feeding `input.pressTouchButton(code)`
 * - Optional right-half camera look drag via `onLook(dx, dy)`
 * Auto-enables on touch devices or when `?touch=1` is present in the URL.
 */
export function attachTouchControls(options: TouchControlsOptions): TouchControlsHandle {
  const active = options.forceShow ?? isTouchEnvironment()
  if (!active || typeof document === 'undefined') {
    return { active: false, dispose() {} }
  }

  ensureStyles()

  const root = document.createElement('div')
  root.className = 'lab-touch-root'
  const cleanups: Array<() => void> = []

  const radius = options.joystickRadius ?? 52
  const deadzone = options.deadzone ?? 0.12

  if (options.joystick ?? true) {
    const leftZone = document.createElement('div')
    leftZone.className = 'lab-touch-zone-left'

    const base = document.createElement('div')
    base.className = 'lab-touch-stick-base'
    base.style.opacity = '0.45'

    const knob = document.createElement('div')
    knob.className = 'lab-touch-stick-knob'
    base.appendChild(knob)
    root.append(leftZone, base)

    const positionIdleBase = () => {
      base.style.left = 'calc(84px + env(safe-area-inset-left, 0px))'
      base.style.top = 'calc(100% - 92px - env(safe-area-inset-bottom, 0px))'
      knob.style.transform = 'translate3d(0, 0, 0)'
      base.style.opacity = '0.45'
    }
    positionIdleBase()

    let stickPointerId: number | null = null
    let originX = 0
    let originY = 0

    const updateStick = (clientX: number, clientY: number) => {
      const dx = clientX - originX
      const dy = clientY - originY
      const dist = Math.hypot(dx, dy)
      const clamped = Math.min(dist, radius)
      const angle = Math.atan2(dy, dx)
      const ox = dist > 0 ? Math.cos(angle) * clamped : 0
      const oy = dist > 0 ? Math.sin(angle) * clamped : 0
      knob.style.transform = `translate3d(${ox}px, ${oy}px, 0)`

      const norm = clamped / radius
      if (norm < deadzone) {
        options.input.setStick(0, 0)
        return
      }
      const scaled = (norm - deadzone) / (1 - deadzone)
      options.input.setStick(Math.cos(angle) * scaled, Math.sin(angle) * scaled)
    }

    const onDown = (event: PointerEvent) => {
      if (stickPointerId !== null) return
      event.preventDefault()
      stickPointerId = event.pointerId
      leftZone.setPointerCapture(event.pointerId)
      originX = event.clientX
      originY = event.clientY
      base.style.left = `${originX}px`
      base.style.top = `${originY}px`
      base.style.opacity = '0.92'
      updateStick(event.clientX, event.clientY)
    }

    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== stickPointerId) return
      event.preventDefault()
      updateStick(event.clientX, event.clientY)
    }

    const onEnd = (event: PointerEvent) => {
      if (event.pointerId !== stickPointerId) return
      stickPointerId = null
      options.input.setStick(0, 0)
      positionIdleBase()
    }

    leftZone.addEventListener('pointerdown', onDown)
    leftZone.addEventListener('pointermove', onMove)
    leftZone.addEventListener('pointerup', onEnd)
    leftZone.addEventListener('pointercancel', onEnd)
    cleanups.push(() => {
      leftZone.removeEventListener('pointerdown', onDown)
      leftZone.removeEventListener('pointermove', onMove)
      leftZone.removeEventListener('pointerup', onEnd)
      leftZone.removeEventListener('pointercancel', onEnd)
      options.input.setStick(0, 0)
    })
  }

  if (options.onLook) {
    const onLook = options.onLook
    const rightZone = document.createElement('div')
    rightZone.className = 'lab-touch-zone-right'
    root.appendChild(rightZone)

    let lookPointerId: number | null = null
    let lastX = 0
    let lastY = 0

    const onDown = (event: PointerEvent) => {
      if (lookPointerId !== null) return
      event.preventDefault()
      lookPointerId = event.pointerId
      rightZone.setPointerCapture(event.pointerId)
      lastX = event.clientX
      lastY = event.clientY
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== lookPointerId) return
      event.preventDefault()
      const dx = event.clientX - lastX
      const dy = event.clientY - lastY
      lastX = event.clientX
      lastY = event.clientY
      onLook(dx, dy)
    }
    const onEnd = (event: PointerEvent) => {
      if (event.pointerId !== lookPointerId) return
      lookPointerId = null
    }

    rightZone.addEventListener('pointerdown', onDown)
    rightZone.addEventListener('pointermove', onMove)
    rightZone.addEventListener('pointerup', onEnd)
    rightZone.addEventListener('pointercancel', onEnd)
    cleanups.push(() => {
      rightZone.removeEventListener('pointerdown', onDown)
      rightZone.removeEventListener('pointermove', onMove)
      rightZone.removeEventListener('pointerup', onEnd)
      rightZone.removeEventListener('pointercancel', onEnd)
    })
  }

  if (options.buttons && options.buttons.length > 0) {
    const stack = document.createElement('div')
    stack.className = 'lab-touch-buttons'

    for (const cfg of options.buttons) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `lab-touch-btn ${cfg.variant ?? 'primary'}`
      btn.textContent = cfg.label

      let btnPointerId: number | null = null
      const onDown = (event: PointerEvent) => {
        if (btnPointerId !== null) return
        event.preventDefault()
        event.stopPropagation()
        btnPointerId = event.pointerId
        btn.setPointerCapture(event.pointerId)
        btn.classList.add('pressed')
        options.input.pressTouchButton(cfg.code)
        navigator.vibrate?.(10)
      }
      const onEnd = (event: PointerEvent) => {
        if (event.pointerId !== btnPointerId) return
        btnPointerId = null
        btn.classList.remove('pressed')
        options.input.releaseTouchButton(cfg.code)
      }

      btn.addEventListener('pointerdown', onDown)
      btn.addEventListener('pointerup', onEnd)
      btn.addEventListener('pointercancel', onEnd)
      cleanups.push(() => {
        btn.removeEventListener('pointerdown', onDown)
        btn.removeEventListener('pointerup', onEnd)
        btn.removeEventListener('pointercancel', onEnd)
        options.input.releaseTouchButton(cfg.code)
      })
      stack.appendChild(btn)
    }

    root.appendChild(stack)
  }

  document.body.appendChild(root)

  return {
    active: true,
    dispose() {
      for (const fn of cleanups) fn()
      root.remove()
    },
  }
}
