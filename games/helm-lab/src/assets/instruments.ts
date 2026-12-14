// Static artwork shared by the native controls. Only the marked groups move during play.
import { FAN_START, FAN_STEP, SAIL_STAGES } from '../sail-fan.ts'

export const DEFINITIONS = `<svg width="0" height="0" aria-hidden="true"><defs>
<linearGradient id="hh-paper" x2=".17" y2="1"><stop stop-color="#ffedb7"/><stop offset=".25" stop-color="#fff2c8"/><stop offset=".77" stop-color="#f6d99b"/><stop offset="1" stop-color="#cb864a"/></linearGradient>
<linearGradient id="hh-gold" x2=".15" y2="1"><stop stop-color="#fff9bd"/><stop offset=".24" stop-color="#ffc451"/><stop offset=".55" stop-color="#ffe08b"/><stop offset="1" stop-color="#af591d"/></linearGradient>
<linearGradient id="hh-wood" x2=".16" y2="1"><stop stop-color="#b76b30"/><stop offset=".4" stop-color="#804420"/><stop offset="1" stop-color="#512918"/></linearGradient>
<linearGradient id="hh-ink" x2=".3" y2="1"><stop stop-color="#235764"/><stop offset="1" stop-color="#092335"/></linearGradient>
<linearGradient id="hh-ruby" x2=".15" y2="1"><stop stop-color="#ff8951"/><stop offset=".35" stop-color="#e24927"/><stop offset="1" stop-color="#8d1621"/></linearGradient>
<radialGradient id="hh-seal" cx=".38" cy=".23" r=".8"><stop stop-color="#ff7543"/><stop offset=".6" stop-color="#ce3926"/><stop offset="1" stop-color="#8d1520"/></radialGradient>
<pattern id="hh-fleck" width="17" height="14" patternUnits="userSpaceOnUse"><path d="M0 2l4-1m6 8l5-1m-9 5h2" stroke="#79380c" stroke-opacity=".18" stroke-width=".8"/><path d="M1 9l4-1m5-5l4 1" stroke="#ffe7a5" stroke-opacity=".27"/></pattern>
</defs></svg>`

function svg(box: string, contents: string) {
  return `<svg viewBox="${box}" aria-hidden="true" stroke-linejoin="round" stroke-linecap="round">${contents}</svg>`
}
function radial(count: number, draw: (i: number) => string) {
  return Array.from(
    { length: count },
    (_, i) => `<g transform="rotate(${(360 * i) / count})">${draw(i)}</g>`,
  ).join('')
}

const navy = '#0c293c'
const ivory = '#fff3c8'
const outline = '#321c17'
const gold = 'url(#hh-gold)'
const paper = 'url(#hh-paper)'
const seal = 'url(#hh-seal)'
function ring(r: number, fill: string, stroke = 'none', width = 1) {
  return `<circle r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`
}
function parchment(edge: string, border: string) {
  return `<path d="${edge}" fill="${paper}" stroke="${outline}" stroke-width="2.4"/>
    <path d="${edge}" fill="url(#hh-fleck)"/>
    <path d="${border}" fill="none" stroke="#ad7840" stroke-width="1.15"/>`
}
function wax(radius: number, mark: string) {
  return `<g transform="scale(${radius / 42})">
    <path d="M-38-7Q-45-15-34-24L-26-31Q-19-46-7-41Q1-37 7-41Q27-46 31-27Q48-19 40-4Q36 3 42 9Q47 22 28 28Q26 43 12 40Q3 37-5 42Q-22 46-29 32Q-43 29-40 12Q-48 1-38-7Z" fill="${seal}" stroke="#61171a" stroke-width="3"/>
    ${ring(35, 'url(#hh-ruby)', '#ff935a', 2.5)}${ring(31, seal, '#8b1d1b', 2)}
    <path d="M-30-23Q-20-38-6-37M32 22Q26 33 18 34" fill="none" stroke="#ffb474" stroke-width="2.5"/>
    <path d="${mark}" fill="none" stroke="${ivory}" stroke-width="9"/>
  </g>`
}
const pins = [-19, 19]
  .map(
    (x) => `<g transform="translate(${x} -16)">
  ${ring(2.9, gold, outline, 1)}<circle cx="-.65" cy="-.75" r="1.1" fill="#fff5c5"/></g>`,
  )
  .join('')
