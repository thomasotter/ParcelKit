// Builds one square tile per brand from sources/<id>/ into marks/<id>.svg, a single-colour
// version into mono/<id>.svg where the source allows it, and index.json with checks for review.
// Usage: node scripts/build.mjs
import fs from 'node:fs/promises'
import { optimize } from 'svgo'
import { svgPathBbox } from 'svg-path-bbox'

const SIZE = 64          // tile is SIZE×SIZE, full bleed, square corners; platforms round it if they want
const AREA = 36          // a mark gets the visual area of a AREA×AREA square…
const MAX_W = 52, MAX_H = 40 // …but never wider or taller than this
const ORDER = ['manual', 'simple-icons', 'site-icon', 'wikidata-small-logo', 'wikidata-icon', 'wikidata-logo']

const brands = JSON.parse(await fs.readFile('brands.json', 'utf8'))
const review = JSON.parse(await fs.readFile('review.json', 'utf8').catch(() => '{}'))
const exists = p => fs.access(p).then(() => true, () => false)
const host = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }

function luminance(hex) {
  const [r, g, b] = hex.replace('#', '').match(/../g).map(x => parseInt(x, 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const expand = h => (h = h.replace('#', ''), '#' + (h.length === 3 ? [...h].map(c => c + c).join('') : h).toUpperCase())

// Source files come from the internet: svgo drops scripts, event handlers, editor junk and xlink.
// Colours stay hex (no "red" for #f00) so flatten() can read them.
function clean(svg) {
  return optimize(svg, {
    multipass: true,
    plugins: [{ name: 'preset-default', params: { overrides: { convertColors: { shortname: false, currentColor: false } } } },
      'removeDimensions', 'removeScripts', 'removeXlink', 'convertStyleToAttrs'],
  }).data
}

const COLOUR_ATTR = /\b(fill|stroke|stop-color|color)="(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6})"/g
const isNeutral = hex => { const [r, g, b] = hex.slice(1).match(/../g).map(x => parseInt(x, 16)); return Math.max(r, g, b) - Math.min(r, g, b) < 40 }

// The brand colour: the most used colourful colour, else the most used dark one, else black.
// ponytail: counts uses, not painted area; a logo with many small accent paths can pick the accent. Fix per brand with bg.
function dominant(colours) {
  const tally = list => Object.entries(list.reduce((t, c) => (t[c] = (t[c] ?? 0) + 1, t), {})).sort((a, b) => b[1] - a[1])[0]?.[0]
  return tally(colours.filter(c => !isNeutral(c))) ?? tally(colours.filter(c => luminance(c) < 0.5)) ?? '#000000'
}

// Logos are ink on white: white parts are cut-outs and take `knock` (the tile colour), every
// other colour becomes the mark colour.
// ponytail: in mono files cut-outs become "none", so white drawn over ink disappears; use a mask if that matters.
const isWhite = c => isNeutral(c) && luminance(c) > 0.8
function flatten(markup, fg, knock, isCut = isWhite) {
  return markup
    .replace(COLOUR_ATTR, (_, attr, c) => `${attr}="${isCut(expand(c)) ? knock : fg}"`)
    .replace(/="currentColor"/g, `="${fg}"`)
}
// A logo with its own background: the first shape covers (nearly) the whole viewBox.
// Returns that shape's markup and colour so it can become the tile instead of the mark.
// ponytail: reads rect and path only and ignores transforms; anything else stays a solid block and gets flagged in review.
function backdrop(inner, carry, [vx, vy, vw, vh]) {
  const m = inner.match(/^(?:<defs\b[\s\S]*?<\/defs>|<(?:title|desc)\b[\s\S]*?<\/(?:title|desc)>|<g\b[^>]*>)*\s*(<(rect|path)\b([^>]*?)\/?>(?:<\/\2>)?)/)
  if (!m || /\btransform=/.test(m[3])) return null
  const a = n => m[3].match(new RegExp(`\\b${n}="([^"]*)"`))?.[1]
  let box
  if (m[2] === 'rect') box = [+(a('x') ?? 0), +(a('y') ?? 0), +a('width'), +a('height')]
  else { const [x0, y0, x1, y1] = svgPathBbox(a('d') ?? ''); box = [x0, y0, x1 - x0, y1 - y0] }
  const cover = Math.max(0, Math.min(box[0] + box[2], vx + vw) - Math.max(box[0], vx)) * Math.max(0, Math.min(box[1] + box[3], vy + vh) - Math.max(box[1], vy))
  const fill = a('fill') ?? carry.match(/\bfill="([^"]*)"/)?.[1] ?? '#000'
  if (!(cover / (vw * vh) >= 0.9) || !/^#[0-9a-fA-F]{3,6}$/.test(fill)) return null
  return { markup: m[1], colour: expand(fill) }
}

// White marks read as the brand; fall back to black when white is under 3:1 (WCAG non-text contrast).
const markOn = bg => (contrast(bg, '#FFFFFF') >= 3 ? '#FFFFFF' : '#000000')

const KEEP_OFF_G = /^(xmlns(:\w+)?|viewBox|width|height|version|x|y|preserveAspectRatio|role|aria-[\w-]+|xml:space|enable-background|id|class)$/
function parse(svg) {
  const m = svg.match(/<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/)
  if (!m) throw new Error('no <svg> root')
  const attrs = Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]))
  const vb = (attrs.viewBox ?? `0 0 ${parseFloat(attrs.width)} ${parseFloat(attrs.height)}`).split(/[\s,]+/).map(Number)
  const carry = Object.entries(attrs).filter(([k]) => !KEEP_OFF_G.test(k)).map(([k, v]) => `${k}="${v}"`).join(' ')
  return { vb, inner: m[2], carry }
}

