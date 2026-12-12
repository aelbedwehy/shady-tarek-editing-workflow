// Self-check: node scripts/color/look.check.mjs
import assert from 'node:assert'
import { grade } from './look.mjs'

const stats = { pixels: 1, luma: { mean: .2, std: .09, p05: .1, p50: .17, p95: .38, clipLow: 0, clipHigh: 0 }, rgb: { r: .2, g: .2, b: .2 }, wb: { r: .2, g: .2, b: .2, confidence: .9 }, sat: { mean: .06, p90: .11 } }
assert(!grade(stats, {}).includes('huesaturation'), 'no skin boost by default')
assert(!grade(stats, { skin: 0 }).includes('huesaturation'), 'skin 0 disables boost')
assert(grade(stats, { skin: 1 }).includes('colors=r+y'), 'skin boost targets reds/yellows')
assert(grade(stats, { skin: 1 }, .5).includes('saturation=0.225'), 'skin boost scales with strength')
console.log('look ok')
