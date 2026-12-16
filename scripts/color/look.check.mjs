// Self-check: node scripts/color/look.check.mjs
import assert from 'node:assert'
import { grade } from './look.mjs'

const stats = { pixels: 1, luma: { mean: .2, std: .09, p05: .1, p50: .17, p95: .38, clipLow: 0, clipHigh: 0 }, rgb: { r: .2, g: .2, b: .2 }, wb: { r: .2, g: .2, b: .2, confidence: .9 }, sat: { mean: .06, p90: .11 } }
assert(!grade(stats, {}).includes('huesaturation'), 'no skin boost by default')
assert(!grade(stats, { skin: 0 }).includes('huesaturation'), 'skin 0 disables boost')
assert(grade(stats, { skin: 1 }).includes('colors=r+y'), 'skin boost targets reds/yellows')
assert(grade(stats, { skin: 1 }, .5).includes('saturation=0.175'), 'skin boost scales with strength')
const ref = { pixels: 1, luma: { mean: .17, std: .16, p05: .03, p50: .1, p95: .5, clipLow: 0, clipHigh: 0 }, rgb: { r: .18, g: .17, b: .16 }, wb: { r: .2, g: .19, b: .19, confidence: .5 }, sat: { mean: .24, p90: .49 } }
const dark = grade(stats, { reference: ref, split: 1 })
assert(dark.startsWith('curves=master=0/0 '), 'reference match uses a tone curve, not eq contrast')
assert(!/contrast=|gamma=/.test(dark), 'curve replaces eq contrast/gamma')
assert(dark.includes('colorbalance='), 'split tone applied')
assert(!grade(stats, { reference: ref }, 0.01).includes('saturation=1.7'), 'low strength stays near identity')
const flat = { ...stats, luma: { ...stats.luma, p05: .5, p50: .5, p95: .52 } }
assert(!grade(flat, { reference: ref }).includes('curves'), 'flat cards get no curve')
console.log('look ok')
