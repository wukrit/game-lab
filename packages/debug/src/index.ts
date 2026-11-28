import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Inspector } from 'three/addons/inspector/Inspector.js'
import type { Camera, WebGPURenderer } from 'three/webgpu'
import { Pane } from 'tweakpane'

export type TuningRecord = Record<string, number | boolean | string>

export interface DebugToolsOptions<T extends TuningRecord> {
  slug: string
  renderer: WebGPURenderer
  camera: Camera
  canvas: HTMLCanvasElement
  tuning: T
  onTuningChange?: (tuning: T) => void
  onOrbitToggle?: (enabled: boolean) => void
  extend?: (pane: Pane) => void
  enableInspector?: boolean
}

export interface DebugToolsHandle {
  readonly pane: Pane
  update(): void
  dispose(): void
}

/**
 * Dev-only debug overlay: attaches Three.js r187 native `Inspector`, a Tweakpane
 * live-tuning panel (with Save to `src/tuning.json` via Vite middleware), and an
 * optional OrbitControls free-camera toggle.
 */
export function attachDebugTools<T extends TuningRecord>(
  options: DebugToolsOptions<T>,
): DebugToolsHandle {
  if (options.enableInspector ?? true) {
    try {
      const target = options.renderer as unknown as { inspector?: unknown }
      if (!target.inspector) {
        target.inspector = new Inspector()
      }
    } catch {
      // Inspector may be unavailable under fallback environments
    }
  }

  const container = document.createElement('div')
  container.style.position = 'fixed'
  container.style.right = 'calc(12px + env(safe-area-inset-right, 0px))'
  container.style.top =
    window.innerWidth <= 640
      ? 'calc(74px + env(safe-area-inset-top, 0px))'
      : 'calc(12px + env(safe-area-inset-top, 0px))'
  container.style.zIndex = '30'
  container.style.width = 'min(256px, calc(100vw - 24px))'
  document.body.appendChild(container)

  const pane = new Pane({ title: `Tuning — ${options.slug}`, expanded: false, container })
  const state = { orbitCamera: false }

  const controls = new OrbitControls(options.camera, options.canvas)
  controls.enabled = false
  controls.enableDamping = true

  pane.addBinding(state, 'orbitCamera', { label: 'Free Orbit (F2)' }).on('change', (ev) => {
    controls.enabled = ev.value
    options.onOrbitToggle?.(ev.value)
  })

  options.extend?.(pane)

  const folder = pane.addFolder({ title: 'Parameters', expanded: true })
  for (const key of Object.keys(options.tuning)) {
    const value = options.tuning[key]
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') {
      folder.addBinding(options.tuning, key).on('change', () => {
        options.onTuningChange?.(options.tuning)
      })
    }
  }

  let statusText = ''
  const statusObj = { status: statusText }
  const statusBlade = pane.addBinding(statusObj, 'status', {
    readonly: true,
    label: 'Save',
  })

  pane.addButton({ title: 'Save to tuning.json' }).on('click', async () => {
    try {
      const res = await fetch(`/__tuning/${options.slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options.tuning, null, 2),
      })
      statusText = res.ok ? 'Saved!' : `Error ${res.status}`
    } catch {
      statusText = 'Dev server offline'
    }
    statusObj.status = statusText
    statusBlade.refresh()
  })

  pane.addButton({ title: 'Copy JSON' }).on('click', async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(options.tuning, null, 2))
      statusObj.status = 'Copied!'
      statusBlade.refresh()
    } catch {
      statusObj.status = 'Clipboard blocked'
      statusBlade.refresh()
    }
  })

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.code === 'F2') {
      state.orbitCamera = !state.orbitCamera
      controls.enabled = state.orbitCamera
      options.onOrbitToggle?.(state.orbitCamera)
      pane.refresh()
    }
  }
  window.addEventListener('keydown', onKeyDown)

  return {
    pane,
    update() {
      if (controls.enabled) {
        controls.update()
      }
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown)
      controls.dispose()
      pane.dispose()
      container.remove()
    },
  }
}
