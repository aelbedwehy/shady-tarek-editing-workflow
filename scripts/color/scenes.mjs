import { spawn } from 'node:child_process'

const FRAME_W = 48
const FRAME_H = 48
const PIXEL_COUNT = FRAME_W * FRAME_H
const FRAME_BYTES = PIXEL_COUNT * 3

const GRID_SIZE = 8
const BLOCK_W = FRAME_W / GRID_SIZE
const BLOCK_H = FRAME_H / GRID_SIZE
const GRID_LEN = GRID_SIZE * GRID_SIZE * 3

const HIST_BINS = 16
const HIST_LEN = HIST_BINS * 4 // R, G, B, Y

const PRE_START_SEC = 0.32
const PRE_END_SEC = 0.04
const POST_START_SEC = 0.25
const POST_END_SEC = 0.50
const SUSTAIN_SEC = 0.50
const LOOKAHEAD_SEC = 1.65
const MAX_HISTORY_SEC = 0.70

const MIN_SCENE_SEC = 0.50
const MIN_DRIFT_GAP_SEC = 1.00
const MIN_EDGE_SEC = 0.25

const HARD_VISUAL_STRONG = 0.22
const HARD_VISUAL_ADAPTIVE = 0.16
const HARD_COLOR_STEP = 0.095
const POST_VISUAL_CONFIRM = 0.14
const POST_COLOR_CONFIRM = 0.085
const BASE_VISUAL_CONFIRM = 0.13
const BASE_COLOR_CONFIRM = 0.08

const DRIFT_COLOR_THRESHOLD = 0.115
const DRIFT_VISUAL_THRESHOLD = 0.32
const DRIFT_HIST_THRESHOLD = 0.22
const DRIFT_SUSTAIN_RATIO = 0.85

const SHOWINFO_RE = /\[(?:Parsed_)?showinfo[^\]]*\]\s+n:\s*(\d+)\s+pts:\s*(-?\d+|NOPTS)\s+pts_time:\s*([^\s]+)/

const LUMA_QUANT_BINS = 64
const scratchLumaHist = new Uint32Array(LUMA_QUANT_BINS)

