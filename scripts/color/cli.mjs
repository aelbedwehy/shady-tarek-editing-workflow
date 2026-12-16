import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { detectScenes } from './scenes.mjs'
import { grade, measure } from './look.mjs'
import { compare, digest, probe, render, sample, still } from './media.mjs'
import { chain, cube, validateProfile } from './shady.mjs'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const dark = read(new URL('../../styles/shady-tarek/dark.json', import.meta.url))
const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
const library = join(process.env.EDITING_PRESETS_HOME, 'colors')
const limits = { brightness: [-.2, .2], warmth: [-.2, .2], tint: [-.2, .2], contrast: [.5, 1.5], saturation: [.5, 1.5], skin: [0, 1], split: [0, 1] }

function preset(name) {
  if (typeof name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error('Use a lowercase preset slug')
  return join(library, `${name}.json`)
}

// A built-in slug (styles/shady-tarek/color/<slug>.json) or a path to a tuned copy.
const shadyProfile = name => validateProfile(read(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)
  ? new URL(`../../styles/shady-tarek/color/${name}.json`, import.meta.url) : resolve(name)))

function validate(look) {
  for (const [key, value] of Object.entries(look)) {
    if (key === 'reference' && value?.pixels > 0 && ['luma', 'rgb', 'wb', 'sat'].every(group =>
      value[group] && Object.values(value[group]).every(Number.isFinite))) continue
    if (!Object.hasOwn(limits, key) || !Number.isFinite(value) || value < limits[key][0] || value > limits[key][1]) {
      throw new Error(`Invalid look setting: ${key}`)
    }
  }
  return look
}

function creative(recipe) {
  const look = recipe.preset ? read(preset(recipe.preset)) : {}
  if (recipe.reference) look.reference = measure(sample(resolve(recipe.reference), process.cwd(), recipe.referenceTime))
  if (!recipe.reference && !recipe.preset && !recipe.description?.trim() && !Object.keys(recipe.look ?? {}).length) {
    throw new Error('Ask for a description, reference or preset first')
  }
  if (recipe.description && !recipe.look && !recipe.reference && !recipe.preset) throw new Error('Translate the description into look settings first')
  return validate({ ...look, ...recipe.look })
}

async function reviewId(dir) {
  const file = join(dir, 'review.json')
  const hash = createHash('sha256').update(await digest(file))
  for (const source of read(file).sources) {
    hash.update(await digest(source.input))
    if (source.lut) hash.update(await digest(join(dir, source.lut)))
    for (const scene of source.scenes) hash.update(await digest(join(dir, scene.image)))
  }
  return hash.digest('hex').slice(0, 20)
}

function decide(decision, look, stats) {
  const { action, reason, strength } = decision ?? {}
  if (!['keep', 'correct', 'dark', 'custom'].includes(action) || !reason?.trim()) {
    throw new Error('Review each scene: choose keep, correct, dark or custom and explain why')
  }
  if (action === 'keep') return { action, reason, strength: 0, settings: {}, filter: 'null' }
  if (!Number.isFinite(strength) || strength <= 0 || strength > 1) throw new Error('Set strength in (0,1]')
  const target = action === 'dark' ? { reference: dark.reference, ...dark.look } : action === 'custom' ? look : {}
  const settings = validate({ ...target, ...decision.look })
  if (action === 'custom' && !Object.keys(settings).length) throw new Error('Specify a custom look or reference')
  return { action, reason, strength, settings, filter: grade(stats, settings, strength) }
}