const cross = 'M-14-14L14 14M-14 14L14-14'
const check = 'M-16 0L-4 12L16-12'

export const WIND = svg(
  '0 0 202 76',
  `
  ${parchment('M28 14L105 12L108 15L113 12L197 10L192 28L196 49L201 62L121 64L116 60L112 63L41 67Z', 'M53 19l132-4M53 62l136-5M126 21v34')}
  <g transform="translate(40 40)"><g class="hh-dial">
    ${ring(30, gold, outline, 2.5)}${ring(26, 'url(#hh-ink)', '#73331e', 2)}
    ${radial(24, (i) => `<path d="M0-24V${i % 3 ? -22 : -20}" stroke="${ivory}" stroke-width="1.3"/>`)}
    <path d="M-12-15L0-23L12-15L0 1Z" fill="#c84230"/>
    <path d="M0-16Q-6-7-5 5L0 10 5 5Q6-7 0-16" fill="${ivory}"/><path d="M0-10L3 3H0Z" fill="#ca5129"/>
    <g class="hh-wind-arrow"><path d="M-2-24H2V-15H6L0-8L-6-15H-2Z" fill="#82f6e4" stroke="${navy}"/></g>
  </g></g>
  <g text-anchor="middle" fill="${outline}">
    <g transform="translate(96 0)"><text y="34" class="hh-label">WIND</text><text y="52" class="hh-wind-speed"></text></g>
    <g transform="translate(160 0)"><text y="34" class="hh-label hh-stage-word">SPEED</text><text y="52" class="hh-tele-speed"></text></g>
  </g>`,
)
export const MAP = svg(
  '-22 -22 44 44',
  `<g transform="rotate(-9)">
  <path d="M-18-11L-6-16L6-12L18-17V11L6 16L-6 12L-18 17Z" fill="${paper}" stroke="${outline}" stroke-width="2.1"/>
  <path d="M-6-14L6-11V15L-6 11Z" fill="#d2a967"/>
  <path d="M-15 10Q-1-6 2 3L12-6" fill="none" stroke="#643416" stroke-dasharray="2 4" stroke-width="1.5"/>
  <path d="M8-9L15-3M8-3L15-9" stroke="#a0231c" stroke-width="2.8"/></g>`,
)
export const MENU = svg(
  '-22 -22 44 44',
  ring(19, seal, '#701420', 2.5) +
    [-8, 0, 8].map((x) => `<circle cx="${x}" r="2.5" fill="${ivory}"/>`).join(''),
)
export const TARGET = svg(
  '-38 -16 76 32',
  `<rect x="-37" y="-15" width="74" height="30" rx="13" fill="url(#hh-wood)" stroke="${gold}" stroke-width="2"/>
  <g transform="translate(-20 0)">${ring(10, '#ef5235', ivory, 1.4)}${ring(6, ivory)}${ring(3, '#da4524')}</g>
  <text x="10" y="5" fill="${ivory}" text-anchor="middle"></text>`,
)

export const WHEEL = svg(
  '-53 -53 106 106',
  `<g class="hh-wheel-body" stroke="${outline}">
  ${ring(36, '#0c293caa', outline, 3)}
  ${radial(
    8,
    () => `<path d="M-2 0L-3-36 Q-8-48-3-51H3Q8-48 3-36L2 0Z" fill="#be452b" stroke-width="2.5"/>
    <rect x="-4" y="-42" width="8" height="5" rx="1.8" fill="${gold}"/>
    <path d="M0-14V-32" stroke="${gold}" stroke-width="2"/>`,
  )}
  ${ring(36, 'none', outline, 12)}${ring(36, 'none', '#be452b', 9)}${ring(40, 'none', gold, 2)}${ring(32, 'none', gold, 2)}
  ${radial(8, () => `<circle cy="-36" r="2.9" fill="${gold}"/>`)}
  ${ring(14, gold, outline, 2)}${ring(10, 'url(#hh-ink)', outline, 1)}
  <path d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9" fill="${ivory}" stroke="none"/>
  </g><path d="M-6-57H6L0-50Z" fill="#ffef94" stroke="${outline}" stroke-width="1.6"/>`,
)

