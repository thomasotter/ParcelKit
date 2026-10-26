// Fetches source logos for every brand in brands.json into sources/<id>/.
// Order: Simple Icons (CC0, single-colour symbol), then Wikidata via the brand's own website
// (small logo P8972, icon P2910, logo P154). Existing sources are kept unless --force.
// Usage: node scripts/fetch.mjs [--force] [id…]
import fs from 'node:fs/promises'

const UA = 'parcelkit/0.1 (otter.thomas@icloud.com)'
const args = process.argv.slice(2)
const force = args.includes('--force')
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

// The brand's own site: an SVG favicon or Safari pinned-tab icon is usually the square mark.
async function siteIcon(b) {
  for (const d of b.domains.slice(0, 2)) {
    for (const origin of [`https://www.${d}`, `https://${d}`]) {
      const res = await fetch(origin, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) }).catch(() => null)
      if (!res?.ok) continue
      const html = await res.text()
      const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(m => m[0])
      const attr = (tag, n) => tag.match(new RegExp(`\\b${n}=["']([^"']+)["']`, 'i'))?.[1] ?? ''
      const svgs = links.filter(l => /icon/i.test(attr(l, 'rel')) && (/svg/i.test(attr(l, 'type')) || /\.svg(\?|$)/i.test(attr(l, 'href'))))
      svgs.sort((x, y) => /mask-icon/i.test(attr(x, 'rel')) - /mask-icon/i.test(attr(y, 'rel')))
      for (const l of svgs) {
        const url = new URL(attr(l, 'href').replace(/&amp;/g, '&'), res.url).href
        const svg = await get(url, 'text').catch(() => '')
        if (/<svg\b/i.test(svg) && svg.length < 200_000) return { url, page: res.url, svg, rel: attr(l, 'rel') }
      }
      break
    }
  }
  return null
}

const pending = []
for (const b of brands) {
  const meta = JSON.parse(await fs.readFile(`sources/${b.id}/source.json`, 'utf8'))
  if (force || !('siteTried' in meta)) pending.push([b, meta])
}
console.log(`${pending.length} sites to check for an SVG icon`)
const queue = [...pending]
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let job; (job = queue.shift());) {
    const [b, meta] = job
    const found = await siteIcon(b).catch(() => null)
    meta.siteTried = new Date().toISOString().slice(0, 10)
    if (found) {
      await fs.writeFile(`sources/${b.id}/site-icon.svg`, found.svg)
      meta.files['site-icon'] = { url: found.url, page: found.page, rel: found.rel, license: "brand's own site" }
    }
    await fs.writeFile(`sources/${b.id}/source.json`, JSON.stringify(meta, null, 2) + '\n')
    console.log(b.id.padEnd(22), found ? 'site-icon' : '-')
  }
}))
