// The README banner: a wall of real tiles with the name on top. Writes .github/banner.png.
import fs from 'node:fs/promises'
import sharp from 'sharp'

const W = 2160, H = 864, SIZE = 120, GAP = 24, PITCH = SIZE + GAP
const FIRST = ['postnl', 'dhl', 'ups', 'fedex', 'amazon', 'dpd', 'gls', 'bol', 'usps', 'zalando', 'la-poste', 'inpost',
  'ikea', 'royal-mail', 'japan-post', 'shein', 'coolblue', 'vinted-go', 'canada-post', 'etsy', 'deutsche-post', 'evri',
  'australia-post', 'hm', 'yamato', 'temu', 'correos', 'asos', 'bpost', 'apple', 'mondial-relay', 'ebay', 'postnord', 'nike']

const index = JSON.parse(await fs.readFile('index.json', 'utf8'))
const withMark = index.filter(b => b.mark && !b.checks?.includes('traced'))
const ids = [...FIRST.filter(id => withMark.some(b => b.id === id)), ...withMark.map(b => b.id).filter(id => !FIRST.includes(id))]

const cols = Math.ceil(W / PITCH) + 1, rows = Math.ceil(H / PITCH)
const mask = Buffer.from(`<svg width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" rx="28"/></svg>`)
const tiles = []
for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) {
  const tile = await sharp(`marks/${ids[i % ids.length]}.svg`, { density: 300 }).resize(SIZE, SIZE)
    .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer()
  // Every other row shifts half a tile, so the wall reads as a pattern rather than a table.
  tiles.push({ input: tile, left: c * PITCH - (r % 2 ? PITCH / 2 : 0) + GAP / 2, top: r * PITCH + (H - rows * PITCH) / 2 + GAP / 2 })
}
const fit = tiles.filter(t => t.left >= 0 && t.left + SIZE <= W)

const title = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <defs><radialGradient id="fade" cx="50%" cy="50%" r="55%">
    <stop offset="0" stop-color="#0B0B0D" stop-opacity="1"/><stop offset="0.5" stop-color="#0B0B0D" stop-opacity="0.94"/>
    <stop offset="1" stop-color="#0B0B0D" stop-opacity="0.35"/></radialGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#fade)"/>
  <text x="50%" y="${H / 2 + 10}" text-anchor="middle" font-family="SF Pro Display, Helvetica Neue, Helvetica, Arial" font-size="168" font-weight="700" letter-spacing="-5" fill="#FFFFFF">ParcelKit</text>
  <text x="50%" y="${H / 2 + 100}" text-anchor="middle" font-family="SF Pro Text, Helvetica Neue, Helvetica, Arial" font-size="44" fill="#A1A1AA">Carriers and shops worldwide, with tiles and tracking links</text>
</svg>`)

await fs.mkdir('.github', { recursive: true })
await sharp({ create: { width: W, height: H, channels: 4, background: '#0B0B0D' } })
  .composite([...fit, { input: title }]).png({ compressionLevel: 9, palette: true }).toFile('.github/banner.png')
console.log(`.github/banner.png: ${fit.length} tiles`)
