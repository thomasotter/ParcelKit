# parcelkit

Carriers, shops and shipping platforms for apps that handle parcel mail (Spoke's inbox first): a square tile per brand, its colours, how to recognise it in a mail, and how to follow a parcel. `README.md` says what's where, `DESIGN.md` has the tile rules and why. Read both before changing the engine.

## How this repo works

- `brands.json` is the source of truth, one brand per line. Everything else is generated: `sources/` by the fetch, `marks/`, `symbols/`, `mono/` and `index.json` by the build, `js/brands.js`, the Swift resources and the Android resources by the package step, `site/index.html` by the site step. Never edit generated files by hand.
- `npm run fetch` gets sources (`-- <id>…` for some, `-- --site` to look at sites again). `npm run build` builds, checks and packages. `npm test` runs the JavaScript and Swift tests. `npm run review` opens the review page on 127.0.0.1 (ports 3000–3003 only).
- Android isn't built or tested here (no Gradle or Android SDK on this machine). Say so when you change it.

## Rules for changing tiles

1. **Fix the rule, not the brand.** When a tile looks wrong, find the cause in `scripts/build.mjs` or `scripts/fetch.mjs`; it nearly always affects more brands. Set a brand by hand in `brands.json` only when the rule is right and the brand is the exception.
2. **Compare before and after.** Before an engine change, copy `marks/` (and `symbols/`) to the scratchpad. After it, list every tile that changed and look at them side by side, rendered with rounded corners on a dark background. Fix any regression before moving on. Never ship an engine change you only checked on the brands you meant to fix.
3. **No tile beats a wrong tile.** Another brand's logo, a slogan, a cart or social icon, a flag or a photo is worse than initials. Use `skip` for a source that's wrong for a brand.
4. **Hand-tuned brands stay pinned.** A brand with `bg`, `fg`, `keep`, `crop` or `block` keeps `use` on the source it was tuned on, so a new source doesn't undo it.
5. **Check against the brand's own site.** The app icon on its site and its BIMI logo are the references. The review page's "Compare with site" view and the `site-differs` check show where tiles differ.
6. **Vector only.** Traced PNGs are a last resort and get the `traced` check.
7. **Watch the header logo.** Most wrong tiles come from a site's header: a cart, a phone, a question mark, a menu button, a partner's logo or a sub-brand. When you see one, extend the rule in `scripts/fetch.mjs` (`UI_ICON`, `OTHER_MARK`, `squareIcon`) rather than skipping the brand, then fetch those sites again with `--site`.

## Adding brands

- Add a line to `brands.json` with `id` (kebab-case, stable: apps store it), `name`, `kind` (`carrier`, `shop`, `platform`), `countries` (ISO codes or `world`) and `domains` (the brand's own sites; check they resolve and don't redirect to another brand).
- For many brands at once, research them per country or region and check every domain resolves on itself (`curl -sIL`). In zsh, pass a list of ids with `xargs` (`xargs node scripts/fetch.mjs --site < ids.txt`): an unquoted variable isn't split into words.
- Then `npm run fetch -- <id>`, `npm run build`, and look at the new tiles next to their app icons. Watch for the `moved` check: a site that sends you to another brand means the brand was taken over or renamed, so ask whether it belongs in the kit.
- Only add data you can source. Tracking patterns need an example that matches (the check fails otherwise) and a source; leave a field out rather than guess. Mark digits-only patterns that many carriers share as `weak`.

## Data fields

`aliases`, `group` (the company that owns it), `parent` (a brand in the kit it's part of), `successor` (what it became), `mail` (domains it sends from), `tracking` (`patterns` and a `url` with `{code}`, optional `{postcode}` and `{country}`), `pickup` (`name`, `finder`). `scripts/check.mjs` validates them.

## Releasing

1. `npm run build` and `npm test`.
2. `node scripts/changelog.mjs` writes `CHANGELOG.md` and bumps the version: removed brands are a major version (apps use the ids), new brands or data a minor one, changed tiles a patch.
3. `node scripts/site.mjs`, then publish `site/index.html` to the existing private artifact (its link is in `README.md`). `site/` stays out of git.
4. Commit on a branch and open a PR. Titles follow the repo's form, `Area: what changed, as the person using it notices it`, e.g. "Netherlands: 171 carriers and shops, 154 with a tile".

Logos are trademarks of their owners. Keep the repo private and the site internal.
