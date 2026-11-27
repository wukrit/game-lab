import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Ajv from 'ajv'

const ROOT = resolve(import.meta.dirname, '..')
const GAMES_DIR = resolve(ROOT, 'games')
const SCHEMA_PATH = resolve(ROOT, 'schemas', 'game.schema.json')

const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'))
const ajv = new Ajv({ allErrors: true })
const validate = ajv.compile(schema)

const REQUIRED_FILES = ['game.json', 'GAME.md', 'index.html', 'package.json', 'src/main.ts']

let failures = 0
let checked = 0

if (existsSync(GAMES_DIR)) {
  for (const entry of readdirSync(GAMES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    checked += 1
    const slug = entry.name
    const dir = resolve(GAMES_DIR, slug)

    for (const rel of REQUIRED_FILES) {
      if (!existsSync(resolve(dir, rel))) {
        console.error(`[check-games] games/${slug}: missing required file ${rel}`)
        failures += 1
      }
    }

    const manifestPath = resolve(dir, 'game.json')
    if (!existsSync(manifestPath)) continue

    let manifest: Record<string, unknown>
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>
    } catch (err) {
      console.error(`[check-games] games/${slug}/game.json: invalid JSON (${err})`)
      failures += 1
      continue
    }

    if (!validate(manifest)) {
      console.error(`[check-games] games/${slug}/game.json failed schema validation:`)
      for (const issue of validate.errors ?? []) {
        console.error(`  - ${issue.instancePath || '(root)'} ${issue.message}`)
      }
      failures += 1
    }

    if (manifest.slug !== slug) {
      console.error(
        `[check-games] games/${slug}/game.json: slug "${String(manifest.slug)}" must match folder name "${slug}"`,
      )
      failures += 1
    }
  }
}

if (failures > 0) {
  console.error(`[check-games] Failed with ${failures} error(s).`)
  process.exit(1)
}

console.log(`[check-games] OK (${checked} game(s) verified).`)
