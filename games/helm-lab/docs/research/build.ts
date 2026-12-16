/**
 * Build the stand-alone reading copies from the adjacent, trusted Markdown.
 * Run with Bun at any working directory. No game build or web server required.
 */
import { mkdir, readdir } from 'node:fs/promises'
import { basename, join, relative, resolve } from 'node:path'
import { zipSync } from 'fflate'
import { chromium } from 'playwright'

interface Atlas {
  source: string
  title: string
  footer: string
  name: string
  destination: string
  csv: string
  bundle: string
  features: number
  hints: string
  group: (chapter: number) => string
  results: unknown
  extras?: Record<string, string>
  downloads?: Record<string, string>
}

export async function buildAtlas(book: Atlas) {
  const { source, name } = book
  const downloads = { '#export-features': book.csv, ...book.downloads }
  const repo = resolve(source, '../../../..')
  const output = join(repo, 'exports', book.destination)
  await mkdir(output, { recursive: true })

  const chapters = [
    'README.md',
    ...(await readdir(source)).filter((f) => /^\d.*\.md$/.test(f)).sort(),
  ]
  const index = chapters.find((f) => f.endsWith('-features.md'))
  if (!index) throw new Error('Missing feature register')
  const escapeHtml = (s: string) =>
    s
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const id = (name: string) => (name === 'README.md' ? 'atlas' : `ch-${name.split('-')[0]}`)
  const slug = (section: string) =>
    section
      .toLowerCase()
      .replace(/[^a-z0-9 -]/g, '')
      .replaceAll(' ', '-')
  const sourceAt = (path: string) => {
    const info = Bun.spawnSync(['git', 'log', '-1', '--format=%H', '--', path], { cwd: repo })
    const revision =
      info.stdout.toString().trim() ||
      Bun.spawnSync(['git', 'branch', '--show-current'], { cwd: repo }).stdout.toString().trim()
    return `https://github.com/wukrit/game-lab/blob/${revision || 'main'}/${path}`
  }
  const resolved = new Map<string, string>()
  const entries: string[] = []
  const articles: string[] = []
  let references = 0

  for (const file of chapters) {
    const md = await Bun.file(join(source, file)).text()
    const heading = md.match(/^# (.+)$/m)?.[1]
    if (!heading) throw new Error(`Chapter has no title in ${file}`)
    const title = file === 'README.md' ? 'Research atlas' : heading.replace(/^\d+a? · /, '')
    const number = file === 'README.md' ? '•' : file.split('-')[0]
    const body = md.replace(/^# .+\n+/, '').replace(/^\[.*?Research atlas\].*?\n\n/, '')
    let html = Bun.markdown.html(body)
    // Keep the paired Helm Lab canvas examples available offline and in print.
    for (const [, image] of html.matchAll(/<img [^>]*?src="([^"]+)"/g)) {
      if (!image || !/^data\/views\/[a-z-]+\.webp$/.test(image))
        throw new Error(`Unsupported local illustration in ${file}`)
      const bytes = await Bun.file(join(source, image)).bytes()
      html = html.replace(
        `src="${image}"`,
        `src="data:image/webp;base64,${Buffer.from(bytes).toString('base64')}"`,
      )
    }
    for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
      if (!href) continue
      if (href.startsWith('https://')) {
        references++
        continue
      }
      if (href.startsWith('#') || resolved.has(href)) continue
      const [name = '', section] = href.split('#')
      const path = resolve(source, name)
      if (!path.startsWith(`${repo}/`) || !(await Bun.file(path).exists()))
        throw new Error(`Invalid project link ${href} in ${file}`)
      const inside = chapters.includes(name)
      const target = inside ? `#${id(name)}` : sourceAt(relative(repo, path))
      resolved.set(href, section ? `${target}${inside ? '-' : '#'}${section}` : target)
    }
    html = html.replace(/href="([^"]+)"/g, (_, href: string) => {
      const url = resolved.get(href) ?? href
      return url.startsWith('#') ? `href="${url}"` : `href="${url}" target="_blank" rel="noopener"`
    })
    html = html.replace(
      /<h([23])>(.+?)<\/h\1>/g,
      (_, level, section) => `<h${level} id="${id(file)}-${slug(section)}">${section}</h${level}>`,
    )
    html = html.replace(/<table>([\s\S]*?)<\/table>/g, (_, content: string) => {
      const columns = (content.match(/<th[ >]/g) ?? []).length
      return `<div tabindex="0" role="region" aria-label="Scrollable table" class="table-wrap"><table data-cols="${columns}">${content}</table></div>`
    })
    entries.push(`<a href="#${id(file)}"><span>${number}</span>${escapeHtml(title)}</a>`)
    const chapter = Number.parseInt(file, 10)
    const group = book.group(chapter)
    const caption =
      number === '•'
        ? 'Helm Lab &nbsp; / &nbsp; Mechanics research'
        : `Chapter ${number} &nbsp; / &nbsp; ${group}`
    const displayTitle =
      number === '•'
        ? `${escapeHtml(book.title)} <small>A research atlas for Helm Lab</small>`
        : escapeHtml(title)
    articles.push(`<article id="${id(file)}"${file === index ? ' class="feature-index"' : ''} data-title="${escapeHtml(title)}">
<header><div class="kicker">${caption}</div><h1>${displayTitle}</h1></header>${html}</article>`)
  }
  const script = await Bun.build({
    entrypoints: [join(source, 'tools/reader.ts')],
    target: 'browser',
    minify: true,
  })
  if (!script.success || !script.outputs[0]) throw new Error(script.logs.join('\n'))
  const js = await script.outputs[0].text()
  const css =
    (await Bun.file(join(import.meta.dir, 'reader.css')).text()) +
    '\n' +
    (await Bun.file(join(source, 'tools/reader.css')).text())
  const file = join(output, `${name}.html`)
  const content = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(book.title)} · Helm Lab research atlas</title>
