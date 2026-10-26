# parcelkit

Shipping data for apps: carriers and shops worldwide, with one square brand mark each.

- `brands.json` is the list: id, name, kind (carrier, shop), countries, domains. Domains are the key; match a mail sender or tracking link on them.
- `sources/<id>/` holds what was found per brand and where it came from (`source.json`). `manual.svg` there wins over anything fetched.
- `marks/<id>.svg` is the tile: 64×64, full bleed, square corners, brand colour with the mark in white or black. Platforms round the corners themselves.
- `mono/<id>.svg` is the mark alone in black on transparent, for tinting.
- `index.json` lists every brand with its files, source, licence, colours, checks and review.

## Commands

- `npm run fetch` finds sources: Simple Icons, the brand's own site icon, Wikidata logos. Add `-- --force <id>` to redo one.
- `npm run build` makes the tiles and runs the checks.
- `npm run review` opens a review page on localhost (3000–3003): approve, reject, pick another source or fix colours. Decisions land in `review.json` and rebuild the tiles.

## Rights

Logos are trademarks of their owners. Simple Icons data is CC0 and Commons files carry their own licence, but neither grants trademark rights. Use a mark only to point at that carrier or shop, and keep this repo private.
