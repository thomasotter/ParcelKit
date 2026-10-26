// Fails when a built file breaks the contract: every tile and mono file is exactly 64×64,
// has no bitmaps, scripts or foreign content, and index.json points at files that exist.
// Usage: node scripts/check.mjs
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'

const index = JSON.parse(await fs.readFile('index.json', 'utf8'))
for (const e of index) {
  for (const file of [e.mark, e.mono].filter(Boolean)) {
    const svg = await fs.readFile(file, 'utf8')
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64">/, `${file} is not a 64×64 square`)
    assert.doesNotMatch(svg, /<(image|script|foreignObject)\b|\bon\w+=|javascript:/i, `${file} has a bitmap or script`)
  }
  if (e.mark) assert.match(e.bg, /^#[0-9A-F]{6}$/, `${e.id} has no tile colour`)
}
console.log(`ok: ${index.filter(e => e.mark).length} tiles, ${index.filter(e => e.mono).length} mono files`)
