// Builds one square tile per brand from sources/<id>/ into marks/<id>.svg, a single-colour
// version into mono/<id>.svg, and index.json with each brand's colours and checks.
// The rules it follows are in DESIGN.md. Usage: node scripts/build.mjs
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { optimize } from 'svgo'

const SIZE = 64              // tile is SIZE×SIZE, full bleed, square corners; platforms round it
const AREA = 36              // a mark gets the visual area of an AREA×AREA square…
const MAX_W = 52, MAX_H = 40 // …but never wider or taller than this
const LIGHT = 0.8            // tiles at or above this OKLCH lightness get a dark mark, the rest white
// Site logos last: the header logo is a fallback, mostly a wide wordmark, then the one from the
// rendered page, then a PNG logo traced to an SVG.
// BIMI right after a hand-picked SVG: it's the logo the brand itself publishes for mail apps.
const ORDER = ['manual', 'bimi', 'simple-icons', 'site-icon', 'wikidata-small-logo', 'wikidata-icon', 'wikidata-logo', 'site-logo', 'site-render', 'site-trace']

const brands = JSON.parse(await fs.readFile('brands.json', 'utf8'))
const review = JSON.parse(await fs.readFile('review.json', 'utf8').catch(() => '{}'))
const exists = p => fs.access(p).then(() => true, () => false)
const host = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }

const expand = h => (h = h.replace('#', ''), '#' + (h.length === 3 ? [...h].map(c => c + c).join('') : h).toUpperCase())
const rgb = hex => hex.slice(1).match(/../g).map(x => parseInt(x, 16))
const toHex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()
const linear = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
function luminance(hex) { const [r, g, b] = rgb(hex).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
// OKLab: lightness as the eye sees it (luminance calls orange dark), and a and b for the hue.
function oklab(hex) {
  const [r, g, b] = rgb(hex).map(linear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
const lightness = hex => oklab(hex)[0]
const chroma = hex => Math.hypot(...oklab(hex).slice(1))
// How different two colours look; under 0.08 reads as the same colour.
const deltaE = (x, y) => { const [a, b] = [oklab(x), oklab(y)]; return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) }
const isNeutral = hex => { const [r, g, b] = rgb(hex); return Math.max(r, g, b) - Math.min(r, g, b) < 40 }
const isWhite = c => isNeutral(c) && luminance(c) > 0.8
const distance = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])

// Brands put white on their colour, also on orange or light blue; black only goes on light tiles.
const markOn = bg => (lightness(bg) < LIGHT ? '#FFFFFF' : '#000000')

// Source files come from the internet: svgo drops scripts, event handlers, editor junk and xlink.
// Colours stay hex (no "red" for #f00) so flatten() can read them.
// Wide-gamut colours (color(display-p3 …)) in styles are dropped for the hex fill next to them.
function clean(svg) {
  svg = svg.replace(/\b(fill|stroke|stop-color)\s*:\s*color\([^)]*\)\s*;?/g, '')
  return optimize(svg, {
    multipass: true,
    plugins: [{ name: 'preset-default', params: { overrides: { convertColors: { shortname: false, currentColor: false }, inlineStyles: { onlyMatchedOnce: false } } } },
      'removeDimensions', 'removeScripts', 'removeXlink', 'convertStyleToAttrs'],
  }).data
}

const KEEP_OFF_G = /^(xmlns(:\w+)?|viewBox|width|height|version|x|y|preserveAspectRatio|role|aria-[\w-]+|xml:space|enable-background|id|class)$/
function parse(svg) {
  const m = svg.match(/<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/)
  if (!m) throw new Error('no <svg> root')
  const attrs = Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]))
  const vb = (attrs.viewBox ?? `0 0 ${parseFloat(attrs.width)} ${parseFloat(attrs.height)}`).split(/[\s,]+/).map(Number)
  const carry = Object.entries(attrs).filter(([k]) => !KEEP_OFF_G.test(k)).map(([k, v]) => `${k}="${v}"`).join(' ')
  // An <svg> that only wraps another <svg> (Belsimpel's favicon): use the inner one and its viewBox.
  const nested = m[2].trim().match(/^<svg\b[^>]*>[\s\S]*?<\/svg>/)?.[0]
  if (nested && !/<(path|rect|circle|ellipse|polygon|polyline|line|use|image|text)\b/.test(m[2].trim().slice(nested.length))) return parse(nested)
  return { vb, inner: m[2], carry }
}

