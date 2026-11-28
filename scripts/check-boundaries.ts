import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const IMPORT_RE =
  /(?:import\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?|export\s+(?:[\s\S]*?\s+from\s+)?|import\s*\(\s*)['"]([^'"]+)['"]/g

function collectTsFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      files.push(...collectTsFiles(full))
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      files.push(full)
    }
  }
  return files
}

function getImports(file: string): Array<{ spec: string; line: number }> {
  const text = readFileSync(file, 'utf8')
  const matches: Array<{ spec: string; line: number }> = []
  for (const match of text.matchAll(IMPORT_RE)) {
    const spec = match[1]
    if (!spec) continue
    const index = match.index ?? 0
    const line = text.slice(0, index).split('\n').length
    matches.push({ spec, line })
  }
  return matches
}

const errors: string[] = []

// 1. gallery/ must never import games/*/src
for (const file of collectTsFiles(resolve(ROOT, 'gallery'))) {
  for (const { spec, line } of getImports(file)) {
    if (spec.includes('games/') && spec.includes('/src')) {
      errors.push(`${relative(ROOT, file)}:${line} gallery must not import game source (${spec})`)
    }
  }
}

// 2. packages/ must never import games/ or gallery/
for (const file of collectTsFiles(resolve(ROOT, 'packages'))) {
  for (const { spec, line } of getImports(file)) {
    if (spec.includes('/games/') || spec.includes('/gallery/') || spec.startsWith('@lab/game-')) {
      errors.push(
        `${relative(ROOT, file)}:${line} package must not import games or gallery (${spec})`,
      )
    }
  }
}

// 3. games/<slug>/ rules
const gamesDir = resolve(ROOT, 'games')
if (existsSync(gamesDir)) {
  for (const entry of readdirSync(gamesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const slug = entry.name
    const gameRoot = resolve(gamesDir, slug)

    for (const file of collectTsFiles(gameRoot)) {
      const rel = relative(ROOT, file)
      const norm = file.replaceAll('\\', '/')
      const isSim = norm.endsWith('/src/sim.ts') || norm.includes('/src/sim/')

      for (const { spec, line } of getImports(file)) {
        // Cross-game imports are forbidden
        if (spec.startsWith('@lab/game-') && spec !== `@lab/game-${slug}`) {
          errors.push(`${rel}:${line} cross-game import forbidden (${spec})`)
        }
        if (spec.startsWith('.')) {
          const resolved = resolve(file, '..', spec)
          const relResolved = relative(gamesDir, resolved)
          if (
            !relResolved.startsWith('..') &&
            !relResolved.startsWith(`${slug}/`) &&
            relResolved !== slug
          ) {
            errors.push(`${rel}:${line} relative cross-game import forbidden (${spec})`)
          }
        }
        // sim.ts must stay pure (no Three.js)
        if (isSim && (spec === 'three' || spec.startsWith('three/'))) {
          errors.push(`${rel}:${line} sim.ts must not import Three.js (${spec})`)
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error('[check-boundaries] Boundary violations found:')
  for (const err of errors) {
    console.error(`  - ${err}`)
  }
  process.exit(1)
}

console.log('[check-boundaries] OK.')
