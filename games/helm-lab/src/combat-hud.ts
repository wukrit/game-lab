import './combat-hud.css'
import { COMBAT } from './assets/instruments.ts'

const PREFERENCE = 'helm-lab:combat-hud'

// Two cutlasses with brass guards. The same control stays put as the panel opens.
const emblem = `<svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true" fill="currentColor">
  <g stroke="var(--guard)" stroke-width="2.5" stroke-linecap="round">
    <path d="m4 24 6-6m8 0 6 6"/>
  </g>
  <path d="M7 19 21 4l5-2-2 6-14 13Z"/>
  <path d="M21 19 7 4 2 2l2 6 14 13Z" stroke="var(--inlay)" stroke-width="1.3" stroke-linejoin="round"/>
  <path d="M5 16q5 2 7 7m4 0q2-5 7-7" stroke="var(--guard)" stroke-width="2.5" stroke-linecap="round" fill="none"/>
  <circle cx="4" cy="24" r="2"/><circle cx="24" cy="24" r="2"/>
</svg>`

export function attachCombatHud(cancelAim: () => void, tick: () => void) {
  const touch = document.querySelector('.hh-root')
  const host = touch?.querySelector('.hh-deck') ?? touch ?? document.getElementById('hud-actions')
  if (!host) throw new Error('Missing combat HUD mount')

  // Start with a clear sailing view on phones. Keep the existing mouse controls on desktop.
  let expanded = !touch
  try {
    const saved = localStorage.getItem(PREFERENCE)
    if (saved !== null) expanded = saved === 'open'
  } catch {
    // Storage may be disabled in a private browser.
  }

  const button = document.createElement('button')
  button.id = 'combat-toggle'
  button.type = 'button'
  button.setAttribute('data-hh-ui', '')
  button.setAttribute('aria-controls', touch ? 'combat-arc combat-score' : 'gun-row')
  button.innerHTML = touch ? COMBAT : emblem
  const label = document.createElement('span')
  button.append(label)
  host.append(button)

  function paint() {
    document.body.classList.toggle('combat-open', expanded)
    button.setAttribute('aria-expanded', String(expanded))
    button.title = expanded ? 'Hide combat controls' : 'Show combat controls'
    button.setAttribute('aria-label', button.title)
    label.textContent = expanded ? (touch ? 'Hide' : 'Hide combat') : 'Combat'
  }

  function toggle() {
    if (expanded) cancelAim()
    expanded = !expanded
    paint()
    tick()
    try {
      localStorage.setItem(PREFERENCE, expanded ? 'open' : 'closed')
    } catch {
      // Keep the choice for this session.
    }
  }

  // A mobile browser may omit the compatibility click during multi-touch or rapid
  // taps. Use the press directly, leaving native keyboard and assistive clicks intact.
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    if (touch) toggle()
  })
  button.addEventListener('click', (event) => {
    if (!touch || event.detail === 0) toggle()
  })
  // Keyboard activation shouldn't also drop anchor or open the chart.
  button.addEventListener('keydown', (event) => {
    if (event.code === 'Enter' || event.code === 'Space') event.stopPropagation()
  })
  paint()
  return {
    get expanded() {
      return expanded
    },
    dispose() {
      button.remove()
      document.body.classList.remove('combat-open')
    },
  }
}
