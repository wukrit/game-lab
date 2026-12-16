import { join, resolve } from 'node:path'
import { buildAtlas } from '../../research/build.ts'

const source = resolve(import.meta.dir, '..')
const results = await Promise.all(
  ['turn', 'straight'].map(async (key) => {
    const data = await Bun.file(join(source, 'data', `${key}.csv`)).text()
    const times = data
      .trim()
      .split('\n')
      .slice(1)
      .map((line) => {
        const [hull, seed, sky, route, time] = line.split(',')
        return { hull, seed, sky, route, time: Number(time) }
      })
    const samples = new Set(
      times.map(({ hull, seed, sky, route }) => [hull, seed, sky, route].join('/')),
    )
    if (
      samples.size !== 108 ||
      times.length !== 108 ||
      times.some((r) => !(r.time > 0 && r.time < 360))
    )
      throw new Error(`Incomplete passage dataset ${key}`)
    return times
  }),
)

await buildAtlas({
  source,
  title: 'Sid Meier’s Pirates!',
  footer: 'PIRATES!',
  name: 'Helm-Lab-Pirates-Research',
  destination: 'helm-lab-research',
  csv: 'Helm-Lab-Features.csv',
  bundle: 'Helm-Lab-Research.zip',
  features: 101,
  hints: 'Try “crew”, “Middelburg”, “shelter” or “3h04m”.',
  group: (n) =>
    n < 12
      ? 'Mechanics'
      : n < 14
        ? 'Editions and footage'
        : n < 15
          ? 'Helm Lab'
          : n < 17
            ? 'Evidence'
            : 'Planning',
  results,
})
