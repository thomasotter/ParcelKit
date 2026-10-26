// Writes what changed since the last commit to CHANGELOG.md and bumps the version, so apps can
// see which brands and tiles changed before they update. Removed brands break apps that use
// their id (major); new brands or data are a minor version; changed tiles only a patch.
// Usage: node scripts/changelog.mjs (after the build, before committing)
import fs from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const git = (...args) => { try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return null } }
const before = JSON.parse(git('show', 'HEAD:index.json') ?? '[]')
const now = JSON.parse(await fs.readFile('index.json', 'utf8'))
const old = new Map(before.map(e => [e.id, e]))
const ids = new Set(now.map(e => e.id))

const added = now.filter(e => !old.has(e.id))
const removed = before.filter(e => !ids.has(e.id))
const DATA = ['name', 'kind', 'domains', 'mail', 'aliases', 'group', 'parent', 'successor', 'tracking', 'pickup', 'brand', 'bg', 'fg']
const dataChanged = [], tiles = []
for (const e of now) {
  const o = old.get(e.id)
  if (!o) continue
  const fields = DATA.filter(k => JSON.stringify(e[k]) !== JSON.stringify(o[k]))
  if (fields.length) dataChanged.push(`${e.name} (${fields.join(', ')})`)
  const changed = []
  for (const v of ['mark', 'symbol', 'mono']) {
    const file = e[v], was = o[v] && git('show', `HEAD:${o[v]}`)
    if (!file && !was) continue
    const is = file && await fs.readFile(file, 'utf8')
    if (is !== was) changed.push(v === 'mark' ? 'tile' : v)
  }
  if (changed.length) tiles.push(`${e.name} (${changed.join(', ')})`)
}

if (!added.length && !removed.length && !dataChanged.length && !tiles.length) { console.log('Nothing changed'); process.exit(0) }
const pkg = JSON.parse(await fs.readFile('package.json', 'utf8'))
const [major, minor, patch] = pkg.version.split('.').map(Number)
pkg.version = removed.length ? `${major + 1}.0.0` : added.length || dataChanged.length ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`
await fs.writeFile('package.json', JSON.stringify(pkg, null, 2) + '\n')

const list = (title, items) => items.length ? `### ${title}\n\n${items.map(i => `- ${i}`).join('\n')}\n\n` : ''
const section = `## ${pkg.version} (${new Date().toISOString().slice(0, 10)})\n\n` +
  list('Added', added.map(e => `${e.name} (\`${e.id}\`)`)) +
  list('Removed', removed.map(e => `${e.name} (\`${e.id}\`)`)) +
  list('Data changed', dataChanged) +
  list('Tiles changed', tiles)
const current = await fs.readFile('CHANGELOG.md', 'utf8').catch(() => '# Changelog\n\nWhat changed per version, so apps can see which brands and tiles changed before they update.\n\n')
const [headerPart, ...rest] = current.split(/\n(?=## )/)
await fs.writeFile('CHANGELOG.md', `${headerPart.trimEnd()}\n\n${section}${rest.join('\n')}`.trimEnd() + '\n')
console.log(`${pkg.version}: ${added.length} added, ${removed.length} removed, ${dataChanged.length} with new data, ${tiles.length} tiles changed`)
