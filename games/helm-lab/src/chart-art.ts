import { factor } from './sim/island-shape.ts'
import type { IslandSpec } from './sim/types.ts'
import { BOTTLE, islandName, LANDMARKS, type Mark, type Point, type Voyage } from './sim/voyage.ts'

const INK = '#173f42'
const OXIDE = '#ac3a22'
const TEAL = '#106f70'
const PAPER = '#f5e6be'
const SCALE = 0.344
const east = (p: Point) => 300 + p.x * SCALE
const south = (p: Point) => 300 + p.z * SCALE
const at = (p: Point) => `translate(${east(p)} ${south(p)})`

export function chartPoint(svg: SVGSVGElement, event: MouseEvent): Point | null {
  const matrix = svg.getScreenCTM()
  if (!matrix) return null
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return { x: (p.x - 300) / SCALE, z: (p.y - 300) / SCALE }
}

// The pennants, coastline hatching and little elevations follow the language of an engraved pilot chart.
const peaks =
  '<path d="M-15 5l8-14 4 4 4-10 13 20z" fill="#c6a36a"/><path d="M1-15L-3 4l5-4 3 5m-12-14L-9 4m16-6 4 7" fill="#f9e7ae"/>'
const palms =
  '<path d="M-6 6Q-2-1-6-11M4 5Q3 1 7-7" fill="none" stroke-width="2.4"/><path d="M-6-10q-9-3-11 4l9-2-5 6 8-6 7 4q0-6-7-6l7-4q-6-3-9 2-5-7-10-3zM7-6l-7 3 4-5-2-4 6 4 7-3-4 4 6 4z" fill="#41694c"/>'
const tower =
  '<path d="M-8 9l4-19h8L8 9zM-5-11v-5H5v5z" fill="#fff1cc"/><path d="M-7-16l7-5 7 5zM-5-5H5l1 5H-6z" fill="#b44b29"/><path d="M-8-10H8M-2 9V4H2V9M-12 9H12" fill="none"/>'
const fort =
  '<path d="M-14 6v-17h4v4h4v-4h4v4h4v-4h4v4h4v-4h4V6z" fill="#dbbb83"/><path d="M-3 6V1a3 3 0 016 0v5M-9-3v3M9-3v3M0-8v-11l9 3-9 3" fill="#984129"/>'
const wreck =
  '<path d="M-14-4l28 3-7 6H-8zM-2-2l4-15M-5-12l11 2" fill="#a36335"/><path d="M-16 6q4-3 8 0t8 0t8 0t8 0" fill="none"/>'
const anchor =
  '<circle r="13" fill="#164f53" stroke="#ffefc6" stroke-width="2"/><g fill="none" stroke="#fff1c7" stroke-width="2"><circle cy="-6" r="2.1"/><path d="M0-4V8M-4-2H4M-8 1Q0 14 8 1M-8 5V1l4 1M8 5V1l-4 1"/></g>'
const bottle =
  '<g transform="rotate(32)" stroke="#154f4f" stroke-width="2"><path d="M-3-15h6v9l4 4v13q0 3-7 3t-7-3V-2l4-4z" fill="#63b7a3"/><path d="M-4-16h8v4h-8z" fill="#ad5d39"/><path d="M-5 1H5v8H-5z" fill="#fff2ce"/></g>'
const rose = Array.from(
  { length: 8 },
  (_, i) =>
    `<g transform="rotate(${45 * i}) scale(${i % 2 ? 0.61 : 1})"><path d="M0-37L8 0H-8Z" fill="${i === 0 ? OXIDE : INK}"/><path d="M0-37V0H-8Z" fill="${PAPER}"/></g>`,
).join('')

function engraving(island: IslandSpec) {
  switch (island.id) {
    case 'smugglers-key':
      return tower
    case 'fort-rock':
      return fort
    case 'gull-cay':
      return wreck
    case 'reef-pillar':
    case 'sentinel':
    case 'hook-rock':
      return '<path d="M-7 5l4-19 5-3 5 22z" fill="#bc995e"/><path d="M-7 5l4-19 3-2L-3 5" fill="#f6e3b1"/>'
    default:
      return island.kind === 'isle' || island.kind === 'cay' ? palms : peaks
  }
}

