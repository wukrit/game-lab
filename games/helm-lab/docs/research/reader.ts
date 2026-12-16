// Offline reading aids. The book, tables and links remain readable without JavaScript.
export function node<T extends HTMLElement>(query: string, parent: ParentNode = document): T {
  const el = parent.querySelector<T>(query)
  if (!el) throw new Error(`Missing atlas element ${query}`)
  return el
}
const chapters = [...document.querySelectorAll<HTMLElement>('article')]
const links = [...document.querySelectorAll<HTMLAnchorElement>('#chapters a')]
const nav = node('nav')
const contents = node('#index')
const closeContents = () => {
  nav.classList.remove('open')
  contents.setAttribute('aria-expanded', 'false')
}
contents.onclick = () =>
  contents.setAttribute('aria-expanded', String(nav.classList.toggle('open')))
document.addEventListener('click', (e) => {
  if (
    e.target !== contents &&
    (!(e.target instanceof Element) || !e.target.closest('nav') || e.target.closest('a'))
  )
    closeContents()
})
node('#print').onclick = () => window.print()

let active = -1
const update = () => {
  const i = Math.max(
    0,
    chapters.findLastIndex((ch) => ch.getBoundingClientRect().top < 125),
  )
  if (i === active) return
  links[active]?.removeAttribute('aria-current')
  const link = links[i]
  link?.setAttribute('aria-current', 'location')
  if (link && nav.offsetHeight > 0) {
    const top = link.offsetTop - nav.scrollTop
    if (top < 0 || top + link.offsetHeight > nav.clientHeight)
      nav.scrollTop = link.offsetTop - nav.clientHeight / 3
  }
  active = i
}
window.addEventListener('scroll', update, { passive: true })
window.addEventListener('load', update)
update()

const dialog = node<HTMLDialogElement>('dialog')
const search = node<HTMLInputElement>('input', dialog)
const found = node('#matches')
const results = node('#results')
const index = chapters.flatMap((ch) => {
  let title = ch.dataset.title
  return [...ch.querySelectorAll('h1,h2,h3,p,li,tr')].map((el, i) => {
    if (el.id) title = `${ch.dataset.title ?? ''} / ${el.textContent}`
    if (!el.id && el.tagName !== 'H1') el.id = `${ch.id}-p${i}`
    const text =
      el instanceof HTMLTableRowElement
        ? [...el.cells].map((cell) => cell.textContent?.trim()).join(' · ')
        : (el.textContent?.trim() ?? '')
    return { anchor: el.id || ch.id, title, text, lower: text.toLowerCase() }
  })
})
function find() {
  const q = search.value.trim().toLowerCase()
  results.replaceChildren()
  dialog.scrollTop = 0
  if (!q) {
    found.textContent = document.body.dataset.search ?? 'Enter a search term.'
    return
  }
  const hits = index.filter((r) => r.lower.includes(q))
  found.textContent =
    hits.length === 0
      ? 'No matches. Try a shorter term.'
      : `${hits.length} matching passages${hits.length > 80 ? ' · showing the first 80' : ''}`
  for (const item of hits.slice(0, 80)) {
    const el = document.createElement('a')
    el.href = `#${item.anchor}`
    const heading = document.createElement('strong')
    heading.textContent = item.title ?? ''
    const mark = document.createElement('mark')
    const start = item.lower.indexOf(q)
    const end = start + q.length
    mark.textContent = item.text.slice(start, end)
    el.append(
      heading,
      (start > 62 ? '…' : '') + item.text.slice(Math.max(0, start - 62), start),
      mark,
      item.text.slice(end, end + 96) + (end + 96 < item.text.length ? '…' : ''),
    )
    el.onclick = () => {
      if (item.anchor.startsWith(`${features.id}-`)) resetFilters()
      dialog.close()
    }
    results.append(el)
  }
}
function showSearch() {
  closeContents()
  dialog.showModal()
  search.select()
  find()
}
node('#find').onclick = showSearch
node('#close').onclick = () => dialog.close()
search.oninput = find
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeContents()
  if (
    e.key === '/' &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !dialog.open &&
    !(e.target instanceof HTMLInputElement)
  ) {
    e.preventDefault()
    showSearch()
  } else if (e.key === 'Enter' && e.target === search) {
    results.querySelector('a')?.click()
  }
})

export function instrument(
  after: string,
  title: string,
  fields: string,
  render: (values: FormData) => string,
) {
  const form = document.createElement('form')
  form.className = 'instrument'
  form.setAttribute('aria-label', title)
  form.innerHTML = `<strong>${title}</strong><div class="fields">${fields}</div><output aria-live="polite"></output>`
  const refresh = () => {
    node('output', form).innerHTML = render(new FormData(form))
  }
  form.oninput = refresh
  form.onsubmit = (e) => e.preventDefault()
  const target = node(after)
  const adjacent = target.closest('.table-wrap') ?? target
  adjacent.after(form)
  refresh()
}

