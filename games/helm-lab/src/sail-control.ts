import { FAN, SAIL } from './assets/instruments.ts'
import { fanChoice, nearestStage, SAIL_STAGES } from './sail-fan.ts'

/** Keep the button mounted through capture. A tap leaves the fan open for a second tap. */
export function attachSailControl(root: HTMLElement, select: (target: number) => void) {
  const host = document.createElement('div')
  host.className = 'hh-sail-slot'
  host.setAttribute('data-hh-ui', '')
  host.innerHTML = `<button type="button" class="hh-sailpill" aria-expanded="false" aria-controls="sail-fan">${SAIL}</button>
 <div id="sail-fan" role="group" aria-label="Sail settings" hidden>${FAN}</div>`
  function part<T extends Element>(selector: string) {
    const el = host.querySelector<T>(selector)
    if (!el) throw new Error(`Missing sail control ${selector}`)
    return el
  }
  const button = part<HTMLButtonElement>('button')
  const label = part<SVGTextElement>('.hh-setting')
  const boats = button.querySelectorAll('.hh-boat')
  const fan = part<HTMLElement>('#sail-fan')
  fan.querySelector('svg')?.removeAttribute('aria-hidden')
  const petals = fan.querySelectorAll<SVGGElement>('.hh-stage')
  const shade = document.createElement('div')
  shade.className = 'hh-shade'
  shade.setAttribute('data-hh-ui', '')
  root.append(shade)
  let pointer: number | null = null
  let originX = 0,
    originY = 0
  let timer = 0
  let selected = -1
  let hover = -1
  let bounds: DOMRect | null = null
  let backing = false
  let fromButton = false

  function paint() {
    petals.forEach((petal, index) => {
      petal.setAttribute('aria-pressed', String(index === selected))
      petal.classList.toggle('hh-highlight', index === (hover < 0 ? selected : hover))
    })
  }
  function show(open: boolean) {
    fan.hidden = !open
    root.classList.toggle('hh-selecting', open)
    button.setAttribute('aria-expanded', String(open))
    bounds = open ? fan.getBoundingClientRect() : null
  }
  function reset() {
    window.clearTimeout(timer)
    if (pointer !== null && host.hasPointerCapture(pointer)) host.releasePointerCapture(pointer)
    pointer = null
    backing = false
    hover = -1
    if (!fan.hidden) show(false)
    paint()
  }
  function commit(index: number) {
    reset()
    const stage = SAIL_STAGES[index]
    if (stage) select(stage.target)
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointer) return
    if (!bounds && Math.hypot(e.clientX - originX, e.clientY - originY) > 12) {
      window.clearTimeout(timer)
      show(true)
    }
    if (!bounds?.width) return
    const scale = 310 / bounds.width
    const next = fanChoice(
      (e.clientX - bounds.left - bounds.width / 2) * scale,
      (e.clientY - bounds.bottom) * scale,
      root.classList.contains('is-mirrored'),
    )
    if (next !== hover) {
      hover = next
      backing = false
      paint()
    }
  }
  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointer !== null) return
    e.preventDefault()
    pointer = e.pointerId
    originX = e.clientX
    originY = e.clientY
    fromButton = button.contains(e.target as Node)
    const tappedOpen = !fan.hidden
    host.setPointerCapture(pointer)
    if (!tappedOpen) timer = window.setTimeout(() => show(true), 190)
    else {
      move(e)
      // Preserve the backed-sail gesture by holding Stop in the open fan.
      if (!fromButton && hover === 0)
        timer = window.setTimeout(() => {
          if (hover === 0) {
            backing = true
            select(0)
          }
        }, 260)
    }
  })
  host.addEventListener('pointermove', move)
  host.addEventListener('pointerup', (e) => {
    if (e.pointerId !== pointer) return
    window.clearTimeout(timer)
    move(e)
    pointer = null
    if (fan.hidden && fromButton) show(true)
    else commit(hover)
  })
  for (const type of ['lostpointercapture', 'pointercancel'] as const) {
    host.addEventListener(type, (e) => {
      if (e.pointerId === pointer) reset()
    })
  }
  shade.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    reset()
  })
  button.addEventListener('click', (e) => {
    if (e.detail === 0) show(!!fan.hidden)
  })
  petals.forEach((petal, i) => {
    petal.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        e.stopPropagation()
        commit(i)
        button.focus()
      }
    })
  })
  return {
    host,
    reset,
    get active() {
      return pointer !== null || !fan.hidden
    },
    get back() {
      return backing
    },
    update(hoist: number) {
      const next = nearestStage(hoist)
      if (selected === next) return
      selected = next
      const name = SAIL_STAGES[next]?.label ?? 'Stop'
      label.textContent = name
      button.setAttribute('aria-label', `Sails, ${name}`)
      boats.forEach((boat, i) => {
        boat.classList.toggle('hh-current', i === next)
      })
      paint()
    },
  }
}
