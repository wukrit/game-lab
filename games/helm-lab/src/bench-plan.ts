// Port of games/helm-lab/bench_plan.gd (Godot) to the game-lab bridge.
//
// Seven logical segments at 60 Hz; helm-lab runs one logical tick per physics tick, so a
// segment tick is one 1/60 s frame. Each segment's `inputs` are *held* control snapshots: the
// runner replaces the whole input at every event tick, exactly like LabBench calling
// `bench_set_input()` (a missing key means "unchanged from the previous event", because the
// event dict repeats everything it wants held). `sampleBenchInput` resolves that timeline to
// the snapshot that should be held on a given tick.
//
//  - reach:           fresh open-sea start, full canvas on a beam reach (6 s).
//  - slalom:          full canvas through the slalom line, helm swapped every 40 ticks (6 s).
//  - squall:          heavy sea state, near-full canvas, gentle helm corrections (6 s).
//  - tack-anchor:     close-hauled, then a bow-anchor clubhaul turn and recovery (6 s).
//  - camera-helm:     the deck helm camera while sailing a gentle turn (5 s).
//  - camera-overview: the elevated overview camera while sailing a gentle turn (5 s).
//  - gizmos:          force the buoyancy/wind/force gizmos on while sailing (5 s).
//
// The quick path is the full-hoist reach plus the deck camera, ~4 s.

import type {
  BenchDescription,
  BenchOptions,
  BenchSegmentSpec,
  BenchSegmentStats,
  RendererMetrics,
} from '@lab/core'
import type { CameraPreset } from './camera.ts'

/**
 * One held input snapshot. Field names deliberately use the snake_case spelling of the Godot
 * dict so the game can hand it straight to `HelmInput.applyDict()`.
 */
export interface HelmBenchInput {
  /** Direct 0..1 hoist target. */
  readonly hoist?: number
  /** -1 port .. +1 starboard. */
  readonly helm?: number
  /** Leave the yards on the auto-trim controller. */
  readonly auto_trim?: boolean
  readonly anchor?: boolean
}

export interface HelmBenchInputEvent {
  readonly tick: number
  readonly input: HelmBenchInput
}

/** Helm-specific bench options: `muted` is the port of the Godot plan's `muted` key. */
export interface HelmBenchOptions extends BenchOptions {
  muted?: boolean
}

export interface HelmBenchSegment extends BenchSegmentSpec {
  label: string
  seed: number
  camera: CameraPreset
  options?: HelmBenchOptions
  /** Rebuild the world before the segment instead of continuing from the previous one. */
  reset?: boolean
  inputs: HelmBenchInputEvent[]
}

export interface HelmBenchPlan extends BenchDescription {
  segments: HelmBenchSegment[]
}

const QUICK_IDS: string[] = ['reach', 'camera-helm']

/** Full canvas through the slalom line: swap the helm every 40 ticks from t=50. */
function slalomInputs(): HelmBenchInputEvent[] {
  const events: HelmBenchInputEvent[] = [inputEvent(0, { hoist: 1, auto_trim: true })]
  let helm = 0.55
  for (let tick = 50; tick < 360; tick += 40) {
    events.push(inputEvent(tick, { hoist: 1, helm, auto_trim: true }))
    helm = -helm
  }
  return events
}

/** Heavy swell: near-full canvas, ease the helm a touch after each big set. */
function squallInputs(): HelmBenchInputEvent[] {
  const events: HelmBenchInputEvent[] = [inputEvent(0, { hoist: 0.85, auto_trim: true })]
  let helm = 0.12
  for (let tick = 70; tick < 360; tick += 70) {
    events.push(inputEvent(tick, { hoist: 0.85, helm, auto_trim: true }))
    helm = -helm
  }
  return events
}

/** Close-hauled, then drop the bow hook with full helm and recover on the new tack. */
function tackAnchorInputs(): HelmBenchInputEvent[] {
  return [
    inputEvent(0, { hoist: 0.9, auto_trim: true }),
    inputEvent(120, { hoist: 0.9, helm: 0.1, auto_trim: true }),
    inputEvent(180, { hoist: 0.55, helm: 0.9, anchor: true }),
    inputEvent(300, { hoist: 0.9, helm: 0.2, anchor: false }),
  ]
}

function inputEvent(tick: number, input: HelmBenchInput): HelmBenchInputEvent {
  return { tick, input }
}

