import './chart.css'
import './arrival.css'
import { arrival } from './arrival.ts'
import { MAP } from './assets/instruments.ts'
import { chartPoint, drawChart } from './chart-art.ts'
import type { Keepsake } from './keepsake.ts'
import { shortestHeadingErrorDeg } from './sim/helm-hold.ts'
import { depthAt } from './sim/seabed.ts'
import {
  BOTTLE,
  bearing,
  DOCK_KNOTS,
  distance,
  islandName,
  LANDMARKS,
  type Mark,
  SEARCH_RADIUS,
  surfaceKnots,
  type Voyage,
} from './sim/voyage.ts'
import type { HelmWorld } from './sim/world.ts'

interface ChartHost {
  gift: Keepsake
  celebrate(): void
  showHarbor(): void
  depart(): void
  voyage(): Voyage
  world(): HelmWorld
  pauseChart(open: boolean): void
  stopShip(anchor: boolean): void
  recover(): void
  tick(): void
  banner(message: string): void
}

const mapIcon = `<svg width="26" height="26" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-linejoin="round" aria-hidden="true">
<path d="M2 6l8-3 8 3 8-3v19l-8 3-8-3-8 3z" fill="#ffe6a8" stroke-width="1.7"/>
<path stroke="#946239" d="M10 3v19M18 6v19"/><path stroke="#184657" d="M5 18c2-8 9 1 13-6" stroke-dasharray="2 1" stroke-width="1.6"/>
<path d="M19 8l5 5m0-5-5 5" stroke="#a13a22" stroke-width="2"/></svg>`
const chestIcon = `<svg viewBox="0 0 26 26" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M2 11Q2 5 8 5H18Q24 5 24 11V21H2ZM2 12H24M7 6V21M19 6V21"/><path d="M11 11h4v5h-4z" fill="currentColor"/></svg>`
const silver = `<svg class="chart-silver" viewBox="0 0 96 76" fill="none" stroke="#3d231a" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
  <path fill="#73432b" d="M14 36 8 14Q11 4 21 6L79 9Q89 11 85 21L81 40Z"/>
  <path fill="#351e1a" stroke="#e4ae59" d="M19 34 14 15Q15 10 22 11L76 14Q80 14 79 19L75 36Z"/>
  <path fill="#b66432" d="m12 33 73 1-4 30-23 7-43-6z"/>
  <path fill="#733a27" d="m58 44 27-10-4 30-23 7z"/>
  <path fill="#321f21" d="M12 33 37 26 85 34 58 44Z"/>
  <g stroke="#607082" fill="#e4f0f3" stroke-width="1.6">
  ${[26, 37, 45, 62, 71, 32, 53, 41, 57, 47].map((x, i) => `<ellipse cx="${x}" cy="${34 - i * 0.94}" rx="7" ry="5" transform="rotate(${i % 2 ? 26 : -24} ${x} 30)"/>`).join('')}
  <circle cx="48" cy="22" r="7" stroke="#f9fcff"/><path d="M45 17l2 5-2 4" />
  </g>
  <path stroke="#502b19" d="m15 48 43 6 25-8m-68 11 43 6 24-8"/>
  <path stroke="#ffcd77" stroke-width="4" d="m16 37 41 6 26-9M22 37l2 27m25-22v26m25-29-2 26"/>
  <path fill="#ffcf69" d="m31 42 12 2v10l-11-2z"/><path d="M37 46v5"/>
  <path fill="#fff5b4" stroke="none" d="m32 0 2 8 7 2-7 2-2 8-2-8-7-2 7-2zm51 12 2 8 8 2-8 2-2 8-2-8-8-2 8-2z"/>
</svg>`
const arrow =
  '<svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1L21 21L12 16L3 21Z" stroke="#fee7ac" stroke-linejoin="round" fill="#f4b74d" stroke-width="1.5"/></svg>'
