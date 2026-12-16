const REC709_R = 0.2126
const REC709_G = 0.7152
const REC709_B = 0.0722

const clamp = (value, min, max) => (value < min ? min : value > max ? max : value)

const finiteOr = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)

const round4 = value => {
  const rounded = Math.round(value * 1e4) / 1e4
  return rounded === 0 ? 0 : rounded
}

const fmt = value => {
  const fixed = round4(value).toFixed(4).replace(/\.?0+$/, '')
  return fixed === '-0' ? '0' : fixed
}

const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

const percentileFromHist = (hist, total, q) => {
  if (total <= 0) return 0
  const target = clamp(q, 0, 1) * (total - 1)
  let acc = 0
  for (let i = 0; i < 256; i++) {
    acc += hist[i]
    if (acc > target) return i / 255
  }
  return 1
}

const normalizeLumaGains = (r, g, b) => {
  const luma = REC709_R * r + REC709_G * g + REC709_B * b
  if (!Number.isFinite(luma) || luma <= 1e-6) return [1, 1, 1]
  return [r / luma, g / luma, b / luma]
}

const isValidStats = stats => Boolean(
  stats &&
  typeof stats === 'object' &&
  Number.isFinite(stats.pixels) &&
  stats.pixels > 0 &&
  stats.luma &&
  stats.rgb &&
  stats.wb &&
  stats.sat
)

/**
 * Measure compact color and tone statistics from packed rgb24 pixel buffers.
 * @param {Buffer|Uint8Array} rgb Packed rgb24 bytes across representative thumbnails.
 */
export function measure(rgb) {
  if (!(rgb instanceof Uint8Array)) {
    throw new TypeError('measure(rgb) expects a Buffer or Uint8Array of packed rgb24 pixels')
  }

  const pixels = Math.floor(rgb.length / 3)
  if (pixels === 0) {
    return {
      pixels: 0,
      luma: { mean: 0, std: 0, p05: 0, p50: 0, p95: 0, clipLow: 0, clipHigh: 0 },
      rgb: { r: 0, g: 0, b: 0 },
      wb: { r: 0, g: 0, b: 0, confidence: 0 },
      sat: { mean: 0, p90: 0 },
    }
  }

  const lumaHist = new Uint32Array(256)
  const satHist = new Uint32Array(256)

  let sumY = 0
  let sumY2 = 0
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let clipLow = 0
  let clipHigh = 0

  let sumChroma = 0
  let sumMax = 0
  let satCount = 0

  let wbSumR = 0
  let wbSumG = 0
  let wbSumB = 0
  let wbWeightSum = 0

  const byteLimit = pixels * 3
  for (let i = 0; i < byteLimit; i += 3) {
    const r = rgb[i]
    const g = rgb[i + 1]
    const b = rgb[i + 2]

    const y = REC709_R * r + REC709_G * g + REC709_B * b
    const yi = y >= 254.5 ? 255 : y <= 0.5 ? 0 : Math.round(y)
    lumaHist[yi]++

    sumY += y
    sumY2 += y * y
    sumR += r
    sumG += g
    sumB += b

    if (y <= 5) clipLow++
    if (y >= 250) clipHigh++

    const max = r > g ? (r > b ? r : b) : (g > b ? g : b)
    const min = r < g ? (r < b ? r : b) : (g < b ? g : b)
    const chroma = max - min

    sumChroma += chroma
    sumMax += max

    if (max >= 20) {
      const satBin = Math.min(255, Math.round((chroma / max) * 255))
      satHist[satBin]++
      satCount++
    }

    // Weight near-neutral, unclipped pixels for cautious white-balance estimation.
    if (max >= 15 && max <= 245) {
      const sat = chroma / max
      if (sat < 0.6) {
        const w = 1 - sat / 0.6
        wbSumR += r * w
        wbSumG += g * w
        wbSumB += b * w
        wbWeightSum += w
      }
    }
  }

  const invPixels255 = 1 / (pixels * 255)
  const lumaMean = sumY * invPixels255
  const variance = Math.max(0, sumY2 / (pixels * 255 * 255) - lumaMean * lumaMean)
  const lumaStd = Math.sqrt(variance)

  const rMean = sumR * invPixels255
  const gMean = sumG * invPixels255
  const bMean = sumB * invPixels255

  const wbConfidence = clamp(wbWeightSum / pixels, 0, 1)
  const wbR = wbWeightSum > 0 ? wbSumR / (wbWeightSum * 255) : rMean
  const wbG = wbWeightSum > 0 ? wbSumG / (wbWeightSum * 255) : gMean
  const wbB = wbWeightSum > 0 ? wbSumB / (wbWeightSum * 255) : bMean

  const satMean = sumMax > 0 ? sumChroma / sumMax : 0
  const satP90 = satCount > 0 ? percentileFromHist(satHist, satCount, 0.9) : 0

  return {
    pixels,
    luma: {
      mean: round4(lumaMean),
      std: round4(lumaStd),
      p05: round4(percentileFromHist(lumaHist, pixels, 0.05)),
      p50: round4(percentileFromHist(lumaHist, pixels, 0.5)),
      p95: round4(percentileFromHist(lumaHist, pixels, 0.95)),
      clipLow: round4(clipLow / pixels),
      clipHigh: round4(clipHigh / pixels),
    },
    rgb: {
      r: round4(rMean),
      g: round4(gMean),
      b: round4(bMean),
    },
    wb: {
      r: round4(wbR),
      g: round4(wbG),
      b: round4(wbB),
      confidence: round4(wbConfidence),
    },
    sat: {
      mean: round4(satMean),
      p90: round4(satP90),
    },
  }
}