export const HELM_BENCH_PLAN: HelmBenchPlan = {
  name: 'default',
  quick: QUICK_IDS,
  segments: [
    {
      id: 'reach',
      label: 'Full canvas reach',
      scenario: 'open-sea',
      seed: 1,
      camera: 'chase',
      ticks: 360,
      options: { gizmos: false, muted: false },
      inputs: [inputEvent(0, { hoist: 1, auto_trim: true })],
    },
    {
      id: 'slalom',
      label: 'Slalom buoys',
      scenario: 'open-sea',
      seed: 1,
      camera: 'chase',
      ticks: 360,
      reset: true,
      inputs: slalomInputs(),
    },
    {
      id: 'squall',
      label: 'Squall swell',
      scenario: 'squall-waves',
      seed: 1,
      camera: 'chase',
      ticks: 360,
      inputs: squallInputs(),
    },
    {
      id: 'tack-anchor',
      label: 'Clubhaul tack',
      scenario: 'upwind-tack',
      seed: 1,
      camera: 'chase',
      ticks: 360,
      inputs: tackAnchorInputs(),
    },
    {
      id: 'camera-helm',
      label: 'Camera: helm',
      scenario: 'open-sea',
      seed: 1,
      camera: 'helm',
      ticks: 300,
      inputs: [
        inputEvent(0, { hoist: 0.9, auto_trim: true }),
        inputEvent(90, { hoist: 0.9, helm: 0.15, auto_trim: true }),
      ],
    },
    {
      id: 'camera-overview',
      label: 'Camera: overview',
      scenario: 'open-sea',
      seed: 1,
      camera: 'overview',
      ticks: 300,
      inputs: [
        inputEvent(0, { hoist: 0.9, auto_trim: true }),
        inputEvent(120, { hoist: 0.9, helm: -0.15, auto_trim: true }),
      ],
    },
    {
      id: 'gizmos',
      label: 'Force gizmos',
      scenario: 'open-sea',
      seed: 1,
      camera: 'chase',
      ticks: 300,
      options: { gizmos: true },
      inputs: [inputEvent(0, { hoist: 0.9, helm: 0.35, auto_trim: true })],
    },
  ],
}

const SEGMENTS_BY_ID: Map<string, HelmBenchSegment> = new Map(
  HELM_BENCH_PLAN.segments.map((segment) => [segment.id, segment]),
)

const EMPTY_INPUT: HelmBenchInput = Object.freeze({})

/** The bridge contract's description (a superset of the core segment fields). */
export function getBenchDescription(): BenchDescription {
  return HELM_BENCH_PLAN
}

export function getBenchSegment(segmentId: string): HelmBenchSegment | undefined {
  return SEGMENTS_BY_ID.get(segmentId)
}

/**
 * The input snapshot held at `tick`: the latest event whose tick is <= `tick`. Unknown segment
 * ids and ticks before the first event release all controls (`{}`), matching LabBench's empty
 * `bench_set_input({})`.
 */
export function sampleBenchInput(segmentId: string, tick: number): HelmBenchInput {
  const segment = SEGMENTS_BY_ID.get(segmentId)
  if (segment === undefined) return EMPTY_INPUT
  let held: HelmBenchInput = EMPTY_INPUT
  for (const event of segment.inputs) {
    if (event.tick > tick) break
    held = event.input
  }
  return held
}

/**
 * Frame and simulation statistics for one finished segment. Mirrors the fallback sampler in
 * `scripts/bench.ts` (same percentile rule, same rounding) so game-side and page-side runs
 * report comparable numbers.
 */
export function computeBenchStats(
  id: string,
  ticks: number,
  frameTimesMs: readonly number[],
  simTimesUs: readonly number[],
  metrics: RendererMetrics,
): BenchSegmentStats {
  const frames = frameTimesMs.length
  const sortedFrames = [...frameTimesMs].sort((a, b) => a - b)
  const p99 = percentile(sortedFrames, 99)
  const meanFrameMs = frames > 0 ? sum(frameTimesMs) / frames : 0
  const meanSimUs = simTimesUs.length > 0 ? sum(simTimesUs) / simTimesUs.length : 0
  const maxSimUs = simTimesUs.length > 0 ? Math.max(...simTimesUs) : 0
  return {
    id,
    ticks: Math.max(0, Math.trunc(ticks)),
    frames,
    avgFps: meanFrameMs > 0 ? round(1000 / meanFrameMs, 2) : 0,
    onePercentLowFps: p99 > 0 ? round(1000 / p99, 2) : 0,
    p50Ms: round(percentile(sortedFrames, 50), 3),
    p95Ms: round(percentile(sortedFrames, 95), 3),
    p99Ms: round(p99, 3),
    maxMs: round(sortedFrames[sortedFrames.length - 1] ?? 0, 3),
    hitchesOver20Ms: frameTimesMs.reduce((count, ms) => (ms > 20 ? count + 1 : count), 0),
    simAvgUs: round(meanSimUs, 1),
    simMaxUs: round(maxSimUs, 1),
    calls: metrics.calls,
    triangles: metrics.triangles,
    geometries: metrics.geometries,
    textures: metrics.textures,
    programs: metrics.programs,
  }
}

function sum(values: readonly number[]): number {
  let total = 0
  for (const value of values) total += value
  return total
}

/** Nearest-rank percentile over an ascending array (the exact rule of the bench script). */
function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index] ?? 0
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits))
}
