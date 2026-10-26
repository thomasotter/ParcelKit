// Turns a flat raster logo (a PNG from the brand's site) into an SVG: scaled up so curves come
// out smooth, its colours reduced to the few it really has, each traced to paths.
// ponytail: fine for flat logos on a 64px tile; photos, gradients and shadows trace badly.
import sharp from 'sharp'
import ImageTracer from 'imagetracerjs'

// A flat logo is a handful of colours: 12 of them (in steps of 16 per channel) paint 90% of it.
// A photo or a banner needs many more, and traces into a mess, so it's refused.
export async function isFlat(png) {
  const { data } = await sharp(png).resize(128, 128, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const counts = new Map()
  let opaque = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 240) continue
    opaque++
    const k = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | data[i + 2] >> 4
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  let covered = 0, n = 0
  for (const c of [...counts.values()].sort((a, b) => b - a)) { if (covered >= opaque * 0.9) break; covered += c; n++ }
  return opaque > 0 && n <= 12
}

export async function trace(png) {
  if (!(await isFlat(png))) throw new Error('not a flat logo')
  const meta = await sharp(png).metadata()
  const scale = Math.max(1, Math.ceil(800 / Math.max(meta.width, meta.height)))
  const { data, info } = await sharp(png).resize(meta.width * scale, meta.height * scale, { kernel: 'lanczos3' })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  // Opaque colours only; the tracer gets transparent pixels as one colour it then leaves out.
  const svg = ImageTracer.imagedataToSVG({ width: info.width, height: info.height, data: new Uint8ClampedArray(data) },
    { numberofcolors: 6, colorquantcycles: 4, ltres: 0.5, qtres: 0.5, pathomit: 16, rightangleenhance: true, roundcoords: 1, viewbox: true, desc: false, strokewidth: 0, linefilter: true })
  // The tracer gives each colour the average opacity of its pixels: the transparent area and the
  // soft edges come out see-through. Drop what's mostly see-through, make the rest solid.
  const solid = svg
    .replace(/<path[^>]*opacity="(0|0\.[0-4]\d*)"[^>]*\/>/g, '')
    .replace(/ opacity="[\d.]+"/g, '')
    .replace(/fill="rgb\((\d+),(\d+),(\d+)\)"/g, (_, r, g, b) => `fill="#${[r, g, b].map(v => (+v).toString(16).padStart(2, '0')).join('')}"`)
    .replace(/ stroke="[^"]*"| stroke-width="[^"]*"/g, '')
  // Biggest shapes first, so a background never ends up on top of the letters: the tracer can
  // leave out their holes in it, and then the order decides what shows.
  const paths = [...solid.matchAll(/<path\b[^>]*\/>/g)].map(m => m[0])
  const area = p => {
    const n = (p.match(/\bd="([^"]*)"/)?.[1].match(/-?[\d.]+/g) ?? []).map(Number)
    const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1)
    return xs.length ? (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) : 0
  }
  paths.sort((a, b) => area(b) - area(a))
  return solid.replace(/<path\b[^>]*\/>/g, '').replace(/<\/svg>\s*$/, paths.join('') + '</svg>')
}
