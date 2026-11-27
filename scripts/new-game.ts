import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const TEMPLATES_DIR = resolve(ROOT, 'templates')
const GAMES_DIR = resolve(ROOT, 'games')
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function toTitle(slug: string): string {
  return slug
    .split('-')
    .map((part) => (part[0] ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ')
}

function walkFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      results.push(...walkFiles(full))
    } else {
      results.push(full)
    }
  }
  return results
}

function main(): void {
  const args = process.argv.slice(2)
  const slug = args.find((a) => !a.startsWith('-'))
  const templateFlagIdx = args.indexOf('--template')
  const template = (templateFlagIdx !== -1 ? args[templateFlagIdx + 1] : undefined) ?? 'minimal-3d'
  const skipInstall = args.includes('--no-install')

  if (!slug || !SLUG_RE.test(slug)) {
    console.error(
      'Usage: bun run new-game <kebab-case-slug> [--template minimal-3d|action-physics|shader-tsl]',
    )
    process.exit(1)
  }

  const templateDir = resolve(TEMPLATES_DIR, template)
  if (!existsSync(templateDir)) {
    const available = readdirSync(TEMPLATES_DIR).join(', ')
    console.error(`Unknown template "${template}". Available: ${available}`)
    process.exit(1)
  }

  const targetDir = resolve(GAMES_DIR, slug)
  if (existsSync(targetDir)) {
    console.error(`Game "${slug}" already exists at ${targetDir}`)
    process.exit(1)
  }

  const title = toTitle(slug)
  cpSync(templateDir, targetDir, { recursive: true })

  for (const file of walkFiles(targetDir)) {
    const content = readFileSync(file, 'utf8')
    const replaced = content.replaceAll('__SLUG__', slug).replaceAll('__TITLE__', title)
    if (replaced !== content) {
      writeFileSync(file, replaced, 'utf8')
    }
  }

  console.log(`Created games/${slug} from template "${template}".`)

  if (!skipInstall) {
    console.log('Linking workspace dependencies via bun install...')
    const proc = Bun.spawnSync(['bun', 'install'], {
      cwd: ROOT,
      stdio: ['inherit', 'inherit', 'inherit'],
    })
    if (proc.exitCode !== 0) {
      process.exit(proc.exitCode)
    }
  }

  console.log(
    `\nNext steps:\n  bun run dev\n  Open http://localhost:5173/games/${slug}/\n  bun run smoke ${slug}`,
  )
}

main()