function extractFeatures(rgb) {
  const hist = new Float32Array(HIST_LEN)
  const grid = new Float32Array(GRID_LEN)
  scratchLumaHist.fill(0)

  let sumR = 0
  let sumG = 0
  let sumB = 0
  let sumY = 0
  let sumY2 = 0
  let sumCb = 0
  let sumCr = 0
  let sumSat = 0

  let p = 0
  for (let y = 0; y < FRAME_H; y++) {
    const gy = (y / BLOCK_H) | 0
    for (let x = 0; x < FRAME_W; x++) {
      const r8 = rgb[p++]
      const g8 = rgb[p++]
      const b8 = rgb[p++]

      const r = r8 / 255
      const g = g8 / 255
      const b = b8 / 255
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b

      sumR += r
      sumG += g
      sumB += b
      sumY += luma
      sumY2 += luma * luma
      sumCb += b - luma
      sumCr += r - luma

      const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b)
      const minC = r < g ? (r < b ? r : b) : (g < b ? g : b)
      sumSat += maxC - minC

      const rPos = r * (HIST_BINS - 1)
      const rLo = rPos | 0
      const rFrac = rPos - rLo
      hist[rLo] += 1 - rFrac
      if (rLo + 1 < HIST_BINS) hist[rLo + 1] += rFrac
      else hist[rLo] += rFrac

      const gPos = g * (HIST_BINS - 1)
      const gLo = gPos | 0
      const gFrac = gPos - gLo
      hist[HIST_BINS + gLo] += 1 - gFrac
      if (gLo + 1 < HIST_BINS) hist[HIST_BINS + gLo + 1] += gFrac
      else hist[HIST_BINS + gLo] += gFrac

      const bPos = b * (HIST_BINS - 1)
      const bLo = bPos | 0
      const bFrac = bPos - bLo
      hist[HIST_BINS * 2 + bLo] += 1 - bFrac
      if (bLo + 1 < HIST_BINS) hist[HIST_BINS * 2 + bLo + 1] += bFrac
      else hist[HIST_BINS * 2 + bLo] += bFrac

      const yPos = Math.min(1, Math.max(0, luma)) * (HIST_BINS - 1)
      const yLo = yPos | 0
      const yFrac = yPos - yLo
      hist[HIST_BINS * 3 + yLo] += 1 - yFrac
      if (yLo + 1 < HIST_BINS) hist[HIST_BINS * 3 + yLo + 1] += yFrac
      else hist[HIST_BINS * 3 + yLo] += yFrac

      const qBin = Math.min(LUMA_QUANT_BINS - 1, (luma * LUMA_QUANT_BINS) | 0)
      scratchLumaHist[qBin] += 1

      const gx = (x / BLOCK_W) | 0
      const gi = (gy * GRID_SIZE + gx) * 3
      grid[gi] += r
      grid[gi + 1] += g
      grid[gi + 2] += b
    }
  }

  const invPixels = 1 / PIXEL_COUNT
  const invBlock = 1 / (BLOCK_W * BLOCK_H)

  for (let i = 0; i < HIST_LEN; i++) hist[i] *= invPixels
  for (let i = 0; i < GRID_LEN; i++) grid[i] *= invBlock

  const meanR = sumR * invPixels
  const meanG = sumG * invPixels
  const meanB = sumB * invPixels
  const meanY = sumY * invPixels
  const varY = Math.max(0, sumY2 * invPixels - meanY * meanY)
  const stdY = Math.sqrt(varY)
  const cb = sumCb * invPixels
  const cr = sumCr * invPixels
  const meanSat = sumSat * invPixels
  const wbRG = Math.log((meanR + 0.02) / (meanG + 0.02))
  const wbBG = Math.log((meanB + 0.02) / (meanG + 0.02))

  let p10Y = meanY
  let p50Y = meanY
  let p90Y = meanY
  const t10 = PIXEL_COUNT * 0.10
  const t50 = PIXEL_COUNT * 0.50
  const t90 = PIXEL_COUNT * 0.90
  let acc = 0
  let got10 = false
  let got50 = false
  for (let i = 0; i < LUMA_QUANT_BINS; i++) {
    acc += scratchLumaHist[i]
    const val = (i + 0.5) / LUMA_QUANT_BINS
    if (!got10 && acc >= t10) {
      p10Y = val
      got10 = true
    }
    if (!got50 && acc >= t50) {
      p50Y = val
      got50 = true
    }
    if (acc >= t90) {
      p90Y = val
      break
    }
  }

  return {
    t: 0,
    meanR,
    meanG,
    meanB,
    meanY,
    stdY,
    p10Y,
    p50Y,
    p90Y,
    cb,
    cr,
    wbRG,
    wbBG,
    meanSat,
    hist,
    grid,
  }
}

function spatialDiff(a, b) {
  let sum = 0
  const ga = a.grid
  const gb = b.grid
  for (let i = 0; i < GRID_LEN; i++) {
    sum += Math.abs(ga[i] - gb[i])
  }
  return sum / GRID_LEN
}

function histDiff(a, b) {
  // 1D Earth Mover's Distance (Wasserstein-1 via CDF difference) across R, G, B, Y.
  // Smooth under gradual exposure/color ramps with zero bin-edge discontinuities.
  const ha = a.hist
  const hb = b.hist
  let totalEmd = 0
  for (let c = 0; c < 4; c++) {
    const base = c * HIST_BINS
    let cdfDiff = 0
    let emd = 0
    for (let i = 0; i < HIST_BINS; i++) {
      cdfDiff += ha[base + i] - hb[base + i]
      emd += Math.abs(cdfDiff)
    }
    totalEmd += emd / (HIST_BINS - 1)
  }
  return totalEmd / 4
}

function visualDist(a, b) {
  const sp = spatialDiff(a, b)
  const hd = histDiff(a, b)
  return Math.max(0.60 * sp + 0.40 * hd, 0.85 * sp)
}

