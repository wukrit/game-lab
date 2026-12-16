import { instrument, node } from '../../research/reader.ts'

instrument(
  '#ch-03 .table-wrap',
  'Try the recorded trade',
  '<label>Tons of food to sell<input name="tons" type="range" min="0" max="62" value="11"></label>',
  (values) => {
    const tons = Number(values.get('tons'))
    const cash = 415 + tons * 8
    const status =
      cash < 500
        ? `Still short by ${500 - cash} gold.`
        : `After the refit, ${cash - 500} gold remains.`
    return `<b>${tons} tons</b> sold at 8 each · ${62 - tons} tons left · ${cash} gold<br>${status}
      <small>Uses the observed quote throughout. The original visit showed a sale of 11 tons.</small>`
  },
)
instrument(
  '#ch-03 table[data-cols="7"]',
  'Free enough space to sell the barque',
  '<label>Tons of food to sell<input name="unload" type="range" min="0" max="51" value="24"></label>',
  (values) => {
    const tons = Number(values.get('unload'))
    const cash = 2858 + tons * 7
    const space = 33 + tons
    const outcome =
      space < 60
        ? `Selling the ship now leaves ${60 - space} t of excess cargo.`
        : `After selling the ship, ${cash + 387} gold and ${space - 60} t free.`
    return `<b>${tons} tons</b> sold at 7 each · ${space} t free · ${cash} gold<br>${outcome}
      <small>The ship carries up to 60 tons. At this visit’s fixed quote, the merchant’s 362 gold covers at most 51 tons.</small>`
  },
)
instrument(
  '#ch-05 .table-wrap:last-of-type',
  'Explore the proposed morale calculation',
  '<label>Voyage month<input name="months" type="range" min="10" max="80" step="2" value="18"></label>' +
    '<label>People<input name="crew" type="range" min="10" max="250" value="60"></label>' +
    '<label><input type="checkbox" name="cook" checked> Cook</label>',
  (values) => {
    const months = Number(values.get('months'))
    const people = Number(values.get('crew'))
    const pressure = Math.min(999, Math.floor((months - 2) / 2) ** 2 - 8)
    const total = pressure * (people + (values.has('cook') ? 1 : 20))
    return `<b>Month ${months} · ${people} people</b> · Pressure ${pressure}
      <br>Estimated minimum to stay happy is ${Math.max(0, total * 3 - 500).toLocaleString('en-US')} gold.
      <small>Community model only. Assumes Adventurer, the better instrument, enough food and band 3. Uses even months and floors the estimate at zero.</small>`
  },
)

type Passage = {
  hull: string
  sky: string
  route: string
  seed: string
  time: number
}
const datasets: Passage[][] = JSON.parse(node('#research-data').textContent ?? '[]')
function median(times: number[]) {
  const a = times.toSorted((x, y) => x - y)
  const m = Math.floor(a.length / 2)
  return ((a[m] ?? 0) + (a[a.length - 1 - m] ?? 0)) / 2
}
instrument(
  '#ch-14a .table-wrap',
  'Compare the simulated crossings',
  '<label>Departure<select name="set"><option value="0">Turn immediately</option><option value="1">Center for 8 seconds</option></select></label>' +
    '<label>Ship<select name="hull"><option value="">All hulls</option><option value="sloop">Sloop</option><option value="brigantine">Brigantine</option><option value="galleon">Galleon</option></select></label>' +
    '<label>Sky<select name="sky"><option value="">Both skies</option><option value="clear">Clear</option><option value="shower">Shower</option></select></label>',
  (values) => {
    const data = (datasets[Number(values.get('set'))] ?? []).filter(
      (r) =>
        (!values.get('hull') || r.hull === values.get('hull')) &&
        (!values.get('sky') || r.sky === values.get('sky')),
    )
    const direct = data.filter((r) => r.route === 'direct')
    const times = ['direct', 'pass', 'stop'].map((route) =>
      median(data.filter((r) => r.route === route).map((r) => r.time)),
    )
    const bars = times
      .map(
        (t, i) =>
          '<span class="row"><span>' +
          ['Direct', 'Pass', 'Stop'][i] +
          '</span><i style="width:' +
          (t / 160) * 100 +
          '%"></i><b>' +
          t.toFixed(1) +
          ' s</b></span>',
      )
      .join('')
    const wins = direct.filter((row) =>
      data.some(
        (r) =>
          r.route === 'stop' &&
          row.hull === r.hull &&
          row.sky === r.sky &&
          row.seed === r.seed &&
          r.time < row.time,
      ),
    ).length
    return (
      bars +
      '<b>' +
      wins +
      ' of ' +
      direct.length +
      '</b> trips were quicker with the stop than sailing directly.' +
      '<small>Bars show median seconds to dock. Matched by seed, hull and weather. Data from the Helm Lab simulation.</small>'
    )
  },
)
