// Builds the internal catalog: one page with every brand, its tiles, colours and data, and
// how to use the kit on the web, iOS and Android. Writes site/index.html (published as a
// private page). Usage: node scripts/site.mjs (after the build)
import fs from 'node:fs/promises'

const index = JSON.parse(await fs.readFile('index.json', 'utf8'))
const pkg = JSON.parse(await fs.readFile('package.json', 'utf8'))
const svg = async f => f ? (await fs.readFile(f, 'utf8')).trim() : null
const brands = []
for (const e of index) {
  brands.push({
    id: e.id, name: e.name, kind: e.kind, countries: e.countries, domains: e.domains, mail: e.mail, aliases: e.aliases,
    group: e.group, parent: e.parent, successor: e.successor, tracking: e.tracking, pickup: e.pickup,
    colors: e.mark ? { brand: e.brand, tile: e.bg, mark: e.fg } : e.brand ? { brand: e.brand } : null,
    mark: await svg(e.mark), symbol: await svg(e.symbol), mono: await svg(e.mono),
  })
}
// A symbol that's a copy of the tile isn't sent twice.
for (const b of brands) if (b.symbol === b.mark) b.symbol = null
const data = JSON.stringify({ version: pkg.version, built: new Date().toISOString().slice(0, 10), brands }).replace(/</g, '\\u003c')

await fs.mkdir('site', { recursive: true })
await fs.writeFile('site/index.html', (await fs.readFile('scripts/site.html', 'utf8')).replace('/*DATA*/null', () => data))
console.log(`site/index.html: ${brands.length} brands, ${(Buffer.byteLength(data) / 1e6).toFixed(1)} MB`)
