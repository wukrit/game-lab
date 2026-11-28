import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const GAMES_DIR = resolve(ROOT, 'games')

function parseFlag(args: string[], name: string, fallback: string): string {
  const idx = args.indexOf(name)
  return (idx !== -1 ? args[idx + 1] : undefined) ?? fallback
}

function getTailscaleDnsName(): string {
  const proc = Bun.spawnSync(['tailscale', 'status', '--json'], {
    stdout: 'pipe',
    stderr: 'pipe',
  })
  if (proc.exitCode !== 0) {
    throw new Error(
      `tailscale status failed: ${proc.stderr.toString().trim() || 'ensure Tailscale is running and logged in'}`,
    )
  }
  const parsed = JSON.parse(proc.stdout.toString()) as {
    Self?: { DNSName?: string }
  }
  const dnsName = parsed.Self?.DNSName?.replace(/\.$/, '')
  if (!dnsName) {
    throw new Error(
      'Tailscale MagicDNS name not found. Enable MagicDNS + HTTPS in Tailscale admin.',
    )
  }
  return dnsName
}

function listGames(): string[] {
  if (!existsSync(GAMES_DIR)) return []
  return readdirSync(GAMES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(resolve(GAMES_DIR, d.name, 'index.html')))
    .map((d) => d.name)
    .sort()
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const httpsPort = parseFlag(args, '--port', '8444')
  const vitePort = parseFlag(args, '--vite-port', '5173')
  const dryRun = args.includes('--dry-run')

  const dnsName = getTailscaleDnsName()
  const origin = httpsPort === '443' ? `https://${dnsName}` : `https://${dnsName}:${httpsPort}`
  const games = listGames()

  console.log(`\n[dev:mobile] Tailscale HTTPS origin: ${origin}/`)
  console.log(
    '[dev:mobile] HTTPS enables real WebGPU (navigator.gpu) on iOS Safari & Android Chrome.',
  )
  if (games.length > 0) {
    console.log('[dev:mobile] Direct game URLs:')
    for (const slug of games) {
      console.log(`  - ${origin}/games/${slug}/`)
    }
  }
  console.log('')

  if (dryRun) {
    console.log(
      `[dev:mobile] Dry run complete. Would run:\n` +
        `  vite --port ${vitePort} (LAB_TAILSCALE_HOST=${dnsName}, LAB_TAILSCALE_PORT=${httpsPort})\n` +
        `  tailscale serve --bg --https=${httpsPort} http://127.0.0.1:${vitePort}`,
    )
    return
  }

  const serveProc = Bun.spawnSync(
    ['tailscale', 'serve', '--bg', `--https=${httpsPort}`, `http://127.0.0.1:${vitePort}`],
    { stdout: 'inherit', stderr: 'inherit' },
  )
  if (serveProc.exitCode !== 0) {
    console.error(
      `[dev:mobile] Failed to start tailscale serve on :${httpsPort}.\n` +
        'If this is your first time, enable HTTPS certificates in your Tailscale admin console.',
    )
    process.exit(serveProc.exitCode)
  }

  const vite = Bun.spawn(['bunx', 'vite', '--port', vitePort, '--strictPort'], {
    cwd: ROOT,
    stdout: 'inherit',
    stderr: 'inherit',
    env: {
      ...process.env,
      LAB_TAILSCALE_HOST: dnsName,
      LAB_TAILSCALE_PORT: httpsPort,
    },
  })

  let cleaning = false
  const cleanup = () => {
    if (cleaning) return
    cleaning = true
    console.log(`\n[dev:mobile] Stopping tailscale serve on :${httpsPort}...`)
    Bun.spawnSync(['tailscale', 'serve', `--https=${httpsPort}`, '--set-path=/', 'off'], {
      stdout: 'ignore',
      stderr: 'ignore',
    })
    vite.kill()
  }

  process.on('SIGINT', () => {
    cleanup()
    process.exit(0)
  })
  process.on('SIGTERM', () => {
    cleanup()
    process.exit(0)
  })

  const exitCode = await vite.exited
  cleanup()
  process.exit(exitCode)
}

main().catch((err) => {
  console.error('[dev:mobile] ERROR:', err instanceof Error ? err.message : err)
  process.exit(1)
})
