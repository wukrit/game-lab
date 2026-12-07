import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import type { Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type {
  BenchDescription,
  BenchOptions,
  BenchSegmentSpec,
  BenchSegmentStats,
} from '../packages/core/src/bridge.ts'
import type { ShadowQuality } from '../packages/core/src/url-params.ts'
import { launchSmokeBrowser } from './lib/playwright-helpers.ts'

const ROOT = resolve(import.meta.dirname, '..')
const GAMES_DIR = resolve(ROOT, 'games')
const DEFAULT_OUT_DIR = resolve(ROOT, '.bench')
const DEFAULT_SEGMENT: BenchSegmentSpec = {
  id: 'default',
  scenario: '',
  camera: '',
  ticks: 180,
}
const WARMUP_FRAMES = 10
const VALUE_FLAGS = new Set(['--url', '--rs', '--shadowq', '--preset', '--out'])
const SHADOW_QUALITIES: readonly ShadowQuality[] = ['off', 'low', 'med', 'high']

interface BenchCliOptions {
  slug: string
  baseUrl?: string
  quick: boolean
  mobile: boolean
  webgpu: boolean
  rs: number | null
  shadowq: ShadowQuality | null
  preset: string | null
  out: string
}

interface BenchRunInfo {
  backend: 'webgpu' | 'webgl2'
  description: BenchDescription
  baseScenario: string
  supportsOptions: boolean
  supportsRun: boolean
}

interface BenchReportSegment extends BenchSegmentStats {
  finalState: Record<string, unknown>
}

interface BenchReport {
  slug: string
  name: string
  backend: string
  requestedWebgpu: boolean
  quick: boolean
  mobile: boolean
  url: string
  startedAt: string
  finishedAt: string
  render: { rs: number | null; shadowq: ShadowQuality | null; preset: string | null }
  segments: BenchReportSegment[]
  errors: { console: string[]; page: string[]; bridge: string[] }
}

function readValueFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name)
  if (idx === -1) return undefined
  return args[idx + 1]
}

function parseShadowQuality(raw: string | undefined): ShadowQuality | null {
  if (raw === undefined) return null
  const normalized = raw.toLowerCase() === 'medium' ? 'med' : raw.toLowerCase()
  return SHADOW_QUALITIES.find((quality) => quality === normalized) ?? null
}

function parseRs(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const parsed = Number.parseFloat(raw)
  if (!Number.isFinite(parsed)) {
    throw new Error(`--rs expects a number between 0.5 and 3, got "${raw}"`)
  }
  return Math.min(3, Math.max(0.5, parsed))
}

function parseArgs(): BenchCliOptions {
  const args = process.argv.slice(2)
  const positional = args.filter(
    (arg, idx) => !arg.startsWith('-') && !VALUE_FLAGS.has(args[idx - 1] ?? ''),
  )
  const slug = positional[0]
  if (!slug) {
    console.error(
      'Usage: bun run bench <slug> [--quick] [--mobile] [--webgpu] [--rs <n>] [--shadowq <off|low|med|high>] [--preset <name>] [--out <path>] [--url <baseUrl>]',
    )
    process.exit(1)
  }

  if (!existsSync(resolve(GAMES_DIR, slug, 'index.html'))) {
    console.error(`Unknown game "${slug}" (expected games/${slug}/index.html).`)
    process.exit(1)
  }

  const shadowRaw = readValueFlag(args, '--shadowq')
  const shadowq = parseShadowQuality(shadowRaw)
  if (shadowRaw !== undefined && shadowq === null) {
    console.error(`--shadowq expects off, low, med or high, got "${shadowRaw}"`)
    process.exit(1)
  }

  return {
    slug,
    baseUrl: readValueFlag(args, '--url'),
    quick: args.includes('--quick'),
    mobile: args.includes('--mobile'),
    webgpu: args.includes('--webgpu'),
    rs: parseRs(readValueFlag(args, '--rs')),
    shadowq,
    preset: readValueFlag(args, '--preset') ?? null,
    out: readValueFlag(args, '--out') ?? DEFAULT_OUT_DIR,
  }
}

function buildGameUrl(baseUrl: string, opts: BenchCliOptions): string {
  const url = new URL(`${baseUrl.replace(/\/$/, '')}/games/${opts.slug}/`)
  if (!opts.webgpu) url.searchParams.set('forceWebGL', '1')
  url.searchParams.set('seed', '1')
  url.searchParams.set('paused', '1')
  url.searchParams.set('bench', opts.quick ? 'quick' : '1')
  if (opts.mobile) url.searchParams.set('touch', '1')
  if (opts.rs !== null) url.searchParams.set('rs', String(opts.rs))
  if (opts.shadowq !== null) url.searchParams.set('shadowq', opts.shadowq)
  if (opts.preset !== null) url.searchParams.set('preset', opts.preset)
  return url.toString()
}

