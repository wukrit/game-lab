import { instrument, node, saveCsv } from '../../research/reader.ts'
import { all, apply, items, loadRecord, owned, type RecordV1, slots } from './collection.ts'
import { cameras, hulls, median, type Observation, sizes } from './study-data.ts'

const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 })
function bars(
  groups: [string, number][],
  unit: string,
  maximum = Math.max(1, ...groups.map(([, n]) => n)),
) {
  return groups
    .map(
      ([label, value]) =>
        `<span class="metric"><span>${label}</span><span class="track"><i style="width:${(value * 100) / maximum}%"></i></span><b>${number(value)} ${unit}</b></span>`,
    )
    .join('')
}
instrument(
  '#ch-03-a-record-can-outlive-its-reward-curve + .table-wrap',
  'Count the tiers at one Milestone',
  '<label>Class reached<input name="milestone" type="range" min="0" max="100" value="20"></label>',
  (data) => {
    const value = Number(data.get('milestone'))
    const qualified = (tiers: number[]) => tiers.filter((n) => value >= n).length
    return `Class <b>${value}</b> in a qualifying Milestone.
    ${bars(
      [
        ['Earlier', qualified([10, 20, 50, 100])],
        ['June 2023', qualified([5, 10, 20, 30])],
      ],
      'of 4',
      4,
    )}
    <small>Thresholds passed. Other conditions or a shop price may still apply. This is unrelated to the total across an Alignment.</small>`
  },
)
instrument(
  '#ch-07-sell-now-or-press-on + p + .table-wrap',
  'How safe would the next stop have to be?',
  `<label>Chance of success<input name="chance" type="range" min="0" max="100" value="64"></label>
   <label>Recovered on failure<select name="salvage"><option>0</option><option>600</option></select></label>
   <label>Value of time saved<select name="time"><option>0</option><option>450</option></select></label>`,
  (data) => {
    const chance = Number(data.get('chance')),
      salvage = Number(data.get('salvage'))
    const now = 2400 + Number(data.get('time'))
    const onward = salvage + ((3750 - salvage) * chance) / 100
    const margin = onward - now
    return `At <b>${chance}%</b> success, ${margin === 0 ? 'the two options tie' : `${margin > 0 ? 'continuing' : 'selling now'} leads by ${number(Math.abs(margin))}`}.
    ${bars(
      [
        ['Sell + time', now],
        ['Continue', onward],
      ],
      '',
      3750,
    )}
    <small>Break-even probability ${(((now - salvage) / (3750 - salvage)) * 100).toFixed(1)}%. Invented chances and values, measured in equivalent gold. No predicted player earnings.</small>`
  },
)
instrument(
  '#ch-09-buy-what-another-harbor-wants + p + p + .table-wrap',
  'How much waiting can the long crossing afford?',
  `<label>Extra minutes on the long route<input name="delay" type="range" min="0" max="10" value="4"></label>
   <label>Net backhaul on the long route<select name="return"><option>0</option><option>30</option><option>60</option></select></label>`,
  (data) => {
    const delay = Number(data.get('delay')),
      profit = 70 + Number(data.get('return'))
    return `After <b>${delay} extra ${delay === 1 ? 'minute' : 'minutes'}</b> on the long route
    ${bars(
      [
        ['Short', 10],
        ['Long', profit / (5 + delay)],
      ],
      '/ min',
      26,
    )}
    <small>A tie after ${profit / 10 - 5} extra minutes. The illustrative backhaul assumes any return time is included in the extra minutes. No published price list is implied.</small>`
  },
)
const samples: Observation[] = JSON.parse(node('#research-data').textContent)
const titleCase = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1)
instrument(
  '#ch-16 .table-wrap',
  'Inspect the paired canvas measurements',
  `<label>Hull<select name="hull"><option value="">All hulls</option>${hulls.map((h) => `<option value="${h}">${titleCase(h)}</option>`).join('')}</select></label>
   <label>Viewport<select name="width"><option value="">All sizes</option>${sizes.map(([w, h]) => `<option value="${w}">${w} × ${h}</option>`).join('')}</select></label>
   <label>Light<select name="hour"><option value="">Both</option><option value="12">Noon</option><option value="22">22 h</option></select></label>
   <label>RGB threshold<select name="delta"><option>8</option><option selected>24</option><option>48</option></select></label>`,
  (data) => {
    const chosen = samples.filter(
      (s) =>
        (!data.get('hull') || s.hull === data.get('hull')) &&
        (!data.get('width') || s.width === Number(data.get('width'))) &&
        (!data.get('hour') || s.hour === Number(data.get('hour'))),
    )
    const metric = `delta${Number(data.get('delta'))}` as 'delta8' | 'delta24' | 'delta48'
    const counts = cameras.map((camera) =>
      chosen.filter((s) => s.camera === camera).map((s) => s[metric]),
    )
    return `<b>${chosen.length} views</b> · Median changed pixels
      ${bars(
        counts.map((ns, i) => [titleCase(cameras[i] ?? ''), median(ns)]),
        'px',
      )}
      <small>Zero readings out of ${chosen.length / cameras.length} per camera · ${counts.map((a, i) => `${titleCase(cameras[i] ?? '')} ${a.filter((x) => x === 0).length}`).join(' · ')}. Bars scale to the largest median in the selection. Each setting includes five scenario starts, with no HUD.</small>`
  },
)

