export type Kind = 'carrier' | 'shop' | 'platform'
export type Variant = 'mark' | 'symbol' | 'mono'

export interface TrackingPattern {
  /** Anchored regex for an uppercase tracking number. */
  regex: string
  example: string
  /** Only digits of a common length: trust it only next to the carrier's name. */
  weak?: boolean
  /** Its own tracking page, when it differs from the carrier's. */
  url?: string
}

export interface Brand {
  id: string
  name: string
  kind: Kind[]
  /** ISO country codes, or "world". */
  countries: string[]
  /** Websites; also used to recognise links and, when `mail` is missing, senders. */
  domains: string[]
  /** Domains it sends mails from. */
  mail?: string[]
  aliases?: string[]
  /** The company that owns it, such as "Inditex". */
  group?: string
  /** The id of the brand in this kit it's part of, such as "dpd" for BRT. */
  parent?: string
  /** What the brand became, such as "Vinted Go" for Homerr. */
  successor?: string
  colors?: { brand: string; tile?: string; mark?: string }
  tracking?: { patterns?: TrackingPattern[]; url?: string }
  pickup?: { name: string; finder?: string }
  /** Paths from the package root to the 64×64 SVGs. */
  files?: Partial<Record<Variant, string>>
}

export declare const brands: Brand[]
export declare function brand(id: string): Brand | undefined
/** The brand that sent a mail, from an address like "PostNL <noreply@mail.postnl.nl>" or a domain. */
export declare function fromEmail(address: string): Brand | undefined
/** The brand a link belongs to. */
export declare function fromUrl(url: string): Brand | undefined
/** Tracking numbers in a text, optionally only for one carrier. */
export declare function findTracking(text: string, options?: { brand?: Brand | string }): { brand: Brand; code: string }[]
/** The public tracking page, or undefined when the carrier needs a postcode you didn't give. */
export declare function trackingUrl(brand: Brand | string, code: string, details?: { postcode?: string; country?: string }): string | undefined
/** The SVG for a tile, symbol or mono mark; the symbol falls back to the tile. */
export declare function file(brand: Brand | string, variant?: Variant): string | undefined
