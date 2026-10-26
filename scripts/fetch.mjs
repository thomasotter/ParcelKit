// Fetches source logos for every brand in brands.json into sources/<id>/.
// Order: Simple Icons (CC0, single-colour symbol), then Wikidata via the brand's own website
// (small logo P8972, icon P2910, logo P154). Existing sources are kept unless --force.
// Usage: node scripts/fetch.mjs [--force] [--site] [id…]
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { trace } from './trace.mjs'

const UA = 'parcelkit/0.1 (otter.thomas@icloud.com)'
// Brand sites often turn away anything that doesn't look like a browser; Wikimedia wants a contact.
const BROWSER = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' }
const args = process.argv.slice(2)
const force = args.includes('--force')
const redoSites = args.includes('--site') // look at every brand's site again, keep the rest
const only = args.filter(a => !a.startsWith('--'))

const brands = JSON.parse(await fs.readFile('brands.json', 'utf8'))
  .filter(b => !only.length || only.includes(b.id))
const si = JSON.parse(await fs.readFile('node_modules/simple-icons/data/simple-icons.json', 'utf8'))
const siIcons = Array.isArray(si) ? si : si.icons

const norm = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
const host = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
const hostMatches = (h, domains) => domains.some(d => h === d || h.endsWith('.' + d))
const exists = p => fs.access(p).then(() => true, () => false)
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function get(url, type = 'json', body) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET', body,
      headers: { 'User-Agent': UA, Accept: type === 'json' ? 'application/sparql-results+json, application/json' : '*/*' },
    })
    if (res.status === 429 || res.status >= 500) { await sleep(2000 * (attempt + 1)); continue }
    if (!res.ok) throw new Error(`${res.status} ${url.slice(0, 120)}`)
    return type === 'json' ? res.json() : res.text()
  }
  throw new Error(`gave up on ${url}`)
}

function simpleIcon(b) {
  if (b.si === '-') return null
  if (b.si) return siIcons.find(i => (i.slug ?? slugOf(i.title)) === b.si)
  const names = [b.name, b.id].map(norm)
  return siIcons.find(i => names.includes(norm(i.title)) || names.includes(i.slug ?? slugOf(i.title)))
}
// Simple Icons derives slugs from titles when the data has none.
const slugOf = t => t.toLowerCase().replace(/\+/g, 'plus').replace(/\./g, 'dot').replace(/&/g, 'and')
  .normalize('NFD').replace(/[^a-z0-9]/g, '')

// Wikidata: one SPARQL round for all brands, matching the official website (P856) on URL variants.
const LOGO_PROPS = { P8972: 'wikidata-small-logo', P2910: 'wikidata-icon', P154: 'wikidata-logo' }
async function wikidataByWebsite(list) {
  const found = {}
  for (let i = 0; i < list.length; i += 40) {
    const batch = list.slice(i, i + 40)
    const values = batch.flatMap(b => b.domains.flatMap(d =>
      ['https://', 'http://'].flatMap(s => ['', 'www.'].flatMap(w => ['', '/'].map(t => `<${s}${w}${d}${t}>`)))))
    const q = `SELECT ?item ?site ?p ?file WHERE {
      VALUES ?site { ${values.join(' ')} }
      VALUES ?p { wdt:P8972 wdt:P2910 wdt:P154 }
      ?item wdt:P856 ?site; ?p ?file. }`
    const res = await get('https://query.wikidata.org/sparql', 'json', new URLSearchParams({ query: q }))
    for (const r of res.results.bindings) {
      const b = batch.find(b => hostMatches(host(r.site.value), b.domains))
      if (!b) continue
      const prop = r.p.value.split('/').pop()
      ;(found[b.id] ??= { item: r.item.value.split('/').pop(), files: {} }).files[prop] ??= r.file.value
    }
  }
  return found
}