const tray = document.createElement('section')
tray.className = 'instrument collection'
tray.setAttribute('aria-label', 'Try a collection')
tray.innerHTML = `<strong>Try the proposed collection</strong>
  <div class="fields"><label>Start from<select name="legacy">
  <option value="">A new player</option><option value="stowed" selected>Gold flag lowered</option>
  <option value="flying">Gold flag flying</option></select></label>
  <button type="button" id="restart">Start over</button></div>
  <div class="earns"></div><div class="pieces"></div>
  <output aria-live="polite"></output><small>Study only. Changes here stay on this page and never reach your game.</small>`
node('#ch-18-try-the-record + p').after(tray)
const legacy = node<HTMLSelectElement>('select', tray)
let current: RecordV1 = loadRecord(null, legacy.value || null)
const earnButtons = (
  [
    ['silver', 'Return silver'],
    ['oil', 'Deliver oil'],
    ['survey', 'Verify sketch'],
  ] as const
).map(([deed, label]) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.onclick = () => {
    const next = apply(current, { earn: deed })
    const added = all
      .filter((id) => owned(next, id) && !owned(current, id))
      .map((id) => items[id].title)
    current = next
    paint(
      added.length
        ? `Earned ${added.join(' and ')}.`
        : 'Already recorded. Your choices stayed put.',
    )
  }
  node('.earns', tray).append(b)
  return { b, deed, label }
})
const pieces = all.map((id) => {
  const b = document.createElement('button')
  b.type = 'button'
  const item = items[id]
  b.onclick = () => {
    const remove = current.worn[item.slot] === id
    current = apply(current, remove ? { clear: item.slot } : { wear: id })
    paint(`${item.title} ${remove ? 'put away' : 'selected'}.`)
  }
  node('.pieces', tray).append(b)
  return { b, id, item }
})
function paint(message: string) {
  for (const { b, deed, label } of earnButtons) {
    b.textContent = current.done.includes(deed) ? `${label} again` : label
  }
  for (const { b, id, item } of pieces) {
    b.disabled = !owned(current, id)
    const selected = current.worn[item.slot] === id
    b.setAttribute('aria-pressed', String(selected))
    b.textContent = `${item.title} · ${b.disabled ? 'Locked' : selected ? 'Put away' : 'Wear'}`
  }
  const worn = slots.flatMap((slot) => {
    const key = current.worn[slot]
    return key ? [items[key].title] : []
  })
  node('output', tray).textContent =
    `${message} ${all.filter((id) => owned(current, id)).length} of 4 owned. Wearing ${worn.join(', ') || 'ordinary surfaces'}.`
}
function startOver() {
  current = loadRecord(null, legacy.value || null)
  paint('Starting record.')
}
node('#restart', tray).onclick = startOver
legacy.onchange = startOver
startOver()