// The index is also the source of the CSV. Keep all rows available to print and search.
const features = node('.feature-index')
const filter = document.createElement('div')
filter.className = 'instrument filters'
filter.id = 'filter'
filter.innerHTML = `<strong>Find a prototype</strong><div class="fields">
  <label>Theme<select id="theme"><option value="">All themes</option></select></label>
  <label>Test needs<select id="scope"><option value="">All</option>
    <option>Here</option><option>Voyage</option><option>World</option>
    <option>Career</option><option>Mode</option></select></label>
  <label>Contains<input id="term" type="search" placeholder="Map, crew, gift…"></label>
  <button type="button" id="reset-index">Reset</button></div>
  <span role="status"></span><button type="button" id="export-features">Save CSV</button>`
node('h2', features).before(filter)
const scope = node<HTMLSelectElement>('#scope')
const theme = node<HTMLSelectElement>('#theme')
const term = node<HTMLInputElement>('#term')
const save = node<HTMLButtonElement>('#export-features')
const groups = [...features.querySelectorAll('h2')].map((heading) => {
  const wrap = heading.nextElementSibling
  if (!(wrap instanceof HTMLElement) || !wrap.classList.contains('table-wrap'))
    throw new Error('Expected a table after each feature heading')
  theme.add(new Option(heading.textContent, heading.id))
  return { heading, wrap, rows: [...wrap.querySelectorAll<HTMLTableRowElement>('tbody tr')] }
})
const records = groups.flatMap(({ heading, rows }) =>
  rows.map((row) => {
    const link = node<HTMLAnchorElement>('a', row)
    const section = node(link.hash)
    const cells = [...row.cells].map((cell) => cell.textContent.trim())
    if (
      cells.length !== 4 ||
      !Array.from(scope.options).some((o) => o.value && o.value === cells[2])
    )
      throw new Error(`Invalid register row ${cells.join('/')}`)
    return {
      row,
      theme: heading.id,
      scope: cells[2],
      text: cells.join(' ').toLowerCase(),
      fields: [
        heading.textContent,
        ...cells,
        section.closest('article')?.dataset.title ?? '',
        section.textContent,
        link.hash,
      ],
    }
  }),
)
function filterFeatures() {
  let count = 0
  for (const item of records) {
    item.row.hidden =
      (!!theme.value && item.theme !== theme.value) ||
      (!!scope.value && item.scope !== scope.value) ||
      !item.text.includes(term.value.trim().toLowerCase())
    if (!item.row.hidden) count++
  }
  for (const { heading, wrap, rows } of groups) {
    wrap.hidden = rows.every((row) => row.hidden)
    heading.toggleAttribute('hidden', wrap.hidden)
  }
  save.disabled = count === 0
  node('[role=status]', filter).textContent = `${count} of ${records.length} features`
}
function resetFilters() {
  theme.value = ''
  scope.value = ''
  term.value = ''
  filterFeatures()
}
filter.oninput = filterFeatures
node('#reset-index').onclick = resetFilters
save.onclick = () => {
  const lines = [
    [
      'Theme',
      'Feature',
      'Reference behavior',
      'Test needs',
      'Question for Helm Lab',
      'Chapter',
      'Section',
      'Reader anchor',
    ],
    ...records.filter((r) => !r.row.hidden).map((r) => r.fields),
  ]
  saveCsv(document.body.dataset.csv ?? 'Helm-Lab-Features.csv', lines)
}
export function saveCsv(filename: string, lines: string[][]) {
  const csv = lines
    .map((fields) => fields.map((value) => `"${value.replaceAll('"', '""')}"`).join(','))
    .join('\r\n')
  const link = document.createElement('a')
  link.download = filename
  link.href = URL.createObjectURL(
    new Blob(['\uFEFF', csv, '\r\n'], { type: 'text/csv;charset=utf-8' }),
  )
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
filterFeatures()

// A subtle edge marks extra columns on narrow screens. Label tables by subject.
const tables = [...document.querySelectorAll<HTMLElement>('.table-wrap')]
function checkWidth(el: HTMLElement) {
  const extra = el.scrollWidth - el.clientWidth
  el.classList.toggle('continued', extra > el.scrollLeft + 2)
  el.tabIndex = extra > 2 ? 0 : -1
}
for (const table of tables) {
  const label = node('thead tr', table)
  table.setAttribute('aria-label', [...label.children].map((c) => c.textContent).join(', '))
  table.addEventListener('scroll', () => checkWidth(table), { passive: true })
}
const measure = new ResizeObserver((entries) => {
  for (const { target } of entries) if (target instanceof HTMLElement) checkWidth(target)
})
for (const table of tables) measure.observe(table)