function colorDist(a, b) {
  const dY = Math.abs(a.meanY - b.meanY)
  const dP50 = Math.abs(a.p50Y - b.p50Y)
  const dLogY = Math.abs(Math.log((a.meanY + 0.05) / (b.meanY + 0.05)))
  const expScore = Math.max(dY, 0.70 * dY + 0.30 * dP50, dLogY * 0.30)

  const dChroma = Math.hypot(a.cb - b.cb, a.cr - b.cr)
  const dWb = Math.hypot(a.wbRG - b.wbRG, a.wbBG - b.wbBG)
  const wbWeight = Math.min(1, Math.min(a.meanY, b.meanY) / 0.08)
  const chromaScore = Math.max(dChroma * 1.25, dWb * 0.40 * wbWeight)

  const satScore = Math.abs(a.meanSat - b.meanSat) * 0.75
  const spreadA = a.p90Y - a.p10Y
  const spreadB = b.p90Y - b.p10Y
  const contrastScore = (Math.abs(a.stdY - b.stdY) + 0.5 * Math.abs(spreadA - spreadB)) * 0.55

  const combined = Math.hypot(expScore, chromaScore, satScore * 0.7) * 0.85
  return Math.max(expScore, chromaScore, satScore, contrastScore, combined)
}

function medianOf(values) {
  const sorted = values.slice().sort((x, y) => x - y)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid])
}

function robustRep(frames) {
  const n = frames.length
  if (n === 0) return null
  if (n === 1) return frames[0]

  let chosen = frames
  if (n >= 3) {
    const medY = medianOf(frames.map(f => f.meanY))
    const medCb = medianOf(frames.map(f => f.cb))
    const medCr = medianOf(frames.map(f => f.cr))
    const scored = frames.map(f => ({
      f,
      d: Math.abs(f.meanY - medY) + Math.abs(f.cb - medCb) + Math.abs(f.cr - medCr),
    }))
    scored.sort((a, b) => a.d - b.d)
    const keep = Math.max(1, Math.ceil(n * 0.6))
    chosen = scored.slice(0, keep).map(s => s.f)
  }

  const k = chosen.length
  const inv = 1 / k
  const hist = new Float32Array(HIST_LEN)
  const grid = new Float32Array(GRID_LEN)

  let meanR = 0
  let meanG = 0
  let meanB = 0
  let meanY = 0
  let stdY = 0
  let p10Y = 0
  let p50Y = 0
  let p90Y = 0
  let cb = 0
  let cr = 0
  let meanSat = 0
  let tSum = 0

  for (let i = 0; i < k; i++) {
    const f = chosen[i]
    meanR += f.meanR
    meanG += f.meanG
    meanB += f.meanB
    meanY += f.meanY
    stdY += f.stdY
    p10Y += f.p10Y
    p50Y += f.p50Y
    p90Y += f.p90Y
    cb += f.cb
    cr += f.cr
    meanSat += f.meanSat
    tSum += f.t
    for (let j = 0; j < HIST_LEN; j++) hist[j] += f.hist[j]
    for (let j = 0; j < GRID_LEN; j++) grid[j] += f.grid[j]
  }

  for (let j = 0; j < HIST_LEN; j++) hist[j] *= inv
  for (let j = 0; j < GRID_LEN; j++) grid[j] *= inv

  meanR *= inv
  meanG *= inv
  meanB *= inv

  return {
    t: tSum * inv,
    meanR,
    meanG,
    meanB,
    meanY: meanY * inv,
    stdY: stdY * inv,
    p10Y: p10Y * inv,
    p50Y: p50Y * inv,
    p90Y: p90Y * inv,
    cb: cb * inv,
    cr: cr * inv,
    wbRG: Math.log((meanR + 0.02) / (meanG + 0.02)),
    wbBG: Math.log((meanB + 0.02) / (meanG + 0.02)),
    meanSat: meanSat * inv,
    hist,
    grid,
  }
}