// Renders markup in viewBox vb to RGBA pixels, longest side px.
async function pixels(markup, [x, y, w, h], px) {
  const k = px / Math.max(w, h), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${x} ${y} ${w} ${h}" preserveAspectRatio="none">${markup}</svg>`
  const { data } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, W, H }
}

// Where the ink is, measured on the rendered mark rather than trusted from the viewBox, which
// often has padding. Also returns how much of the viewBox and of the ink box is painted.
async function ink(markup, vb) {
  const { data, W, H } = await pixels(markup, vb, 512)
  let x0 = W, y0 = H, x1 = -1, y1 = -1, n = 0
  for (let p = 0; p < W * H; p++) {
    if (data[p * 4 + 3] < 32) continue
    const x = p % W, y = (p / W) | 0
    n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
  }
  if (x1 < 0) return null
  // A square block has ink all along the ink box's outline; a disc all along the circle inside it.
  let edge = 0, ring = 0
  const on = (x, y) => data[(Math.round(y) * W + Math.round(x)) * 4 + 3] >= 32
  for (let x = x0; x <= x1; x++) edge += on(x, y0 + 1) + on(x, y1 - 1)
  for (let y = y0; y <= y1; y++) edge += on(x0 + 1, y) + on(x1 - 1, y)
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2 * 0.96, ry = (y1 - y0) / 2 * 0.96
  for (let a = 0; a < 72; a++) ring += on(cx + rx * Math.cos(a / 72 * 2 * Math.PI), cy + ry * Math.sin(a / 72 * 2 * Math.PI))
  const kx = vb[2] / W, ky = vb[3] / H
  return { box: [vb[0] + x0 * kx, vb[1] + y0 * ky, (x1 - x0 + 1) * kx, (y1 - y0 + 1) * ky],
    cover: n / (W * H), fill: n / ((x1 - x0 + 1) * (y1 - y0 + 1)),
    block: edge / (2 * (x1 - x0 + 1) + 2 * (y1 - y0 + 1)) > 0.98, round: ring >= 66 }
}

// How much of the logo each of its colours paints, largest first.
async function areas(markup, vb, colours) {
  const { data } = await pixels(markup, vb, 256)
  const list = colours.map(c => [c, rgb(c), 0])
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250) continue
    let best = null, d = 48
    for (const e of list) { const e2 = distance(e[1], data.subarray(i, i + 3)); if (e2 < d) { d = e2; best = e } }
    if (best) best[2]++
  }
  return list.filter(e => e[2]).sort((a, b) => b[2] - a[2]).map(e => e[0])
}

