import type { WebGPURenderer } from 'three/webgpu'
import type { VirtualInputState } from './input.ts'

export interface RendererMetrics {
  geometries: number
  textures: number
  /** Draw calls of the last rendered frame (`info.render.drawCalls`, not the session total). */
  calls: number
  triangles: number
  programs: number
}

export interface BenchSegmentSpec {
  id: string
  scenario: string
  camera: string
  ticks: number
}

export interface BenchDescription {
  name: string
  segments: BenchSegmentSpec[]
  quick: string[]
}

export interface BenchOptions {
  gizmos?: boolean
  scenario?: string
  camera?: string
  preset?: string
  shadowq?: string
  plankShading?: boolean
}

export interface BenchSegmentStats {
  id: string
  ticks: number
  frames: number
  avgFps: number
  onePercentLowFps: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  maxMs: number
  hitchesOver20Ms: number
  simAvgUs: number
  simMaxUs: number
  calls: number
  triangles: number
  geometries: number
  textures: number
  programs: number
  /**
   * The game's `getState()` at the last tick of the segment, captured before the runner restores
   * its pre-bench state. `runBenchSegment` resets the world in its `finally`, so a live `getState()`
   * afterwards reports the restored world (`tick: 0`) rather than what the segment measured.
   */
  finalState?: Record<string, unknown>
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
  describeBench?(): BenchDescription
  runBenchSegment?(segmentId: string): Promise<BenchSegmentStats> | BenchSegmentStats
  setBenchOptions?(opts: BenchOptions): Promise<void> | void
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
    memory?: { geometries?: number; textures?: number; programs?: number }
    render?: { calls?: number; triangles?: number; drawCalls?: number }
  }
  return {
    geometries: info.memory?.geometries ?? 0,
    textures: info.memory?.textures ?? 0,
    // Three r187 resets `drawCalls` every frame but keeps `calls` cumulative since app start, so
    // `calls` would report the whole session's draw count (and grow with every bench segment).
    calls: info.render?.drawCalls ?? info.render?.calls ?? 0,
    triangles: info.render?.triangles ?? 0,
    programs: info.memory?.programs ?? 0,
  }
}
