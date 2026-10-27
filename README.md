<a href="https://claude.ai/artifact/M36Dv583CcufVoaqWjPK2a">
  <img width="1080" alt="ParcelKit" src=".github/banner.png">
</a>

# ParcelKit

ParcelKit is shipping data for apps that handle parcel mail. It knows 705 carriers, shops and shipping platforms in 64 countries, and for each one it has a square tile in the brand's own colours, how to recognise it in a mail, and how to follow a parcel. One `brands.json` builds packages for the web, iOS, macOS and Android.

## Features

- 🟧 Square tiles — A 64×64 tile per brand, drawn from its own BIMI logo and app icon, plus a symbol for small sizes and a mono mark to tint.
- ✉️ Recognise the sender — Match a mail address or a link to the brand it came from.
- 📦 Find tracking numbers — Spot tracking numbers in a mail body and turn them into the carrier's tracking page.
- 📍 Pickup points — The name of a carrier's pickup points and where to find them.
- 🌍 Worldwide — Carriers and shops from 64 countries, each with its domains, owner and aliases.
- 🧩 Every platform — TypeScript types for the web, a Swift package for iOS and macOS, a Gradle module for Android.

## Quick start

### Web

```sh
npm install github:thomasotter/parcelkit
```

```js
import { fromEmail, findTracking, trackingUrl, file } from 'parcelkit'

const brand = fromEmail('PostNL <noreply@mail.postnl.nl>')
const [hit] = findTracking(body)
trackingUrl(hit.brand, hit.code, { postcode: '1012AB', country: 'NL' })
file(brand, 'symbol') // 'symbols/postnl.svg'
```

The SVGs are in the package at `parcelkit/marks/<id>.svg`, `parcelkit/symbols/<id>.svg` and `parcelkit/mono/<id>.svg`.

### iOS and macOS

Add the Swift package `https://github.com/thomasotter/parcelkit`, then:

```swift
import ParcelKit

let brand = ParcelKit.brand(forEmail: sender)
let hits = ParcelKit.trackingNumbers(in: body)
let url = ParcelKit.trackingURL(for: hits[0].brand, code: hits[0].code)
let image = brand?.image(.symbol)
```

### Android

Include the Gradle module in `android/`, then:

```kotlin
val brand = ParcelKit.brandForEmail(context, sender)
val hits = ParcelKit.trackingNumbers(context, body)
val url = ParcelKit.trackingUrl(hits[0].first, hits[0].second)
val icon = ParcelKit.drawable(context, brand, "symbol")
```

## Catalog

The [catalog](https://claude.ai/artifact/M36Dv583CcufVoaqWjPK2a) shows every brand with its tiles, colours and data, and lets you copy SVGs and hex codes. It's private; share it from its Share menu.

## What's in it

| Path | What |
| --- | --- |
| `brands.json` | The list, one brand per line: id, name, kind (`carrier`, `shop`, `platform`), countries, domains, and where known `aliases`, `group`, `parent`, `successor`, `mail`, `tracking` and `pickup`. The source of truth. |
| `marks/<id>.svg` | The tile: 64×64, full bleed, square corners, the brand's colour with its mark on top. Apps round the corners themselves. |
| `symbols/<id>.svg` | The tile for small sizes: the tile itself, or the brand's square mark when the tile is a wide wordmark. |
| `mono/<id>.svg` | The mark alone in black on transparent, for tinting. |
| `index.json` | Every brand with its data, files, source, licence, colours and checks. |
| `sources/<id>/` | What was found per brand and where it came from. A `manual.svg` there wins over anything fetched. |
| `js/`, `swift/`, `android/` | The packages, generated from `index.json`. |

[`DESIGN.md`](DESIGN.md) has the tile rules and why, and [`CHANGELOG.md`](CHANGELOG.md) what changed per version.

## Working on the kit

```sh
npm install
npx playwright install chromium   # once, for sites without an SVG logo
```

```sh
npm run fetch     # find sources: BIMI, Simple Icons, Wikidata and the brand's own site
npm run build     # make the tiles and symbols, run the checks, write the packages
npm test          # test the JavaScript and Swift packages
npm run review    # review every tile on 127.0.0.1 (ports 3000–3003)
```

`npm run fetch -- <id>` fetches one brand and `-- --site` looks at every site again. The review page compares each tile with the brand's app icon; approving, rejecting or fixing colours lands in `review.json` and rebuilds the tiles. `npm run changelog` writes the changelog and bumps the version, `npm run site` builds the catalog and `npm run banner` this page's banner.

To add a brand, add a line to `brands.json`, then `npm run fetch -- <id>` and `npm run build`. [`CLAUDE.md`](CLAUDE.md) has the rules for adding brands and changing tiles.

## Rights

Logos are trademarks of their owners. BIMI logos and site assets come from the brands themselves, Simple Icons data is CC0 and Commons files carry their own licence, but none of them grants trademark rights. Use a mark only to point at that carrier or shop, and keep this repo private and the catalog internal.
