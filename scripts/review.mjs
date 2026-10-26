// Local review page for the tiles. Decisions and fixes (status, note, source, colours) go to
// review.json, and every fix rebuilds the tiles. Usage: node scripts/review.mjs
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const ROOT = process.cwd()
const STATIC = /^\/(marks|mono|sources)\/[\w.-]+(\/[\w.-]+)?\.svg$|^\/index\.json$/
const PORTS = [3000, 3001, 3002, 3003]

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
      const type = file.endsWith('.json') ? 'application/json' : 'image/svg+xml'
      // Sources are untrusted: serve them so <img> can't run anything they contain.
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" })
      res.end(await fs.readFile(file))
    } else res.writeHead(404).end()
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 400).end(String(e.message))
  }
})

for (const port of PORTS) {
  const ok = await new Promise(r => server.once('error', () => r(false)).listen(port, '127.0.0.1', () => r(true)))
  if (ok) { console.log(`Review: http://localhost:${port}`); break }
  if (port === PORTS.at(-1)) { console.error('Ports 3000–3003 are all taken.'); process.exit(1) }
}

const PAGE = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>parcelkit review</title>
<style>
:root { --bg:#f6f6f4; --card:#fff; --ink:#1b1b1a; --dim:#6d6d68; --line:#e4e4e0; --ok:#1f8a4c; --bad:#c2372b; --flag:#9a6a00; --focus:#2f6fe4; color-scheme: light; }
@media (prefers-color-scheme: dark) { :root { --bg:#151514; --card:#1f1f1e; --ink:#eeeeea; --dim:#9a9a94; --line:#33332f; --ok:#4cc27e; --bad:#ef6a5e; --flag:#e0b040; color-scheme: dark; } }
* { box-sizing: border-box }
body { margin:0; font:14px/1.4 system-ui, sans-serif; background:var(--bg); color:var(--ink) }
header { position:sticky; top:0; z-index:1; display:flex; flex-wrap:wrap; gap:8px; align-items:center; padding:12px 16px; background:var(--bg); border-bottom:1px solid var(--line) }
header input, header select { font:inherit; padding:6px 8px; border:1px solid var(--line); border-radius:6px; background:var(--card); color:inherit }
#stats { color:var(--dim); margin-left:auto; font-variant-numeric: tabular-nums }
main { display:grid; grid-template-columns:repeat(auto-fill, minmax(300px, 1fr)); gap:12px; padding:16px }
.card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:12px; display:grid; gap:10px; outline:none }
.card:focus-visible, .card.focus { box-shadow:0 0 0 2px var(--focus) }
.card[data-status=ok] { border-color:var(--ok) } .card[data-status=bad] { border-color:var(--bad) }
.row { display:flex; gap:10px; align-items:center }
.sizes { display:flex; gap:10px; align-items:end; padding:10px; border-radius:6px }
.sizes.light { background:#fff } .sizes.dark { background:#000 }
.sizes img { display:block }
.sizes img.square { border-radius:0 }
.src { width:56px; height:56px; object-fit:contain; background: repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 0 0/10px 10px; border-radius:4px }
.missing { width:96px; height:96px; display:grid; place-items:center; border:1px dashed var(--line); color:var(--dim); border-radius:6px }
h2 { margin:0; font-size:15px } .meta { color:var(--dim); font-size:12px }
.meta a { color:inherit }
.chips { display:flex; flex-wrap:wrap; gap:4px }
.chip { font-size:11px; padding:2px 6px; border-radius:99px; border:1px solid var(--flag); color:var(--flag) }
.chip.missing-c { border-color:var(--bad); color:var(--bad) }
button { font:inherit; padding:6px 10px; border-radius:6px; border:1px solid var(--line); background:var(--card); color:inherit; cursor:pointer }
button:active { transform:scale(.97) }
button.ok[aria-pressed=true] { background:var(--ok); border-color:var(--ok); color:#fff }
button.bad[aria-pressed=true] { background:var(--bad); border-color:var(--bad); color:#fff }
.fix { display:flex; gap:6px; flex-wrap:wrap; align-items:center }
.fix select, .fix input[type=text] { font:inherit; font-size:12px; padding:4px 6px; border:1px solid var(--line); border-radius:6px; background:var(--card); color:inherit; min-width:0 }
.fix input[type=color] { width:28px; height:26px; padding:0; border:1px solid var(--line); border-radius:6px; background:none }
.note { flex:1 }
kbd { font:11px ui-monospace, monospace; border:1px solid var(--line); border-radius:4px; padding:0 4px }
</style>
<header>
  <input id="q" type="search" placeholder="Search name, id or domain" aria-label="Search">
  <select id="kind" aria-label="Kind"><option value="">Carriers and shops</option><option value="carrier">Carriers</option><option value="shop">Shops</option></select>
  <select id="country" aria-label="Country"><option value="">All countries</option></select>
  <select id="status" aria-label="Status">
    <option value="todo">To review</option><option value="flagged">With checks</option><option value="missing">Missing</option>
    <option value="ok">Approved</option><option value="bad">Rejected</option><option value="">Everything</option>
  </select>
  <label><input id="round" type="checkbox"> Preview with app-icon corners</label>
  <span class="meta"><kbd>j</kbd>/<kbd>k</kbd> move · <kbd>a</kbd> approve · <kbd>r</kbd> reject</span>
  <span id="stats"></span>
</header>
<main id="grid"></main>
<script>
const CHECKS = {
  missing: 'No source found', raster: 'Contains a bitmap', text: 'Uses live text (fonts differ per device)',
  wordmark: 'Wide wordmark, small in a square', 'low-contrast': 'Mark and background too close',
  invisible: 'Logo colours vanish on this background', 'other-site': 'Simple Icons source is on another site, maybe another brand',
  heavy: 'Over 30 KB', broken: 'Could not be parsed',
}
let brands = [], focus = 0
const $ = s => document.querySelector(s)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')

async function load() {
  brands = await (await fetch('/index.json')).json()
  const cs = [...new Set(brands.flatMap(b => b.countries))].sort()
  $('#country').innerHTML = '<option value="">All countries</option>' + cs.map(c => '<option>' + c + '</option>').join('')
  render()
}

function visible() {
  const q = $('#q').value.toLowerCase(), kind = $('#kind').value, country = $('#country').value, st = $('#status').value
  return brands.filter(b =>
    (!q || [b.name, b.id, ...b.domains].some(s => s.toLowerCase().includes(q))) &&
    (!kind || b.kind.includes(kind)) &&
    (!country || b.countries.includes(country)) &&
    (!st || (st === 'todo' ? !b.review?.status && b.mark : st === 'flagged' ? b.checks.length && b.mark
      : st === 'missing' ? !b.mark : b.review?.status === st)))
}

function card(b) {
  const v = '?v=' + Date.now()
  const sizes = mode => '<div class="sizes ' + mode + '">' + [96, 48, 24].map(s =>
    '<img src="/' + b.mark + v + '" width="' + s + '" height="' + s + '" alt="">').join('') +
    (b.mono ? '<img src="/' + b.mono + v + '" width="48" height="48" alt="" class="square" style="' + (mode === 'dark' ? 'filter:invert(1)' : '') + '">' : '') + '</div>'
  const src = b.source ? '<img class="src" src="/sources/' + b.id + '/' + b.source.type + '.svg" alt="Source">' : ''
  const opts = b.available.map(t => '<option' + (t === b.source?.type ? ' selected' : '') + '>' + t + '</option>').join('')
  return '<article class="card" tabindex="-1" data-id="' + b.id + '" data-status="' + (b.review?.status ?? '') + '">' +
    '<div class="row"><div style="flex:1"><h2>' + esc(b.name) + '</h2><div class="meta">' + esc(b.kind.join(', ')) + ' · ' +
      esc(b.countries.join(' ')) + ' · ' + esc(b.domains[0]) + '</div></div>' + src + '</div>' +
    (b.mark ? '<div style="display:grid;gap:6px">' + sizes('light') + sizes('dark') + '</div>' : '<div class="missing">No mark</div>') +
    (b.source ? '<div class="meta">' + esc(b.source.type) + ' · ' + esc(b.source.license) +
      (b.source.page ? ' · <a href="' + esc(b.source.page) + '" target="_blank" rel="noreferrer">source</a>' : '') +
      (b.source.wikidata ? ' · <a href="https://www.wikidata.org/wiki/' + esc(b.source.wikidata) + '" target="_blank" rel="noreferrer">' + esc(b.source.wikidata) + '</a>' : '') + '</div>' : '') +
    (b.checks.length ? '<div class="chips">' + b.checks.map(c => '<span class="chip' + (c === 'missing' ? ' missing-c' : '') + '" title="' + esc(CHECKS[c]) + '">' + esc(CHECKS[c] ?? c) + '</span>').join('') + '</div>' : '') +
    (b.mark ? '<div class="fix">' +
      (b.available.length > 1 ? '<select data-f="use" aria-label="Source">' + opts + '</select>' : '') +
      '<label class="meta">Background <input type="color" data-f="bg" value="' + (b.bg ?? '#ffffff') + '"></label>' +
      (b.fg ? '<label class="meta">Mark <input type="color" data-f="fg" value="' + b.fg + '"></label>' : '') + '</div>' : '') +
    '<label class="meta">' + (b.mark ? 'Replace with your own SVG ' : 'Add an SVG ') + '<input type="file" accept=".svg,image/svg+xml" data-upload></label>' +
    '<div class="row"><button class="ok" aria-pressed="' + (b.review?.status === 'ok') + '">Good</button>' +
    '<button class="bad" aria-pressed="' + (b.review?.status === 'bad') + '">Wrong</button>' +
    '<input class="note" type="text" data-f="note" placeholder="Note" value="' + esc(b.review?.note) + '" aria-label="Note"></div></article>'
}

// Looks at the rendered tile: how much of it is mark. A mark of AREA² px fills 31.6%,
// so a full 31.6% means the mark is one solid block; under 2% means it's (nearly) gone.
async function inkCheck(b) {
  if (!b.mark || b.ink != null) return
  const img = new Image(); img.src = '/' + b.mark + '?v=' + Date.now()
  await img.decode().catch(() => null)
  const c = document.createElement('canvas'); c.width = c.height = 64
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 64, 64)
  const d = x.getImageData(0, 0, 64, 64).data, bg = [1, 3, 5].map(i => parseInt(b.bg.slice(i, i + 2), 16))
  let ink = 0
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 60) ink++
  b.ink = ink / 4096
  if (b.ink < 0.02) b.checks.push('empty')
  if (b.ink > 0.305) b.checks.push('solid')
}
CHECKS.empty = 'Mark is (nearly) empty'
CHECKS.solid = 'Mark is one solid block'

async function render() {
  await Promise.all(brands.map(inkCheck))
  const list = visible()
  $('#grid').innerHTML = list.map(card).join('')
  document.querySelectorAll('.sizes img:not(.square)').forEach(i => i.style.borderRadius = $('#round').checked ? '22%' : '0')
  const done = brands.filter(b => b.review?.status).length
  $('#stats').textContent = list.length + ' shown · ' + done + '/' + brands.length + ' reviewed · ' + brands.filter(b => !b.mark).length + ' missing'
  focus = Math.min(focus, list.length - 1); setFocus(focus, false)
}

async function send(id, fields, rerender) {
  const b = brands.find(x => x.id === id)
  b.review = { ...b.review, ...fields }
  const res = await fetch('/review', { method: 'POST', body: JSON.stringify({ id, ...fields }) })
  if (!res.ok) return alert('Not saved: ' + await res.text())
  if (rerender) { brands = await (await fetch('/index.json')).json(); await render() }
}

function setFocus(i, scroll = true) {
  const cards = [...document.querySelectorAll('.card')]
  cards.forEach(c => c.classList.remove('focus'))
  if (!cards[i]) return
  focus = i; cards[i].classList.add('focus')
  if (scroll) cards[i].scrollIntoView({ block: 'nearest' })
}

function decide(el, status) {
  const c = el.closest('.card'), id = c.dataset.id
  const cur = brands.find(b => b.id === id).review?.status
  const next = cur === status ? '' : status
  c.dataset.status = next
  c.querySelector('.ok').setAttribute('aria-pressed', next === 'ok')
  c.querySelector('.bad').setAttribute('aria-pressed', next === 'bad')
  send(id, { status: next })
}

$('#grid').addEventListener('click', e => {
  const c = e.target.closest('.card'); if (c) setFocus([...document.querySelectorAll('.card')].indexOf(c), false)
  if (e.target.matches('button.ok')) decide(e.target, 'ok')
  if (e.target.matches('button.bad')) decide(e.target, 'bad')
})
$('#grid').addEventListener('change', async e => {
  if (e.target.matches('[data-upload]')) {
    const id = e.target.closest('.card').dataset.id, file = e.target.files[0]
    const res = await fetch('/manual?id=' + id, { method: 'POST', body: await file.text() })
    if (!res.ok) return alert('Not added: ' + await res.text())
    brands = await (await fetch('/index.json')).json(); return render()
  }
  const f = e.target.dataset.f; if (!f) return
  const id = e.target.closest('.card').dataset.id
  send(id, { [f]: e.target.value }, f !== 'note')
})
document.addEventListener('keydown', e => {
  if (e.target.matches('input, select')) return
  const cards = document.querySelectorAll('.card')
  if (e.key === 'j') setFocus(Math.min(focus + 1, cards.length - 1))
  if (e.key === 'k') setFocus(Math.max(focus - 1, 0))
  if (e.key === 'a' && cards[focus]) { decide(cards[focus], 'ok'); setFocus(Math.min(focus + 1, cards.length - 1)) }
  if (e.key === 'r' && cards[focus]) { decide(cards[focus], 'bad'); cards[focus].querySelector('.note').focus() }
})
;['q', 'kind', 'country', 'status', 'round'].forEach(id => $('#' + id).addEventListener('input', render))
load()
</script>
</html>`