function createDetector(initialFps) {
  const buf = []
  let head = 0
  let cursor = 0

  const rawCuts = []
  let firstPts = null
  let lastPts = null
  let prevPts = null
  let estStep = initialFps > 0 ? 1 / initialFps : 1 / 30

  let anchor = null
  let sceneStartTime = null
  let hardCooldownUntil = -Infinity
  let driftCooldownUntil = -Infinity

  function sliceTimeRange(tStart, tEnd) {
    const out = []
    for (let i = head; i < buf.length; i++) {
      const f = buf[i]
      if (f.t < tStart) continue
      if (f.t > tEnd) break
      out.push(f)
    }
    return out
  }

  function compactBuffer() {
    if (cursor <= head) return
    const minKeepTime = buf[cursor].t - MAX_HISTORY_SEC
    while (head < cursor && buf[head].t < minKeepTime) {
      head++
    }
    if (head >= 256) {
      buf.splice(0, head)
      cursor -= head
      head = 0
    }
  }

  function ensureAnchor(tNow) {
    if (anchor !== null) return true
    if (sceneStartTime === null) return false
    const anchorWindow = sliceTimeRange(sceneStartTime, sceneStartTime + 0.35)
    if (anchorWindow.length === 0) return false
    const latestT = buf[buf.length - 1].t
    if (latestT - sceneStartTime < 0.25 && tNow - sceneStartTime < 0.25) return false
    anchor = robustRep(anchorWindow)
    return true
  }

  function localStepMedian(idx, metric) {
    const vals = []
    const lo = Math.max(head + 1, idx - 6)
    const hi = Math.min(buf.length - 1, idx + 6)
    for (let j = lo; j <= hi; j++) {
      if (Math.abs(j - idx) <= 1) continue
      vals.push(metric(buf[j - 1], buf[j]))
    }
    return vals.length > 0 ? medianOf(vals) : 0
  }

  function isFlashOrTransitionFrame(f, postRep, nextIdx) {
    if (nextIdx >= buf.length) return false
    const next = buf[nextIdx]
    const dCurr = visualDist(f, postRep) + colorDist(f, postRep)
    const dNext = visualDist(next, postRep) + colorDist(next, postRep)
    return dCurr > dNext + 0.20 && dCurr > 0.28
  }

  function recordCut(cutTime, newAnchor, nextHardCooldown, nextDriftCooldown) {
    if (rawCuts.length > 0 && cutTime <= rawCuts[rawCuts.length - 1] + 1e-4) {
      return
    }
    rawCuts.push(cutTime)
    anchor = newAnchor
    sceneStartTime = cutTime
    hardCooldownUntil = nextHardCooldown
    driftCooldownUntil = nextDriftCooldown
  }

  function evaluateAt(idx, isFlushing) {
    if (idx <= head || idx >= buf.length) return
    const f = buf[idx]
    const prev = buf[idx - 1]
    const t = f.t
    const latestT = buf[buf.length - 1].t

    if (sceneStartTime === null) {
      sceneStartTime = buf[head].t
    }
    if (!ensureAnchor(t)) {
      if (!isFlushing) return
      anchor = robustRep(sliceTimeRange(sceneStartTime, Math.min(latestT, sceneStartTime + 0.35)))
      if (!anchor) return
    }

    const remaining = latestT - t
    if (remaining < POST_START_SEC) return

    // 1. Hard cut + sudden exposure/color step detection
    if (t >= hardCooldownUntil) {
      const stepV = visualDist(prev, f)
      const stepC = colorDist(prev, f)
      const prevStepV = idx - 2 >= head ? visualDist(buf[idx - 2], prev) : 0
      const nextStepV = idx + 1 < buf.length ? visualDist(f, buf[idx + 1]) : 0
      const prevStepC = idx - 2 >= head ? colorDist(buf[idx - 2], prev) : 0
      const nextStepC = idx + 1 < buf.length ? colorDist(f, buf[idx + 1]) : 0

      const localV = localStepMedian(idx, visualDist)
      const localC = localStepMedian(idx, colorDist)

      const isVisualSpike =
        (stepV >= HARD_VISUAL_STRONG || (stepV >= HARD_VISUAL_ADAPTIVE && stepV >= localV * 3.0 + 0.08)) &&
        stepV >= prevStepV &&
        stepV >= nextStepV * 0.999

      const isColorSpike =
        stepC >= HARD_COLOR_STEP &&
        stepC >= localC * 3.0 + 0.04 &&
        stepC >= prevStepC &&
        stepC >= nextStepC * 0.999

      if (isVisualSpike || isColorSpike) {
        const preFrames = sliceTimeRange(t - PRE_START_SEC, t - PRE_END_SEC)
        const postFrames = sliceTimeRange(t + POST_START_SEC, Math.min(latestT, t + POST_END_SEC))
        if (postFrames.length > 0) {
          const preRep = preFrames.length > 0 ? robustRep(preFrames) : prev
          const postRep = robustRep(postFrames)

          const postVsPreV = visualDist(preRep, postRep)
          const postVsPreC = colorDist(preRep, postRep)
          const postVsBaseV = visualDist(anchor, postRep)
          const postVsBaseC = colorDist(anchor, postRep)

          const confirmedVsPre = postVsPreV >= POST_VISUAL_CONFIRM || postVsPreC >= POST_COLOR_CONFIRM
          const confirmedVsBase = postVsBaseV >= BASE_VISUAL_CONFIRM || postVsBaseC >= BASE_COLOR_CONFIRM

          if (confirmedVsPre && confirmedVsBase) {
            // If this frame is a white-flash/blend frame right before the new scene, defer to the scene entry frame.
            if (isFlashOrTransitionFrame(f, postRep, idx + 1)) {
              return
            }
            const newAnchorFrames = sliceTimeRange(t, Math.min(latestT, t + 0.40))
            const newAnchor = robustRep(newAnchorFrames) || postRep
            recordCut(t, newAnchor, t + MIN_SCENE_SEC, t + MIN_DRIFT_GAP_SEC)
            return
          }
        }
      }
    }

    // 2. Sustained exposure/color change, medium ramp, gradual drift, or slow dissolve
    if (t >= driftCooldownUntil && remaining >= SUSTAIN_SEC) {
      const fColorExceeds = colorDist(f, anchor) >= DRIFT_COLOR_THRESHOLD
      const fVisualExceeds =
        visualDist(f, anchor) >= DRIFT_VISUAL_THRESHOLD &&
        histDiff(f, anchor) >= DRIFT_HIST_THRESHOLD
      if (!fColorExceeds && !fVisualExceeds) return

      const sustainFrames = sliceTimeRange(t, t + SUSTAIN_SEC)
      const tailFrames = sliceTimeRange(t + POST_START_SEC, t + SUSTAIN_SEC)
      if (sustainFrames.length < 2 || tailFrames.length === 0) return

      let colorExceed = 0
      let visualExceed = 0
      for (let i = 0; i < sustainFrames.length; i++) {
        const sf = sustainFrames[i]
        if (colorDist(sf, anchor) >= DRIFT_COLOR_THRESHOLD) colorExceed++
        if (visualDist(sf, anchor) >= DRIFT_VISUAL_THRESHOLD && histDiff(sf, anchor) >= DRIFT_HIST_THRESHOLD) {
          visualExceed++
        }
      }

      const colorSustained = fColorExceeds && colorExceed / sustainFrames.length >= DRIFT_SUSTAIN_RATIO
      const visualSustained = fVisualExceeds && visualExceed / sustainFrames.length >= DRIFT_SUSTAIN_RATIO
      if (!colorSustained && !visualSustained) return

      const sustainRep = robustRep(sustainFrames)
      const tailRep = robustRep(tailFrames)

      const tailColorOk =
        colorSustained &&
        colorDist(sustainRep, anchor) >= DRIFT_COLOR_THRESHOLD &&
        colorDist(tailRep, anchor) >= DRIFT_COLOR_THRESHOLD

      const tailVisualOk =
        visualSustained &&
        visualDist(sustainRep, anchor) >= DRIFT_VISUAL_THRESHOLD &&
        histDiff(sustainRep, anchor) >= DRIFT_HIST_THRESHOLD &&
        visualDist(tailRep, anchor) >= DRIFT_VISUAL_THRESHOLD &&
        histDiff(tailRep, anchor) >= DRIFT_HIST_THRESHOLD

      if (!tailColorOk && !tailVisualOk) return

      // Check if the signal settles into a new plateau within the lookahead window (medium ramp / dissolve)
      // vs. continues drifting steadily away from anchor (long gradual drift).
      const lateA = sliceTimeRange(t + 0.90, t + 1.25)
      const lateB = sliceTimeRange(t + 1.25, t + 1.65)
      if (lateA.length > 0 && lateB.length > 0) {
        const repA = robustRep(lateA)
        const repB = robustRep(lateB)
        const metric = tailColorOk ? colorDist : visualDist
        const distA = metric(anchor, repA)
        const distB = metric(anchor, repB)
        const distAB = metric(repA, repB)
        const driftGrowth = Math.abs(distB - distA)
        const isPlateau = tailColorOk
          ? driftGrowth < 0.018 && distAB < Math.max(0.05, distB * 0.25)
          : driftGrowth < 0.025 && distAB < Math.max(0.07, distB * 0.25)

        if (isPlateau) {
          const totalShift = distB
          const halfShift = totalShift * 0.5
          const searchStart = Math.max(hardCooldownUntil, sceneStartTime + MIN_SCENE_SEC * 0.5, t - 0.50)
          const searchFrames = sliceTimeRange(searchStart, t + 1.25)
          let cutTime = t
          for (let i = 0; i < searchFrames.length; i++) {
            const sf = searchFrames[i]
            if (metric(sf, anchor) >= halfShift && metric(sf, anchor) >= metric(sf, repB) * 0.85) {
              cutTime = sf.t
              break
            }
          }
          cutTime = Math.max(cutTime, hardCooldownUntil)
          recordCut(cutTime, repB, cutTime + MIN_SCENE_SEC, Math.max(cutTime + MIN_DRIFT_GAP_SEC, t + 1.25))
          return
        }
      }

      const newAnchorFrames = sliceTimeRange(t, Math.min(latestT, t + 0.35))
      const newAnchor = robustRep(newAnchorFrames) || sustainRep
      recordCut(t, newAnchor, t + MIN_SCENE_SEC, t + MIN_DRIFT_GAP_SEC)
    }
  }

  return {
    push(features, ptsTime) {
      let t = ptsTime
      if (!Number.isFinite(t)) {
        t = prevPts === null ? 0 : prevPts + estStep
      } else if (prevPts !== null) {
        if (t <= prevPts) {
          t = prevPts + estStep
        } else {
          const dt = t - prevPts
          if (dt > 0.001 && dt < 1.0) {
            estStep = estStep * 0.85 + dt * 0.15
          }
        }
      }
      if (firstPts === null) firstPts = t
      prevPts = t
      lastPts = t
      features.t = t
      buf.push(features)

      // Advance cursor while enough lookahead is buffered
      while (cursor < buf.length && t - buf[cursor].t >= LOOKAHEAD_SEC) {
        evaluateAt(cursor, false)
        cursor++
      }
      compactBuffer()
    },

    finish(duration) {
      while (cursor < buf.length) {
        evaluateAt(cursor, true)
        cursor++
      }

      if (firstPts === null || lastPts === null) return []

      const span = Math.max(0, lastPts - firstPts) + estStep
      const hasDuration = Number.isFinite(duration) && duration > 0
      const effectiveDuration = hasDuration ? duration : Math.max(lastPts + estStep, span)

      // Rebase nonzero timestamps only when raw PTS lies outside [0, effectiveDuration]
      // while the zero-based span fits the supplied duration (or when PTS starts deeply negative).
      let timeOffset = 0
      if (firstPts < -0.5) {
        timeOffset = firstPts
      } else if (hasDuration && firstPts > 0.5 && lastPts > effectiveDuration + 0.5 && span <= effectiveDuration + 0.75) {
        timeOffset = firstPts
      }

      const edgeMargin = Math.min(MIN_EDGE_SEC, effectiveDuration * 0.1)
      const minT = Math.max(1e-4, edgeMargin)
      const maxT = effectiveDuration - edgeMargin
      if (maxT <= minT) return []

      const cleaned = []
      for (let i = 0; i < rawCuts.length; i++) {
        const normalized = Math.round((rawCuts[i] - timeOffset) * 10000) / 10000
        if (!Number.isFinite(normalized) || normalized <= minT || normalized >= maxT) continue
        if (cleaned.length === 0 || normalized > cleaned[cleaned.length - 1]) {
          cleaned.push(normalized)
        }
      }
      return cleaned
    },
  }
}