const marks = {
  Anchor:
    '<circle cy="-8.5" r="3"/><path d="M0-5V11M-6-3H6M-10 2Q-9 10 0 11Q9 10 10 2"/><path d="M-10-1L-14 6L-6 4ZM10-1L14 6L6 4Z" fill="currentColor" stroke="none"/>',
  Row: '<path d="M-10-11L7 7M10-11L-7 7"/><path d="M3 6l3-3 7 4-5 6ZM-3 6l-3-3-7 4 5 6Z" fill="currentColor" stroke="none"/>',
  Hold: '<rect x="-8" y="-2" width="16" height="13" rx="2" fill="currentColor" stroke="none"/><path class="hh-off" d="M-5-1V-6A5 5 0 0 1 5-6"/><path class="hh-checked" d="M-5-1V-6A5 5 0 0 1 5-6V-1"/>',
}
export function badge(name: keyof typeof marks) {
  return svg(
    '-30 -28 60 56',
    `
  ${parchment('M-28-24L-10-25L-7-23L-4-25L27-26L28-6L26-2L28 0L27 24L12 25L9 23L5 25L-24 25L-28 21L-27 4L-29 1Z', 'M-23-19L22-20V19H-22Z')}
  ${pins}<g transform="translate(0 -6) scale(.84)" fill="none" stroke="currentColor" stroke-width="2.6">${marks[name]}</g>
  <text y="15" fill="currentColor" text-anchor="middle">${name}</text>
  <g class="hh-checked" transform="translate(21 -19)">${wax(10, check)}</g>`,
  )
}

export const COMBAT = svg(
  '-30 -30 60 60',
  `
  <path d="M-29-26L30-29L27 18L2 31L-27 19Z" fill="var(--flag)" stroke="${navy}" stroke-width="2.4"/>
  <path d="M-24-21L25-24L23 15L2 25L-23 15Z" stroke="${ivory}" fill="none" stroke-dasharray="3 3" stroke-width="1.3"/>
  ${pins}<g transform="translate(0 -6) scale(.81)" fill="${ivory}">
  <g class="hh-off"><path d="M-7 10L-5 6Q3-6 13-12Q12-4-4 8ZM7 10L5 6Q-3-6-13-12Q-12-4 4 8Z"/><path d="M-10 12L-5 7M-10 5L-4 11M10 12L5 7M10 5L4 11" stroke="${ivory}" stroke-width="2.6"/></g>
  <path class="hh-checked" d="M-8-8L8 8M-8 8L8-8" stroke="${ivory}" stroke-width="4"/></g>`,
)

const card = parchment(
  'M-41-25L-21-27L-10-25L12-27L41-25L43 18L39 24L23 25L19 22L14 25L-38 25L-42 20Z',
  'M-35-20H36L37 19H-36Z',
)
function boat(i: number) {
  const h = [0, 6, 11, 16][i] ?? 0
  return `<path d="M-12 5H12L7 10H-7Z M-1 4V-11H1V4Z ${i ? `M2 3V${3 - h}Q8-1 10 3Z M-3 3V${5 - h}L-10 3Z` : 'M-6-4H6V-1H-6Z'}"/>`
}
export const SAIL = svg(
  '-44 -34.5 88 63',
  `${card}
  <g transform="translate(-20 0) scale(1.12)" fill="${navy}">${SAIL_STAGES.map((_, i) => `<g class="hh-boat">${boat(i)}</g>`).join('')}</g>
  <path d="M-4-13V13" stroke="#b98754" stroke-width="1.3"/>
  <g text-anchor="middle"><text x="16" y="-5" class="hh-label" fill="#875029">SAILS</text>
  <text x="16" y="12" fill="${navy}" class="hh-setting"></text></g>
  <g transform="translate(0 -26)"><g class="hh-off">${wax(10, 'M-15 6L0-8L15 6')}</g><g class="hh-checked">${wax(10, cross)}</g></g>`,
)
export const CANCEL = svg(
  '-44 -34.5 88 63',
  `${card}<g transform="translate(0 -21)">${wax(14, cross)}</g>
  <text y="10" text-anchor="middle" fill="currentColor">Cancel</text>`,
)

