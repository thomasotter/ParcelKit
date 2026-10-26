// Local page with every mark, filtered by kind and country. Click a mark to review it: decisions
// and fixes (status, note, source, colours) go to review.json, and every fix rebuilds the tiles.
// Usage: node scripts/review.mjs [port]
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const ROOT = process.cwd()
const STATIC = /^\/(marks|mono)\/[\w.-]+\.svg$|^\/sources\/[\w.-]+\/[\w.-]+\.(svg|png)$|^\/index\.json$/
const PORTS = process.argv[2] ? [+process.argv[2]] : [3000, 3001, 3002, 3003]

// One write at a time, so a quick approve and a colour change don't overwrite each other.
let queue = Promise.resolve()
const save = update => (queue = queue.then(() => write(update), () => write(update)))
async function write(update) {
  const review = JSON.parse(await fs.readFile('review.json', 'utf8').catch(() => '{}'))
  const { id, ...fields } = update
  const next = { ...review[id], ...fields }
  for (const k of Object.keys(next)) if (next[k] === '' || next[k] == null) delete next[k]
  if (Object.keys(next).length) review[id] = next; else delete review[id]
  await fs.writeFile('review.json', JSON.stringify(review, null, 1) + '\n')
  if (['use', 'bg', 'fg'].some(k => k in fields)) await run('node', ['scripts/build.mjs'])
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x')
    if (req.method === 'POST' && url.pathname === '/review') {
      let body = ''
      for await (const c of req) body += c
      const update = JSON.parse(body)
      if (!/^[\w-]+$/.test(update.id)) throw new Error('bad id')
      if (update.bg && !/^#[0-9a-fA-F]{6}$/.test(update.bg)) throw new Error('bad colour')
      if (update.fg && !/^#[0-9a-fA-F]{6}$/.test(update.fg)) throw new Error('bad colour')
      await save(update)
      res.writeHead(204).end()
    } else if (req.method === 'POST' && url.pathname === '/manual') {
      // An SVG you picked yourself, e.g. from the brand's press kit. It wins over fetched sources.
      const id = url.searchParams.get('id')
      if (!/^[\w-]+$/.test(id ?? '')) throw new Error('bad id')
      let body = ''
      for await (const c of req) { body += c; if (body.length > 500_000) throw new Error('SVG over 500 KB') }
      if (!/<svg\b/i.test(body)) throw new Error('not an SVG')
      await fs.mkdir(`sources/${id}`, { recursive: true })
      await fs.writeFile(`sources/${id}/manual.svg`, body)
      const meta = JSON.parse(await fs.readFile(`sources/${id}/source.json`, 'utf8').catch(() => '{"files":{}}'))
      meta.files.manual = { license: 'added by hand', added: new Date().toISOString().slice(0, 10) }
      await fs.writeFile(`sources/${id}/source.json`, JSON.stringify(meta, null, 2) + '\n')
      await save({ id, use: 'manual' })
      res.writeHead(204).end()
    } else if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE)
    } else if (STATIC.test(url.pathname)) {
      const file = path.join(ROOT, url.pathname)
      const type = { '.json': 'application/json', '.png': 'image/png' }[path.extname(file)] ?? 'image/svg+xml'
      // Sources are untrusted: serve them so <img> can't run anything they contain.
      const body = await fs.readFile(file)
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" })
      res.end(body)
    } else res.writeHead(404).end()
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 400).end(String(e.message))
  }
})

for (const port of PORTS) {
  const ok = await new Promise(r => server.once('error', () => r(false)).listen(port, '127.0.0.1', () => r(true)))
  if (ok) { console.log(`parcelkit: http://127.0.0.1:${port}`); break }
  if (port === PORTS.at(-1)) { console.error('Ports 3000–3003 are all taken.'); process.exit(1) }
}