/**
 * Detect internal scene boundaries (hard cuts, sustained exposure/color shifts,
 * and gradual drift) by streaming low-resolution frames from FFmpeg.
 *
 * @param {string} input Path to the input video file.
 * @param {number} duration Media duration in seconds.
 * @param {number} fps Frame rate in frames per second.
 * @returns {Promise<number[]>} Sorted internal cut timestamps in seconds (excluding endpoints).
 */
export async function detectScenes(input, duration, fps) {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new Error('detectScenes requires a non-empty input video path.')
  }

  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30
  const detector = createDetector(safeFps)

  const args = [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-loglevel', 'info',
    '-i', input,
    '-map', '0:v:0',
    '-an',
    '-sn',
    '-dn',
    '-fps_mode', 'passthrough',
    '-vf', `scale=${FRAME_W}:${FRAME_H}:flags=fast_bilinear,format=rgb24,showinfo`,
    '-f', 'rawvideo',
    '-pix_fmt', 'rgb24',
    'pipe:1',
  ]

  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    const frameQueue = []
    const timeQueue = []
    let frameHead = 0
    let timeHead = 0
    let stdoutPaused = false
    let stderrPaused = false
    let settled = false

    const frameBuf = Buffer.allocUnsafe(FRAME_BYTES)
    let frameOffset = 0

    let stderrCarry = ''
    const stderrTail = []

    function fail(err) {
      if (settled) return
      settled = true
      try {
        child.kill('SIGKILL')
      } catch {
        // Ignore kill error if process already exited
      }
      reject(err)
    }

    function drainPairs() {
      while (frameHead < frameQueue.length && timeHead < timeQueue.length) {
        const feat = frameQueue[frameHead++]
        const pts = timeQueue[timeHead++]
        detector.push(feat, pts)
      }
      if (frameHead >= 512) {
        frameQueue.splice(0, frameHead)
        frameHead = 0
      }
      if (timeHead >= 512) {
        timeQueue.splice(0, timeHead)
        timeHead = 0
      }

      const pendingFrames = frameQueue.length - frameHead
      const pendingTimes = timeQueue.length - timeHead

      if (!stdoutPaused && pendingFrames > 1024) {
        stdoutPaused = true
        child.stdout.pause()
      } else if (stdoutPaused && pendingFrames < 256) {
        stdoutPaused = false
        child.stdout.resume()
      }

      if (!stderrPaused && pendingTimes > 1024) {
        stderrPaused = true
        child.stderr.pause()
      } else if (stderrPaused && pendingTimes < 256) {
        stderrPaused = false
        child.stderr.resume()
      }
    }

    function handleStderrLine(line) {
      if (!line) return
      const m = SHOWINFO_RE.exec(line)
      if (m) {
        const rawTime = m[3]
        const parsed = rawTime === 'NOPTS' ? Number.NaN : Number(rawTime)
        timeQueue.push(parsed)
        drainPairs()
        return
      }
      stderrTail.push(line)
      if (stderrTail.length > 25) stderrTail.shift()
    }

    child.stdout.on('data', chunk => {
      if (settled) return
      let pos = 0
      while (pos < chunk.length) {
        const need = FRAME_BYTES - frameOffset
        const take = Math.min(need, chunk.length - pos)
        chunk.copy(frameBuf, frameOffset, pos, pos + take)
        frameOffset += take
        pos += take

        if (frameOffset === FRAME_BYTES) {
          frameQueue.push(extractFeatures(frameBuf))
          frameOffset = 0
          drainPairs()
        }
      }
    })

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', chunk => {
      if (settled) return
      const text = stderrCarry + chunk
      const lines = text.split(/\r?\n/)
      stderrCarry = lines.pop() ?? ''
      for (let i = 0; i < lines.length; i++) {
        handleStderrLine(lines[i])
      }
    })

    child.on('error', err => {
      fail(new Error(`Failed to spawn ffmpeg for scene detection: ${err.message}`))
    })

    child.on('close', (code, signal) => {
      if (settled) return
      if (stderrCarry) {
        handleStderrLine(stderrCarry)
        stderrCarry = ''
      }
      if (code !== 0) {
        const detail = stderrTail.slice(-8).join('\n').trim()
        const reason = signal ? `terminated by signal ${signal}` : `exited with code ${code}`
        fail(new Error(`ffmpeg ${reason} while detecting scenes${detail ? `:\n${detail}` : ''}`))
        return
      }

      drainPairs()
      while (frameHead < frameQueue.length) {
        detector.push(frameQueue[frameHead++], Number.NaN)
      }

      settled = true
      resolve(detector.finish(duration))
    })
  })
}