function coast(island: IslandSpec, radius: number) {
  return Array.from({ length: 48 }, (_, i) => {
    const a = (i * Math.PI) / 24
    const r = radius * factor(island, a) * SCALE
    return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`
  }).join(' ')
}

function land(island: IslandSpec, voyage: Voyage, selected: boolean, puzzling: boolean) {
  const { id, radius, shoalMargin } = island
  const p = voyage.ports.find((port) => port.id === id)
  const name = islandName(id)
  const inked = voyage.traced.has(id) && puzzling
  const stamp = voyage.visited.has(id)
  const side = id === 'reef-pillar' ? -1 : id === 'twin-stack' ? 1 : 0
  const labelY = id === 'gull-cay' ? -26 : side ? 7 : Math.max(38, radius * SCALE + 27)
  const color = inked || selected ? OXIDE : INK
  return `<g role="button" tabindex="0" aria-label="${name}" data-place="${id}" transform="${at(island.pos)}" stroke="${INK}" stroke-linejoin="round">
    <circle class="chart-hit" r="35" fill="transparent" stroke="none"/>
    <polygon points="${coast(island, radius + shoalMargin)}" fill="#6eb5a2" fill-opacity=".42" stroke="#396c6b" stroke-dasharray="2 3"/>
    <polygon points="${coast(island, radius)}" stroke-width="6" stroke="#fdf1c9"/>
    <polygon points="${coast(island, radius)}" fill="url(#coast-hatch)" stroke-width="1.7"/>
    ${selected || inked ? `<circle r="${Math.max(22, radius * SCALE + 9)}" stroke="${OXIDE}" stroke-width="2.5" fill="none"/>` : ''}
    <g stroke-width="1.55">${engraving(island)}</g>
    ${p ? `<g transform="translate(${east(p) - east(island.pos)} ${south(p) - south(island.pos)})">${anchor}</g>` : ''}
    <text x="${side * 25}" y="${labelY}" fill="${color}" text-anchor="${side === -1 ? 'end' : side ? 'start' : 'middle'}">${name}</text>
    ${stamp ? '<path d="M-23-18l5 5 10-12" stroke="#fcf1cc" stroke-width="6" fill="none"/><path d="M-23-18l5 5 10-12" stroke="#00715e" stroke-width="3.6" fill="none"/>' : ''}
  </g>`
}

function line(a: Point, b: Point, color: string, extend = 0) {
  return `<path d="M${east(a)} ${south(a)}L${east(b) + (b.x - a.x) * extend * SCALE} ${south(b) + (b.z - a.z) * extend * SCALE}" stroke="${color}" stroke-width="2.7" stroke-dasharray="7 6" stroke-linecap="round" fill="none"/>`
}

function graticule() {
  const ticks = Array.from(
    { length: 57 },
    (_, i) => `M${20 + i * 10} 9v${i % 5 === 0 ? 9 : 4}`,
  ).join('')
  return `<defs>
    <pattern id="coast-hatch" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#dfc681"/><path d="M0 5L5 0" stroke="#897641" opacity=".6"/></pattern>
    <pattern id="sea-grid" x="25" y="25" width="68.8" height="68.8" patternUnits="userSpaceOnUse"><path d="M0 68.8V0H68.8" stroke="#277779" fill="none" opacity=".36"/></pattern>
  </defs>
  <rect width="582" height="582" x="9" y="9" fill="url(#sea-grid)" stroke="#8b7348" stroke-width="1.8"/>
  <rect width="594" height="594" x="3" y="3" fill="none" stroke="#8b7348"/>
  ${[0, 90, 180, 270].map((a) => `<path d="${ticks}" transform="rotate(${a} 300 300)" stroke="#886b41" stroke-width="1.3"/>`).join('')}
  <circle cx="300" cy="300" r="${SCALE * 800}" fill="none" stroke="#9b633f" opacity=".55" stroke-dasharray="4 6"/>
  <path d="M15 300H585M300 15V585M15 15L585 585M15 585L585 15M15 170L585 430M170 585L430 15M430 585L170 15M15 430L585 170" fill="none" stroke="#8d684b" opacity=".23"/>
  <g transform="translate(68 76)" stroke="${INK}" fill="none">
    <circle r="28"/><circle r="25" stroke-dasharray="1 3"/>${rose}<circle r="4.5" fill="${PAPER}"/>
    <text y="-42" fill="${OXIDE}">N</text>
  </g>
  <g stroke="${INK}" fill="${INK}" transform="translate(37 561)">
    <path d="M0 5V-6M0 0h68.8m0-6V5M34-4v8" stroke-width="2"/><text x="34" y="-11" class="chart-small">200 m</text>
  </g>
  <g fill="none" stroke="${INK}" stroke-width="2" opacity=".64" transform="translate(495 508)"><path d="M0 0q10-3 17 6 3-12 17-14M32 18q5-4 13 0 2-8 10-11M-13 23q9-1 13 6 7-9 15-6"/></g>`
}
const grid = graticule()

export function drawChart(
  v: Voyage,
  ship: Point,
  heading: number,
  wind: number,
  knots: number,
  selected: Mark | null,
  puzzle: boolean,
) {
  let ink = grid
  ink += `<g fill="${TEAL}" transform="translate(534 54)"><path transform="rotate(${wind})" d="M0-23L10 6L0 1L-10 6ZM-2 1H2V20H-2Z"/><text class="chart-small" y="40">${Math.round(knots)} kt</text></g>`
  for (const s of v.scenario.shoals)
    ink += `<circle transform="${at(s.pos)}" r="${s.outerRadius * SCALE}" stroke="#99572b" stroke-dasharray="2 2" fill="#bba667" fill-opacity=".65"/>`
  if (puzzle) {
    for (const i of [0, 2] as const) {
      const a = LANDMARKS[i],
        b = LANDMARKS[i + 1]
      if (b && v.traced.has(a) && v.traced.has(b))
        ink += line(v.sights[i], v.chest, i === 0 ? TEAL : OXIDE, 0.13)
    }
  }
  if (v.restoredAt) {
    ink += line(v.ports[0], v.ports[1], TEAL)
  }
  const target = selected ?? v.course
  if (target && !puzzle) ink += line(ship, target, OXIDE)
  ink += v.scenario.islands.map((i) => land(i, v, target?.id === i.id && !puzzle, puzzle)).join('')
  if (v.hunt === 'bottle')
    ink += `<g role="button" tabindex="0" aria-label="Sealed bottle" data-place="bottle" transform="${at(BOTTLE)}">
    <circle class="chart-hit" r="32" fill="transparent"/><path d="M0 0l-13-27" stroke="${TEAL}" stroke-width="1.8"/><g transform="translate(-14 -30)">${bottle}</g><circle r="4" fill="${TEAL}"/></g>`
  if (v.hunt === 'charted')
    ink += `<g data-place="chest" role="button" tabindex="0" aria-label="Sunken chest" transform="${at(v.chest)}">
    <circle class="chart-hit" r="34" fill="transparent"/><path d="M-18 1Q-14-21 3-18T18 0Q16 20-4 17T-18 1" fill="#fff1c7" stroke="${OXIDE}" stroke-width="1.8" stroke-dasharray="3 3"/>
    <path d="M-12-10Q1-3 11 13L5 10ZM-11 12Q-6 3 12-11L9-5Z" stroke="#a6331d" stroke-width="2.8" stroke-linejoin="round" fill="#a6331d"/></g>`
  if (target && !puzzle && target.id !== 'chest' && !v.ports.some((p) => p.id === target.id))
    ink += `<circle transform="${at(target)}" r="9" fill="none" stroke="${OXIDE}" stroke-width="2.8" pointer-events="none"/>`
  if (v.restoredAt) {
    ink += `<g transform="${at(v.ferry)}" pointer-events="none"><title>Two Shores ferry</title><path d="M-9 3H9L5 8H-5Z" fill="#155365" stroke="#fff2c5"/><path d="M-2 2V-12L8 2Z" fill="#ffbf33" stroke="#754b19"/></g>`
  }
  return (
    ink +
    `<g transform="${at(ship)} rotate(${heading})" pointer-events="none">
    <circle r="14" fill="#fff4cf" stroke="#164e55" stroke-width="1.6"/><path d="M0-17L10 11L0 6L-10 11Z" fill="#154955" stroke="#fff4cf" stroke-width="1.9"/>
  </g>`
  )
}
