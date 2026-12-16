// Run against an existing Vite dev URL. Reads the game canvas only, excluding HTML overlays.
// bun games/helm-lab/docs/sea-of-thieves/tools/pennant-study.ts http://localhost:5173 > results.csv
import { join } from 'node:path'
import type { GameBridge } from '../../../../../packages/core/src/bridge.ts'
import { launchSmokeBrowser } from '../../../../../scripts/lib/playwright-helpers.ts'

import { cameras, header, hulls, scenarios, sizes, hours as standardHours } from './study-data.ts'

const base = process.argv[2]
if (!base) throw new Error('Supply the origin of the running game lab')
const quick = process.argv.includes('--quick')
const control = process.argv.includes('--control')
const plates = process.argv.includes('--plates')
if (plates && (!quick || control || process.argv.length !== 5))
  throw new Error('Use --quick --plates without other options')
// Each hull and hour starts with a new page. Run one at a time on slower hosts.
const hourArg = process.argv.find((arg) => arg.startsWith('--hour='))?.slice(7)
if (hourArg !== undefined && !['12', '22'].includes(hourArg))
  throw new Error('Use --hour=12 or --hour=22')
const hours = hourArg !== undefined ? [Number(hourArg)] : quick ? [12] : standardHours
const widthArg = process.argv.find((arg) => arg.startsWith('--width='))?.slice(8)
const requested = widthArg === undefined ? sizes : sizes.filter(([w]) => w === Number(widthArg))
if (!requested.length) throw new Error('Use --width=390, --width=320 or --width=844')
const subset = process.argv.slice(3).find((arg) => !arg.startsWith('--'))
if (subset && !hulls.includes(subset)) throw new Error('Select a valid hull')
const browser = await launchSmokeBrowser()
try {
  console.error('Chromium', browser.version())
  console.log(header)
  for (const hull of subset ? [subset] : quick ? ['sloop'] : hulls) {
    for (const hour of hours) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
        ignoreHTTPSErrors: true,
      })
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.addInitScript(() => {
        localStorage.setItem('helm-lab:two-shores', 'stowed')
        localStorage.setItem('helm-lab:music', 'off')
      })
      const url = new URL('/games/helm-lab/', base)
      url.search = `forceWebGL=1&paused=1&touch=1&seed=42&weather=clear&rs=1&hour=${hour}&preset=${hull}`
      await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 60000 })
      await page.waitForFunction(() => window.__GAME__ !== undefined, undefined, { timeout: 60000 })
      await page.evaluate(async () => await window.__GAME__?.ready)
      for (const [width, height] of quick ? requested.slice(0, 1) : requested) {
        await page.setViewportSize({ width, height })
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        )
        for (const scenario of quick ? scenarios.slice(0, 1) : scenarios) {
          await page.evaluate(async (scenario) => {
            const game = window.__GAME__ as GameBridge
            await game.reset({ scenario, seed: 42 })
            game.step(1)
          }, scenario)
          for (const camera of cameras) {
            const result = await page.evaluate(
              ({ hull, scenario, camera, width, height, control, plates, hour }) => {
                const game = window.__GAME__ as GameBridge
                const canvas = document.querySelector<HTMLCanvasElement>(
                  'canvas[data-engine],canvas',
                )
                if (!canvas || canvas.width !== width || canvas.height !== height)
                  throw new Error(
                    'Check render size ' +
                      canvas?.width +
                      'x' +
                      canvas?.height +
                      ' vs ' +
                      width +
                      'x' +
                      height,
                  )
                const src = document.createElement('canvas')
                src.width = width
                src.height = height
                const ctx = src.getContext('2d', { willReadFrequently: true })
                if (!ctx) throw new Error('Missing readback context')
                const tick = game.getState().tick
                function click(sel: string) {
                  const button = document.querySelector<HTMLElement>(sel)
                  if (!button) throw new Error(`Missing ${sel}`)
                  button.click()
                }
                function toggle() {
                  click('#chart-trigger')
                  click('#nautical-chart [data-tab="hunt"]')
                  if (!control) click('#nautical-chart [data-do="pennant"]')
                  click('#nautical-chart .chart-leave')
                }
                const shot = (flying: boolean) => {
                  game.setCameraView(camera)
                  const state = game.getState()
                  const gift = state.voyage as { pennantFlying: boolean; chartOpen: boolean }
                  const weather = state.weather as { hour: number; mode: string }
                  if (
                    weather.hour !== hour ||
                    weather.mode !== 'clear' ||
                    !state.paused ||
                    state.tick !== tick ||
                    state.camera !== camera ||
                    state.scenario !== scenario ||
                    state.preset !== hull ||
                    gift.chartOpen ||
                    gift.pennantFlying !== flying ||
                    game.backend !== 'webgl2'
                  )
                    throw new Error(JSON.stringify(state))
                  ctx.drawImage(canvas, 0, 0)
                  return ctx.getImageData(0, 0, width, height).data
                }
                // Read immediately after the bridge redraw, before the drawing buffer is discarded.
                game.setCameraView(camera)
                const a = shot(false)
                const stowed = plates ? src.toDataURL('image/webp', 0.94) : ''
                toggle()
                const b = shot(!control)
                const flying = plates ? src.toDataURL('image/webp', 0.94) : ''
                const c = shot(!control)
                toggle()
                const d = shot(false)
                const size = width * height
                const mask = new Uint8Array(size)
                let low = 0,
                  mid = 0,
                  high = 0,
                  noise = 0
                let min = 255,
                  max = 0
                for (let p = 0; p < size; p++) {
                  let drift = 0,
                    delta = 0
                  for (let i = p * 4; i < p * 4 + 3; i++) {
                    const aa = a[i] ?? 0,
                      bb = b[i] ?? 0,
                      cc = c[i] ?? 0,
                      dd = d[i] ?? 0
                    drift = Math.max(drift, Math.abs(aa - dd), Math.abs(bb - cc))
                    delta = Math.max(delta, Math.min(Math.abs(aa - bb), Math.abs(dd - cc)))
                    if (i % 4 === 1) {
                      min = Math.min(min, aa)
                      max = Math.max(max, aa)
                    }
                  }
                  if (drift > 3) {
                    noise++
                    continue
                  }
                  if (delta >= 8) low++
                  if (delta >= 24) {
                    mask[p] = 1
                    mid++
                  }
                  if (delta >= 48) high++
                }
                if (max - min < 32) throw new Error('Blank canvas')
                let largest = 0,
                  w = 0,
                  h = 0
                for (let p = 0; p < size; p++) {
                  if (!mask[p]) continue
                  const stack = [p]
                  mask[p] = 0
                  let x0: number = width,
                    x1 = 0,
                    y0: number = height,
                    y1 = 0,
                    n = 0
                  while (stack.length) {
                    const i = stack.pop() as number
                    const x = i % width,
                      y = Math.floor(i / width)
                    n++
                    x0 = Math.min(x0, x)
                    x1 = Math.max(x1, x)
                    y0 = Math.min(y0, y)
                    y1 = Math.max(y1, y)
                    for (let v = Math.max(y - 1, 0); v <= Math.min(height - 1, y + 1); v++) {
                      for (let u = Math.max(x - 1, 0); u <= Math.min(width - 1, x + 1); u++) {
                        const k = v * width + u
                        if (mask[k]) {
                          stack.push(k)
                          mask[k] = 0
                        }
                      }
                    }
                  }
                  if (n > largest) {
                    largest = n
                    w = x1 - x0 + 1
                    h = y1 - y0 + 1
                  }
                }
                return { data: [tick, low, mid, high, largest, w, h, noise], stowed, flying }
              },
              { hull, scenario, camera, width, height, control, plates, hour },
            )
            console.log([hull, hour, width, height, scenario, camera, ...result.data].join(','))
            if (plates)
              for (const state of ['stowed', 'flying'] as const) {
                const url = result[state]
                if (!url.startsWith('data:image/webp;base64,')) throw new Error('Expected WebP')
                await Bun.write(
                  join(import.meta.dir, '../data/views', `${camera}-${state}.webp`),
                  Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'),
                )
              }
          }
        }
      }
      errors.push(...(await page.evaluate(() => window.__GAME__?.getErrors() ?? [])))
      await page.close()
      if (errors.length) throw new Error(errors.join('\n'))
    }
  }
} finally {
  await browser.close()
}