<style>${css}</style></head>
<body data-search="${escapeHtml(book.hints)}" data-csv="${escapeHtml(book.csv)}">
<div class="tools">
<button type="button" id="index" aria-expanded="false" aria-controls="chapters">Contents</button>
<a class="home" href="#atlas">Helm Lab <span> / Research atlas</span></a>
<a class="features" href="#${id(index)}">Features</a>
<button type="button" id="find" aria-haspopup="dialog">Search <kbd>/</kbd></button>
<button type="button" id="print">Print</button>
</div>
<div class="layout">
<nav id="chapters" aria-label="Chapters">
<p>Reading guide</p>${entries.join('\n')}
</nav>
<main id="book">${articles.join('\n')}</main>
</div>
<dialog aria-label="Search the atlas"><div class="lookup">
<input type="search" aria-label="Search all chapters" autocomplete="off" placeholder="Find a rule, ship or timestamp…">
<button type="button" id="close">Done</button></div>
<p id="matches" role="status"></p><div id="results"></div></dialog>
<script type="application/json" id="research-data">${JSON.stringify(book.results).replaceAll('<', '\\u003c')}</script>
<script>${js}</script></body></html>`
  await Bun.write(file, content)
  console.log(
    basename(file),
    `${chapters.length} chapters including index, ${references} external citations`,
  )
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(Bun.pathToFileURL(file).href)
    if (errors.length) throw new Error(errors.join('\n'))
    for (const [selector, filename] of Object.entries(downloads)) {
      const download = page.waitForEvent('download')
      await page.locator(selector).click()
      await (await download).saveAs(join(output, filename))
    }
    await page.emulateMedia({ media: 'print' })
    const audit = await page.evaluate(async () => {
      await document.fonts.ready
      const ids = [...document.querySelectorAll('[id]')].map((el) => el.id)
      return {
        chapters: document.querySelectorAll('article').length,
        duplicates: ids.length - new Set(ids).size,
        features: document.querySelectorAll('.feature-index tbody tr').length,
        bad: [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')]
          .filter((a) => !document.getElementById(a.hash.slice(1)))
          .map((a) => a.hash),
      }
    })
    if (
      errors.length ||
      audit.bad.length ||
      audit.duplicates ||
      audit.features !== book.features ||
      audit.chapters !== chapters.length
    )
      throw new Error(JSON.stringify({ errors, audit }))
    // Chromium can place a block destination below the printed heading. Target
    // the actual text line so a chapter jump also works over a page break.
    const pdfinfo = Bun.which('pdfinfo')
    await page.evaluate((addPageNumbers) => {
      for (const el of document.querySelectorAll('article,h2[id],h3[id]')) {
        const heading = el.querySelector('.kicker') ?? el
        const line = document.createElement('span')
        line.id = `${el.id}-line`
        line.append(...heading.childNodes)
        heading.append(line)
      }
      for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
        link.hash = `${link.hash}-line`
      }
      if (addPageNumbers) {
        const contents = document.querySelector('#atlas table')
        for (const row of contents?.querySelectorAll('tbody tr') ?? []) {
          const number = document.createElement('td')
          number.className = 'folio'
          number.textContent = '00'
          row.append(number)
        }
        const head = document.createElement('th')
        head.textContent = 'Page'
        contents?.querySelector('thead tr')?.append(head)
      }
    }, !!pdfinfo)
    const print = () =>
      page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: true,
        headerTemplate: '<div></div>',
        outline: true,
        tagged: true,
        footerTemplate: `<div style="font:9px sans-serif;letter-spacing:1px;color:#496168;padding:0 17mm;width:100%;display:flex;justify-content:space-between"><span>HELM LAB &nbsp; / &nbsp; ${escapeHtml(book.footer)} &nbsp; / &nbsp; RESEARCH ATLAS</span><span><span class="pageNumber"></span> &nbsp; / &nbsp; <span class="totalPages"></span></span></div>`,
      })
    let pdf = await print()
    if (pdfinfo) {
      // Poppler is optional. Reserve the number column before the first render
      // and verify the final page breaks after filling it.
      const getPages = (data: Uint8Array) => {
        const destinations = Bun.spawnSync([pdfinfo, '-dests', '-'], { stdin: data })
        const headings = destinations.stdout
          .toString()
          .matchAll(/^\s*(\d+)\s+.*"(ch-\d+a?-line)"$/gm)
        const pages = Object.fromEntries(Array.from(headings, ([, p, key]) => [`#${key}`, p]))
        if (Object.keys(pages).length !== chapters.length - 1)
          throw new Error('Missing PDF chapter destinations')
        return pages
      }
      const pages = getPages(pdf)
      await page.evaluate((numbers) => {
        for (const number of document.querySelectorAll('#atlas .folio')) {
          const hash = number.parentElement?.querySelector('a')?.hash
          if (!hash || !numbers[hash]) throw new Error('Missing chapter in printed index')
          number.textContent = numbers[hash]
        }
      }, pages)
      pdf = await print()
      if (JSON.stringify(pages) !== JSON.stringify(getPages(pdf)))
        throw new Error('Page references changed after printing')
    }
    await Bun.write(join(output, `${name}.pdf`), pdf)
  } finally {
    await browser.close()
  }
  const files: Record<string, Uint8Array> = {}
  for (const entry of [`${name}.html`, `${name}.pdf`, ...Object.values(downloads)]) {
    files[entry] = await Bun.file(join(output, entry)).bytes()
  }
  for (const [entry, path] of Object.entries(book.extras ?? {})) {
    files[entry] = await Bun.file(join(source, path)).bytes()
  }
  await Bun.write(join(output, book.bundle), zipSync(files, { level: 6 }))
  console.log(`Wrote reading copies to ${output}`)
}
