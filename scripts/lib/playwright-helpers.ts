import { existsSync } from 'node:fs'
import { type Browser, chromium, type Page } from 'playwright'

export const HEADLESS_WEBGL_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-dev-shm-usage',
]

function resolveChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  }
  const bundled = chromium.executablePath()
  if (bundled && existsSync(bundled)) {
    return undefined
  }
  for (const candidate of [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ]) {
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

export async function launchSmokeBrowser(extraArgs: string[] = []): Promise<Browser> {
  const executablePath = resolveChromiumExecutable()
  const needsShortTmp =
    process.platform === 'linux' && (process.env.TMPDIR ?? '').length > 40 && existsSync('/tmp')
  return chromium.launch({
    headless: true,
    executablePath,
    args: [...HEADLESS_WEBGL_ARGS, ...extraArgs],
    env: needsShortTmp ? { ...process.env, TMPDIR: '/tmp' } : undefined,
  })
}

export interface PixelCheckResult {
  width: number
  height: number
  meanLuminance: number
  variance: number
  nonBlank: boolean
}

/**
 * Samples the composited PNG screenshot (taken by Playwright) via an offscreen 2D canvas
 * in-page so we verify real GPU output without requiring `preserveDrawingBuffer: true`.
 */
export async function checkCanvasPixels(
  page: Page,
  screenshotPng: Buffer,
): Promise<PixelCheckResult> {
  const base64 = screenshotPng.toString('base64')
  return page.evaluate(async (pngBase64: string) => {
    const canvas = document.querySelector('canvas')
    if (!canvas) {
      throw new Error('No <canvas> element found on page')
    }
    const img = new Image()
    img.src = `data:image/png;base64,${pngBase64}`
    await img.decode()

    const sampleW = 64
    const sampleH = 36
    const offscreen = document.createElement('canvas')
    offscreen.width = sampleW
    offscreen.height = sampleH
    const ctx = offscreen.getContext('2d')
    if (!ctx) {
      throw new Error('Failed to create 2D sampling context')
    }
    ctx.drawImage(img, 0, 0, sampleW, sampleH)
    const { data } = ctx.getImageData(0, 0, sampleW, sampleH)

    let sum = 0
    let sumSq = 0
    const count = sampleW * sampleH
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0
      const g = data[i + 1] ?? 0
      const b = data[i + 2] ?? 0
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
      sum += lum
      sumSq += lum * lum
    }
    const mean = sum / count
    const variance = sumSq / count - mean * mean

    return {
      width: canvas.width,
      height: canvas.height,
      meanLuminance: Number(mean.toFixed(2)),
      variance: Number(variance.toFixed(2)),
      nonBlank: canvas.width > 0 && canvas.height > 0 && mean > 2 && variance > 1,
    }
  }, base64)
}
