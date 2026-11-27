interface GameControl {
  keys: string
  action: string
}

interface GameMeta {
  slug: string
  title: string
  status: 'prototype' | 'playable' | 'polished' | 'paused' | 'archived'
  summary: string
  template?: string
  tags?: string[]
  controls?: GameControl[]
  order?: number
  featured?: boolean
  listed?: boolean
}

const manifestModules = import.meta.glob<GameMeta>('/games/*/game.json', {
  eager: true,
  import: 'default',
})

const thumbnailModules = import.meta.glob<string>('/games/*/thumbnail.{webp,png,jpg,jpeg,svg}', {
  eager: true,
  query: '?url',
  import: 'default',
})

function findThumbnail(slug: string): string | null {
  const prefix = `/games/${slug}/thumbnail.`
  for (const [path, url] of Object.entries(thumbnailModules)) {
    if (path.startsWith(prefix)) return url
  }
  return null
}

function hashHue(slug: string): number {
  let hash = 0
  for (let i = 0; i < slug.length; i++) {
    hash = (hash * 31 + slug.charCodeAt(i)) % 360
  }
  return Math.abs(hash)
}

const games: GameMeta[] = Object.values(manifestModules)
  .filter((g) => g.listed !== false)
  .sort((a, b) => {
    if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1
    const orderDiff = (a.order ?? 100) - (b.order ?? 100)
    if (orderDiff !== 0) return orderDiff
    return a.title.localeCompare(b.title)
  })

const gridEl = document.getElementById('grid') as HTMLElement
const searchEl = document.getElementById('search') as HTMLInputElement
const statusEl = document.getElementById('status-filter') as HTMLSelectElement

function renderCard(game: GameMeta): HTMLElement {
  const card = document.createElement('a')
  card.className = 'card'
  card.href = `/games/${game.slug}/`

  const thumb = document.createElement('div')
  thumb.className = 'thumb'
  const thumbUrl = findThumbnail(game.slug)
  if (thumbUrl) {
    const img = document.createElement('img')
    img.src = thumbUrl
    img.alt = `${game.title} preview`
    thumb.appendChild(img)
  } else {
    const hue = hashHue(game.slug)
    thumb.style.background = `linear-gradient(135deg, hsl(${hue} 55% 24%), hsl(${(hue + 48) % 360} 50% 14%))`
    const label = document.createElement('span')
    label.className = 'thumb-label'
    label.textContent = game.title
    thumb.appendChild(label)
  }

  const body = document.createElement('div')
  body.className = 'card-body'

  const top = document.createElement('div')
  top.className = 'card-top'
  const title = document.createElement('h2')
  title.textContent = game.title
  const badge = document.createElement('span')
  badge.className = `badge badge-${game.status}`
  badge.textContent = game.status
  top.append(title, badge)

  const summary = document.createElement('p')
  summary.className = 'summary'
  summary.textContent = game.summary

  const tags = document.createElement('div')
  tags.className = 'tags'
  for (const tag of game.tags ?? []) {
    const el = document.createElement('span')
    el.className = 'tag'
    el.textContent = tag
    tags.appendChild(el)
  }

  body.append(top, summary, tags)
  card.append(thumb, body)
  return card
}

function render(): void {
  const query = searchEl.value.trim().toLowerCase()
  const status = statusEl.value

  const filtered = games.filter((game) => {
    if (status !== 'all' && game.status !== status) return false
    if (!query) return true
    const haystack = [game.title, game.slug, game.summary, ...(game.tags ?? [])]
      .join(' ')
      .toLowerCase()
    return haystack.includes(query)
  })

  gridEl.replaceChildren()
  if (filtered.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = 'No games match the current filter.'
    gridEl.appendChild(empty)
    return
  }

  for (const game of filtered) {
    gridEl.appendChild(renderCard(game))
  }
}

searchEl.addEventListener('input', render)
statusEl.addEventListener('change', render)
render()
