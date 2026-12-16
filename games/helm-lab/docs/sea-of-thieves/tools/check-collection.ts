// Explore all reachable selections in the proposal, without reading browser storage.
import { deepEqual, equal, ok, strictEqual, throws } from 'node:assert/strict'
import {
  type Action,
  all,
  apply,
  deeds,
  items,
  loadRecord,
  owned,
  type RecordV1,
  slots,
} from './collection.ts'

const blank = loadRecord(null)
const stowed = loadRecord(null, 'stowed')
const flying = loadRecord(null, 'flying')
equal(flying.worn.pennant, 'shores')
equal(stowed.worn.pennant, null)
ok(owned(stowed, 'shores'))
deepEqual(apply(stowed, { earn: 'silver' }), stowed)
deepEqual(apply(blank, { earn: 'silver' }), flying)
throws(() => loadRecord(null, 'unknown'))

const broken = [
  'null',
  '{',
  '{}',
  JSON.stringify({ ...blank, version: 2 }),
  JSON.stringify({ ...blank, done: ['oil', 'oil'] }),
  JSON.stringify({ ...blank, done: ['other'] }),
  JSON.stringify({ ...blank, extra: 1 }),
  JSON.stringify({ ...blank, worn: { ...blank.worn, chart: 'coast' } }),
  JSON.stringify({ ...blank, worn: { ...blank.worn, pennant: 'alien' } }),
  JSON.stringify({ ...flying, worn: { ...blank.worn, chart: 'shores' } }),
]
for (const bad of broken) throws(() => loadRecord(bad, 'flying'))

const actions: Action[] = [
  ...deeds.map((earn) => ({ earn })),
  ...all.map((wear) => ({ wear })),
  ...slots.map((clear) => ({ clear })),
]
const queue: RecordV1[] = [blank]
const seen = new Set<string>()
let transitions = 0
for (const record of queue) {
  const before = JSON.stringify(record)
  if (seen.has(before)) continue
  seen.add(before)
  for (const action of actions) {
    transitions++
    const next = apply(record, action)
    equal(JSON.stringify(record), before)
    deepEqual(apply(next, action), next)
    deepEqual(loadRecord(JSON.stringify(next), 'flying'), next)
    const has = (d: (typeof deeds)[number]) => next.done.includes(d)
    equal(owned(next, 'home'), has('survey') && has('oil'))
    equal(owned(next, 'coast'), has('survey'))
    equal(owned(next, 'shores'), has('silver'))
    equal(owned(next, 'lights'), has('oil'))
    if ('earn' in action) {
      for (const d of deeds) equal(has(d), record.done.includes(d) || d === action.earn)
      if (
        action.earn === 'silver' &&
        !record.done.includes('silver') &&
        !record.done.includes('oil')
      )
        deepEqual(next.worn, { ...record.worn, pennant: 'shores' })
      else deepEqual(next.worn, record.worn)
    } else if ('wear' in action && !owned(record, action.wear)) {
      strictEqual(next, record)
    } else {
      deepEqual(next.done, record.done)
      if ('clear' in action) deepEqual(next.worn, { ...record.worn, [action.clear]: null })
      else deepEqual(next.worn, { ...record.worn, [items[action.wear].slot]: action.wear })
    }
    queue.push(next)
  }
}
// For each deed set, choose no pennant or an owned one, then each available on/off slot.
equal(seen.size, 1 + 2 + 2 + 2 + 3 + 4 + 8 + 12)
console.log(
  `${seen.size} records, ${transitions} transitions, ${broken.length} rejected records plus one rejected legacy value`,
)