async function preview(recipe, dir, scout) {
  const look = recipe.preset || recipe.reference || recipe.look ? creative(recipe) : {}
  if (!Array.isArray(recipe.sources) || !recipe.sources.length) throw new Error('Missing sources')
  mkdirSync(dir)
  const sources = []
  for (const [index, item] of recipe.sources.entries()) {
    const input = resolve(item.input)
    const { duration, fps, transfer } = probe(input)
    if (['smpte2084', 'arib-std-b67'].includes(transfer) && !item.lut) throw new Error('HDR requires an explicit conversion LUT or SDR source')
    const id = `clip-${index + 1}`
    if (item.lut && item.shady) throw new Error('Use either a technical lut or a shady profile per source')
    const lut = item.lut || item.shady ? `${id}.cube` : undefined
    let base = 'null'
    if (item.shady) {
      const profile = shadyProfile(item.shady)
      writeFileSync(join(dir, lut), cube(profile), { flag: 'wx' })
      base = chain(profile, lut)
    } else if (lut) {
      copyFileSync(resolve(item.lut), join(dir, lut))
      base = `lut3d=file=${lut}`
    }
    console.error(`Analyzing ${index + 1}/${recipe.sources.length}: ${input}`)
    const cuts = item.cuts ?? await detectScenes(input, duration, fps)
    if (!Array.isArray(cuts)) throw new Error('Expected an array of cut times')
    if (!scout && (!Array.isArray(item.decisions) || item.decisions.length !== cuts.length + 1)) {
      throw new Error('Run color scout and decide every scene before preview')
    }
    const boundaries = [0, ...cuts, duration]
    const scenes = []
    for (const [number, start] of boundaries.slice(0, -1).entries()) {
      const end = boundaries[number + 1]
      if (!Number.isFinite(end) || end <= start) throw new Error('Cuts must increase inside the clip')
      const at = fraction => Math.min(start + (end - start) * fraction, Math.max(start, end - 1 / fps))
      const times = [...new Set([.2, .5, .8].map(at))]
      const stats = measure(Buffer.concat(times.map(time => sample(input, dir, time, base))))
      const label = `${id}-scene-${number + 1}`
      if (scout) {
        const frames = times.map((time, position) => {
          const image = `${label}-${position + 1}.jpg`
          still(input, dir, time, image, base)
          return { time, image }
        })
        scenes.push({ start, end, frames, stats, action: null, reason: '', strength: null })
        continue
      }
      const decision = item.decisions[number]
      if (decision.start !== start || decision.end !== end) throw new Error(`Scene boundaries changed: scout ${label} again`)
      const scene = { start, end, time: at(.5), stats, ...decide(decision, look, stats), image: `${label}.png` }
      compare(input, dir, scene, `${base},${scene.filter}`)
      console.log(`${scene.image}  ${start.toFixed(3)}–${end.toFixed(3)}s`)
      scenes.push(scene)
    }
    const shady = item.shady && (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.shady) ? item.shady : resolve(item.shady))
    sources.push(scout ? { input, lut: item.lut && resolve(item.lut), shady, cuts, decisions: scenes } : { input, id, lut, base, scenes })
  }
  if (scout) {
    write(join(dir, 'plan.json'), { ...recipe, sources })
    console.log('Inspect the samples and transcript, then edit plan.json. No grading performed.')
    return
  }
  write(join(dir, 'review.json'), { description: recipe.description, look, sources })
  console.log(`Before: left | After: right. STOP for approval. Review ID: ${await reviewId(dir)}`)
}

async function apply(dir, approval) {
  if (!approval || approval !== await reviewId(dir)) throw new Error('Missing approval or modified review. Preview again.')
  for (const [index, source] of read(join(dir, 'review.json')).sources.entries()) {
    const id = `clip-${index + 1}`
    const base = source.base ?? (source.lut ? `lut3d=file=${id}.cube` : 'null')
    const mixers = base === 'null' ? [] : [base]
    const levels = []
    for (const [number, scene] of source.scenes.entries()) {
      if (scene.action === 'keep') continue
      const filter = grade(scene.stats, validate(scene.settings), scene.strength)
      if (filter !== scene.filter) throw new Error('Grade changed; preview again')
      const range = `gte(t,${scene.start})` + (number + 1 === source.scenes.length ? '' : `*lt(t,${scene.end})`)
      for (const part of filter.split(',')) {
        const group = part.startsWith('eq=') ? levels : mixers
        group.push(`${part}:enable='${range}'`)
      }
    }
    if (!mixers.length && !levels.length) {
      console.log(`Use original without re-encoding: ${source.input}`)
      continue
    }
    const graph = `${id}.filters`
    writeFileSync(join(dir, graph), [...mixers, ...levels].join(',\n'), { flag: 'wx' })
    render(source.input, dir, graph, `${id}-graded.mp4`)
    console.log(join(dir, `${id}-graded.mp4`))
  }
}

try {
  const [action, file, argument, approval] = process.argv.slice(2)
  if (['scout', 'preview'].includes(action) && argument) await preview(read(file), resolve(argument), action === 'scout')
  else if (action === 'apply' && argument === '--approved') await apply(resolve(file), approval)
  else if (action === 'save' && argument) {
    const path = preset(argument)
    const look = creative(read(file))
    mkdirSync(library, { recursive: true })
    write(path, look)
    console.log(path)
  } else throw new Error('color scout <recipe.json> <new-dir> | preview <plan.json> <new-dir> | apply <dir> --approved <review-id> | save <recipe.json> <slug>')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
