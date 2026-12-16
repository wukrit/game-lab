// A design experiment for chapter 18. The game never imports this module.
// A saved record holds facts and choices. The catalogue derives ownership.
export const deeds = ['silver', 'oil', 'survey'] as const
export type Deed = (typeof deeds)[number]
export const slots = ['pennant', 'chart', 'hem'] as const
type Slot = (typeof slots)[number]
export const items = {
  shores: { title: 'Two Shores', slot: 'pennant', needs: ['silver'] },
  lights: { title: 'Twin Lights', slot: 'pennant', needs: ['oil'] },
  coast: { title: 'Coast Print', slot: 'chart', needs: ['survey'] },
  home: { title: 'Homeward', slot: 'hem', needs: ['oil', 'survey'] },
} as const
export type Item = keyof typeof items
export const all = Object.keys(items) as Item[]
export interface RecordV1 {
  version: 1
  done: Deed[]
  worn: Record<Slot, Item | null>
}
export type Action = { earn: Deed } | { wear: Item } | { clear: Slot }
export function owned(record: RecordV1, item: Item) {
  return items[item].needs.every((deed) => record.done.includes(deed))
}
const fresh = (): RecordV1 => ({
  version: 1,
  done: [],
  worn: { pennant: null, chart: null, hem: null },
})
export function apply(record: RecordV1, action: Action): RecordV1 {
  if ('earn' in action) {
    if (record.done.includes(action.earn)) return record
    const auto = action.earn === 'silver' && !record.done.includes('oil')
    return {
      version: 1,
      done: deeds.filter((d) => d === action.earn || record.done.includes(d)),
      worn: auto ? { ...record.worn, pennant: 'shores' } : record.worn,
    }
  }
  if ('wear' in action && !owned(record, action.wear)) return record
  const [key, value] =
    'clear' in action
      ? ([action.clear, null] as const)
      : ([items[action.wear].slot, action.wear] as const)
  return { ...record, worn: { ...record.worn, [key]: value } }
}

// A missing record can migrate. A damaged or newer one must remain untouched.
// Throwing is a signal to present recovery choices, never to replace the save.
export function loadRecord(raw: string | null, oldFlag?: string | null): RecordV1 {
  if (raw === null) {
    if (oldFlag === 'flying' || oldFlag === 'stowed') {
      const earned = apply(fresh(), { earn: 'silver' })
      return oldFlag === 'flying' ? earned : apply(earned, { clear: 'pennant' })
    }
    if (oldFlag != null) throw new Error('Unrecognized legacy flag')
    return fresh()
  }
  const record = JSON.parse(raw)
  if (
    record?.version !== 1 ||
    !Array.isArray(record.done) ||
    !record.worn ||
    record.done.some((d: Deed) => !deeds.includes(d)) ||
    new Set(record.done).size !== record.done.length ||
    Object.keys(record).length !== 3 ||
    Object.keys(record.worn).length !== slots.length
  )
    throw new Error('Unrecognized collection')
  for (const slot of slots) {
    const item: Item = record.worn[slot]
    if (item !== null && (!all.includes(item) || items[item].slot !== slot || !owned(record, item)))
      throw new Error('Ineligible selection')
  }
  return record as RecordV1
}