function polar(angle: number, r: number) {
  const a = (angle * Math.PI) / 180
  return `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`
}
function sector(a: number, b: number, r: number, outer: number) {
  return `M${polar(a, r)}L${polar(a, outer)}A${outer} ${outer} 0 0 1 ${polar(b, outer)}L${polar(b, r)}A${r} ${r} 0 0 0 ${polar(a, r)}Z`
}
export const FAN = svg(
  '-155 -155 310 155',
  SAIL_STAGES.map(({ label, target }, i) => {
    const mid = FAN_START + i * FAN_STEP
    const edge = sector(mid - 17.2, mid + 17.2, 74, 144)
    return `<g role="button" aria-label="${label}" tabindex="0" class="hh-stage" data-stage="${target}">
    <path d="${edge}" fill="var(--slice)" stroke="${outline}" stroke-width="2.6"/>
    <path d="${edge}" fill="url(#hh-fleck)"/>
    <path d="${sector(mid - 15.4, mid + 15.4, 79, 139)}" stroke="var(--line)" stroke-width="1.25" fill="none"/>
    <g transform="translate(${polar(mid, 109)})" fill="currentColor">
      <g transform="translate(0 -8)">${boat(i)}</g>
      <text y="15" text-anchor="middle">${label}</text>
    </g>
    <g class="hh-checked" transform="translate(${polar(mid, 75)})">${ring(8, gold, outline, 1.5)}<path d="M-4 0L-1 3L4-3" stroke="${outline}" fill="none" stroke-width="2"/></g>
  </g>`
  }).join(''),
)

export const SIDE = svg(
  '-42 -23 84 46',
  `
  <g class="hh-tail">${parchment('M-52-18L-16-19L-13-17L-10-19L63-21V21L0 19L-3 16L-6 19L-52 18L-41 0Z', 'M-44-13L60-15M-44 13L60 15')}</g>
  <g class="hh-direction"><path transform="translate(26 0)" d="M-8-2H0V-6L8 0L0 6V2H-8Z" fill="#95291c"/></g>
  <text text-anchor="middle" y="5" fill="${navy}"></text>`,
)
export const FIRE = svg(
  '-37 -37 74 74',
  `
  <g class="hh-arc-rail"><path d="${sector(201, 339, 39, 51)}" fill="${paper}" stroke="${outline}" stroke-width="2"/>
  ${Array.from({ length: 13 }, (_, i) => `<path d="M42 0H${i % 3 ? 46 : 49}" transform="rotate(${208 + i * 10.3})" stroke="${outline}" stroke-width="1.4"/>`).join('')}</g>
  ${ring(34, gold, outline, 2.4)}${ring(31, navy, outline, 1.8)}
  ${radial(8, (i) => `<path d="${sector(-18, 18, 26, 31)}" fill="${i % 2 ? '#f9e9bf' : '#bb331c'}" stroke="${outline}" stroke-width=".7"/>`)}
  ${wax(26, '')}<text y="5" text-anchor="middle" fill="${ivory}">FIRE</text>
  <circle class="hh-puck-reload" r="30" pathLength="100" fill="none" stroke="#68ffda" stroke-width="4" transform="rotate(-90)" stroke-dasharray="100" stroke-dashoffset="100"/>`,
)
export const RETICLE = svg(
  '-26 -26 52 52',
  ring(18, 'none', navy, 4) +
    ring(18, 'none', ivory, 2) +
    radial(4, () => `<path d="M0-12V-25" stroke="${ivory}" stroke-width="2.5"/>`) +
    ring(3.5, '#c43821', ivory),
)
