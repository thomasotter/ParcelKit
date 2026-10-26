// Checks the JavaScript package against the data: senders, links, every tracking example and
// every tracking link. Usage: node --test scripts/package.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { brands, brand, fromEmail, fromUrl, findTracking, trackingUrl, file } from '../js/index.js'

test('loads every brand', () => {
  assert.ok(brands.length > 300)
  assert.equal(brand('postnl').name, 'PostNL')
})

test('recognises senders and links', () => {
  assert.equal(fromEmail('PostNL <noreply@mail.postnl.nl>').id, 'postnl')
  assert.equal(fromEmail('bestelling@coolblue.nl').id, 'coolblue')
  assert.equal(fromUrl('https://www.dhl.com/nl-nl/home/tracking.html').id, 'dhl')
  assert.equal(fromEmail('someone@example.com'), undefined)
})

test('finds every tracking example, and builds its link', () => {
  for (const b of brands) for (const p of b.tracking?.patterns ?? []) {
    const found = findTracking(`${b.name}: ${p.example}`, { brand: b })
    assert.ok(found.some(f => f.code === p.example), `${b.id} misses ${p.example}`)
    if (b.tracking.url || p.url) {
      const url = trackingUrl(b, p.example, { postcode: '1234 AB', country: 'nl' })
      assert.ok(url?.startsWith('https://') && url.includes(encodeURIComponent(p.example)), `${b.id} has no link for ${p.example}`)
    }
  }
})

test('weak patterns need the carrier named', () => {
  const weak = brands.find(b => b.tracking?.patterns?.some(p => p.weak))
  if (!weak) return
  const p = weak.tracking.patterns.find(p => p.weak)
  assert.ok(!findTracking(`order ${p.example}`).some(f => f.brand.id === weak.id))
  assert.ok(findTracking(`${weak.name} ${p.example}`).some(f => f.brand.id === weak.id))
})

test('every file exists', () => {
  for (const b of brands) for (const v of ['mark', 'symbol', 'mono']) {
    const f = file(b, v)
    if (f) assert.ok(fs.existsSync(new URL(`../${f}`, import.meta.url)), `${b.id} ${v} missing`)
  }
})
