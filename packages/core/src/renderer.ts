import { ACESFilmicToneMapping, PCFShadowMap, type ToneMapping, WebGPURenderer } from 'three/webgpu'
import { parseLabParams } from './url-params.ts'

export interface RendererOptions {
  canvas: HTMLCanvasElement
  forceWebGL?: boolean
  antialias?: boolean
  maxPixelRatio?: number
  shadows?: boolean
  toneMapping?: ToneMapping
  toneMappingExposure?: number
  onError?: (message: string) => void
}

export interface LabRenderer {
  readonly renderer: WebGPURenderer
  readonly backend: 'webgpu' | 'webgl2'
  resize(width: number, height: number): void
  dispose(): void
}

export async function createWebGPURenderer(options: RendererOptions): Promise<LabRenderer> {
  const urlParams = parseLabParams()
  const forceWebGL = options.forceWebGL ?? urlParams.forceWebGL
  const maxPixelRatio = options.maxPixelRatio ?? urlParams.rs ?? 2

  const renderer = new WebGPURenderer({
    canvas: options.canvas,
    antialias: options.antialias ?? true,
    forceWebGL,
  })

  renderer.toneMapping = options.toneMapping ?? ACESFilmicToneMapping
  renderer.toneMappingExposure = options.toneMappingExposure ?? 1.05

  if (options.shadows ?? true) {
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
  }

  const onContextLost = (event: Event) => {
    event.preventDefault()
    options.onError?.('WebGL/WebGPU context lost')
  }
  options.canvas.addEventListener('webglcontextlost', onContextLost)

  await renderer.init()

  const backendInfo = renderer.backend as { isWebGPUBackend?: boolean } | undefined
  const backend: 'webgpu' | 'webgl2' = backendInfo?.isWebGPUBackend ? 'webgpu' : 'webgl2'

  const resize = (width: number, height: number) => {
    const safeW = Math.max(1, Math.floor(width))
    const safeH = Math.max(1, Math.floor(height))
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio))
    renderer.setSize(safeW, safeH, false)
  }

  resize(
    options.canvas.clientWidth || window.innerWidth,
    options.canvas.clientHeight || window.innerHeight,
  )

  return {
    renderer,
    backend,
    resize,
    dispose() {
      renderer.setAnimationLoop(null)
      options.canvas.removeEventListener('webglcontextlost', onContextLost)
      renderer.dispose()
    },
  }
}
