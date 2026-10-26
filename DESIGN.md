# Tile guidelines

What every tile in `marks/` follows, and what `scripts/build.mjs` does to get there. If a tile looks wrong, fix the rule here first. Only set a brand by hand when the rule is right and that brand is the exception.

## The tile

- 64×64, full bleed, square corners. Platforms round the corners themselves, so nothing important sits in the corners.
- One tile colour, with the mark in one colour on top. Brands that only work in their own colours (LEGO, IKEA, Lidl, Google, Amazon's smile) keep them.
- The tile should look like the brand's own app icon. If the brand has one, that is the reference.

## Mark size

The size comes from the ink, not the logo file's own box, which often has padding around the logo.

| Shape | Width ÷ height | Size on the tile |
|---|---|---|
| Square | 0.8–1.25 | 36×36 |
| Wide | 1.25–2.5 | the area of 36×36, up to 52 wide |
| Wordmark | over 2.5 | 52 wide, so it reads as thin. Use a symbol instead if the brand has one |
| Tall | under 0.8 | 40 high |
| Block | square or round shape with the name cut out or drawn in | fills the whole tile |

Every mark gets the same visual weight: the area of a 36×36 square, which is 32% of the tile. The caps of 52 wide and 40 high keep long and tall marks off the edges.

A block is a logo that already is a tile, like Picnic's square, Jumbo's round J or LEGO's square. The block becomes the tile, so the name inside it is as big as on the brand's own app icon and there is no square drawn inside a square. A block is mostly filled (55% or more of its box), so a round letter like ASOS' "a" doesn't count as one.

- A square block in its own colours, and a BIMI tile, is cut to the colour at its edge. The engine measures any frame in other colours around it (Lidl's white hairline, Home Depot's white and black border) and lets the logo run past the tile edge by exactly that much. The tile takes the edge colour, so rounded corners don't show another colour either.
- A round block in its own colours (Coolblue's disc) sits at 80% of the tile, so the tile's rounded corners don't cut it.

## Colours

Every brand has three colours in `index.json`:

- `brand`: the colour apps can use to dress something in the brand, like a button or a badge. PostNL orange, PlayStation blue.
- `bg`: the tile colour.
- `fg`: the mark colour.

`colours.from` says where they came from. The first match wins:

1. **Set by hand** in `brands.json` (see below).
2. **BIMI**, when it has a background of its own: that colour.
3. **The brand's own app icon** (apple-touch-icon or web manifest icon) from its website. Its edge is the tile colour, and its most-used other colour is the mark colour. An app icon with a transparent or mixed edge (a photo or a gradient) doesn't count.
4. **The logo.** A logo with its own background gives that colour. Otherwise the colour that paints the most area. That is area, not count: a few small orange paths don't outweigh a big blue wordmark.

The mark colour is the logo's own second colour if it stands out on the tile (3:1), like DHL's red on yellow or GLS's blue on yellow. Otherwise it is white. Black only goes on light tiles (OKLCH lightness 0.8 or more, so yellow, not orange). Brands put white on orange and light blue, and a contrast rule that turns that black looks wrong.

Accents: a logo colour that also appears on the brand's app icon stays as it is, like the red tick on Praxis. It has to be a real colour, not a grey or beige, and it has to stand out on the tile (1.5:1). Otherwise the blends at the edges of the app icon would count as accents. A one-colour block has no accents.

The brand colour is set by hand, or the colour the website declares (`theme-color`, pinned-tab colour, manifest), as long as it isn't grey. Otherwise it is the first real colour of the tile, the mark and the logo.

## Sources

Tried in this order, and `use` picks another one:

1. `manual.svg`, added by hand or through the review page
2. BIMI (`bimi`): the square SVG logo the brand publishes in its DNS (`default._bimi.<domain>`) for Gmail, Apple Mail and others to show next to its mails. It's official. One with a background of its own, one that reaches the edge almost all round (square or rounded), already is the brand's tile, so it's drawn as it is, filling the tile. One without a background is a mark like any other and follows the rules for size and colour, so DPD's cube and Australia Post's P don't run into the corners.
3. Simple Icons (one-colour symbols, CC0)
4. The brand's site: an SVG favicon or pinned-tab icon
5. Wikidata: small logo, icon, then logo
6. The brand's app icon, traced (`app-trace`): a square tile the brand made itself. With a background of its own it's drawn as it is; on transparent it's a mark like any other. It comes before the header logo, because a header also holds icons that are easily mistaken for the logo.
7. The logo in the site's header (`site-logo`): an SVG image or inline SVG that carries the brand's name or says "logo", and isn't a social, search, cart, flag or payment icon. It comes late because it's mostly a wide wordmark and sometimes the wrong image. A square image without the brand's name in it is taken for an interface icon (a cart, a phone, a question mark, a menu) and skipped, and so are images whose names say they're one, in English, Dutch, German, French, Spanish and Portuguese.
8. The logo on the rendered site (`site-render`): for a brand with no SVG at all, the fetch renders the site in a headless browser and takes the image, SVG or CSS background in the top 200px that links home or carries the name, with the colours the page's CSS gives it. Home is the root, a language root like `/nl` or `/nl/nl`, or the page itself.
9. A traced PNG logo (`site-trace`): when that logo on the rendered site is only a PNG, it is traced to an SVG as a last resort. Flat logos come out well. The tile gets the `traced` check, so look at it, and replace it with a `manual.svg` when the brand has a real one.

The site also gives the app icon (`app-icon.png`, used for colours only, never as the tile) and its declared colours (`source.json` → `site.colours`).

A tile that shows nothing (under 3% of it differs from the tile colour, or over 97%) falls back to the next source. When no source shows anything, the brand gets no tile: initials beat an empty square.

## Setting a brand by hand

In `brands.json`, only when the rules get a brand wrong:

| Field | Does | Example |
|---|---|---|
| `bg`, `fg` | tile and mark colour | GLS: yellow with blue |
| `brand` | brand colour | Amazon: orange on a white tile |
| `use` | pick a source | IKEA: the full logo instead of Simple Icons. A brand tuned by hand is pinned to its source, so a new source like BIMI doesn't undo the tuning |
| `keep` | colours that stay as they are, or `"all"` for the logo in its own colours | LEGO, Lidl, Google |
| `crop` | `[x, y, w, h]` in the logo's own units: use only that part | Ninja Van's pin, Hornbach's stripes |
| `block` | treat the logo as a block even when the shape check misses it | |
| `skip` | sources that belong to another brand, including `"app-icon"` | StarTrack's site shows Australia Post's logo |

Fixes from the review page land in `review.json` and work the same way.

## Measured against the site

The build compares every tile with the app icon from the brand's own site: are both of the app icon's colours on the tile, either way round? `index.json` has the result under `site`, and a tile that differs gets the `site-differs` check. On the review page, **Compare with site** puts each tile next to that app icon and marks the ones that differ.

A difference isn't always wrong. Some brands use a monogram as their app icon (Next, Nordstrom, Shein) while the tile uses their wordmark. In that case the tile is a candidate for a `crop` or a `manual.svg`.

## Why this setup

The tile is what someone sees next to a parcel mail, so the reference is how the brand presents itself there and on a phone:

1. **BIMI first.** It's the logo the brand itself chose for mail apps, it's vector, it's square, and Gmail and Apple Mail show exactly this. Nothing is closer to the use case.
2. **The app icon is the colour reference**, not the source of the shapes. It's a PNG, but it shows which colour the brand puts on its tile and which on its mark.
3. **Rules, not hand work.** When a tile looks wrong, the cause is almost always a rule that more brands share, so the rule gets fixed first. A brand set by hand is pinned to its source, so later changes don't undo it.
4. **No tile beats a wrong tile.** A missing brand shows its initials. A wrong logo, like another brand's or a slogan, misleads.
5. **Vector only.** Tiles stay sharp at every size and can be recoloured. A traced PNG is the last resort, and it's marked.

## Checks

Shown on the review page:

- `site-differs`: the tile's colours are not the ones on the app icon from the brand's site
- `traced`: traced from a PNG logo, so check the shapes
- `edge`: the tile's outer edge isn't one colour, so it shows strips or a frame
- `fallback`: the first source showed nothing, so the tile comes from the next one
- `empty`: no source showed anything, so the brand has no tile
- `moved`: the brand's site sends you to another brand's site (CoolCat to Wehkamp) or a bot wall, so nothing from that site is used. The brand may be gone or renamed
- `wordmark`: wider than 2.5:1, so small on a square tile
- `low-contrast`: mark and tile under 1.5:1
- `other-site`: the Simple Icons source is on another site, so it may be another brand
- `raster`: contains a bitmap
- `text`: uses live text, and fonts differ per device
- `heavy`: over 30 KB
- `empty`: the mark is (nearly) empty
- `solid`: the mark is one solid block