const PAGE = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>parcelkit</title>
<style>
:root { --bg:#fff; --ink:#18181b; --dim:#71717a; --line:#e4e4e7; --soft:#f4f4f5; --ok:#16a34a; --bad:#dc2626; --flag:#a16207; color-scheme:light }
@media (prefers-color-scheme: dark) { :root { --bg:#0c0c0d; --ink:#f4f4f5; --dim:#a1a1aa; --line:#2a2a2e; --soft:#1a1a1d; --ok:#4ade80; --bad:#f87171; --flag:#facc15; color-scheme:dark } }
* { box-sizing:border-box }
body { margin:0; font:14px/1.45 system-ui, -apple-system, sans-serif; background:var(--bg); color:var(--ink); -webkit-font-smoothing:antialiased }
input, select, button { font:inherit; color:inherit }
header { position:sticky; top:0; z-index:1; background:var(--bg); padding:20px 24px 12px; display:flex; flex-wrap:wrap; gap:8px; align-items:center }
h1 { font-size:16px; font-weight:600; margin:0 12px 0 0 }
.field { height:32px; padding:0 10px; border:1px solid var(--line); border-radius:8px; background:var(--bg) }
#q { width:200px }
.seg { display:flex; background:var(--soft); border-radius:8px; padding:2px }
.seg button { border:0; background:none; height:28px; padding:0 12px; border-radius:6px; cursor:pointer; color:var(--dim) }
.seg button[aria-pressed=true] { background:var(--bg); color:var(--ink); box-shadow:0 1px 2px rgb(0 0 0/.1) }
#count { margin-left:auto; color:var(--dim); font-variant-numeric:tabular-nums }
main { display:grid; grid-template-columns:repeat(auto-fill, minmax(104px, 1fr)); gap:16px 8px; padding:12px 24px 48px }
.tile { display:grid; justify-items:center; gap:8px; min-width:0; border:0; background:none; padding:12px 4px; border-radius:12px; cursor:pointer }
.tile:hover { background:var(--soft) }
.tile:focus-visible { outline:2px solid var(--ink) }
.icon { display:block; border-radius:22%; outline:1px solid rgb(127 127 127/.15); outline-offset:-1px }
.empty { width:64px; height:64px; display:grid; place-items:center; border:1px dashed var(--line); color:var(--dim); font-weight:600; outline:0 }
.name { font-size:12px; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.tile .empty + .name { color:var(--dim) }
.toggle { cursor:pointer; color:var(--dim) }
.toggle[aria-pressed=true] { background:var(--ink); border-color:var(--ink); color:var(--bg) }
main.compare { grid-template-columns:repeat(auto-fill, minmax(168px, 1fr)) }
.pair { display:flex; gap:8px }
.dot { display:inline-block; width:6px; height:6px; border-radius:99px; background:var(--flag); margin-right:6px; vertical-align:middle }
dialog { border:0; border-radius:16px; padding:24px; width:min(440px, calc(100vw - 32px)); background:var(--bg); color:var(--ink); box-shadow:0 24px 64px rgb(0 0 0/.25) }
dialog::backdrop { background:rgb(0 0 0/.4) }
dialog h2 { margin:0; font-size:18px }
.meta { color:var(--dim); font-size:12px }
.meta a { color:inherit }
.top { display:flex; gap:12px; align-items:start; margin-bottom:20px }
.top > div { flex:1 }
.close { border:0; background:var(--soft); width:28px; height:28px; border-radius:99px; cursor:pointer }
.stage { display:grid; gap:8px; margin-bottom:20px }
.stage div { display:flex; gap:16px; align-items:end; justify-content:center; padding:20px; border-radius:12px }
.light { background:#f4f4f5 } .dark { background:#000 }
.rows { display:grid; gap:12px }
.row { display:flex; gap:8px; align-items:center; flex-wrap:wrap }
.flag { color:var(--flag); font-size:12px }
.swatches { display:flex; gap:12px; flex-wrap:wrap; font-size:12px }
.swatches span { display:flex; gap:6px; align-items:center }
.swatches i { width:16px; height:16px; border-radius:4px; outline:1px solid rgb(127 127 127/.3); outline-offset:-1px }
code { font:12px ui-monospace, monospace; color:var(--dim); user-select:all }
.app { border-radius:7px }
input[type=color] { width:28px; height:28px; padding:0; border:1px solid var(--line); border-radius:6px; background:none }
.btn { height:32px; padding:0 14px; border-radius:8px; border:1px solid var(--line); background:var(--bg); cursor:pointer }
.btn.ok[aria-pressed=true] { background:var(--ok); border-color:var(--ok); color:#fff }
.btn.bad[aria-pressed=true] { background:var(--bad); border-color:var(--bad); color:#fff }
.note { flex:1; min-width:0 }
@media (max-width:600px) { header { padding:16px } main { padding:8px 16px 32px; grid-template-columns:repeat(auto-fill, minmax(88px, 1fr)) } #q { width:100% } }
</style>
<header>
  <h1>parcelkit</h1>
  <input id="q" class="field" type="search" placeholder="Search" aria-label="Search">
  <div class="seg" role="group" aria-label="Kind">
    <button data-kind="" aria-pressed="true">All</button><button data-kind="carrier" aria-pressed="false">Carriers</button><button data-kind="shop" aria-pressed="false">Shops</button><button data-kind="platform" aria-pressed="false">Platforms</button>
  </div>
  <select id="country" class="field" aria-label="Country"><option value="">All countries</option></select>
  <button id="compare" class="field toggle" aria-pressed="false">Compare with site</button>
  <span id="count"></span>
</header>
<main id="grid"></main>
<dialog id="detail"></dialog>
<script>
const CHECKS = {
  missing: 'No source found', raster: 'Contains a bitmap', text: 'Uses live text (fonts differ per device)',
  wordmark: 'Wide wordmark, small in a square', 'low-contrast': 'Mark and background too close',
  invisible: 'Logo colours vanish on this background', 'other-site': 'Simple Icons source is on another site, maybe another brand',
  heavy: 'Over 30 KB', broken: 'Could not be parsed', empty: 'Mark is (nearly) empty', solid: 'Mark is one solid block',
  'site-differs': "Colours differ from the app icon on the brand's site",
  traced: 'Traced from a PNG logo on the site; check the shapes',
  edge: 'The edge of the tile is not one colour, like a frame or strips',
  moved: "The brand's site sends you to another site, so the brand may be gone or renamed",
}
const regions = new Intl.DisplayNames(['en'], { type: 'region' })
const place = c => c === 'world' ? 'Worldwide' : regions.of(c)
let brands = [], kind = '', open = null, compare = false, v = Date.now()
const $ = s => document.querySelector(s)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
const initials = n => n.replace(/[^\\p{L}\\p{N} ]/gu, '').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()

async function reload() {
  brands = await (await fetch('/index.json')).json(); v = Date.now()
  await Promise.all(brands.map(inkCheck))
}

// Looks at the rendered tile: how much of it is mark. A mark of AREA² px fills 31.6%,
// so a full 31.6% means the mark is one solid block; under 2% means it's (nearly) gone.
async function inkCheck(b) {
  if (!b.mark) return
  const img = new Image(); img.src = '/' + b.mark + '?v=' + v
  await img.decode().catch(() => null)
  const c = document.createElement('canvas'); c.width = c.height = 64
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 64, 64)
  const d = x.getImageData(0, 0, 64, 64).data, bg = [1, 3, 5].map(i => parseInt(b.bg.slice(i, i + 2), 16))
  let ink = 0
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 60) ink++
  if (ink / 4096 < 0.02) b.checks.push('empty')
  if (ink / 4096 > 0.305 && b.colours?.shape !== 'block') b.checks.push('solid')
}

// A country shows its own brands plus the worldwide ones, since those ship there too.
function visible() {
  const q = $('#q').value.toLowerCase(), c = $('#country').value
  return brands.filter(b =>
    (!q || [b.name, b.id, ...b.domains].some(s => s.toLowerCase().includes(q))) &&
    (!kind || b.kind.includes(kind)) &&
    (!c || b.countries.includes(c) || (c !== 'world' && b.countries.includes('world'))) &&
    (!compare || b.appIcon))
    .sort((a, b) => !a.mark - !b.mark)
}

const icon = (b, s) => b.mark ? '<img class="icon" src="/' + b.mark + '?v=' + v + '" width="' + s + '" height="' + s + '" alt="">'
  : '<span class="icon empty" aria-hidden="true">' + esc(initials(b.name)) + '</span>'

// Compare puts each tile next to the app icon from the brand's own site, with a dot where the
// colours differ, so the tiles can be checked against how the brand shows itself.
function render() {
  const list = visible(), missing = list.filter(b => !b.mark).length
  $('#grid').classList.toggle('compare', compare)
  $('#grid').innerHTML = list.map(b => '<button class="tile" data-id="' + b.id + '">' +
    (compare ? '<span class="pair">' + icon(b, 64) + '<img class="icon" src="/' + b.appIcon + '" width="64" height="64" alt="App icon from the site"></span>' : icon(b, 64)) +
    '<span class="name">' + (compare && b.site && !b.site.match ? '<i class="dot" title="' + CHECKS['site-differs'] + '"></i>' : '') + esc(b.name) + '</span></button>').join('')
  const differ = list.filter(b => b.site && !b.site.match).length
  $('#count').textContent = list.length + ' ' + (kind ? kind + 's' : 'brands') +
    (compare ? (differ ? ' · ' + differ + ' differ from their site' : ' · all match their site') : missing ? ' · ' + missing + ' without a mark' : '')
}

function detail(b) {
  const stage = mode => '<div class="' + mode + '">' + [96, 48, 24].map(s => icon(b, s)).join('') +
    (b.mono ? '<img src="/' + b.mono + '?v=' + v + '" width="32" height="32" alt="" style="' + (mode === 'dark' ? 'filter:invert(1)' : '') + '">' : '') + '</div>'
  const s = b.source
  return '<div class="top"><div><h2>' + esc(b.name) + '</h2><div class="meta">' + esc(b.kind.join(', ')) + ' · ' +
      esc(b.countries.map(place).join(', ')) + '<br>' + esc(b.domains.join(', ')) + '</div></div>' +
      '<button class="close" aria-label="Close">✕</button></div>' +
    (b.mark ? '<div class="stage">' + stage('light') + stage('dark') + '</div>' : '') +
    '<div class="rows">' +
    (b.brand ? '<div class="swatches">' + [['Brand', b.brand], ['Tile', b.bg], ['Mark', b.fg]].filter(x => x[1]).map(([k, c]) =>
      '<span><i style="background:' + c + '"></i>' + k + ' <code>' + c + '</code></span>').join('') + '</div>' : '') +
    (b.colours || b.appIcon ? '<div class="row meta">' + (b.appIcon ? '<img src="/' + b.appIcon + '" width="32" height="32" alt="App icon from the site" class="app">' : '') +
      (b.colours ? 'Colours from ' + esc(b.colours.from) + ' · ' + esc(b.colours.shape) : 'App icon from the site') +
      (b.site ? (b.site.match ? ' · matches the site' : ' · differs from the site') : '') + '</div>' : '') +
    (s ? '<div class="meta">' + esc(s.type) + ' · ' + esc(s.license) + (s.page ? ' · <a href="' + esc(s.page) + '" target="_blank" rel="noreferrer">source</a>' : '') + '</div>' : '') +
    b.checks.map(c => '<div class="flag">' + esc(CHECKS[c] ?? c) + '</div>').join('') +
    (b.mark ? '<div class="row">' +
      (b.available.length > 1 ? '<select class="field" data-f="use" aria-label="Source">' + b.available.map(t => '<option' + (t === s?.type ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' : '') +
      '<label class="row meta">Background <input type="color" data-f="bg" value="' + (b.bg ?? '#ffffff') + '"></label>' +
      (b.fg ? '<label class="row meta">Mark <input type="color" data-f="fg" value="' + b.fg + '"></label>' : '') + '</div>' : '') +
    '<label class="meta">' + (b.mark ? 'Replace with your own SVG ' : 'Add an SVG ') + '<input type="file" accept=".svg,image/svg+xml" data-upload></label>' +
    '<div class="row"><button class="btn ok" aria-pressed="' + (b.review?.status === 'ok') + '">Good</button>' +
    '<button class="btn bad" aria-pressed="' + (b.review?.status === 'bad') + '">Wrong</button>' +
    '<input class="field note" type="text" data-f="note" placeholder="Note" value="' + esc(b.review?.note) + '" aria-label="Note"></div></div>'
}

function show(id) {
  open = id
  $('#detail').innerHTML = detail(brands.find(b => b.id === id))
  if (!$('#detail').open) $('#detail').showModal()
}

async function send(fields, rebuilt) {
  const b = brands.find(x => x.id === open)
  b.review = { ...b.review, ...fields }
  const res = await fetch('/review', { method: 'POST', body: JSON.stringify({ id: open, ...fields }) })
  if (!res.ok) return alert('Not saved: ' + await res.text())
  if (rebuilt) { await reload(); render(); show(open) }
}

$('#grid').addEventListener('click', e => { const t = e.target.closest('.tile'); if (t) show(t.dataset.id) })
$('#detail').addEventListener('click', e => {
  if (e.target === $('#detail') || e.target.closest('.close')) return $('#detail').close()
  const st = e.target.matches('.ok') ? 'ok' : e.target.matches('.bad') ? 'bad' : null
  if (!st) return
  const next = brands.find(b => b.id === open).review?.status === st ? '' : st
  $('#detail .ok').setAttribute('aria-pressed', next === 'ok')
  $('#detail .bad').setAttribute('aria-pressed', next === 'bad')
  send({ status: next })
})
$('#detail').addEventListener('change', async e => {
  if (e.target.matches('[data-upload]')) {
    const res = await fetch('/manual?id=' + open, { method: 'POST', body: await e.target.files[0].text() })
    if (!res.ok) return alert('Not added: ' + await res.text())
    await reload(); render(); return show(open)
  }
  const f = e.target.dataset.f
  if (f) send({ [f]: e.target.value }, f !== 'note')
})
$('#compare').addEventListener('click', () => {
  compare = !compare
  $('#compare').setAttribute('aria-pressed', compare)
  render()
})
document.querySelector('.seg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return
  kind = b.dataset.kind
  document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', x === b))
  render()
})
;['q', 'country'].forEach(id => $('#' + id).addEventListener('input', render))

reload().then(() => {
  const cs = [...new Set(brands.flatMap(b => b.countries))].sort((a, b) => (a === 'world') - (b === 'world') || place(a).localeCompare(place(b)))
  $('#country').innerHTML += cs.map(c => '<option value="' + c + '">' + esc(place(c)) + '</option>').join('')
  render()
})
</script>
</html>`
