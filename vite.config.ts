import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'

const ROOT = import.meta.dirname
const GAMES_DIR = resolve(ROOT, 'games')
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function discoverGameEntries(): Record<string, string> {
  const entries: Record<string, string> = {
    main: resolve(ROOT, 'index.html'),
  }
  if (!existsSync(GAMES_DIR)) return entries

  for (const dir of readdirSync(GAMES_DIR, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    const html = resolve(GAMES_DIR, dir.name, 'index.html')
    if (existsSync(html)) {
      entries[`games/${dir.name}`] = html
    }
  }
  return entries
}

function tuningPersistPlugin(): Plugin {
  return {
    name: 'game-lab-tuning-persist',
    configureServer(server) {
      server.middlewares.use('/__tuning/', (req, res, next) => {
        if (req.method !== 'POST') return next()
        const slug = (req.url ?? '').replace(/^\/+/, '').split('?')[0] ?? ''
        if (!SLUG_RE.test(slug)) {
          res.statusCode = 400
          res.end('Invalid game slug')
          return
        }
        const target = resolve(GAMES_DIR, slug, 'src', 'tuning.json')
        if (!existsSync(resolve(GAMES_DIR, slug, 'src'))) {
          res.statusCode = 404
          res.end('Game not found')
          return
        }
        let body = ''
        req.on('data', (chunk: Buffer) => {
          body += chunk.toString('utf8')
        })
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body)
            writeFileSync(target, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8')
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ ok: true }))
          } catch (err) {
            res.statusCode = 400
            res.end(err instanceof Error ? err.message : 'Invalid JSON')
          }
        })
      })
    },
  }
}

const tailscaleHost = process.env.LAB_TAILSCALE_HOST
const tailscalePort = Number.parseInt(process.env.LAB_TAILSCALE_PORT ?? '8444', 10)

export default defineConfig({
  root: ROOT,
  appType: 'mpa',
  resolve: {
    dedupe: ['three'],
  },
  plugins: [tuningPersistPlugin()],
  build: {
    target: 'esnext',
    rollupOptions: {
      input: discoverGameEntries(),
    },
  },
  server: {
    host: true,
    port: 5173,
    strictPort: false,
    allowedHosts: ['.ts.net', 'localhost', '127.0.0.1'],
    hmr: tailscaleHost
      ? {
          protocol: 'wss',
          host: tailscaleHost,
          clientPort: Number.isFinite(tailscalePort) ? tailscalePort : 8443,
        }
      : undefined,
  },
})
