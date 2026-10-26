// parcelkit for JavaScript: carriers, shops and shipping platforms, how to recognise them in a
// mail and how to follow a parcel. Types are in index.d.ts.
import brands from './brands.js'

export { brands }

const byId = new Map(brands.map(b => [b.id, b]))
export const brand = id => byId.get(id)

const hostOf = s => {
  const at = s.lastIndexOf('@')
  const raw = at >= 0 ? s.slice(at + 1) : s
  try { return new URL(raw.includes('://') ? raw : `https://${raw}`).hostname.toLowerCase().replace(/^www\./, '') } catch { return '' }
}
// The brand whose domain is the host or a parent of it; the longest (most specific) match wins.
function byHost(host, fields) {
  let best, length = 0
  for (const b of brands) for (const f of fields) for (const d of b[f] ?? []) {
    if ((host === d || host.endsWith('.' + d)) && d.length > length) { best = b; length = d.length }
  }
  return best
}

// The brand that sent a mail: from an address ("Track <noreply@mail.postnl.nl>") or a domain.
export const fromEmail = address => {
  const host = hostOf(String(address).replace(/>.*$/, '').trim())
  return host ? byHost(host, ['mail', 'domains']) : undefined
}

// The brand a link belongs to, such as a tracking link in a mail.
export const fromUrl = url => {
  const host = hostOf(String(url))
  return host ? byHost(host, ['domains', 'mail']) : undefined
}

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const named = (b, text) => [b.name, ...(b.aliases ?? [])].some(n => new RegExp(`(^|[^\\p{L}])${escape(n)}([^\\p{L}]|$)`, 'iu').test(text))

// Tracking numbers in a text. A weak pattern (just a length of digits that many carriers use)
// only counts when the carrier is given or named in the text.
export function findTracking(text, { brand: only } = {}) {
  const found = []
  // Codes are letters and digits, some with a slash, dot or dash inside (Nacex: 0801/12345678).
  const tokens = String(text).toUpperCase().match(/[A-Z0-9](?:[A-Z0-9./-]{6,40})[A-Z0-9]/g) ?? []
  const pool = only ? [typeof only === 'string' ? byId.get(only) : only].filter(Boolean) : brands
  for (const b of pool) for (const p of b.tracking?.patterns ?? []) {
    if (p.weak && !only && !named(b, text)) continue
    const re = new RegExp(p.regex)
    for (const code of tokens) if (re.test(code) && !found.some(f => f.code === code)) found.push({ brand: b, code })
  }
  return found
}

// The public tracking page for a parcel, or undefined when the carrier needs details you didn't give.
export function trackingUrl(b, code, { postcode = '', country = '' } = {}) {
  const tracking = (typeof b === 'string' ? byId.get(b) : b)?.tracking
  // A pattern can have its own page (DHL eCommerce's codes track on my.dhlecommerce.nl).
  const t = tracking?.patterns?.find(p => p.url && new RegExp(p.regex).test(String(code).toUpperCase()))?.url ?? tracking?.url
  if (!t || (t.includes('{postcode}') && !postcode)) return undefined
  return t.replace('{code}', encodeURIComponent(code)).replace('{postcode}', encodeURIComponent(postcode.replace(/\s/g, '')))
    .replace('{country}', encodeURIComponent(country.toUpperCase()))
}

// The file for a brand's tile, symbol or mono mark, relative to the package root; the symbol
// falls back to the tile.
export const file = (b, variant = 'mark') => {
  const x = typeof b === 'string' ? byId.get(b) : b
  return x?.files?.[variant] ?? (variant === 'symbol' ? x?.files?.mark : undefined)
}