// The evidence guide is the register. Check both directions so a new source
// or a stale chapter number cannot be silently lost on a rebuild.
const citations = new Map<string, Set<string>>()
for (const ch of document.querySelectorAll('article[id^="ch-"]')) {
  if (ch.id === 'ch-20') continue
  for (const link of ch.querySelectorAll<HTMLAnchorElement>('a[target]')) {
    if (link.hostname === 'github.com') continue
    const key = link.href.replace(/\?start=\d+$/, '')
    const refs = citations.get(key) ?? new Set<string>()
    refs.add(ch.id.slice(3))
    citations.set(key, refs)
  }
}
const sources = [['Subject', 'Source', 'Type', 'Best use', 'Chapters', 'URL']]
for (const table of document.querySelectorAll('#ch-20 .table-wrap')) {
  const group = table.previousElementSibling?.textContent ?? ''
  for (const row of table.querySelectorAll<HTMLTableRowElement>('tbody tr')) {
    const [label = '', kind = '', use = ''] = [...row.cells].map((c) => c.textContent)
    const url = node<HTMLAnchorElement>('a', row).href
    const chapters = [...row.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')]
      .map((a) => a.hash.slice(4))
      .join(', ')
    if (!citations.has(url) || [...(citations.get(url) ?? [])].join(', ') !== chapters)
      throw new Error(`Check references to ${url}`)
    sources.push([group, label, kind, use, chapters, url])
    citations.delete(url)
  }
}
if (citations.size) throw new Error(`Unindexed sources ${[...citations.keys()].join(', ')}`)
const sourceDownload = document.createElement('button')
sourceDownload.type = 'button'
sourceDownload.id = 'export-sources'
sourceDownload.textContent = `Save ${sources.length - 1} sources as CSV`
sourceDownload.onclick = () => saveCsv('Helm-Lab-Sea-of-Thieves-Sources.csv', sources)
node('#ch-20 header + p').after(sourceDownload)

const examples = node('.camera-pairs')
const switcher = document.createElement('div')
switcher.className = 'view-switch'
switcher.setAttribute('aria-label', 'Compare the camera views')
switcher.setAttribute('role', 'group')
const plates = [...examples.querySelectorAll('figure')]
for (const plate of plates) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = titleCase(plate.dataset.view ?? '')
  button.onclick = () => {
    for (const [i, sibling] of [...switcher.children].entries()) {
      sibling.setAttribute('aria-pressed', String(sibling === button))
      plates[i]?.toggleAttribute('hidden', sibling !== button)
    }
  }
  switcher.append(button)
}
examples.before(switcher)
node('button', switcher).click()

instrument(
  '#ch-05-what-a-choice-is-worth-to-a-collector + p + .table-wrap',
  'How often will a choice offer something new?',
  '<label>Owned out of twelve<input name="owned" type="range" min="0" max="12" value="9"></label>',
  (data) => {
    const n = Number(data.get('owned'))
    const old = (n * (n - 1) * (n - 2)) / 6
    return `<b>${n} of 12 owned.</b> ${old} of 220 trios contain only familiar items.
    <span class="lottery" aria-hidden="true"><i style="width:${(220 - old) / 2.2}%"></i></span>
    <b>${((220 - old) / 2.2).toFixed(1)}%</b> with a new option · <b>${(3 - n / 4).toFixed(2)}</b> new options per offer on average.
    <small>An invented, uniform draw of three different pieces. Only one item can be claimed. Rare’s actual offerings are curated.</small>`
  },
)