// The brand's own app icon: its edge is the tile colour, the most-used other colour the mark.
// No tile when the edge is transparent or mixed (a photo, a gradient, a logo on nothing).
async function appColours(file) {
  const { data } = await sharp(file).resize(64, 64, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const mode = idx => {
    const buckets = new Map()
    for (const i of idx) {
      const p = data.subarray(i * 4, i * 4 + 4)
      if (p[3] < 240) continue
      const k = (p[0] >> 4) << 8 | (p[1] >> 4) << 4 | p[2] >> 4
      const b = buckets.get(k) ?? buckets.set(k, [0, 0, 0, 0]).get(k)
      b[0] += p[0]; b[1] += p[1]; b[2] += p[2]; b[3]++
    }
    const top = [...buckets.values()].sort((a, b) => b[3] - a[3])[0]
    if (!top) return null
    const hex = toHex(top.slice(0, 3).map(v => v / top[3]))
    // Share of pixels close to it, so a soft gradient still counts as one colour.
    const share = idx.filter(i => data[i * 4 + 3] >= 240 && distance(data.subarray(i * 4, i * 4 + 3), rgb(hex)) < 64).length / idx.length
    return { hex, share }
  }
  // The edge, 6px in and away from the corners, which some sites round off.
  const edge = []
  for (let t = 16; t < 48; t++) edge.push(6 * 64 + t, 57 * 64 + t, t * 64 + 6, t * 64 + 57)
  const bg = mode(edge)
  if (!bg || bg.share < 0.75) return null
  const rest = [...Array(64 * 64).keys()].filter(i => distance(data.subarray(i * 4, i * 4 + 3), rgb(bg.hex)) > 96)
  const fg = rest.length > 64 * 64 * 0.03 ? mode(rest) : null
  // Every colour on the icon, down to small accents like Praxis' red, read at 128px so they
  // aren't blurred away. Antialiasing adds in-between colours, but only logo colours get matched.
  const big = (await sharp(file).resize(128, 128, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })).data
  const counts = new Map()
  for (let i = 0; i < big.length; i += 4) {
    if (big[i + 3] < 240) continue
    const k = (big[i] >> 4) << 8 | (big[i + 1] >> 4) << 4 | big[i + 2] >> 4
    const c = counts.get(k) ?? counts.set(k, [0, 0, 0, 0]).get(k)
    c[0] += big[i]; c[1] += big[i + 1]; c[2] += big[i + 2]; c[3]++
  }
  const palette = [...counts.values()].filter(c => c[3] >= 16).map(c => toHex(c.slice(0, 3).map(v => v / c[3])))
  return { bg: bg.hex, fg: fg?.hex ?? null, palette }
}

const COLOUR_ATTR = /\b(fill|stroke|stop-color|color)="(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6})"/g

// Logos are ink on white: white parts are cut-outs and take `knock` (the tile colour), colours
// listed in `keep` stay (all of them with keep "all"), and every other colour becomes the mark colour.
// ponytail: in mono files cut-outs become "none", so white drawn over ink disappears; use a mask if that matters.
// Masks stay as they are: their white and black say what shows, not what colour it is.
function flatten(markup, fg, knock, isCut, keep) {
  return markup.split(/(<mask\b[\s\S]*?<\/mask>)/).map((part, i) => i % 2 ? part : part
    .replace(COLOUR_ATTR, (_, attr, c) => `${attr}="${keep === 'all' || keep.includes(expand(c)) ? expand(c) : isCut(expand(c)) ? knock : fg}"`)
    .replace(/="currentColor"/g, `="${keep === 'all' ? '#000000' : fg}"`)).join('')
}

