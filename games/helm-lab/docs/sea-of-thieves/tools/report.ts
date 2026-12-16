// Recompute the tables and sensitivity checks in chapter 16.
import { join } from 'node:path'
import {
  cameras,
  hours,
  hulls,
  median,
  type Observation,
  parse,
  scenarios,
  sizes,
} from './study-data.ts'

const data = (name: string) => Bun.file(join(import.meta.dir, '../data', name)).text()
const main = parse(await data('pennants.csv'))
const repeat = parse(await data('brigantine-repeat.csv'), 'repeat')
const control = parse(await data('stowed-control.csv'), 'control')
function group(sample: Observation[]) {
  const counts = sample.map((r) => r.delta24)
  return {
    n: sample.length,
    zero8: sample.filter((r) => !r.delta8).length,
    zero24: sample.filter((r) => !r.delta24).length,
    zero48: sample.filter((r) => !r.delta48).length,
    min: Math.min(...counts),
    median: median(counts),
    max: Math.max(...counts),
    areaPercent: median(sample.map((r) => (100 * r.delta24) / (r.width * r.height))).toFixed(3),
    largest: median(sample.map((r) => r.largest24)),
    width: median(sample.map((r) => r.boxWidth)),
    height: median(sample.map((r) => r.boxHeight)),
  }
}
for (const camera of cameras) {
  const views = main.filter((s) => s.camera === camera)
  console.log(camera)
  console.table(
    Object.fromEntries([
      ['all', group(views)],
      ...hulls.map((h) => [h, group(views.filter((s) => s.hull === h))]),
      ...sizes.map(([w]) => [String(w), group(views.filter((s) => s.width === w))]),
      ...hours.map((h) => [`${h}h`, group(views.filter((s) => s.hour === h))]),
      ...scenarios.map((id) => [id, group(views.filter((s) => s.scenario === id))]),
    ]),
  )
}
const key = (r: Observation) => [r.hull, r.camera, r.hour, r.width, r.scenario].join('/')
const lookup = new Map(main.map((r) => [key(r), r]))
console.log('Stowed control', group(control))
console.log('Largest control region', Math.max(...control.map((r) => r.largest24)))
console.log(
  'Broadside control observations above zero',
  control.filter((r) => r.camera === 'broadside' && r.delta24 > 0).map(key),
)
const differences = repeat.map((r) => {
  const other = lookup.get(key(r))
  if (!other) throw new Error('Repeat without a match')
  return {
    abs: Math.abs(other.delta24 - r.delta24),
    changed: (r.delta24 === 0) !== (other.delta24 === 0),
  }
})
const noise = main.map((r) => r.repeatNoise)
console.log({
  medianDrift: median(noise),
  maxDrift: Math.max(...noise),
  maxDriftPercent: Math.max(...main.map((r) => (100 * r.repeatNoise) / (r.width * r.height))),
  matched: differences.length,
  identical: differences.filter((d) => d.abs === 0).length,
  medianChange: median(differences.map((d) => d.abs)),
  maxChange: Math.max(...differences.map((d) => d.abs)),
  classificationChanges: differences.filter((d) => d.changed).length,
})
