import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { zipSync } from 'fflate'
import { build } from 'vite'

const ROOT = resolve(import.meta.dirname, '..')
const GAMES_DIR = resolve(ROOT, 'games')
const EXPORTS_DIR = resolve(ROOT, 'exports')

function collectFiles(dir: string): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      files.push(...collectFiles(full))
    } else {
      files.push(full)
    }
  }
  return files
}

async function main(): Promise<void> {
  const slug = process.argv[2]
  if (!slug) {
    console.error('Usage: bun run export-game <slug>')
    process.exit(1)
  }

  const gameDir = resolve(GAMES_DIR, slug)
  const entryHtml = resolve(gameDir, 'index.html')
  if (!existsSync(entryHtml)) {
    console.error(`Game not found: ${entryHtml}`)
    process.exit(1)
  }

  const outDir = resolve(EXPORTS_DIR, slug)
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })

  await build({
    configFile: false,
    root: gameDir,
    base: './',
    resolve: {
      dedupe: ['three'],
    },
    build: {
      target: 'esnext',
      outDir,
      emptyOutDir: true,
      rollupOptions: {
        input: entryHtml,
      },
    },
  })

  const entries: Record<string, Uint8Array> = {}
  for (const file of collectFiles(outDir)) {
    const relPath = relative(outDir, file).replaceAll('\\', '/')
    entries[relPath] = new Uint8Array(readFileSync(file))
  }

  const zipPath = resolve(EXPORTS_DIR, `${slug}.zip`)
  writeFileSync(zipPath, zipSync(entries, { level: 6 }))
  console.log(`[export-game] Built standalone bundle at exports/${slug}/ and exports/${slug}.zip`)
}

main().catch((err) => {
  console.error('[export-game] FAILED:', err)
  process.exit(1)
})