// Fallback for brands whose website on Wikidata differs from our domains: search by name,
// accept only when one of the item's websites is on one of the brand's domains.
async function wikidataByName(b) {
  const s = await get(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&limit=7&search=${encodeURIComponent(b.name)}`)
  const ids = s.search.map(x => x.id)
  if (!ids.length) return null
  const e = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.join('|')}`)
  for (const id of ids) {
    const c = e.entities[id]?.claims ?? {}
    const sites = (c.P856 ?? []).map(x => x.mainsnak.datavalue?.value).filter(Boolean)
    if (!sites.some(u => hostMatches(host(u), b.domains))) continue
    const files = {}
    for (const p of Object.keys(LOGO_PROPS)) {
      const v = c[p]?.[0]?.mainsnak.datavalue?.value
      if (v) files[p] = 'http://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(v)
    }
    if (Object.keys(files).length) return { item: id, files }
  }
  return null
}

async function commonsInfo(filePathUrl) {
  const title = 'File:' + decodeURIComponent(filePathUrl.split('/Special:FilePath/')[1])
  const r = await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&titles=${encodeURIComponent(title)}`)
  const ii = Object.values(r.query.pages)[0]?.imageinfo?.[0]
  return ii && { url: ii.url.split('?')[0], page: ii.descriptionurl, license: ii.extmetadata?.LicenseShortName?.value ?? 'unknown' }
}

const todo = []
for (const b of brands) if (force || !(await exists(`sources/${b.id}/source.json`))) todo.push(b)
console.log(`${todo.length} brands to fetch`)

const byWebsite = await wikidataByWebsite(todo)
for (const b of todo) {
  const dir = `sources/${b.id}`
  await fs.mkdir(dir, { recursive: true })
  const meta = { fetched: new Date().toISOString().slice(0, 10), files: {} }

  const icon = simpleIcon(b)
  if (icon) {
    const slug = icon.slug ?? slugOf(icon.title)
    await fs.copyFile(`node_modules/simple-icons/icons/${slug}.svg`, `${dir}/simple-icons.svg`)
    meta.files['simple-icons'] = { slug, title: icon.title, hex: icon.hex, source: icon.source, license: 'CC0-1.0 (Simple Icons)' }
  }

  let wd = byWebsite[b.id]
  if (!wd) wd = await wikidataByName(b).catch(e => (console.warn(b.id, e.message), null))
  if (wd) {
    meta.wikidata = wd.item
    for (const [p, name] of Object.entries(LOGO_PROPS)) {
      if (!wd.files[p]) continue
      const info = await commonsInfo(wd.files[p]).catch(() => null)
      if (!info) continue
      if (!info.url.toLowerCase().endsWith('.svg')) { meta.files[name] = { ...info, skipped: 'not an SVG' }; continue }
      await fs.writeFile(`${dir}/${name}.svg`, await get(info.url, 'text'))
      meta.files[name] = info
    }
  }

  await fs.writeFile(`${dir}/source.json`, JSON.stringify(meta, null, 2) + '\n')
  console.log(b.id.padEnd(22), Object.keys(meta.files).join(', ') || '-')
}

// The brand's own site says how the brand dresses itself: the app icon (apple-touch-icon or
// manifest icon) is its own square tile, theme-color and the pinned-tab colour are its colour,
// and an SVG favicon or pinned-tab icon is usually the square mark.
async function site(b) {
  for (const d of b.domains.slice(0, 2)) {
    for (const origin of [`https://www.${d}`, `https://${d}`]) {
      const res = await fetch(origin, { headers: BROWSER, signal: AbortSignal.timeout(10000) }).catch(() => null)
      if (!res?.ok) continue
      const html = await res.text()
      const tags = [...html.matchAll(/<(?:link|meta)\b[^>]*>/gi)].map(m => m[0])
      const attr = (tag, n) => tag?.match(new RegExp(`\\b${n}=["']([^"']+)["']`, 'i'))?.[1] ?? ''
      const rel = t => attr(t, 'rel').toLowerCase()
      const abs = h => new URL(h.replace(/&amp;/g, '&'), res.url).href
      const hex = v => (/^#([0-9a-f]{3}){1,2}$/i.test(v ?? '') ? v.toUpperCase() : undefined)
      const out = { page: res.url, colours: {} }
      out.colours.theme = hex(attr(tags.find(t => /\bname=["']theme-color["']/i.test(t)), 'content'))
      out.colours.pinned = hex(attr(tags.find(t => rel(t) === 'mask-icon'), 'color'))

      // App icons, biggest first: apple-touch-icon, big favicons, the manifest's, then the default path.
      const size = s => Math.max(0, ...String(s ?? '').split(/\s+/).map(x => parseInt(x) || 0))
      const icons = tags.filter(t => rel(t).startsWith('apple-touch-icon')).map(t => ({ url: abs(attr(t, 'href')), size: size(attr(t, 'sizes')) || 180 }))
      // A big PNG favicon is usually the same square tile.
      for (const t of tags) if (rel(t) === 'icon' && size(attr(t, 'sizes')) >= 96 && !/svg/i.test(attr(t, 'type'))) icons.push({ url: abs(attr(t, 'href')), size: size(attr(t, 'sizes')) })
      const man = tags.find(t => rel(t) === 'manifest')
      if (man) {
        const m = await fetch(abs(attr(man, 'href')), { headers: BROWSER, signal: AbortSignal.timeout(10000) }).then(r => r.json()).catch(() => null)
        if (m) {
          out.colours.manifestTheme = hex(m.theme_color); out.colours.manifestBackground = hex(m.background_color)
          for (const i of m.icons ?? []) if (i.src && !/monochrome/.test(i.purpose ?? '')) icons.push({ url: new URL(i.src, abs(attr(man, 'href'))).href, size: size(i.sizes) })
        }
      }
      icons.sort((x, y) => y.size - x.size).push({ url: new URL('/apple-touch-icon.png', res.url).href, size: 0 })
      for (const i of icons) {
        const r = await fetch(i.url, { headers: BROWSER, signal: AbortSignal.timeout(10000) }).catch(() => null)
        if (!r?.ok || !/image\/(png|jpe?g|webp)/.test(r.headers.get('content-type') ?? '')) continue
        const png = await sharp(Buffer.from(await r.arrayBuffer())).png().toBuffer().catch(() => null)
        if (png) { out.app = { url: i.url, png }; break }
      }

      const svgs = tags.filter(t => /icon/.test(rel(t)) && (/svg/i.test(attr(t, 'type')) || /\.svg(\?|$)/i.test(attr(t, 'href'))))
      svgs.sort((x, y) => (rel(x) === 'mask-icon') - (rel(y) === 'mask-icon'))
      for (const t of svgs) {
        const url = abs(attr(t, 'href'))
        const svg = await fetch(url, { headers: BROWSER, signal: AbortSignal.timeout(10000) }).then(r => r.text()).catch(() => '')
        if (/<svg\b/i.test(svg) && svg.length < 200_000) { out.icon = { url, svg, rel: rel(t) }; break }
      }
      out.logo = await siteLogo(html, res.url, b)
      return out
    }
  }
  return null
}

// The logo in the site's header: an <img> of an SVG, or an inline <svg>, that says "logo" or the
// brand's name, itself or in the link or element right around it. Pages that only build their
// header with JavaScript have none to find.
// Words that mark an interface icon rather than a logo, in English and the languages of the
// sites in the kit: carts, accounts, search, help, contact, maps, media, alerts, menus.
const UI_ICON = 'search|zoek|busca|pesquis|suche|recherche|cart|winkelwagen|carrinho|carrito|warenkorb|panier|basket|bag|bolsa|' +
  'menu|hamburger|burger|toggle|close|arrow|chevron|caret|external|account|user|person|profile|avatar|login|log-?in|logout|sign-?in|' +
  'inloggen|entrar|anmelden|flag|country|language|lang-|globe|location|marker|map-|maps|locator|store-?finder|pin-|' +
  'phone|tel-|call|whatsapp|chat|mail|envelope|newsletter|nieuwsbrief|contact|help|faq|question|support|headset|klantenservice|' +
  'play|video|camera|eye|view|alert|warning|notice|info-|cookie|truck|delivery-icon|factory|calendar|clock|wish|favou?rite|favoriet|heart|verlanglijst'
const NOT_LOGO = new RegExp(`insta|facebook|twitter|tiktok|youtube|linkedin|pinterest|social|usp|payment|ideal|klarna|paypal|thuiswinkel|trustpilot|kiyoh|capterra|award|keurmerk|rating|review|app-?store|google-?play|magazine|blog|${UI_ICON}`, 'i')
// Header logos are wide (a wordmark); a square image that doesn't carry the brand's name is an
// interface icon: a cart, a phone, a question mark, a menu. Square logos come from BIMI, the
// favicon or the app icon instead.
function squareIcon(svg) {
  const vb = svg.match(/<svg\b[^>]*\bviewBox=["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i)
  const wh = svg.match(/<svg\b[^>]*\bwidth=["']([\d.]+)[^"']*["'][^>]*\bheight=["']([\d.]+)/i)
  const [w, h] = (vb ?? wh ?? []).slice(1).map(Number)
  return w > 0 && h > 0 && w / h > 0.75 && w / h < 1.33
}

// Never a logo, even when it links home: other companies' marks.
const OTHER_MARK = /insta|facebook|twitter|tiktok|youtube|linkedin|pinterest|whatsapp|paypal|klarna|ideal|thuiswinkel|trustpilot|kiyoh|capterra|app-?store|google-?play|hamburger|burger|toggle|menu-?(icon|button|toggle)/i
async function siteLogo(html, page, b) {
  const name = new RegExp(b.name.replace(/[^\p{L}\p{N}]+/gu, '.?'), 'iu')
  const said = s => NOT_LOGO.test(s) ? 0 : (/logo/i.test(s) ? 1 : 0) + (name.test(s) ? 2 : 0)
  // The elements the image sits in: the opening tags before it, back to the last closing tag, so
  // a sibling's attributes (the search button next to the logo) don't count.
  const parent = i => { const pre = html.slice(Math.max(0, i - 400), i); return pre.slice(pre.lastIndexOf('</') + 1) }
  const found = []
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const src = m[0].match(/\bsrc=["']([^"']+\.svg(?:\?[^"']*)?)["']/i)?.[1]
    const score = src && said(m[0] + parent(m.index))
    if (score) found.push({ at: m.index, score, url: new URL(src.replace(/&amp;/g, '&'), page).href })
  }
  for (const m of html.matchAll(/<svg\b[\s\S]*?<\/svg>/gi)) {
    const about = m[0].slice(0, m[0].indexOf('>') + 1) + (m[0].match(/<title>[^<]*/i)?.[0] ?? '') + parent(m.index)
    const score = said(about)
    if (!score) continue
    // A sprite (<use href="#id">) points at a <symbol> elsewhere on the page: draw that instead.
    const ref = m[0].match(/<use\b[^>]*?(?:xlink:)?href=["']#([^"']+)["']/i)?.[1]
    const symbol = ref && html.match(new RegExp(`<symbol\\b[^>]*\\bid=["']${ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>([\\s\\S]*?)<\\/symbol>`, 'i'))
    const svg = symbol ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${symbol[0].match(/viewBox=["']([^"']+)/i)?.[1] ?? m[0].match(/viewBox=["']([^"']+)/i)?.[1]}">${symbol[1]}</svg>`
      : !ref && m[0].length > 300 ? m[0] : null
    if (svg) found.push({ at: m.index, score, svg })
  }
  // Best said first, then the one highest on the page: the header comes before the footer. Of
  // the ones that only say "logo", just the first counts; later ones are partners and sub-brands.
  const firstLogo = found.filter(f => f.score === 1).sort((x, y) => x.at - y.at)[0]
  found.splice(0, found.length, ...found.filter(f => f.score > 1 || f === firstLogo))
  found.sort((x, y) => y.score - x.score || x.at - y.at)
  for (const f of found.slice(0, 3)) {
    const svg = f.svg ?? await fetch(f.url, { headers: BROWSER, signal: AbortSignal.timeout(10000) }).then(r => r.ok ? r.text() : '').catch(() => '')
    if (squareIcon(svg) && f.score < 2) continue
    if (/<svg\b/i.test(svg) && svg.length < 200_000) return { url: f.url ?? page, svg: f.svg ? svg.replace(/^<svg\b(?![^>]*xmlns=)/i, '<svg xmlns="http://www.w3.org/2000/svg"') : svg }
  }
  return null
}

const pending = []
for (const b of brands) {
  const meta = JSON.parse(await fs.readFile(`sources/${b.id}/source.json`, 'utf8'))
  // Sites without an app icon yet are tried again; they may have been down or turned us away.
  if (force || redoSites || !meta.site?.app || !('logo' in meta.site)) pending.push([b, meta])
}
console.log(`${pending.length} sites to check for an app icon, colours and an SVG icon`)
const queue = [...pending]
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let job; (job = queue.shift());) {
    const [b, meta] = job
    const found = await site(b).catch(() => null)
    delete meta.siteTried
    meta.site = { tried: new Date().toISOString().slice(0, 10), page: found?.page ?? null, colours: found?.colours ?? {}, logo: found?.logo?.url ?? null }
    if (found?.app) {
      await fs.writeFile(`sources/${b.id}/app-icon.png`, found.app.png)
      meta.site.app = found.app.url
    }
    if (found?.logo) {
      await fs.writeFile(`sources/${b.id}/site-logo.svg`, found.logo.svg)
      meta.files['site-logo'] = { url: found.logo.url, page: found.page, license: "brand's own site" }
    } else if (found) {
      await fs.rm(`sources/${b.id}/site-logo.svg`, { force: true })
      delete meta.files['site-logo']
    }
    if (found?.icon) {
      await fs.writeFile(`sources/${b.id}/site-icon.svg`, found.icon.svg)
      meta.files['site-icon'] = { url: found.icon.url, page: found.page, rel: found.icon.rel, license: "brand's own site" }
    }
    await fs.writeFile(`sources/${b.id}/source.json`, JSON.stringify(meta, null, 2) + '\n')
    console.log(b.id.padEnd(22), [found?.app && 'app-icon', found?.icon && 'site-icon', found?.logo && 'site-logo', ...Object.keys(found?.colours ?? {}).filter(k => found.colours[k])].filter(Boolean).join(', ') || '-')
  }
}))

// Brands still without any SVG: render their site in a headless browser, because many sites
// only build their header with JavaScript. The logo is the image or SVG in the top 200px that
// links home or carries the brand's name, and SVGs keep the colours the page's CSS gives them.
// BIMI: the square SVG logo a brand publishes in DNS (default._bimi.<domain>) for mail apps
// to show next to its mails. Official, square and in the brand's colours.
const dns = await import('node:dns/promises')
let bimis = 0
await Promise.all(brands.map(async b => {
  const meta = JSON.parse(await fs.readFile(`sources/${b.id}/source.json`, 'utf8'))
  if (!force && !redoSites && 'bimi' in meta) return
  meta.bimi = null
  for (const d of b.domains) {
    const txt = (await dns.resolveTxt(`default._bimi.${d}`).catch(() => [])).map(r => r.join('')).find(r => /v=BIMI1/i.test(r))
    const url = txt?.match(/\bl=([^;\s]+)/)?.[1]
    if (!url) continue
    const svg = await fetch(url, { headers: BROWSER, signal: AbortSignal.timeout(15000) }).then(r => r.ok ? r.text() : '').catch(() => '')
    if (!/<svg\b/i.test(svg) || svg.length > 200_000) continue
    await fs.writeFile(`sources/${b.id}/bimi.svg`, svg)
    meta.bimi = url
    meta.files.bimi = { url, domain: d, license: "brand's own (BIMI)" }
    bimis++
    break
  }
  await fs.writeFile(`sources/${b.id}/source.json`, JSON.stringify(meta, null, 2) + '\n')
}))
console.log(`${bimis} BIMI logos`)

// A logo that is only a PNG gets traced to an SVG (site-trace), as a last resort.
const SVG_SOURCES = ['manual', 'simple-icons', 'site-icon', 'wikidata-small-logo', 'wikidata-icon', 'wikidata-logo', 'site-logo', 'site-render', 'site-trace']
const bare = []
for (const b of brands) {
  const meta = JSON.parse(await fs.readFile(`sources/${b.id}/source.json`, 'utf8'))
  const has = await Promise.all(SVG_SOURCES.filter(t => !b.skip?.includes(t)).map(t => exists(`sources/${b.id}/${t}.svg`)))
  if (!has.some(Boolean) && (force || redoSites || !meta.site?.rendered)) bare.push([b, meta])
}
console.log(`${bare.length} sites to render for a logo`)
if (bare.length) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  const jobs = [...bare]
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let job; (job = jobs.shift());) {
      const [b, meta] = job
      const found = await rendered(browser, b).catch(() => null)
      meta.site = { ...meta.site, rendered: new Date().toISOString().slice(0, 10) }
      const type = found?.traced ? 'site-trace' : 'site-render'
      if (found) {
        await fs.writeFile(`sources/${b.id}/${type}.svg`, found.svg)
        if (found.png) await fs.writeFile(`sources/${b.id}/site-logo.png`, found.png)
        meta.files[type] = { url: found.url, page: found.page, license: "brand's own site" }
      }
      await fs.writeFile(`sources/${b.id}/source.json`, JSON.stringify(meta, null, 2) + '\n')
      console.log(b.id.padEnd(22), found ? type : '-')
    }
  }))
  await browser.close()
}

async function rendered(browser, b) {
  const context = await browser.newContext({ userAgent: BROWSER['User-Agent'], viewport: { width: 1280, height: 800 }, locale: 'nl-NL' })
  try {
    const page = await context.newPage()
    for (const d of b.domains.slice(0, 2)) {
      const res = await page.goto(`https://www.${d}`, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => null)
        ?? await page.goto(`https://${d}`, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => null)
      if (!res) continue
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
      const found = await page.evaluate(() => {
        // Painted colours to hex; gradients (url(#…)) stay as they are.
        const hex = c => { if (c.startsWith('url')) return null; const m = c.match(/\d+(\.\d+)?/g); return m && !/rgba\(.*,\s*0\)/.test(c) ? '#' + m.slice(0, 3).map(v => Math.round(+v).toString(16).padStart(2, '0')).join('') : 'none' }
        // Home: the root, a language root like /nl or /nl/nl, or this very page.
        const isHome = a => { try { const u = new URL(a.href, location.href); return u.origin === location.origin && (u.pathname === location.pathname || /^\/(([a-z]{2}([-_][a-z]{2})?)\/?){0,2}$/i.test(u.pathname)) } catch { return false } }
        const out = []
        // A logo set as a CSS background (Albelli's) in or on the home link.
        for (const a of document.querySelectorAll('a')) {
          if (!isHome(a)) continue
          for (const el of [a, ...a.querySelectorAll('*')]) {
            const r = el.getBoundingClientRect(), url = getComputedStyle(el).backgroundImage.match(/url\("?([^")]+)"?\)/)?.[1]
            if (url && r.top < 200 && r.width >= 24 && r.height >= 10) out.push({ tag: 'bg', src: new URL(url, location.href).href, svg: null, home: true, about: el.className + ' ' + a.className, top: r.top, left: r.left, w: r.width, h: r.height })
          }
        }
        for (const el of document.querySelectorAll('svg, img')) {
          const r = el.getBoundingClientRect(), tag = el.tagName.toLowerCase()
          if (r.width < 24 || r.height < 10 || r.top > 200 || r.bottom < 0 || (tag === 'svg' && el.parentElement?.closest('svg'))) continue
          const link = el.closest('a')
          const about = [tag === 'img' ? el.outerHTML : el.outerHTML.slice(0, el.outerHTML.indexOf('>') + 1), el.querySelector?.('title')?.textContent,
            link?.getAttribute('aria-label'), link?.getAttribute('title'), link?.className, el.parentElement?.className, el.parentElement?.id].join(' ')
          let svg = null
          if (tag === 'svg') {
            // Bake in what the page's CSS paints, and draw sprites (<use>) from their <symbol>.
            const copy = el.cloneNode(true)
            const live = [el, ...el.querySelectorAll('*')], copies = [copy, ...copy.querySelectorAll('*')]
            live.forEach((n, i) => {
              if (!/^(path|rect|circle|ellipse|polygon|polyline|line|text|use|g|svg)$/.test(n.tagName.toLowerCase())) return
              const s = getComputedStyle(n)
              for (const k of ['fill', 'stroke']) { const v = hex(s[k]); if (v) copies[i].setAttribute(k, v) }
              copies[i].removeAttribute('class'); copies[i].removeAttribute('style')
            })
            for (const u of copy.querySelectorAll('use')) {
              const id = (u.getAttribute('href') ?? u.getAttribute('xlink:href') ?? '').replace(/^.*#/, '')
              const sym = id && document.getElementById(id)
              if (!sym) continue
              const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
              g.innerHTML = sym.innerHTML; g.setAttribute('fill', u.getAttribute('fill'))
              if (!copy.getAttribute('viewBox') && sym.getAttribute('viewBox')) copy.setAttribute('viewBox', sym.getAttribute('viewBox'))
              u.replaceWith(g)
            }
            if (!copy.getAttribute('viewBox')) copy.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`)
            copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
            svg = copy.outerHTML
          }
          out.push({ tag, src: tag === 'img' ? el.currentSrc || el.src : null, svg, home: !!link && isHome(link), about, top: r.top, left: r.left, w: r.width, h: r.height })
        }
        return out
      })
      const name = new RegExp(b.name.replace(/[^\p{L}\p{N}]+/gu, '.?'), 'iu')
      // A home link in the menu bar is usually the logo, so only other companies' marks rule it out.
      // A small square image without the brand's name is an interface icon (a cart, a phone, an
      // eye) even inside the home link; logos are wider or bigger.
      const icon = f => f.w / f.h > 0.75 && f.w / f.h < 1.33
      const scored = found.map(f => ({ ...f, score: (f.home ? OTHER_MARK : NOT_LOGO).test(f.about) || (icon(f) && !name.test(f.about)) ? 0 : (f.home ? 3 : 0) + (name.test(f.about) ? 2 : 0) + (/logo/i.test(f.about) ? 1 : 0) }))
        .filter(f => f.score).sort((x, y) => y.score - x.score || x.top - y.top || x.left - y.left)
      let raster = null
      for (const f of scored.slice(0, 3)) {
        // An image counts when what comes back is an SVG, whatever its name; a PNG logo doesn't.
        const svg = f.svg ?? (f.src && !f.src.startsWith('data:image/png') ? await fetch(f.src, { headers: BROWSER, signal: AbortSignal.timeout(10000) })
          .then(r => r.ok && /svg|xml|text/.test(r.headers.get('content-type') ?? '') ? r.text() : '').catch(() => '') : '')
        if (/<svg\b/i.test(svg) && svg.length < 200_000) return { svg, url: f.src ?? page.url(), page: page.url() }
        // A PNG, WebP or JPEG that links home or carries the name is worth tracing if nothing better turns up.
        // Logo-sized only: a banner or hero photo that happens to link home is no logo.
        if (!raster && f.src && f.score >= 2 && !/\.svg(\?|$)/i.test(f.src) && f.w <= 400 && f.h <= 160) raster = f
      }
      if (raster) {
        const buf = raster.src.startsWith('data:') ? Buffer.from(raster.src.split(',')[1], 'base64')
          : Buffer.from(await fetch(raster.src, { headers: BROWSER, signal: AbortSignal.timeout(10000) }).then(r => r.arrayBuffer()))
        const png = await sharp(buf).png().toBuffer()
        return { svg: await trace(png), png, url: raster.src.startsWith('data:') ? page.url() : raster.src, page: page.url(), traced: true }
      }
      return null
    }
    return null
  } finally {
    await context.close()
  }
}