// A logo with its own background: the first shape paints most of the viewBox, square or round.
// Returns that shape's markup and colour so it can become the tile instead of the mark.
async function backdrop(inner, carry, vb) {
  const m = inner.match(/^(?:<defs\b[\s\S]*?<\/defs>|<(?:title|desc)\b[\s\S]*?<\/(?:title|desc)>|<g\b[^>]*>)*\s*(<(rect|path|circle|ellipse)\b([^>]*?)\/?>(?:<\/\2>)?)/)
  if (!m) return null
  // Its fill is its own, else inherited from the groups around it, else from the root.
  const groups = [...m[0].slice(0, -m[1].length).matchAll(/\bfill="([^"]*)"/g)].map(g => g[1])
  const fill = m[3].match(/\bfill="([^"]*)"/)?.[1] ?? groups.at(-1) ?? carry.match(/\bfill="([^"]*)"/)?.[1] ?? '#000'
  if (!/^#[0-9a-fA-F]{3,6}$/.test(fill)) return null
  // Only a backdrop if something is drawn on it; a lone shape (PostNL's circle) is the mark itself.
  if (!/<(path|rect|circle|ellipse|polygon|polyline|line|use)\b/.test(inner.replace(m[1], ''))) return null
  // …in another colour: in a one-colour logo (ANWB's) the shapes on it are part of the mark.
  const rest = inner.replace(m[1], ''), restColours = [...new Set([...(carry + rest).matchAll(COLOUR_ATTR)].map(c => expand(c[2])))]
  const onTop = await areas(`<g fill="#000000"><g ${carry}>${rest}</g></g>`, vb, [...new Set([...restColours, '#000000'])])
  if (!onTop.length || deltaE(onTop[0], expand(fill)) < 0.08) return null
  const solo = await ink(`<g ${carry}>${m[1]}</g>`, vb)
  // A background is a plain square or disc; a shaped one (Casas Bahia's B) is the mark itself.
  if (!solo?.block && !solo?.round) return null
  // A square one paints most of the box; a disc may sit inside it with room around, like
  // the circles BIMI logos are drawn in (ASOS' paints 48%).
  return solo.cover >= (solo.round ? 0.4 : 0.75) ? { markup: m[1], colour: expand(fill) } : null
}

// The colour along the edge of a logo that fills its box (a ring 8% in, past any frame): that's
// what the tile shows around and behind it. Null when the edge is see-through or mixed, so the
// logo is a mark rather than a tile of its own. Also measures any frame in other colours around
// it (Home Depot's white and black, Lidl's white hairline) and returns the bleed that cuts it off.
async function edgeColour(markup, vb) {
  const { data, W, H } = await pixels(markup, vb, 256)
  const ringAt = i => {
    const ring = []
    for (let x = i; x < W - i; x++) ring.push(i * W + x, (H - 1 - i) * W + x)
    for (let y = i; y < H - i; y++) ring.push(y * W + i, y * W + W - 1 - i)
    return ring
  }
  // A background reaches the edge almost all round (3% in); a disc touches it at four points only.
  const outer = ringAt(Math.round(W * 0.03))
  if (outer.filter(p => data[p * 4 + 3] >= 240).length / outer.length < 0.6) return null
  const ring = ringAt(Math.round(W * 0.08)), buckets = new Map()
  for (const p of ring) {
    if (data[p * 4 + 3] < 240) continue
    const k = (data[p * 4] >> 4) << 8 | (data[p * 4 + 1] >> 4) << 4 | data[p * 4 + 2] >> 4
    const b = buckets.get(k) ?? buckets.set(k, [0, 0, 0, 0]).get(k)
    b[0] += data[p * 4]; b[1] += data[p * 4 + 1]; b[2] += data[p * 4 + 2]; b[3]++
  }
  const top = [...buckets.values()].sort((a, b) => b[3] - a[3])[0]
  if (!top || top[3] / ring.length < 0.5) return null
  const colour = top.slice(0, 3).map(v => v / top[3])
  // The first ring from the outside that is mostly the edge colour: everything outside it is frame.
  // ponytail: ignores see-through rings, so rounded corners don't count as frame.
  let inset = 0
  for (let i = 0; i < W * 0.08; i++) {
    const r = ringAt(i).filter(p => data[p * 4 + 3] >= 240)
    if (r.length && r.filter(p => distance(data.subarray(p * 4, p * 4 + 3), colour) < 60).length / r.length >= 0.9) { inset = i; break }
  }
  return { hex: toHex(colour), bleed: 1 / (1 - 2 * (inset + 1) / W) }
}

// Scales box [x, y, w, h] to the tile's optical size, centred. See DESIGN.md for the numbers.
function place([x, y, w, h]) {
  const s = Math.min(AREA / Math.sqrt(w * h), MAX_W / w, MAX_H / h)
  const r = n => +n.toFixed(4)
  return `translate(${r((SIZE - w * s) / 2 - x * s)} ${r((SIZE - h * s) / 2 - y * s)}) scale(${r(s)})`
}

// Scales box [x, y, w, h] to cover the whole tile, centred. bleed > 1 overshoots the tile a
// little, so a hairline frame around a logo (Lidl's white, LEGO's black) falls off the edge.
function fill([x, y, w, h], bleed = 1) {
  const s = SIZE / Math.min(w, h) * bleed, r = n => +n.toFixed(4)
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
  // Hand-set fields: brands.json for design decisions, review.json for fixes from the review page.
  Object.assign(b, Object.fromEntries(['use', 'bg', 'fg', 'brand'].filter(k => review[b.id]?.[k]).map(k => [k, review[b.id][k]])))
  // A site that sends you to another brand (CoolCat to Wehkamp, Formido to Praxis) or to a bot
  // wall says nothing about this one: its icons, logos, app icon and colours are left out.
  const landed = host(meta.site?.page ?? '')
  const moved = landed && !b.domains.some(d => landed === d || landed.endsWith('.' + d)) ? landed : null
  if (moved) b.skip = [...(b.skip ?? []), 'site-icon', 'site-logo', 'site-render', 'site-trace', 'app-icon']
  const available = []
  // A bitmap wrapped in SVG can't be recoloured, so it doesn't count as a source.
  // skip: sources that belong to another brand, like StarTrack's site showing Australia Post.
  for (const t of ORDER) if (!b.skip?.includes(t) && await exists(`${dir}/${t}.svg`) && !/<image\b/.test(await fs.readFile(`${dir}/${t}.svg`, 'utf8'))) available.push(t)
  const type = available.includes(b.use) ? b.use : available[0]
  const site = moved ? {} : { ...meta.site?.colours }
  // #5BBAD5 is the favicon generator's default pinned-tab colour, not the brand's.
  if (site.pinned === '#5BBAD5') delete site.pinned
  const hasApp = !b.skip?.includes('app-icon') && await exists(`${dir}/app-icon.png`)
  const app = hasApp ? await appColours(`${dir}/app-icon.png`) : null
  const entry = { id: b.id, name: b.name, kind: b.kind, countries: b.countries, domains: b.domains,
    mark: null, mono: null, source: null, available, brand: null, bg: null, fg: null, colours: null,
    appIcon: hasApp ? `${dir}/app-icon.png` : null, site: null, moved,
    checks: [], review: review[b.id] ?? null }
  index.push(entry)
  // The brand colour, for apps that want to dress something in it: set by hand, else what the
  // site declares, else the first colourful one of the tile, the mark and the logo.
  const brandColour = (...more) => expand(b.brand ?? [site.pinned, site.theme, site.manifestTheme, ...more]
    .find(c => c && !isNeutral(expand(c))) ?? more.find(Boolean) ?? '#000000')
  if (moved) entry.checks.push('moved')
  if (!type) {
    entry.checks.push('missing')
    if (app || Object.values(site).some(Boolean)) entry.brand = brandColour(b.bg, app?.bg, app?.fg)
    continue
  }

  const info = meta.files[type] ?? {}
  entry.source = { type, license: info.license ?? (type === 'manual' ? b.license ?? 'unknown' : 'unknown'), page: info.page ?? info.source ?? null, wikidata: meta.wikidata ?? null }
  const raw = await fs.readFile(`${dir}/${type}.svg`, 'utf8')
  if (/<image\b/.test(raw)) entry.checks.push('raster')
  if (/<text\b/.test(raw)) entry.checks.push('text')
  if (type === 'site-trace') entry.checks.push('traced')

  let svg
  try { svg = clean(raw) } catch (e) { entry.checks.push('broken'); continue }
  let { vb, inner, carry } = parse(svg)
  // crop: use only this part [x, y, w, h] of the logo, e.g. the symbol next to a wordmark.
  if (b.crop) vb = b.crop
  // Simple Icons are one path without a fill; their colour is in the data.
  if (type === 'simple-icons') carry = `fill="${expand(info.hex)}" ${carry.replace(/\bfill="[^"]*"/, '')}`
  // A pinned-tab icon is a black silhouette; the site gives its colour separately.
  if (type === 'site-icon' && info.rel === 'mask-icon' && site.pinned) {
    carry = `fill="${site.pinned}" ${carry.replace(/\bfill="[^"]*"/, '')}`
    inner = inner.replace(COLOUR_ATTR, (_, a) => `${a}="${site.pinned}"`)
  }

  // A logo kept in its own colours is drawn as it is, background and all.
  let back = b.keep === 'all' ? null : await backdrop(inner, carry, vb)
  // Not a backdrop if nothing is left without it: the name was cut out of it (Riachuelo).
  if (back && !(await ink(`<g ${carry}>${inner.replace(back.markup, '')}</g>`, vb))) back = null
  const art = back ? inner.replace(back.markup, '') : inner
  const declared = [...new Set([...(carry + art).matchAll(COLOUR_ATTR)].map(m => expand(m[2])))]
  const painted = await areas(`<g fill="#000000"><g ${carry}>${art}</g></g>`, vb, [...new Set([...declared, '#000000'])])
  const logo = painted.find(c => !isNeutral(c)) ?? painted.find(c => !isWhite(c))

  const bimiTile = type === 'bimi' && !b.keep && !b.crop ? await edgeColour(`<g fill="#000000"><g ${carry}>${inner}</g></g>`, vb) : null
  // Colours, first match wins: set by hand, the brand's own app icon, the logo.
  let bg, fg, from
  if (b.bg) [bg, fg, from] = [b.bg, b.fg, 'set by hand']
  // A BIMI logo with a background of its own (square, rounded or round) is the brand's tile;
  // one without is a mark like any other and follows the rules below.
  else if (bimiTile) [bg, fg, from] = [bimiTile.hex, b.fg, 'bimi']
  else if (app) [bg, fg, from] = [app.bg, b.fg ?? (app.fg && contrast(app.fg, app.bg) >= 2 ? app.fg : undefined), 'app icon']
  else [bg, fg, from] = [back?.colour ?? logo ?? '#000000', b.fg, 'logo']
  bg = expand(bg)
  // On a logo with its own background, the cut-outs are the parts in that background's colour
  // (white is ink there); otherwise the cut-outs are the white parts.
  // A logo drawn all in white (made for a dark header) has no cut-outs: the white is the ink.
  // Painted, not declared: a shape without a fill is black, so it isn't an all-white logo.
  const isCut = back ? c => contrast(c, back.colour) < 1.25 : painted.length && painted.every(isWhite) ? () => false : isWhite
  // Mark colour: the logo's own second colour when it stands out on the tile, else white or black.
  fg = expand(fg ?? painted.find(c => !isNeutral(c) && !isCut(c) && contrast(c, bg) >= 3) ?? markOn(bg))
  // A logo colour the brand's app icon also shows, besides tile and mark, stays (Praxis' red).
  const accents = from !== 'app icon' ? [] : declared.filter(c => chroma(c) > 0.05 && !isCut(c) && contrast(c, bg) >= 1.5 && deltaE(c, fg) >= 0.08 &&
    app.palette.some(p => deltaE(p, c) < 0.08))
  const kept = b.keep === 'all' ? 'all' : (b.keep ?? []).map(expand)
  let keep = kept === 'all' ? 'all' : [...kept, ...accents]
  const flat = (s, f, knock) => flatten(s, f, knock, isCut, keep)
  const clip = b.crop ? `<clipPath id="crop-${b.id}"><rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}"/></clipPath>` : ''
  // Unfilled shapes are black in the logo itself, so in its own colours they stay black.
  const draw = (f, knock) => `${clip}<g fill="${keep === 'all' ? '#000000' : f}"${clip && ` clip-path="url(#crop-${b.id})"`}><g ${flat(carry, f, knock)}>${flat(art, f, knock)}</g></g>`

  const shape = await ink(draw('#000000', 'none'), vb)
  if (!shape) { entry.checks.push('invisible'); continue }
  const [, , w, h] = shape.box
  if (w / h > 2.5) entry.checks.push('wordmark')
  if (contrast(bg, fg) < 1.5) entry.checks.push('low-contrast')
  if (type === 'simple-icons' && info.source && !b.domains.some(dm => host(info.source).endsWith(dm))) entry.checks.push('other-site')

  const at = place(shape.box)
  // A logo that is a square or round block already is a tile, so it fills the tile. In its own
  // colours (keep "all", LEGO) it is drawn as it is. In one colour with the name cut out (Picnic,
  // Jumbo's J) the block takes the tile colour and the cut-outs show the mark colour beneath.
  const single = !back && kept !== 'all' && painted.filter(c => !isCut(c) && !kept.includes(c)).length === 1
  // A block is mostly filled: a round letter like ASOS' "a" touches its circle too, but is no disc.
  const block = (b.block ?? ((shape.block || shape.round) && shape.fill >= 0.55 && w / h >= 0.9 && w / h <= 1.1)) && (keep === 'all' || single)
  // The block takes the more colourful of the two colours (Picnic red, Jumbo yellow), else the
  // darker, whichever way round the app icon has them.
  // A one-colour block is one colour: accents from the app icon don't apply.
  if (block && single) keep = kept
  if (block && single && (chroma(fg) > chroma(bg) + 0.02 || (Math.abs(chroma(fg) - chroma(bg)) <= 0.02 && lightness(fg) < lightness(bg)))) [bg, fg] = [fg, bg]
  // Beneath the cut-outs, inset so notched or rounded corners of the block show the tile instead.
  const under = !single ? '' : shape.block ? `<rect x="${SIZE * 0.08}" y="${SIZE * 0.08}" width="${SIZE * 0.84}" height="${SIZE * 0.84}" fill="${fg}"/>`
    : `<circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${SIZE / 2 * 0.9}" fill="${fg}"/>`
  // A BIMI logo already is a square tile in the brand's own colours: drawn as it is, its whole
  // box filling the tile. The rules above still give its colours, checks and mono file.
  // A tile in its own colours keeps the colour at its edge as the tile colour, so rounded corners
  // and hairline frames don't show a different colour around it.
  const own = block && !single && keep === 'all' ? await edgeColour(draw(fg, bg), vb) : null
  if (own && !b.bg) bg = own.hex
  // A round logo in its own colours (Coolblue's disc) sits at 80% of the tile, not to the edge,
  // where the tile's rounded corners would cut it.
  const roundOwn = block && !single && shape.round && !shape.block
  const body = bimiTile
    ? `<clipPath id="bimi-${b.id}"><rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}"/></clipPath>` +
      `<g transform="${fill(vb, bimiTile.bleed)}" clip-path="url(#bimi-${b.id})"><g fill="#000000"><g ${carry}>${inner}</g></g></g>`
    : block ? `${under}<g transform="${fill(shape.box, roundOwn ? 0.8 : single ? 1 : own?.bleed ?? 1)}">${draw(single ? bg : fg, single ? fg : bg)}</g>`
    : `<g transform="${at}">${draw(fg, bg)}</g>`
  await fs.writeFile(`marks/${b.id}.svg`, tile(bg, body))
  await fs.writeFile(`mono/${b.id}.svg`, bare(`<g transform="${at}">${draw('#000000', 'none')}</g>`))
  Object.assign(entry, { mark: `marks/${b.id}.svg`, mono: `mono/${b.id}.svg`, bg, fg, brand: brandColour(bg, fg, logo),
    colours: { from, shape: bimiTile ? 'bimi' : block ? 'block' : w / h > 2.5 ? 'wordmark' : w / h > 1.25 ? 'wide' : w / h < 0.8 ? 'tall' : 'square' } })
  if ((await fs.stat(entry.mark)).size > 30_000) entry.checks.push('heavy')
  // The tile's outer edge should be one colour; strips or corners in another one look like a frame.
  const edge = await sharp(entry.mark).resize(64, 64).removeAlpha().raw().toBuffer()
  const off = [...Array(64).keys()].flatMap(t => [t, 63 * 64 + t, t * 64, t * 64 + 63])
    .filter(p => distance(edge.subarray(p * 3, p * 3 + 3), rgb(bg)) > 60).length
  if (off > 256 * 0.1) entry.checks.push('edge')
  // Measured against the brand's own app icon: are its colours on our tile, either way round?
  if (app) {
    const match = [app.bg, app.fg].filter(Boolean).every(c => [bg, fg].some(o => deltaE(o, c) < 0.08))
    entry.site = { bg: app.bg, fg: app.fg, match }
    if (!match) entry.checks.push('site-differs')
  }
}

await fs.writeFile('index.json', JSON.stringify(index, null, 1) + '\n')
const count = k => index.filter(e => e.checks.includes(k)).length
const from = k => index.filter(e => e.colours?.from === k).length
console.log(`${index.length} brands, ${index.filter(e => e.mark).length} tiles, ${index.filter(e => e.site?.match).length}/${index.filter(e => e.site).length} match their site's app icon; colours from app icon ${from('app icon')}, logo ${from('logo')}, by hand ${from('set by hand')}; ` +
  ['missing', 'raster', 'text', 'wordmark', 'low-contrast', 'invisible', 'other-site', 'site-differs', 'traced', 'edge', 'moved', 'heavy', 'broken'].map(k => `${k} ${count(k)}`).join(', '))
