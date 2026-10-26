// Fails when a built file breaks the contract: every tile and mono file is exactly 64×64,
// has no bitmaps, scripts or foreign content, index.json points at files that exist, and the
// brand data holds together (kinds, links between brands, tracking patterns and links).
// Usage: node scripts/check.mjs
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'

const index = JSON.parse(await fs.readFile('index.json', 'utf8'))
const ids = new Set(index.map(e => e.id))
const domain = /^([a-z0-9-]+\.)+[a-z]{2,}$/
for (const e of index) {
  for (const file of [e.mark, e.mono, e.symbol].filter(Boolean)) {
    const svg = await fs.readFile(file, 'utf8')
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64">/, `${file} is not a 64×64 square`)
    assert.doesNotMatch(svg, /<(image|script|foreignObject)\b|\bon\w+=|javascript:/i, `${file} has a bitmap or script`)
  }
  if (e.mark) assert.match(e.bg, /^#[0-9A-F]{6}$/, `${e.id} has no tile colour`)
  assert.ok(e.kind.length && e.kind.every(k => ['carrier', 'shop', 'platform'].includes(k)), `${e.id} has an unknown kind`)
  for (const d of [...e.domains, ...(e.mail ?? [])]) assert.match(d, domain, `${e.id}: ${d} is not a domain`)
  for (const k of ['parent']) if (e[k]) assert.ok(ids.has(e[k]), `${e.id}: ${k} ${e[k]} is not a brand`)
  for (const p of e.tracking?.patterns ?? []) {
    const re = new RegExp(p.regex)
    assert.match(p.regex, /^\^.*\$$/, `${e.id}: tracking pattern ${p.regex} isn't anchored`)
    assert.match(p.example, re, `${e.id}: example ${p.example} doesn't match ${p.regex}`)
    if (p.url) assert.match(p.url, /^https:\/\/.*\{code\}/, `${e.id}: pattern link has no {code}`)
  }
  if (e.tracking?.url) assert.match(e.tracking.url, /^https:\/\/.*\{code\}/, `${e.id}: tracking link has no {code}`)
  if (e.pickup) assert.ok(e.pickup.name && (!e.pickup.finder || e.pickup.finder.startsWith('https://')), `${e.id}: pickup needs a name and an https finder`)
}
console.log(`ok: ${index.filter(e => e.mark).length} tiles, ${index.filter(e => e.mono).length} mono files, ${index.filter(e => e.tracking).length} with tracking`)
