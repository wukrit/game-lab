import type { Harbor, Voyage } from './sim/voyage.ts'

const seal = `<svg class="harbor-seal" viewBox="0 0 84 84" aria-hidden="true">
  <circle cx="42" cy="42" r="40" fill="#efbd63" stroke="#ffe9ad" stroke-width="2"/>
  <circle cx="42" cy="42" r="35" fill="#144252" stroke="#a86324" stroke-width="2"/>
  <circle cx="42" cy="42" r="31" fill="none" stroke="#f7d488" stroke-width="2" stroke-dasharray="1 5"/>
  <path d="M41 21v29M24 49l11 10h17l11-10q-18 6-39 0Z" fill="#fde4ac" stroke="#ffe7a0" stroke-width="2" stroke-linejoin="round"/>
  <path d="M45 24q13 11 14 22l-14 2zM38 32 26 46h12z" fill="#ffbe3c"/>
  <path d="M24 62q5-4 10 0t10 0t10 0 8 0" fill="none" stroke="#7bdac9" stroke-width="2"/>
  <path d="m21 33 1 4 4 1-4 1-1 4-1-4-4-1 4-1zm42 0 1 4 4 1-4 1-1 4-1-4-4-1 4-1z" fill="#ffd882"/>
</svg>`

export function arrival(port: Harbor, v: Voyage, delivered: boolean, firstGift: boolean) {
  const key = port.id === 'smugglers-key'
  const place = key ? 'Lightkeeper’s Wharf' : 'Turtle Fish Market'
  const restored = v.hunt === 'restored'
  const text = delivered
    ? 'The harbor master counts forty coins. By morning the ferry has a new gold sail. Kit takes her catch to market on the first crossing.'
    : restored
      ? key
        ? 'Mara waves from the ferry landing. A queue of islanders waits for the gold sail.'
        : 'The ferry is running. Fishmongers unload baskets of silver herring while the crew rests ashore.'
      : v.hunt === 'charted'
        ? 'The sailmaker has gold cloth ready. The harbor master can pay her as soon as you bring back the missing silver.'
        : 'The ferry’s sail hangs in shreds. Captain Mara has posted a notice asking for help recovering the villages’ silver.'
  const action = restored
    ? 'Sail the crossing'
    : v.hunt === 'charted'
      ? 'View the crossing'
      : 'Read Mara’s letter'
  const destination = key ? 'turtle-isle' : 'smugglers-key'
  return `<section class="harbor-card" aria-labelledby="port-title">
 ${delivered ? seal : ''}
 <small>${delivered ? 'Silver returned' : 'Docked'} · ${port.name}</small>
 <h2 id="port-title">${delivered ? 'The ferry sails again' : place}</h2>
 <p>${text}</p>
 ${
   delivered
     ? `<p class="keeper-thanks">“The sailmaker saved a strip of gold cloth for you, Captain.” <b>— Mara</b></p>
 <div class="gift"><svg width="40" height="30" viewBox="0 0 40 30" aria-hidden="true"><path d="M4 28V2" stroke="#ffdf98" stroke-width="2"/><path d="M5 3q10-3 18 1t16 0L5 20Z" fill="#ffbf3e"/><path d="M9 3l6 6-6 7" stroke="#98501f" stroke-width="2" fill="none"/></svg><div><small>${firstGift ? 'Earned · All ships' : 'In your collection'}</small>Two Shores pennant</div></div>`
     : ''
 }
 <div class="landing-actions">
 <button type="button" data-do="${restored ? destination : 'hunt'}" class="chart-quiet">${action}</button>
 <button type="button" data-do="depart" class="chart-primary">Cast off</button>
 </div>
 <button type="button" data-do="map" class="port-map">Open chart</button>
 </section>`
}
