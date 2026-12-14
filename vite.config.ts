import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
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

const COMPRESSIBLE_RE =
  /(?:\.(?:m?js|ts|tsx|css|html|json|svg|glb|wasm)(?:\?|$)|^\/node_modules\/\.vite\/deps\/)/
const INLINE_SOURCEMAP_MARKER = Buffer.from('\n//# sourceMappingURL=data:')

function devMobileOptimizePlugin(): Plugin {
  return {
    name: 'game-lab-dev-mobile-optimize',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? ''
        if (url === '/favicon.ico') {
          res.statusCode = 204
          res.end()
          return
        }
        const acceptEncoding = String(req.headers['accept-encoding'] ?? '')
        if (
          req.method !== 'GET' ||
          !acceptEncoding.includes('gzip') ||
          !COMPRESSIBLE_RE.test(url)
        ) {
          return next()
        }

        const isPrebundledDep = url.startsWith('/node_modules/.vite/deps/')
        const chunks: Buffer[] = []
        const origWriteHead = res.writeHead.bind(res)
        const origWrite = res.write.bind(res)
        const origEnd = res.end.bind(res)

        res.writeHead = ((
          statusCode: number,
          statusMessageOrHeaders?: unknown,
          maybeHeaders?: unknown,
        ) => {
          res.statusCode = statusCode
          const hdrs =
            typeof statusMessageOrHeaders === 'string' ? maybeHeaders : statusMessageOrHeaders
          if (hdrs && typeof hdrs === 'object' && !Array.isArray(hdrs)) {
            for (const [k, v] of Object.entries(hdrs as Record<string, unknown>)) {
              if (v !== undefined) res.setHeader(k, v as string | number | readonly string[])
            }
          }
          return res
        }) as typeof res.writeHead

        res.write = ((chunk: unknown, encoding?: unknown, cb?: unknown) => {
          if (chunk !== undefined && chunk !== null) {
            chunks.push(
              Buffer.isBuffer(chunk)
                ? chunk
                : Buffer.from(
                    String(chunk),
                    typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8',
                  ),
            )
          }
          if (typeof encoding === 'function') (encoding as () => void)()
          else if (typeof cb === 'function') (cb as () => void)()
          return true
        }) as typeof res.write

        res.end = ((chunk?: unknown, encoding?: unknown, cb?: unknown) => {
          if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
            chunks.push(
              Buffer.isBuffer(chunk)
                ? chunk
                : Buffer.from(
                    String(chunk),
                    typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8',
                  ),
            )
          }
          const done =
            typeof chunk === 'function'
              ? (chunk as () => void)
              : typeof encoding === 'function'
                ? (encoding as () => void)
                : typeof cb === 'function'
                  ? (cb as () => void)
                  : undefined

          res.writeHead = origWriteHead
          res.write = origWrite
          res.end = origEnd

          const alreadyEncoded = res.getHeader('content-encoding') !== undefined
          let body = Buffer.concat(chunks)
          if (res.statusCode !== 200 || alreadyEncoded || body.length < 1024) {
            return origEnd(body, done)
          }

          // Third-party pre-bundled deps (Rapier 4 MB + Three 4 MB) inline 15+ MB of base64
          // sourcemaps that choke cellular/Tailscale mobile loads; strip only those maps.
          if (isPrebundledDep) {
            const markerAt = body.lastIndexOf(INLINE_SOURCEMAP_MARKER)
            if (markerAt > 0) {
              body = body.subarray(0, markerAt)
            }
          }

          const compressed = gzipSync(body, { level: 6 })
          res.removeHeader('content-length')
          res.setHeader('Content-Encoding', 'gzip')
          res.setHeader('Content-Length', String(compressed.length))
          const existingVary = String(res.getHeader('vary') ?? '')
          if (!existingVary.toLowerCase().includes('accept-encoding')) {
            res.setHeader(
              'Vary',
              existingVary.length > 0 ? `${existingVary}, Accept-Encoding` : 'Accept-Encoding',
            )
          }
          return origEnd(compressed, done)
        }) as typeof res.end

        next()
      })
    },
  }
}

function clientLogPlugin(): Plugin {
  return {
    name: 'game-lab-client-log',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? ''
        const start = Date.now()
        res.on('finish', () => {
          const ms = Date.now() - start
          if (res.statusCode >= 400 || ms > 3000) {
            console.log(`[http-warn] ${res.statusCode} ${ms}ms ${req.method} ${url}`)
          }
        })
        next()
      })
      server.middlewares.use('/__client-log', (req, res, next) => {
        if (req.method !== 'POST') return next()
        let body = ''
        req.on('data', (chunk: Buffer) => {
          if (body.length < 4096) body += chunk.toString('utf8')
        })
        req.on('end', () => {
          const line = body.trim().slice(0, 2000)
          if (line.length > 0) {
            console.log(`[client-log] ${line}`)
          }
          res.statusCode = 204
          res.end()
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
  plugins: [tuningPersistPlugin(), devMobileOptimizePlugin(), clientLogPlugin()],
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