const notes: Record<string, string> = {
  'turtle-isle': 'Turtle Fish Market. Look for the timber pier between the channel buoys.',
  'smugglers-key': 'Lightkeeper’s Wharf. Look for the pier beneath the lighthouse.',
  'twin-stack': 'A pair of sea stacks guards the eastern passage. Expect a lull behind the rocks.',
  'reef-pillar': 'A narrow pillar rises from the reef between Palm Cay and home waters.',
  'palm-cay': 'Palms mark a low beach with a wide apron of shallow water.',
  'fort-rock': 'Look for the ruined fort above the northern cliffs.',
  'gull-cay': 'A wreck lies on the sand. Keep clear of the shallows.',
  'kestrel-isle': 'A sheltered green island south of Turtle Isle.',
  sentinel: 'A lone spire marks the northern edge of the archipelago.',
  'black-crag': 'The tallest cliffs in the isles loom over the northwest passage.',
  'outer-crag': 'A steep outcrop between the stacks and the old fort.',
  'hook-rock': 'A sharp tooth of stone south of the lighthouse.',
  bottle: 'Sail past the green bottle near the red gates to collect a letter.',
  pin: 'A mark in open water. Steer around islands along the way.',
  chest: 'Look for a red float at the cross. Anchor beside it to haul up the chest.',
}

type Action = 'chart' | 'brake' | 'dock' | 'raise' | 'letter' | 'weigh'

function part<T extends Element>(root: Element, selector: string): T {
  const element = root.querySelector<T>(selector)
  if (!element) throw new Error(`Missing nautical chart element ${selector}`)
  return element
}

