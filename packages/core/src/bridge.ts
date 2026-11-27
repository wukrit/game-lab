import type { WebGPURenderer } from 'three/webgpu'
import type { VirtualInputState } from './input.ts'

export interface RendererMetrics {
  geometries: number
  textures: number
  calls: number
  triangles: number
  programs: number
}

export interface GameBridge {
  readonly slug: string
  readonly backend: 'webgpu' | 'webgl2'
  readonly ready: Promise<void>
  describe(): { slug: string; cameras: string[]; scenarios: string[] }
  getState(): Record<string, unknown>
  step(frames: number, input?: VirtualInputState): Record<string, unknown>
  reset(opts?: { seed?: number; scenario?: string }): Promise<Record<string, unknown>>
  setCameraView(preset: string): void
  getMetrics(): RendererMetrics
  getErrors(): string[]
}

declare global {
  interface Window {
    __GAME__?: GameBridge
  }
}

export function attachGameBridge(bridge: GameBridge): () => void {
  window.__GAME__ = bridge
  return () => {
    if (window.__GAME__ === bridge) {
      delete window.__GAME__
    }
  }
}

export function readRendererMetrics(renderer: WebGPURenderer): RendererMetrics {
  const info = renderer.info as {
    memory?: { geometries?: number; textures?: number }
    render?: { calls?: number; triangles?: number; drawCalls?: number }
    programs?: unknown[]
  }
  return {
    geometries: info.memory?.geometries ?? 0,
    textures: info.memory?.textures ?? 0,
    calls: info.render?.calls ?? info.render?.drawCalls ?? 0,
    triangles: info.render?.triangles ?? 0,
    programs: Array.isArray(info.programs) ? info.programs.length : 0,
  }
}
