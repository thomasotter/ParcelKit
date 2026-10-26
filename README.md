# parcelkit

Shipping data for apps: carriers, shops and shipping platforms worldwide, each with a square tile, its colours, how to recognise it in a mail and how to follow a parcel.

## Use it

- **Web:** `npm install github:thomasotter/parcelkit`, then `import { fromEmail, findTracking, trackingUrl, file } from 'parcelkit'`. Types are in `js/index.d.ts`; the SVGs are at `parcelkit/marks/<id>.svg`, `symbols/` and `mono/`.
- **iOS and macOS:** add the Swift package `https://github.com/thomasotter/parcelkit`, then `import ParcelKit`: `ParcelKit.brand(forEmail:)`, `trackingNumbers(in:)`, `trackingURL(for:code:)` and `brand.image(.symbol)`.
- **Android:** include the Gradle module in `android/`, then `ParcelKit.brandForEmail(context, sender)`, `trackingNumbers`, `trackingUrl` and `drawable(context, brand, "symbol")`.
- **Browse:** the [internal catalog](https://claude.ai/artifact/M36Dv583CcufVoaqWjPK2a) (private, share it from its Share menu) shows every brand with its tiles, colours and data, and lets you copy SVGs and hex codes.

Every brand has a tile (`mark`) and a mono mark to tint; a `symbol` for small sizes when its tile is a wide wordmark. `CHANGELOG.md` lists what changed per version.

## What's where

- `brands.json` is the list: id, name, kind (`carrier`, `shop`, `platform`), countries, domains, and where known `aliases`, `group`, `parent`, `successor`, `mail`, `tracking` and `pickup`. Domains are the key; match a mail sender or link on them. A brand the rules get wrong can carry its own colours, source, crop or kept colours (see `DESIGN.md`).
- `sources/<id>/` holds what was found per brand and where it came from (`source.json`), including its BIMI logo, its app icon (`app-icon.png`) and the colours its website declares. `manual.svg` there wins over anything fetched.
- `marks/<id>.svg` is the tile: 64×64, full bleed, square corners, the brand's colour with its mark on top. Platforms round the corners themselves. `DESIGN.md` has the rules for size and colour.
- `symbols/<id>.svg` is the tile for small sizes: the tile itself, or the brand's own square mark when the tile is a wide wordmark.
- `mono/<id>.svg` is the mark alone in black on transparent, for tinting.
- `index.json` lists every brand with its data, files, source, licence, colours (`brand`, tile `bg`, mark `fg`, and where they came from), checks and review.
- `js/`, `Package.swift` with `swift/`, and `android/` are the packages; `site/` the catalog. All of them are generated from `index.json`.

## Commands

- `npm run fetch` finds sources: BIMI logos, Simple Icons, Wikidata logos, and from the brand's own site its SVG icon, header logo, app icon and colours. Brands with no SVG yet get their site rendered in headless Chromium (`npx playwright install chromium` once). Add `-- --force <id>` to redo one, or `-- --site` to look at every brand's site again.
- `npm run build` makes the tiles and symbols, runs the checks and writes the packages.
- `npm test` tests the JavaScript and Swift packages.
- `npm run review` shows every mark on 127.0.0.1 (3000–3003), filtered by kind and country, with a view that compares each tile with the brand's own app icon. Click a mark to approve, reject, pick another source or fix colours. Decisions land in `review.json` and rebuild the tiles.
- `npm run changelog` writes what changed to `CHANGELOG.md` and bumps the version; `npm run site` builds the catalog.

## Rights

Logos are trademarks of their owners. BIMI logos and site assets come from the brands themselves, Simple Icons data is CC0 and Commons files carry their own licence, but none of them grants trademark rights. Use a mark only to point at that carrier or shop, and keep this repo private and the catalog internal.