const computeAutoExposure = (stats, ref, autoContrast = 1) => {
  const mean = clamp(finiteOr(stats.luma.mean, 0.5), 0, 1)
  const p05 = clamp(finiteOr(stats.luma.p05, 0), 0, 1)
  const p50 = clamp(finiteOr(stats.luma.p50, mean), 0, 1)
  const p95 = clamp(finiteOr(stats.luma.p95, 1), 0, 1)
  const clipLow = clamp(finiteOr(stats.luma.clipLow, 0), 0, 1)
  const clipHigh = clamp(finiteOr(stats.luma.clipHigh, 0), 0, 1)

  // Avoid lifting pure black fades/cards or dulling pure white cards.
  if (p95 < 0.05 || p05 > 0.95) {
    return { gamma: 1, brightness: 0 }
  }

  const effLuma = 0.65 * p50 + 0.35 * mean
  const hasRef = Boolean(ref)
  const refEff = hasRef
    ? clamp(0.65 * finiteOr(ref.luma.p50, 0.46) + 0.35 * finiteOr(ref.luma.mean, 0.46), 0.16, 0.84)
    : 0.46

  const deadzone = hasRef ? 0.02 : 0.04
  const rawDelta = refEff - effLuma
  if (Math.abs(rawDelta) <= deadzone) {
    return { gamma: 1, brightness: 0 }
  }

  const excess = rawDelta - Math.sign(rawDelta) * deadzone
  const strength = hasRef ? 0.65 : 0.55

  const headroom = excess > 0
    ? clamp(1 - Math.max(0, p95 - 0.85) / 0.2, 0.35, 1) * clamp(1 - clipHigh * 2.5, 0.35, 1)
    : clamp(1 - Math.max(0, 0.12 - p05) / 0.16, 0.35, 1) * clamp(1 - clipLow * 2.5, 0.35, 1)

  const step = excess * strength * headroom
  const postContrastAnchor = clamp(0.5 + autoContrast * (effLuma - 0.5), 0.06, 0.94)
  const dstAnchor = clamp(effLuma + step, 0.06, 0.94)

  const minGamma = hasRef ? 0.72 : 0.76
  const maxGamma = hasRef ? 1.4 : 1.35
  const gamma = clamp(Math.log(postContrastAnchor) / Math.log(dstAnchor), minGamma, maxGamma)

  const achieved = Math.pow(postContrastAnchor, 1 / gamma)
  const residual = dstAnchor - achieved
  const brightness = clamp(residual * 0.65 * headroom, -0.05, 0.05)

  return { gamma, brightness }
}

