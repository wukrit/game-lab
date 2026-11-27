import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import { checkCanvasPixels, launchSmokeBrowser } from './lib/playwright-helpers.ts'

const ROOT = resolve(import.meta.dirname, '..')
const GAMES_DIR = resolve(ROOT, 'games')
const SMOKE_OUT_DIR = resolve(ROOT, '.smoke')

interface SmokeOptions {
  slugs: string[]
  baseUrl?: string
  updateThumbnail: boolean
  mobile: boolean
}

function parseArgs(): SmokeOptions {
  const args = process.argv.slice(2)
  const all = args.includes('--all')
  const updateThumbnail = args.includes('--update-thumbnail')
  const mobile = args.includes('--mobile')
  const urlIdx = args.indexOf('--url')
  const baseUrl = urlIdx !== -1 ? args[urlIdx + 1] : undefined
  const explicitSlugs = args.filter(
    (a, idx) => !a.startsWith('-') && (urlIdx === -1 || idx !== urlIdx + 1),
  )

  let slugs = explicitSlugs
  if (all || slugs.length === 0) {
    slugs = existsSync(GAMES_DIR)
      ? readdirSync(GAMES_DIR, { withFileTypes: true })
          .filter((d) => d.isDirectory() && existsSync(resolve(GAMES_DIR, d.name, 'index.html')))
          .map((d) => d.name)
      : []
  }

  if (slugs.length === 0) {
    console.error('No games found to smoke test.')
    process.exit(1)
  }

  return { slugs, baseUrl, updateThumbnail, mobile }
}

async function smokeGame(
  baseUrl: string,
  slug: string,
  updateThumbnail: boolean,
  mobile: boolean,
): Promise<void> {
  const browser = await launchSmokeBrowser()
  const outDir = resolve(SMOKE_OUT_DIR, slug)
  mkdirSync(outDir, { recursive: true })

  const consoleErrors: string[] = []
  const pageErrors: string[] = []

  try {
    const context = await browser.newContext(
      mobile
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1280, height: 720 } },
    )
    const page = await context.newPage()

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text())
      }
    })
    page.on('response', (res) => {
      if (res.status() >= 400) {
        consoleErrors.push(`HTTP ${res.status()} ${res.url()}`)
      }
    })
    page.on('pageerror', (err) => {
      pageErrors.push(err.message)
    })

    const prefix = mobile ? 'mobile-' : ''
    const touchParam = mobile ? '&touch=1' : ''
    const targetUrl = `${baseUrl.replace(/\/$/, '')}/games/${slug}/?forceWebGL=1&seed=1&paused=1${touchParam}`
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 })

    // Wait for window.__GAME__.ready
    await page.waitForFunction(() => Boolean(window.__GAME__), { timeout: 20_000 })
    const info = await page.evaluate(async () => {
      const g = window.__GAME__
      if (!g) throw new Error('window.__GAME__ missing')
      await g.ready
      return {
        backend: g.backend,
        desc: g.describe(),
        initialState: g.getState(),
        initialMetrics: g.getMetrics(),
      }
    })

    // 1. Capture initial frame & assert non-blank pixels
    const initialShot = resolve(outDir, `${prefix}01-initial.png`)
    const initialPng = await page.screenshot({ path: initialShot })
    const pixelCheck = await checkCanvasPixels(page, initialPng)
    if (!pixelCheck.nonBlank) {
      throw new Error(
        `Canvas appears blank (meanLuminance=${pixelCheck.meanLuminance}, variance=${pixelCheck.variance})`,
      )
    }

    // 2. Step deterministically & capture stepped frame
    const steppedState = await page.evaluate(() => {
      const g = window.__GAME__
      if (!g) throw new Error('window.__GAME__ missing')
      return g.step(90, { KeyW: true })
    })
    const steppedShot = resolve(outDir, `${prefix}02-stepped.png`)
    await page.screenshot({ path: steppedShot })

    if (updateThumbnail && !mobile) {
      copyFileSync(steppedShot, resolve(GAMES_DIR, slug, 'thumbnail.png'))
    }

    // 3. Overview camera preset screenshot (if supported)
    if (info.desc.cameras.includes('overview')) {
      await page.evaluate(() => {
        window.__GAME__?.setCameraView('overview')
      })
      await page.screenshot({ path: resolve(outDir, `${prefix}03-overview.png`) })
    }

    // 4. 3x reset leak check
    const leakSamples = await page.evaluate(async () => {
      const g = window.__GAME__
      if (!g) throw new Error('window.__GAME__ missing')
      const samples: Array<{ geometries: number; textures: number }> = []
      for (let i = 0; i < 3; i++) {
        await g.reset({ seed: 1 })
        g.step(5)
        const m = g.getMetrics()
        samples.push({ geometries: m.geometries, textures: m.textures })
      }
      return samples
    })

    const bridgeErrors = await page.evaluate(() => window.__GAME__?.getErrors() ?? [])

    if (consoleErrors.length > 0 || pageErrors.length > 0 || bridgeErrors.length > 0) {
      throw new Error(
        `Runtime errors detected:\n` +
          `  console: ${JSON.stringify(consoleErrors)}\n` +
          `  page: ${JSON.stringify(pageErrors)}\n` +
          `  bridge: ${JSON.stringify(bridgeErrors)}`,
      )
    }

    const first = leakSamples[0]
    const last = leakSamples[leakSamples.length - 1]
    if (first && last && (last.geometries > first.geometries || last.textures > first.textures)) {
      throw new Error(
        `GPU memory leak detected across 3x reset: first=${JSON.stringify(first)} last=${JSON.stringify(last)}`,
      )
    }

    console.log(
      `[smoke] PASS games/${slug} (backend=${info.backend}, lum=${pixelCheck.meanLuminance}, var=${pixelCheck.variance}, tick=${String((steppedState as { tick?: unknown }).tick ?? '?')}, mem=${JSON.stringify(last)}) -> .smoke/${slug}/`,
    )
  } finally {
    await browser.close()
  }
}

async function main(): Promise<void> {
  const opts = parseArgs()
  let server: ViteDevServer | null = null
  let baseUrl = opts.baseUrl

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

    for (const slug of opts.slugs) {
      await smokeGame(baseUrl, slug, opts.updateThumbnail, opts.mobile)
    }
  } finally {
    if (server) {
      await server.close()
    }
  }
}

main().catch((err) => {
  console.error('[smoke] FAILED:', err)
  process.exit(1)
})
