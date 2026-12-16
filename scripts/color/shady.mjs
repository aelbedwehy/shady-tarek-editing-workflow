// Shady Tarek default grade (Astra 6.3, approved 2026-12-13): a per-clip 3D LUT built from a profile.
// Port of exports/astra-review/work/grade.cpp; values are 0-255 Rec.709 code values.

const FLAGS = ['burgundy', 'home', 'hood']
const NUMBERS = ['castU', 'castV', 'base', 'warmGain', 'hueMix', 'light', 'gate']

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi)
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }

// Monotone cubic Hermite through the points (harmonic-mean slopes), as in the original design.
function curve(points) {
  const sec = k => (points[k + 1][1] - points[k][1]) / (points[k + 1][0] - points[k][0])
  const m = points.map((_, i) => i === 0 ? sec(0) : i === points.length - 1 ? sec(i - 1) : 2 / (1 / sec(i - 1) + 1 / sec(i)))
  return x => {
    let k = 0
    while (k + 2 < points.length && x > points[k + 1][0]) k++
    const [x0, y0] = points[k], [x1, y1] = points[k + 1]
    const h = x1 - x0, t = (x - x0) / h, u = 1 - t
    return u * u * ((1 + 2 * t) * y0 + h * t * m[k]) + t * t * ((1 + 2 * u) * y1 - h * u * m[k + 1])
  }
}

export function validateProfile(p) {
  const pts = p?.curve
  if (!Array.isArray(pts) || pts.length < 3 || pts[0][0] !== 0 || pts.at(-1)[0] !== 255 ||
    !pts.every((q, i) => q.length === 2 && q.every(Number.isFinite) && q[1] >= 0 && q[1] <= 255 &&
      (i === 0 || (q[0] > pts[i - 1][0] && q[1] >= pts[i - 1][1])))) {
    throw new Error('Shady profile curve: increasing [x,y] points from x=0 to x=255, y in 0..255')
  }
  for (const key of NUMBERS) if (!Number.isFinite(p[key])) throw new Error(`Shady profile needs a number: ${key}`)
  for (const key of FLAGS) if (typeof (p[key] ?? false) !== 'boolean') throw new Error(`Shady profile flag must be boolean: ${key}`)
  const { chroma = 0, luma = 0 } = p.denoise ?? {}
  if (![chroma, luma].every(s => Number.isFinite(s) && s >= 0 && s <= 3)) throw new Error('Shady profile denoise sigma in 0..3')
  if (p.vignette != null && !/^PI\/\d+(\.\d+)?$/.test(p.vignette)) throw new Error('Shady profile vignette like "PI/7.3" or null')
  return p
}

function pixel(p, Yc, r, g, b) {
  const y = .2126 * r + .7152 * g + .0722 * b
  let Y = Yc(y)
  const wb = sm(6, 89, y) * (1 - .9 * sm(164, 235, y))
  let u = r - g - p.castU * wb, v = g - b - p.castV * wb
  let tot = u + v
  const value = sm(3, 34, Y) * (1 - sm(152, 220, Y))
  const red = sm(-6, 13, u + .24 * v), gold = sm(-10, 6, v + .24 * u)
  const key = sm(-3, p.gate + 4, tot) * red * gold * (1 - .65 * sm(36, 80, tot))
  const skin = key * value
  const burgundy = p.burgundy ? sm(4, 12, u) * sm(6, -2, v - .13 * u) * sm(7, 28, Y) * (1 - sm(67, 123, Y)) : 0
  const hood = p.hood ? sm(0, 9, u) * (1 - sm(29, 60, Y)) * sm(3, 14, Y) : 0
  Y += p.light * skin + 18 * hood
  const mix = clamp(skin * p.hueMix + .49 * hood, 0, .85)
  if (p.home) {
    const corr = .305 * v * sm(-12, 6, u) * sm(-4, 7, v)
    u += corr; v -= corr * .45; tot = u + v
  }
  u += (.655 * tot - u) * mix * (1 - .57 * burgundy); v = tot - u
  let gain = p.base + (p.warmGain - p.base) * skin
  if (p.home) gain += .44 * sm(-5, 7, u) * sm(-8, 3, v) * (1 - sm(7, 22, tot)) * value
  if (p.burgundy) gain += .14 * sm(-1, 11, u) * sm(-6, 4, v) * (1 - sm(8, 19, tot)) * value
  const c = Math.max(Math.abs(u), Math.abs(v), Math.abs(u + v))
  gain /= 1 + .54 * sm(19, 61, c)
  gain *= .55 + .45 * sm(5, 35, Y)
  gain *= 1 - .30 * sm(149, 230, Y)
  const sh = 1 - sm(13, 77, Y)
  const protect = sm(3, -11, tot) * (1 - sm(24, 78, Y))
  u *= gain * (1 - .31 * protect); v *= gain * (1 - .31 * protect)
  u += -2 * sh + 2.45 * sm(43, 137, Y) + hood * 5 + burgundy * 4.3
  if (p.home) u -= .88 * sm(94, 147, Y)
  v += -1.6 * sh + 2.65 * sm(42, 143, Y) + hood * 2.7 - burgundy * 4.1
  const G = Y - .2126 * u + .0722 * v, R = G + u, B = G - v
  const ext = Math.max(0, (Y - Math.min(R, G, B)) / Math.max(1, Y - 2), (Math.max(R, G, B) - Y) / (244 - Y))
  const comp = ext < .72 ? 1 : (.72 + .28 * Math.tanh((ext - .72) / .28)) / ext
  return [R, G, B].map(z => clamp((Y + (z - Y) * comp) / 255, 0, 1))
}

/** .cube text (red varies fastest) for a validated profile. */
export function cube(profile, size = 65) {
  const p = validateProfile(profile)
  const Yc = curve(p.curve)
  const lines = [`TITLE "Shady Tarek - Rec709 SDR - ${p.name ?? 'clip'}"`, `LUT_3D_SIZE ${size}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0']
  const step = 255 / (size - 1)
  for (let i = 0; i < size ** 3; i++) {
    const rgb = pixel(p, Yc, (i % size) * step, (Math.floor(i / size) % size) * step, Math.floor(i / size / size) * step)
    lines.push(rgb.map(x => x.toFixed(6)).join(' '))
  }
  return lines.join('\n') + '\n'
}

/** FFmpeg chain: optional chroma/luma denoise, explicit BT.709 LUT pass, optional vignette. */
export function chain(profile, cubeFile) {
  const { chroma = 0, luma = 0 } = profile.denoise ?? {}
  const parts = []
  if (chroma || luma) {
    parts.push('scale=in_color_matrix=bt709:out_color_matrix=bt709:out_range=tv', 'format=yuv420p10le')
    if (chroma) parts.push(`gblur=sigma=${chroma}:planes=6`)
    if (luma) parts.push(`gblur=sigma=${luma}:planes=1`)
  }
  parts.push('scale=in_color_matrix=bt709:out_range=full', 'format=gbrp16le', `lut3d=file=${cubeFile}:interp=tetrahedral`,
    'scale=out_color_matrix=bt709:out_range=tv', 'format=yuv420p', 'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709')
  if (profile.vignette) parts.push(`vignette=angle=${profile.vignette}:dither=1`)
  return parts.join(',')
}