const computeAutoContrast = (stats, ref) => {
  const mean = clamp(finiteOr(stats.luma.mean, 0.5), 0, 1)
  const p05 = clamp(finiteOr(stats.luma.p05, 0), 0, 1)
  const p50 = clamp(finiteOr(stats.luma.p50, mean), 0, 1)
  const p95 = clamp(finiteOr(stats.luma.p95, 1), 0, 1)
  const clipLow = clamp(finiteOr(stats.luma.clipLow, 0), 0, 1)
  const clipHigh = clamp(finiteOr(stats.luma.clipHigh, 0), 0, 1)

  const spread = Math.max(0, p95 - p05)
  const uniformFade = smoothstep(0.04, 0.14, spread)
  if (uniformFade <= 0) return 1

  const effLuma = 0.65 * p50 + 0.35 * mean
  const endpointHeadroom =
    clamp(1 - Math.max(0, p95 - 0.85) / 0.15, 0.25, 1) *
    clamp(1 - Math.max(0, 0.1 - p05) / 0.1, 0.25, 1) *
    clamp(1 - Math.abs(effLuma - 0.48) * 1.4, 0.35, 1)

  if (ref) {
    const refSpread = clamp(finiteOr(ref.luma.p95, 0.8) - finiteOr(ref.luma.p05, 0.1), 0.22, 0.9)
    const ratio = refSpread / Math.max(spread, 0.12)
    const scale = ratio > 1 ? 0.45 * uniformFade * endpointHeadroom : 0.45 * uniformFade
    return clamp(1 + (ratio - 1) * scale, 0.84, 1.24)
  }

  if (spread < 0.55) {
    const needed = 0.65 / Math.max(spread, 0.16)
    return clamp(1 + (needed - 1) * 0.35 * uniformFade * endpointHeadroom, 1, 1.18)
  }

  const clipTotal = clipLow + clipHigh
  if (spread > 0.84 && clipTotal > 0.08) {
    const reduction = (spread - 0.84) * 0.55 + (clipTotal - 0.08) * 0.25
    return clamp(1 - reduction * uniformFade, 0.9, 1)
  }

  return 1
}

const computeAutoSaturation = (stats, ref) => {
  const satMean = clamp(finiteOr(stats.sat.mean, 0), 0, 1)
  const satP90 = clamp(finiteOr(stats.sat.p90, satMean), 0, 1)

  if (ref) {
    const refSat = clamp(finiteOr(ref.sat.mean, satMean), 0, 1)
    if (refSat < 0.03) return 0.55
    if (satMean < 0.025) return 1
    const ratio = refSat / Math.max(satMean, 0.05)
    let sat = clamp(1 + (ratio - 1) * 0.6, 0.72, 1.32)
    if (sat > 1 && satP90 > 0.72) {
      const peakHeadroom = clamp(1 - (satP90 - 0.72) / 0.25, 0.25, 1)
      sat = 1 + (sat - 1) * peakHeadroom
    }
    return sat
  }

  // Leave grayscale/monochrome footage untouched.
  if (satMean < 0.025) return 1

  if (satMean < 0.2) {
    const boost = ((0.22 - satMean) / 0.22) * 0.16
    const peakHeadroom = clamp(1 - Math.max(0, satP90 - 0.65) / 0.28, 0.2, 1)
    return clamp(1 + boost * peakHeadroom, 1, 1.16)
  }

  if (satMean > 0.55) {
    return clamp(1 - (satMean - 0.55) * 0.35, 0.88, 1)
  }

  return 1
}

const computeAutoWhiteBalance = (stats, ref) => {
  const srcWbR = clamp(finiteOr(stats.wb.r, 0), 0, 1)
  const srcWbG = clamp(finiteOr(stats.wb.g, 0), 0, 1)
  const srcWbB = clamp(finiteOr(stats.wb.b, 0), 0, 1)
  const srcConf = clamp(finiteOr(stats.wb.confidence, 0), 0, 1)

  if (ref) {
    const blendRGB = (s, weightCap) => {
      const c = clamp(finiteOr(s.wb.confidence, 0) / 0.4, 0, 1) * weightCap
      const r = finiteOr(s.rgb.r, 0) * (1 - c) + finiteOr(s.wb.r, 0) * c
      const g = finiteOr(s.rgb.g, 0) * (1 - c) + finiteOr(s.wb.g, 0) * c
      const b = finiteOr(s.rgb.b, 0) * (1 - c) + finiteOr(s.wb.b, 0) * c
      const avg = (r + g + b) / 3
      if (avg < 0.04) return null
      return [r / avg, g / avg, b / avg]
    }

    const srcNorm = blendRGB(stats, 0.7)
    const refNorm = blendRGB(ref, 0.5)
    if (!srcNorm || !refNorm) return [1, 1, 1]

    const [rawR, rawG, rawB] = normalizeLumaGains(
      refNorm[0] / Math.max(srcNorm[0], 0.05),
      refNorm[1] / Math.max(srcNorm[1], 0.05),
      refNorm[2] / Math.max(srcNorm[2], 0.05)
    )

    const [gr, gg, gb] = normalizeLumaGains(
      clamp(Math.pow(rawR, 0.6), 0.84, 1.18),
      clamp(Math.pow(rawG, 0.6), 0.84, 1.18),
      clamp(Math.pow(rawB, 0.6), 0.84, 1.18)
    )
    return [clamp(gr, 0.84, 1.18), clamp(gg, 0.84, 1.18), clamp(gb, 0.84, 1.18)]
  }

  const wbAvg = (srcWbR + srcWbG + srcWbB) / 3
  if (srcConf < 0.08 || wbAvg < 0.05) return [1, 1, 1]

  const [rawR, rawG, rawB] = normalizeLumaGains(
    wbAvg / Math.max(srcWbR, 0.02),
    wbAvg / Math.max(srcWbG, 0.02),
    wbAvg / Math.max(srcWbB, 0.02)
  )

  const maxDev = Math.max(Math.abs(rawR - 1), Math.abs(rawG - 1), Math.abs(rawB - 1))
  if (maxDev <= 0.03) return [1, 1, 1]

  const confScale = clamp((srcConf - 0.08) / 0.32, 0, 1)
  const excessScale = (maxDev - 0.03) / maxDev
  const strength = 0.45 * confScale * excessScale

  const [gr, gg, gb] = normalizeLumaGains(
    clamp(Math.pow(rawR, strength), 0.88, 1.12),
    clamp(Math.pow(rawG, strength), 0.88, 1.12),
    clamp(Math.pow(rawB, strength), 0.88, 1.12)
  )
  return [clamp(gr, 0.88, 1.12), clamp(gg, 0.88, 1.12), clamp(gb, 0.88, 1.12)]
}

