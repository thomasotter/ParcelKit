# parcelkit

Shipping data for apps: carriers and shops worldwide, with one square brand mark each.

- `brands.json` is the list: id, name, kind (carrier, shop), countries, domains. Domains are the key; match a mail sender or tracking link on them. A brand the rules get wrong can carry its own colours, source, crop or kept colours (see `DESIGN.md`).
- `sources/<id>/` holds what was found per brand and where it came from (`source.json`), including the brand's own app icon (`app-icon.png`) and the colours its website declares. `manual.svg` there wins over anything fetched.
- `marks/<id>.svg` is the tile: 64×64, full bleed, square corners, the brand's colour with its mark on top. Platforms round the corners themselves. `DESIGN.md` has the rules for size and colour.
- `mono/<id>.svg` is the mark alone in black on transparent, for tinting.
- `index.json` lists every brand with its files, source, licence, colours (`brand`, tile `bg`, mark `fg`, and where they came from), checks and review.

## Commands

- `npm run fetch` finds sources: Simple Icons, Wikidata logos, and from the brand's own site its SVG icon, header logo, app icon and colours. Brands with no SVG yet get their site rendered in headless Chromium (`npx playwright install chromium` once). Add `-- --force <id>` to redo one, or `-- --site` to look at every brand's site again.
- `npm run build` makes the tiles and runs the checks.
- `npm run review` shows every mark on 127.0.0.1 (3000–3003), filtered by carrier or shop and by country. Click a mark to approve, reject, pick another source or fix colours. Decisions land in `review.json` and rebuild the tiles.

## Rights

Logos are trademarks of their owners. Simple Icons data is CC0 and Commons files carry their own licence, but neither grants trademark rights. Use a mark only to point at that carrier or shop, and keep this repo private.
