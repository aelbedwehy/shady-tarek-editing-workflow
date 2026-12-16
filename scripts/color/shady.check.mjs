// Self-check: node scripts/color/shady.check.mjs
// Expected lines come from Astra's approved 65³ cubes (exports/astra-review/final, 2026-12-13).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chain, cube, validateProfile } from './shady.mjs'

const profile = slug => JSON.parse(readFileSync(new URL(`../../styles/shady-tarek/color/${slug}.json`, import.meta.url)))
const line = (slug, n) => cube(profile(slug)).split('\n')[n - 1]
const expected = {
  'gym-close': { 5: '0.009119 0.016890 0.023107', 1000: '0.068380 0.052717 0.007843', 137000: '0.471700 0.236296 0.354688',
    200000: '0.705559 0.141850 0.595041', 274629: '0.897795 0.888914 0.880523' },
  'home-kitchen': { 5: '0.009119 0.016890 0.023108', 150000: '0.864851 0.665896 0.714633' },
  'gym-hood': { 150000: '0.756256 0.552075 0.609643' },
}
for (const [slug, lines] of Object.entries(expected)) {
  for (const [n, value] of Object.entries(lines)) assert.equal(line(slug, Number(n)), value, `${slug} line ${n} matches approved LUT`)
}
for (const slug of ['gym-hood', 'gym-wide', 'gym-close', 'home-kitchen', 'home-kitchen-2', 'night-backlit']) validateProfile(profile(slug))
assert.match(chain(profile('gym-close'), 'a.cube'), /^scale=in_color_matrix=bt709:out_range=full,.*lut3d=file=a\.cube:interp=tetrahedral/, 'no denoise on clean gym footage')
assert.match(chain(profile('home-kitchen'), 'a.cube'), /gblur=sigma=1.96:planes=6.*vignette=angle=PI\/7.3:dither=1$/, 'home keeps chroma denoise and vignette')
assert.throws(() => validateProfile({ ...profile('gym-close'), curve: [[0, 4], [200, 100], [100, 50], [255, 230]] }), /curve/, 'curve must increase')
console.log('shady ok')