// Map source luma percentiles onto the reference with a spline: a real toe/shoulder, unlike eq's
// fixed-pivot contrast, which muddies flat (log-like) footage. Mids move only 70% of the way so the
// subject keeps its exposure when the reference is a darker shot.
const computeToneCurve = (stats, ref, strength) => {
  const s05 = clamp(finiteOr(stats.luma.p05, 0), 0, 1)
  const s50 = clamp(finiteOr(stats.luma.p50, 0.5), 0, 1)
  const s95 = clamp(finiteOr(stats.luma.p95, 1), 0, 1)
  if (s95 - s05 < 0.05 || s50 <= s05 || s95 <= s50 || s95 > 0.97) return null

  const toward = (src, dst, k) => src + (dst - src) * k * strength
  const t05 = clamp(toward(s05, finiteOr(ref.luma.p05, s05), 1), 0, s05 + 0.02)
  const t50 = Math.max(t05 + 0.03, toward(s50, finiteOr(ref.luma.p50, s50), 0.7))
  const t95 = clamp(toward(s95, finiteOr(ref.luma.p95, s95), 1), t50 + 0.08, 0.95)
  const xs = s95 + (1 - s95) * 0.5
  const ys = toward(xs, t95 + (1 - t95) * 0.6, 1)
  const points = [[0, 0], [s05 * 0.5, t05 * 0.3], [s05, t05], [s50, t50], [s95, t95], [xs, Math.max(ys, t95 + 0.02)], [1, toward(1, 0.98, 1)]]
  return { points, slope: (t95 - t05) / (s95 - s05), midRatio: s50 / Math.max(t50, 0.02) }
}

/**
 * Generate an FFmpeg filter chain string using only timeline-enabled filters with no internal commas.
 * @param {ReturnType<typeof measure>} stats Scene statistics from measure(rgb).
 * @param {object} [look] Optional creative look overrides.
 * @param {number} [look.brightness] Additive exposure shift [-0.2, 0.2].
 * @param {number} [look.contrast] Contrast multiplier [0.5, 1.5].
 * @param {number} [look.saturation] Saturation multiplier [0.5, 1.5].
 * @param {number} [look.warmth] Additive warmth shift [-0.2, 0.2] (+ warm, - cool).
 * @param {number} [look.tint] Additive tint shift [-0.2, 0.2] (+ magenta, - green).
 * @param {number} [look.skin] Skin/muscle tone boost [0, 1]: extra red/yellow saturation and mild local contrast.
 * @param {number} [look.split] Split tone [0, 1]: cool shadows, slightly warm mids.
 * @param {ReturnType<typeof measure>} [look.reference] Optional target measure() stats.
 * @returns {string} Comma-separated FFmpeg filter chain.
 */