function selectSegments(description: BenchDescription, quick: boolean): BenchSegmentSpec[] {
  const all = description.segments.length > 0 ? description.segments : [DEFAULT_SEGMENT]
  if (!quick) return all
  const wanted = new Set(description.quick)
  const subset = all.filter((segment) => wanted.has(segment.id))
  return subset.length > 0 ? subset : all.slice(0, 1)
}

function pickNumber(source: Record<string, unknown>, key: string, fallback: number): number {
  const value = source[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A game-captured end state, when the bridge supplied one. */
function pickRecord(
  source: Record<string, unknown>,
  key: string,
): Record<string, unknown> | undefined {
  const value = source[key]
  return isRecord(value) ? value : undefined
}

function normalizeStats(raw: unknown, segment: BenchSegmentSpec): BenchSegmentStats {
  const source: Record<string, unknown> = typeof raw === 'object' && raw !== null ? { ...raw } : {}
  const ticks = pickNumber(source, 'ticks', segment.ticks)
  const frames = pickNumber(source, 'frames', ticks)
  const finalState = pickRecord(source, 'finalState')
  return {
    id: typeof source.id === 'string' ? source.id : segment.id,
    ticks,
    frames,
    avgFps: pickNumber(source, 'avgFps', 0),
    onePercentLowFps: pickNumber(source, 'onePercentLowFps', 0),
    p50Ms: pickNumber(source, 'p50Ms', 0),
    p95Ms: pickNumber(source, 'p95Ms', 0),
    p99Ms: pickNumber(source, 'p99Ms', 0),
    maxMs: pickNumber(source, 'maxMs', 0),
    hitchesOver20Ms: pickNumber(source, 'hitchesOver20Ms', 0),
    simAvgUs: pickNumber(source, 'simAvgUs', 0),
    simMaxUs: pickNumber(source, 'simMaxUs', 0),
    calls: pickNumber(source, 'calls', 0),
    triangles: pickNumber(source, 'triangles', 0),
    geometries: pickNumber(source, 'geometries', 0),
    textures: pickNumber(source, 'textures', 0),
    programs: pickNumber(source, 'programs', 0),
    ...(finalState !== undefined ? { finalState } : {}),
  }
}

function applyBenchOptions(options: BenchOptions): BenchOptions {
  const cleaned: BenchOptions = { gizmos: false }
  if (options.scenario) cleaned.scenario = options.scenario
  if (options.camera) cleaned.camera = options.camera
  if (options.preset) cleaned.preset = options.preset
  if (options.shadowq) cleaned.shadowq = options.shadowq
  if (options.plankShading !== undefined) cleaned.plankShading = options.plankShading
  return cleaned
}

async function setBenchOptions(page: Page, options: BenchOptions): Promise<void> {
  const cleaned = applyBenchOptions(options)
  await page.evaluate(async (opts) => {
    await window.__GAME__?.setBenchOptions?.(opts)
  }, cleaned)
}

async function runFallbackSegment(
  page: Page,
  segment: BenchSegmentSpec,
  baseScenario: string,
): Promise<BenchSegmentStats> {
  const raw = await page.evaluate(
    async ({ id, ticks, scenario, camera, warmup, baseScenario }) => {
      const game = window.__GAME__
      if (!game) throw new Error('window.__GAME__ missing')

      const desiredScenario = scenario || baseScenario
      await game.reset({ seed: 1, ...(desiredScenario ? { scenario: desiredScenario } : {}) })
      if (camera) game.setCameraView(camera)

      const nextFrame = () =>
        new Promise<number>((resolveFrame) => {
          requestAnimationFrame((timestamp) => resolveFrame(timestamp))
        })

      // Warm the shaders and the first few frames before sampling.
      const frameTimes: number[] = []
      const cpuTimes: number[] = []
      let previous = await nextFrame()

      for (let i = 0; i < warmup + ticks; i++) {
        const timestamp = await nextFrame()
        const cpuStart = performance.now()
        game.step(1)
        const cpuMs = performance.now() - cpuStart
        if (i >= warmup) {
          frameTimes.push(Math.max(0, timestamp - previous))
          cpuTimes.push(cpuMs)
        }
        previous = timestamp
      }

      const metrics = game.getMetrics()
      const round = (value: number, digits: number): number => Number(value.toFixed(digits))
      const sum = (values: number[]): number => values.reduce((total, v) => total + v, 0)
      const sorted = [...frameTimes].sort((a, b) => a - b)
      const percentile = (p: number): number => {
        if (sorted.length === 0) return 0
        const idx = Math.min(
          sorted.length - 1,
          Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
        )
        return sorted[idx] ?? 0
      }

      const meanFrameMs = frameTimes.length > 0 ? sum(frameTimes) / frameTimes.length : 0
      const meanCpuMs = cpuTimes.length > 0 ? sum(cpuTimes) / cpuTimes.length : 0
      const maxCpuMs = cpuTimes.length > 0 ? Math.max(...cpuTimes) : 0
      const p99 = percentile(99)

      return {
        id,
        ticks,
        frames: frameTimes.length,
        avgFps: meanFrameMs > 0 ? round(1000 / meanFrameMs, 2) : 0,
        onePercentLowFps: p99 > 0 ? round(1000 / p99, 2) : 0,
        p50Ms: round(percentile(50), 3),
        p95Ms: round(percentile(95), 3),
        p99Ms: round(p99, 3),
        maxMs: round(sorted[sorted.length - 1] ?? 0, 3),
        hitchesOver20Ms: frameTimes.filter((ms) => ms > 20).length,
        simAvgUs: round(meanCpuMs * 1000, 1),
        simMaxUs: round(maxCpuMs * 1000, 1),
        calls: metrics.calls,
        triangles: metrics.triangles,
        geometries: metrics.geometries,
        textures: metrics.textures,
        programs: metrics.programs,
      }
    },
    {
      id: segment.id,
      ticks: Math.max(1, Math.floor(segment.ticks)),
      scenario: segment.scenario,
      camera: segment.camera,
      warmup: WARMUP_FRAMES,
      baseScenario,
    },
  )
  return normalizeStats(raw, segment)
}

async function runSegment(
  page: Page,
  segment: BenchSegmentSpec,
  info: BenchRunInfo,
  globalOptions: BenchOptions,
): Promise<BenchSegmentStats> {
  if (info.supportsOptions) {
    await setBenchOptions(page, {
      ...globalOptions,
      scenario: segment.scenario || info.baseScenario,
      camera: segment.camera,
    })
  }
  if (info.supportsRun) {
    const raw = await page.evaluate(async (id) => {
      const game = window.__GAME__
      if (!game?.runBenchSegment) throw new Error('window.__GAME__.runBenchSegment missing')
      return await game.runBenchSegment(id)
    }, segment.id)
    return normalizeStats(raw, segment)
  }
  return runFallbackSegment(page, segment, info.baseScenario)
}

function formatTable(rows: BenchSegmentStats[]): string {
  const headers = [
    'segment',
    'ticks',
    'frames',
    'avg fps',
    '1% low',
    'p50 ms',
    'p95 ms',
    'p99 ms',
    'max ms',
    '>20ms',
    'sim avg µs',
    'sim max µs',
    'calls',
    'tris',
    'geos',
    'tex',
    'progs',
  ]
  const cells = rows.map((row) => [
    row.id,
    String(row.ticks),
    String(row.frames),
    row.avgFps.toFixed(1),
    row.onePercentLowFps.toFixed(1),
    row.p50Ms.toFixed(2),
    row.p95Ms.toFixed(2),
    row.p99Ms.toFixed(2),
    row.maxMs.toFixed(2),
    String(row.hitchesOver20Ms),
    Math.round(row.simAvgUs).toString(),
    Math.round(row.simMaxUs).toString(),
    String(row.calls),
    String(row.triangles),
    String(row.geometries),
    String(row.textures),
    String(row.programs),
  ])
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...cells.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

function resolveOutFile(out: string, slug: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = `${slug}-${stamp}.json`
  return out.endsWith('.json') ? resolve(ROOT, out) : resolve(ROOT, out, file)
}

async function main(): Promise<void> {
  const opts = parseArgs()
  let server: ViteDevServer | null = null
  let baseUrl = opts.baseUrl

  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const startedAt = new Date().toISOString()

  try {
    if (!baseUrl) {
      server = await createServer({
        root: ROOT,
        server: { host: '127.0.0.1', port: 0, strictPort: false },
        logLevel: 'error',
      })
      await server.listen()
      const addr = server.httpServer?.address()
      const port = typeof addr === 'object' && addr ? addr.port : 5173
      baseUrl = `http://127.0.0.1:${port}`
    }

    const targetUrl = buildGameUrl(baseUrl, opts)
    const browser = await launchSmokeBrowser(
      opts.webgpu ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan'] : [],
    )

    try {
      const context = await browser.newContext(
        opts.mobile
          ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
          : { viewport: { width: 1280, height: 720 } },
      )
      const page = await context.newPage()

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text())
      })
      page.on('response', (res) => {
        if (res.status() >= 400) consoleErrors.push(`HTTP ${res.status()} ${res.url()}`)
      })
      page.on('pageerror', (err) => pageErrors.push(err.message))

      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 })
      await page.waitForFunction(() => Boolean(window.__GAME__), { timeout: 20_000 })

      const runInfo = await page.evaluate(async (): Promise<BenchRunInfo> => {
        const game = window.__GAME__
        if (!game) throw new Error('window.__GAME__ missing')
        await game.ready
        const description = game.describeBench?.() ?? {
          name: game.slug,
          segments: [],
          quick: [],
        }
        const state = game.getState()
        const baseScenario = typeof state.scenario === 'string' ? state.scenario : ''
        return {
          backend: game.backend,
          description,
          baseScenario,
          supportsOptions: typeof game.setBenchOptions === 'function',
          supportsRun: typeof game.runBenchSegment === 'function',
        }
      })
      const info: BenchRunInfo = {
        ...runInfo,
        description:
          runInfo.description.segments.length > 0
            ? runInfo.description
            : { ...runInfo.description, segments: [DEFAULT_SEGMENT], quick: [DEFAULT_SEGMENT.id] },
      }

      const segments = selectSegments(info.description, opts.quick)
      const globalOptions: BenchOptions = {
        gizmos: false,
        ...(opts.preset ? { preset: opts.preset } : {}),
        ...(opts.shadowq ? { shadowq: opts.shadowq } : {}),
      }
      if (info.supportsOptions) await setBenchOptions(page, globalOptions)

      console.log(
        `[bench] ${opts.slug} backend=${info.backend} segments=${segments.length}${opts.quick ? ' (quick)' : ''}${opts.webgpu ? ' (webgpu requested)' : ''}`,
      )

      const results: BenchReportSegment[] = []
      for (const segment of segments) {
        const stats = await runSegment(page, segment, info, globalOptions)
        // Prefer the state the game captured at the segment's last tick: `runBenchSegment` restores
        // its pre-bench world in `finally`, so a live read here would record the restored tick 0.
        const finalState =
          stats.finalState ?? (await page.evaluate(() => window.__GAME__?.getState() ?? {}))
        results.push({ ...stats, finalState })
        console.log(
          `[bench] ${segment.id}: ${stats.ticks} ticks, ${stats.avgFps.toFixed(1)} avg fps, p99 ${stats.p99Ms.toFixed(2)} ms, sim ${Math.round(stats.simAvgUs)} µs avg`,
        )
      }

      const bridgeErrors = await page.evaluate(() => window.__GAME__?.getErrors() ?? [])
      const report: BenchReport = {
        slug: opts.slug,
        name: info.description.name,
        backend: info.backend,
        requestedWebgpu: opts.webgpu,
        quick: opts.quick,
        mobile: opts.mobile,
        url: targetUrl,
        startedAt,
        finishedAt: new Date().toISOString(),
        render: { rs: opts.rs, shadowq: opts.shadowq, preset: opts.preset },
        segments: results,
        errors: { console: consoleErrors, page: pageErrors, bridge: bridgeErrors },
      }

      const outFile = resolveOutFile(opts.out, opts.slug)
      mkdirSync(dirname(outFile), { recursive: true })
      writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8')

      console.log(`\n${formatTable(results)}\n`)
      if (!info.supportsRun) {
        console.log(
          '[bench] note: sim µs for fallback segments is synchronous step CPU time (sim + render submission).',
        )
      }
      console.log(`[bench] report -> ${relative(ROOT, outFile)}`)

      if (consoleErrors.length > 0 || pageErrors.length > 0 || bridgeErrors.length > 0) {
        throw new Error(
          `Runtime errors detected:\n` +
            `  console: ${JSON.stringify(consoleErrors)}\n` +
            `  page: ${JSON.stringify(pageErrors)}\n` +
            `  bridge: ${JSON.stringify(bridgeErrors)}`,
        )
      }
    } finally {
      await browser.close()
    }
  } finally {
    if (server) await server.close()
  }
}

main().catch((err) => {
  console.error('[bench] FAILED:', err)
  process.exit(1)
})