export function createChart(host: ChartHost) {
  const trigger = document.createElement('button')
  trigger.id = 'chart-trigger'
  trigger.type = 'button'
  trigger.setAttribute('data-hh-ui', '')
  trigger.setAttribute('aria-label', 'Open nautical chart')
  trigger.setAttribute('aria-haspopup', 'dialog')
  trigger.innerHTML = `${mapIcon}<span>Chart <kbd>N</kbd></span>`
  const mobileBar = document.querySelector('.hh-topright')
  if (mobileBar) {
    trigger.innerHTML = MAP
    mobileBar.insertBefore(trigger, mobileBar.lastElementChild)
  } else document.getElementById('hud-actions')?.append(trigger)

  const prompt = document.createElement('button')
  prompt.id = 'chart-prompt'
  prompt.setAttribute('data-hh-ui', '')
  prompt.hidden = true
  prompt.innerHTML = `${arrow}<span></span><kbd>Enter</kbd>`
  const pointer = part<SVGSVGElement>(prompt, 'svg')
  const label = part<HTMLSpanElement>(prompt, 'span')
  const dialog = document.createElement('dialog')
  dialog.id = 'nautical-chart'
  dialog.setAttribute('aria-label', 'Nautical chart of the Twelve Isles')
  dialog.setAttribute('data-hh-ui', '')
  dialog.innerHTML = `
    <div class="chart-book">
      <header>${mapIcon}<div><h1>The Twelve Isles</h1><small></small></div>
        <button class="chart-leave" type="button" autofocus></button>
      </header>
      <div class="chart-sheet"><svg class="chart-map" role="group" aria-label="North-up nautical chart" viewBox="0 0 600 600"></svg></div>
      <section>
        <nav aria-label="Chart pages">
          <button type="button" data-tab="explore">Explore</button>
          <button type="button" data-tab="hunt">${chestIcon} Treasure</button>
        </nav>
        <div class="chart-notes" aria-live="polite"></div>
        <footer class="chart-log">
          <svg viewBox="0 0 260 90" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
            <path d="M12 69h75m102 0h62M43 76h28m138 0h22M55 57l9-8 3 2 12-12 10 18m-31-3 20-10-4 12m108 1 26-20 12 18 7-4 10 8M33 56l19-7 3 7m133 0 19-14-3 14"/>
            <path d="M96 72l-8-14 40 4 44-3 21-8-24 21-51 2zm-3-7 41 2 41-3M112 60V20l-9 4 9 1m24 35V5l-15 4 15 2m19 48V22l-9 3 9 1M98 55l11-24-18 22zM115 30q7 13 1 26l-17-1q5-10 2-23zM143 14q6 9 2 16l-21 1q6-10 0-15zM146 33q7 17-1 24h-23q7-10 1-23zM153 31q9 11 2 24l25-2zM88 80q6-5 12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0"/>
            <path d="M37 27q8-3 12 3 4-9 11-8m-7 13q7-2 10 2 1-7 8-8m121-9q6-3 10 2 4-8 11-7"/>
          </svg>
          <div></div>
        </footer>
      </section>
    </div>`
  const landing = document.createElement('div')
  landing.className = 'harbor-arrival'
  dialog.append(landing)
  document.body.append(prompt, dialog)
  const svg = part<SVGSVGElement>(dialog, '.chart-map')
  const panel = part<HTMLElement>(dialog, '.chart-notes')
  const log = part<HTMLElement>(dialog, '.chart-log div')
  const leave = part<HTMLButtonElement>(dialog, '.chart-leave')
  const status = part<HTMLElement>(dialog, 'header small')
  let hunting = false
  let letterRead = false
  let selected: Mark | null = null
  let hint = ''
  let letterUntil = 0
  let action: Action = 'chart'

  function plotInfo(mark: Mark) {
    const pos = host.world().getHullState().pos
    return `${Math.round(distance(pos, mark))} m · ${Math.round(bearing(pos, mark)) % 360}°`
  }

  function upwind(mark: Mark) {
    const world = host.world()
    const from = world.sim.weather.local.windToDeg + 180
    return (
      Math.abs(shortestHeadingErrorDeg(from, bearing(world.sim.hull.pos, mark))) <
      world.config.no_go_deg
    )
  }

  function button(id: string, title: string, secondary = false) {
    return `<button type="button" data-do="${id}" class="${secondary ? 'chart-quiet' : 'chart-primary'}">${title}</button>`
  }

  function details(v: Voyage) {
    const course = v.course
    if (selected && !hunting) {
      const port = v.ports.find((p) => p.id === selected?.id)
      const visit = v.visited.has(selected.id) ? 'Visited' : 'Unvisited'
      const type = port
        ? 'Harbor'
        : v.scenario.islands.some((i) => i.id === selected?.id)
          ? visit
          : 'Bearing'
      const note = notes[selected.id]
      const description = upwind(selected) ? `${note} Upwind, lower sails and row.` : note
      const current =
        course?.id === selected.id && course.x === selected.x && course.z === selected.z
      return (
        `<small>${type} · ${plotInfo(selected)}</small><h2>${selected.name}</h2><p>${description}</p>` +
        (current ? button('clear', 'Clear course', true) : button('set', 'Set course'))
      )
    }
    if (!hunting) {
      return (
        `<small>${v.docked ? 'Crew rested · Sails down' : 'North up · Sea paused'}</small>
        <h2>${v.docked?.name ?? 'Choose a heading'}</h2>
        <p>${hint || 'Tap an island or open water to plan a course. Anchors mark harbors. The blue arrow is your ship.'}</p>` +
        (course
          ? button('clear', `Clear · ${course.name}`, true)
          : button('hunt', v.hunt === 'restored' ? 'See the ferry’s story' : 'Look for treasure'))
      )
    }
    const pennant = host.gift.earned
      ? button(
          'pennant',
          host.gift.flying ? 'Lower Two Shores pennant' : 'Fly Two Shores pennant',
          true,
        )
      : ''
    switch (v.hunt) {
      case 'bottle':
        return (
          `<small>Treasure hunt · 1 of 4</small><h2>The Sailmaker’s Silver</h2>
          <p>A chest of silver sank between the islands. Find Captain Mara’s bottle by the red gates, or read her notice at either pier.</p>` +
          button('bottle', `Find bottle · ${plotInfo(BOTTLE)}`) +
          pennant
        )
      case 'letter': {
        if (!letterRead)
          return (
            `<small>Captain Mara · 2 of 4</small><h2>The Sailmaker’s Silver</h2>
            <p>“Both villages pooled silver to replace our torn ferry sail. My daughter Kit gave the bent coin from her first catch. My skiff capsized on the way to pay the sailmaker. A net caught the chest.”</p>` +
            button('trace', 'Read the clue')
          )
        const next = LANDMARKS.find((id) => !v.traced.has(id))
        return (
          `<small>Mara’s clue · ${v.traced.size} of 4 marks</small>
          <blockquote>“The pillar hid the palms. Between the twin rocks, I could just see the fort.”</blockquote>
          <p>${hint || 'Tap the four islands Mara saw. Each pair draws a line.'}</p>` +
          (next
            ? `<div class="chart-ports">${button('hint', 'Show a hint', true)}${button('reread', 'Read letter', true)}</div>`
            : '')
        )
      }
      case 'charted':
        return (
          `<small>Salvage · 3 of 4</small><h2>Where the lines cross</h2>
          <p>The lines meet on the ferry route. Find the net’s red float at the cross. Anchor there and haul up the chest.</p>` +
          button('chest', `Sail to the cross · ${plotInfo(v.chest)}`)
        )
      case 'aboard':
        return `<div class="chart-haul">${silver}<div><small>Chest aboard · 4 of 4</small><h2>Forty silver coins</h2></div></div>
          <p>Kit’s bent coin is on top. Either harbor master can pay the sailmaker. Dock by a lantern at ${DOCK_KNOTS} kt or less.</p>
          <div class="chart-ports">${[...v.ports]
            .sort(
              (a, b) =>
                distance(host.world().sim.hull.pos, a) - distance(host.world().sim.hull.pos, b),
            )
            .map((p, i) => button(p.id, `${p.name}<small>${plotInfo(p)}</small>`, i === 1))
            .join('')}</div>`
      case 'restored':
        return (
          `<small>Treasure returned · Voyage complete</small><h2>The Sailmaker’s Silver</h2>
          <p>The villages’ silver bought the ferry’s golden sail. Find it on the route between Turtle Isle and Smugglers’ Key.</p>` +
          button('route', 'See ferry route') +
          pennant
        )
    }
  }

  function paint() {
    const v = host.voyage(),
      world = host.world()
    if (hunting) {
      letterUntil = 0
      trigger.classList.remove('has-letter')
    }
    const t = world.getTelemetry()
    const focus = dialog.querySelector<HTMLElement>(':focus')?.dataset
    const puzzle = hunting && (v.hunt === 'letter' || v.hunt === 'charted')
    const dest = hunting ? (v.hunt === 'bottle' ? BOTTLE : null) : selected
    svg.innerHTML = drawChart(
      v,
      world.getHullState().pos,
      t.headingDeg,
      world.sim.weather.local.windToDeg,
      t.trueWindSpeedKnots,
      dest,
      puzzle,
    )
    status.textContent = v.docked
      ? `Docked · ${v.docked.name}`
      : `${v.visited.size} of ${v.scenario.islands.length} islands visited`
    const mins = Math.floor(world.sim.weather.local.hour * 60)
    const pos = world.getHullState().pos
    log.innerHTML = `<span><small>Heading</small>${Math.round(t.headingDeg) % 360}°</span>
      <span><small>Ship time</small>${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}</span>
      <span><small>Depth</small>${Math.round(depthAt(pos.x, pos.z, v.scenario))} m</span>`
    leave.textContent = v.docked ? 'Cast off' : 'Back to sea'
    for (const tab of dialog.querySelectorAll<HTMLElement>('[data-tab]')) {
      tab.setAttribute('aria-pressed', String(hunting === (tab.dataset.tab === 'hunt')))
    }
    panel.innerHTML = details(v)
    panel.scrollTop = 0
    if (focus?.place || focus?.do) {
      const target = focus.place ? `[data-place="${focus.place}"]` : `[data-do="${focus.do}"]`
      dialog.querySelector<HTMLElement>(target)?.focus({ preventScroll: true })
    }
  }

  function showMap() {
    dialog.classList.remove('is-landing')
    dialog.setAttribute('aria-label', 'Nautical chart of the Twelve Isles')
    landing.replaceChildren()
    leave.focus({ preventScroll: true })
  }

  function open(hunt = false, welcome = '') {
    if (dialog.open) return
    host.pauseChart(true)
    const v = host.voyage()
    hunting = hunt
    hint = ''
    prompt.hidden = true
    selected = hunt || v.docked ? null : v.course
    if (welcome) {
      landing.innerHTML = welcome
      dialog.classList.add('is-landing')
      dialog.setAttribute('aria-label', 'Harbor arrival')
    }
    dialog.showModal()
    if (welcome) {
      host.showHarbor()
      landing.querySelector('button')?.focus({ preventScroll: true })
    } else paint()
    host.tick()
  }

  function close() {
    if (!dialog.open) return
    const v = host.voyage()
    if (v.docked) {
      v.castOff()
      host.depart()
      host.banner(
        v.course && upwind(v.course)
          ? 'Cast off · Row into the wind'
          : 'Cast off · Raise sails or row',
      )
    }
    dialog.close()
    showMap()
    trigger.blur()
    prompt.blur()
    host.pauseChart(false)
    update()
  }

  function setCourse(mark: Mark) {
    const v = host.voyage()
    v.course = mark
    if (v.docked) {
      selected = mark
      hunting = false
      paint()
    } else close()
    host.tick()
  }

  function choose(id: string) {
    const v = host.voyage()
    const island = v.scenario.islands.find((i) => i.id === id)
    if (hunting && v.hunt === 'letter') {
      if (!letterRead) return
      if (v.traced.has(id)) hint = 'Already inked. Try another island.'
      else if (!v.trace(id)) hint = `${islandName(id)} isn’t in the letter. Try another island.`
      else
        hint = `${islandName(id)} marked. ${v.traced.size === 3 ? 'One island left.' : 'Find the next landmark.'}`
    } else {
      hunting = false
      selected = island
        ? v.approach(island, host.world().getHullState().pos)
        : id === 'chest'
          ? v.chest
          : BOTTLE
    }
    host.tick()
    paint()
  }

  dialog.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const v = host.voyage()
    const el = event.target.closest<HTMLElement>('button,[data-place]')
    if (el === leave) {
      close()
      return
    }
    if (el?.dataset.place) {
      choose(el.dataset.place)
      return
    }
    hint = ''
    if (el?.dataset.tab) {
      hunting = el.dataset.tab === 'hunt'
      selected = hunting ? null : v.course
    } else if (el?.dataset.do) {
      const task = el.dataset.do
      if (task === 'depart') return close()
      if (dialog.classList.contains('is-landing')) {
        showMap()
        hunting = task === 'hunt'
        if (hunting) letterRead = false
      }
      if (task === 'trace') letterRead = true
      if (task === 'reread') letterRead = false
      if (task === 'pennant') host.gift.toggle()
      if (task === 'set' && selected) return setCourse(selected)
      if (task === 'bottle') return setCourse(BOTTLE)
      if (task === 'chest') return setCourse(v.chest)
      if (task === 'route') {
        hunting = false
        selected = null
        hint = 'The gold sail marks the ferry. Choose a harbor to join the crossing.'
      }
      const port = v.ports.find((p) => p.id === task)
      if (port) return setCourse(port)
      if (task === 'hunt') hunting = true
      if (task === 'clear') {
        v.course = null
        selected = null
      }
      if (task === 'hint') {
        const id = LANDMARKS.find((key) => !v.traced.has(key))
        if (id) hint = `Try ${islandName(id)}. Tap its name or picture.`
      }
    } else if (svg.contains(event.target)) {
      if (hunting && v.hunt === 'letter') hint = 'Tap an island name or its picture.'
      else {
        const pos = chartPoint(svg, event)
        hunting = false
        selected = pos && v.waterMark(pos)
        if (!selected) hint = 'Choose deeper water inside the dotted circle.'
      }
    } else return
    host.tick()
    paint()
  })
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault()
    close()
  })
  function key(e: KeyboardEvent) {
    if (!dialog.open) return
    e.stopPropagation()
    if (e.code === 'KeyN' || e.code === 'Escape') {
      e.preventDefault()
      if (!e.repeat) close()
    } else if (
      (e.code === 'Enter' || e.code === 'Space') &&
      e.target instanceof SVGElement &&
      e.target.dataset.place
    ) {
      e.preventDefault()
      choose(e.target.dataset.place)
    }
  }
  window.addEventListener('keydown', key, true)

  function say(next: Action, text: string, turn?: number) {
    action = next
    if (label.textContent !== text) label.textContent = text
    const cls = turn === undefined ? 'chart-act' : 'chart-track'
    if (prompt.className !== cls) prompt.className = cls
    if (turn !== undefined) {
      const rotation = `rotate(${Math.round(turn)}deg)`
      if (pointer.style.transform !== rotation) pointer.style.transform = rotation
    }
    if (prompt.hidden) prompt.hidden = false
  }

  function update() {
    if (dialog.open) return
    const world = host.world(),
      v = host.voyage()
    const hull = world.getHullState(),
      pos = hull.pos,
      t = world.getTelemetry()
    const port = v.nearbyPort(pos)
    if (port && surfaceKnots(hull) <= DOCK_KNOTS) return say('dock', `Dock · ${port.name}`)
    const atChest = v.hunt === 'charted' && distance(pos, v.chest) <= SEARCH_RADIUS
    if (port || atChest) {
      if (!t.anchorDown)
        return say('brake', port ? 'Slow down · Drop anchor' : 'Anchor by the red float')
      if (v.canRaise(hull, t.anchorDown)) return say('raise', 'Haul up the chest')
      return say(
        'brake',
        t.sailHoist > 0.05 ? 'Lower sails to slow down' : `Slowing to ${DOCK_KNOTS} kt…`,
      )
    }
    if (letterUntil > world.sim.elapsed && v.hunt === 'letter')
      return say('letter', 'Read Mara’s letter')
    const mark = v.course
    if (mark && t.anchorDown) return say('weigh', 'Raise anchor to sail')
    if (mark) {
      const turn = bearing(pos, mark) - t.headingDeg
      const tip =
        t.pointOfSail === 'IRONS' && upwind(mark) ? 'Upwind · Lower sails and row' : mark.name
      return say('chart', `${tip} · ${Math.round(distance(pos, mark))} m`, turn)
    }
    if (!prompt.hidden) prompt.hidden = true
  }

  function interact() {
    if (dialog.open) return
    update()
    if (prompt.hidden) return
    const v = host.voyage(),
      world = host.world()
    if (action === 'dock') {
      const before = v.hunt
      const port = v.dock(world.getHullState())
      if (!port) return
      world.moor(port)
      host.stopShip(false)
      const delivered = before === 'aboard'
      const firstGift = !host.gift.earned
      if (delivered) {
        host.gift.award()
        host.celebrate()
      }
      open(false, arrival(port, v, delivered, firstGift))
    } else if (action === 'brake' || action === 'weigh') {
      host.stopShip(action === 'brake')
    } else if (action === 'raise') {
      if (!v.raise(world.getHullState(), world.getTelemetry().anchorDown)) return
      host.recover()
      open(true)
    } else open(action === 'letter')
  }

  trigger.onclick = () => open(letterUntil > 0)
  prompt.onclick = interact
  return {
    interact,
    update,
    get active() {
      return dialog.open
    },
    toggle() {
      if (dialog.open) close()
      else open(letterUntil > 0)
    },
    step() {
      const v = host.voyage()
      const event = v.step(host.world().getHullState().pos)
      if (event === 'letter') {
        host.tick()
        // Leave the letter on the chart when the player sails past without reading it.
        letterUntil = host.world().sim.elapsed + (v.course ? 4 : 9)
        trigger.classList.add('has-letter')
      }
      if (event === 'island') host.banner(`Discovered · ${v.lastDiscovery}`)
      if (event === 'arrival') host.banner('Course complete')
      if (event === 'float') {
        host.tick()
        host.banner('Red float spotted · Fishing net below')
      }
    },
    reset() {
      close()
      letterRead = false
      letterUntil = 0
      trigger.classList.remove('has-letter')
      prompt.hidden = true
    },
    dispose() {
      window.removeEventListener('keydown', key, true)
      dialog.remove()
      trigger.remove()
      prompt.remove()
    },
  }
}