export function grade(stats, look, strength = 1) {
  const opts = look && typeof look === 'object' ? look : {}
  const lookBrightness = clamp(finiteOr(opts.brightness, 0), -0.2, 0.2)
  const lookContrast = clamp(finiteOr(opts.contrast, 1), 0.5, 1.5)
  const lookSaturation = clamp(finiteOr(opts.saturation, 1), 0.5, 1.5)
  const lookWarmth = clamp(finiteOr(opts.warmth, 0), -0.2, 0.2)
  const lookTint = clamp(finiteOr(opts.tint, 0), -0.2, 0.2)
  const lookSkin = clamp(finiteOr(opts.skin, 0), 0, 1)
  const lookSplit = clamp(finiteOr(opts.split, 0), 0, 1)
  const ref = isValidStats(opts.reference) ? opts.reference : null

  let autoGamma = 1
  let autoBrightness = 0
  let autoContrast = 1
  let autoSaturation = 1
  let wbGains = [1, 1, 1]
  let curve = null

  if (isValidStats(stats)) {
    curve = ref ? computeToneCurve(stats, ref, strength) : null
    if (curve) {
      // The curve already scales chroma by roughly slope * (source mid / target mid).
      const srcSat = Math.max(finiteOr(stats.sat.mean, 0), 0.02)
      const refSat = clamp(finiteOr(ref.sat.mean, srcSat), 0, 1)
      const expected = srcSat * clamp(curve.slope * curve.midRatio, 1, 4)
      autoSaturation = srcSat < 0.025 ? 1 : 1 + (clamp(0.9 * refSat / expected, 0.8, 1.7) - 1) / Math.max(strength, 0.01)
      // A reference's warmth comes from its own lights and skin; only neutralize the source cast here.
      wbGains = computeAutoWhiteBalance(stats, null)
    } else {
      autoContrast = computeAutoContrast(stats, ref)
      const exp = computeAutoExposure(stats, ref, autoContrast)
      autoGamma = exp.gamma
      autoBrightness = exp.brightness
      autoSaturation = computeAutoSaturation(stats, ref)
      wbGains = computeAutoWhiteBalance(stats, ref)
    }
  }

  const blend = value => 1 + (value - 1) * strength
  const brightness = strength * clamp(autoBrightness + 0.75 * lookBrightness, -0.22, 0.22)
  const gamma = blend(clamp(autoGamma * Math.pow(2, 0.45 * lookBrightness), 0.65, 1.55))
  const contrast = blend(clamp(autoContrast * lookContrast, 0.5, 1.6))
  const saturation = blend(clamp(autoSaturation * lookSaturation, 0.45, 1.9))

  const warmGain = Math.exp(lookWarmth)
  const coolGain = Math.exp(-lookWarmth)
  const greenGain = Math.exp(-lookTint)

  let [rr, gg, bb] = normalizeLumaGains(
    wbGains[0] * warmGain,
    wbGains[1] * greenGain,
    wbGains[2] * coolGain
  )
  ;[rr, gg, bb] = normalizeLumaGains(
    clamp(rr, 0.75, 1.3),
    clamp(gg, 0.75, 1.3),
    clamp(bb, 0.75, 1.3)
  )
  rr = blend(clamp(rr, 0.75, 1.3))
  gg = blend(clamp(gg, 0.75, 1.3))
  bb = blend(clamp(bb, 0.75, 1.3))

  const filters = []

  if (Math.max(Math.abs(rr - 1), Math.abs(gg - 1), Math.abs(bb - 1)) >= 0.005) {
    filters.push(`colorchannelmixer=rr=${fmt(rr)}:gg=${fmt(gg)}:bb=${fmt(bb)}`)
  }
  if (curve) filters.push(`curves=master=${curve.points.map(([x, y]) => `${fmt(x)}/${fmt(y)}`).join(' ')}`)

  const eqArgs = []
  if (Math.abs(brightness) >= 0.002) eqArgs.push(`brightness=${fmt(brightness)}`)
  if (Math.abs(contrast - 1) >= 0.005) eqArgs.push(`contrast=${fmt(contrast)}`)
  if (Math.abs(saturation - 1) >= 0.005) eqArgs.push(`saturation=${fmt(saturation)}`)
  if (Math.abs(gamma - 1) >= 0.005) eqArgs.push(`gamma=${fmt(gamma)}`)

  if (eqArgs.length > 0) {
    filters.push(`eq=${eqArgs.join(':')}`)
  } else if (filters.length === 0) {
    filters.push('eq=brightness=0:contrast=1:saturation=1')
  }

  const split = lookSplit * strength
  if (split >= 0.01) {
    filters.push(`colorbalance=rs=${fmt(-0.02 * split)}:bs=${fmt(0.03 * split)}:rm=${fmt(0.01 * split)}:bm=${fmt(-0.01 * split)}:rh=${fmt(-0.02 * split)}:bh=${fmt(0.025 * split)}`)
  }

  // Low-key grades read skin as gray; lift reds/yellows only, so walls and LEDs stay controlled.
  const skin = lookSkin * strength
  if (skin >= 0.01) {
    filters.push(`huesaturation=saturation=${fmt(0.35 * skin)}:intensity=${fmt(0.02 * skin)}:colors=r+y:strength=2`)
    filters.push(`unsharp=13:13:${fmt(0.35 * skin)}:5:5:0`)
  }

  return filters.join(',')
}