// Scales box [x, y, w, h] to the tile's optical size, centred.
function place([x, y, w, h]) {
  const s = Math.min(AREA / Math.sqrt(w * h), MAX_W / w, MAX_H / h)
  const r = n => +n.toFixed(4)
  return `translate(${r((SIZE - w * s) / 2 - x * s)} ${r((SIZE - h * s) / 2 - y * s)}) scale(${r(s)})`
}

const tile = (bg, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>${body}</svg>\n`
const bare = body => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}">${body}</svg>\n`

await fs.rm('marks', { recursive: true, force: true })
await fs.rm('mono', { recursive: true, force: true })
await fs.mkdir('marks'); await fs.mkdir('mono')

const index = []
for (const b of brands) {
  const dir = `sources/${b.id}`
  const meta = JSON.parse(await fs.readFile(`${dir}/source.json`, 'utf8').catch(() => '{"files":{}}'))
  Object.assign(b, Object.fromEntries(['use', 'bg', 'fg'].filter(k => review[b.id]?.[k]).map(k => [k, review[b.id][k]])))
  const available = []
  // A bitmap wrapped in SVG can't be recoloured, so it doesn't count as a source.
  for (const t of ORDER) if (await exists(`${dir}/${t}.svg`) && !/<image\b/.test(await fs.readFile(`${dir}/${t}.svg`, 'utf8'))) available.push(t)
  const type = available.includes(b.use) ? b.use : available[0]
  const entry = { id: b.id, name: b.name, kind: b.kind, countries: b.countries, domains: b.domains,
    mark: null, mono: null, source: null, available, bg: null, fg: null, checks: [], review: review[b.id] ?? null }
  index.push(entry)
  if (!type) { entry.checks.push('missing'); continue }

  const info = meta.files[type] ?? {}
  entry.source = { type, license: info.license ?? (type === 'manual' ? b.license ?? 'unknown' : 'unknown'), page: info.page ?? info.source ?? null, wikidata: meta.wikidata ?? null }
  const raw = await fs.readFile(`${dir}/${type}.svg`, 'utf8')
  if (/<image\b/.test(raw)) entry.checks.push('raster')
  if (/<text\b/.test(raw)) entry.checks.push('text')

  let svg
  try { svg = clean(raw) } catch (e) { entry.checks.push('broken'); continue }
  const { vb, inner, carry } = parse(svg)

  if (type === 'simple-icons') {
    // One path in a 24×24 box; measure the ink so wide icons size like wide icons.
    const d = inner.match(/\bd="([^"]+)"/)[1]
    const [x0, y0, x1, y1] = svgPathBbox(d)
    const box = [x0, y0, x1 - x0, y1 - y0]
    entry.bg = expand(b.bg ?? info.hex)
    entry.fg = expand(b.fg ?? markOn(entry.bg))
    if (contrast(entry.bg, entry.fg) < 3) entry.checks.push('low-contrast')
    if (box[2] / box[3] > 2.5) entry.checks.push('wordmark')
    if (info.source && !b.domains.some(dm => host(info.source).endsWith(dm))) entry.checks.push('other-site')
    await fs.writeFile(`marks/${b.id}.svg`, tile(entry.bg, `<path transform="${place(box)}" fill="${entry.fg}" d="${d}"/>`))
    await fs.writeFile(`mono/${b.id}.svg`, bare(`<path transform="${place(box)}" d="${d}"/>`))
    entry.mono = `mono/${b.id}.svg`
  } else {
    // Full-colour logo, flattened to the same style: the brand colour becomes the tile and
    // the logo becomes one mark colour on it.
    let back = backdrop(inner, carry, vb)
    // Only a backdrop if something is drawn on it; a lone shape (PostNL's circle) is the mark itself.
    if (back && !/<(path|rect|circle|ellipse|polygon|polyline|line|use)\b/.test(inner.replace(back.markup, ''))) back = null
    const ink = back ? inner.replace(back.markup, '') : inner
    const colours = [...(carry + ink).matchAll(COLOUR_ATTR)].map(m => expand(m[2]))
    entry.bg = expand(b.bg ?? back?.colour ?? dominant(colours))
    entry.fg = expand(b.fg ?? markOn(entry.bg))
    if (contrast(entry.bg, entry.fg) < 3) entry.checks.push('low-contrast')
    const box = [vb[0], vb[1], vb[2], vb[3]]
    if (box[2] / box[3] > 2.5) entry.checks.push('wordmark')
    // On a logo with its own background, the cut-outs are the parts in that background's colour
    // (white is ink there); otherwise the cut-outs are the white parts.
    const isCut = back ? c => contrast(c, back.colour) < 1.25 : isWhite
    if (colours.length && colours.every(isCut)) entry.checks.push('invisible')
    const flat = (s, fg, knock) => flatten(s, fg, knock, isCut)
    const art = (fg, knock) => `<g transform="${place(box)}" fill="${fg}"><g ${flat(carry, fg, knock)}>${flat(ink, fg, knock)}</g></g>`
    await fs.writeFile(`marks/${b.id}.svg`, tile(entry.bg, art(entry.fg, entry.bg)))
    await fs.writeFile(`mono/${b.id}.svg`, bare(art('#000000', 'none')))
    entry.mono = `mono/${b.id}.svg`
  }
  entry.mark = `marks/${b.id}.svg`
  const bytes = (await fs.stat(entry.mark)).size
  if (bytes > 30_000) entry.checks.push('heavy')
}

await fs.writeFile('index.json', JSON.stringify(index, null, 1) + '\n')
const count = k => index.filter(e => e.checks.includes(k)).length
console.log(`${index.length} brands, ${index.filter(e => e.mark).length} tiles, ${index.filter(e => e.mono).length} mono, ` +
  ['missing', 'raster', 'text', 'wordmark', 'low-contrast', 'invisible', 'other-site', 'heavy', 'broken'].map(k => `${k} ${count(k)}`).join(', '))
