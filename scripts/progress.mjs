import { platform } from 'node:os'

export function formatDuration(ms) {
  const safe = Math.max(0, ms)
  if (safe < 10_000) return `${(safe / 1000).toFixed(1)}s`
  const totalSec = Math.round(safe / 1000)
  if (totalSec < 60) return `${totalSec}s`
  const minutes = Math.floor(totalSec / 60)
  const seconds = totalSec % 60
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`
}

function formatShortSec(sec) {
  if (sec < 60) return `${sec}s`
  const minutes = Math.floor(sec / 60)
  const seconds = sec % 60
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`
}

function formatEstimateRange(minSec, maxSec, networkDependent) {
  if (maxSec <= 0) return ''
  if (maxSec <= 5) return '<5s'
  const range = minSec === maxSec
    ? `~${formatShortSec(maxSec)}`
    : minSec <= 0
      ? `up to ~${formatShortSec(maxSec)}`
      : `~${formatShortSec(minSec)}–${formatShortSec(maxSec)}`
  return networkDependent ? `${range}, network-dependent` : range
}

function formatRemainingSteps(count) {
  return `${count} ${count === 1 ? 'step' : 'steps'} remaining`
}

export async function runSteps(steps, checkOnly, nativeArch) {
  const bootstrapLogged = process.env.EDITING_WORKFLOW_BOOTSTRAP_LOGGED === '1'
  const parsedStart = Number(process.env.EDITING_WORKFLOW_SETUP_START)
  const setupStartMs = bootstrapLogged && Number.isFinite(parsedStart) && parsedStart > 0
    ? Math.min(Date.now(), parsedStart * 1000)
    : Date.now()
  const totalElapsed = () => formatDuration(Date.now() - setupStartMs)

  const totalSteps = steps.length

  if (!bootstrapLogged) {
    console.log(`Editing Workflow — ${checkOnly ? 'check' : 'automatic setup'} (${platform()} / ${nativeArch}) — ${checkOnly ? 'read-only, ' : ''}${totalSteps} steps`)
  }

  const preflight = new Map()
  if (!checkOnly) {
    for (const step of steps) {
      if (step.id === 'node' && bootstrapLogged) {
        preflight.set(step.id, { ready: true, uncertain: false })
        continue
      }
      if (step.dependsOnCli && preflight.get('cli')?.ready === false) {
        preflight.set(step.id, { ready: false, uncertain: true })
        continue
      }
      let ready = false
      try { ready = Boolean(step.check()) } catch { ready = false }
      preflight.set(step.id, { ready, uncertain: false })
    }
  }

  function remainingEstimateAfter(index) {
    if (checkOnly || index >= totalSteps - 1) return ''
    let minSec = 0
    let maxSec = 0
    let network = false
    let pendingInstalls = 0
    for (let i = index + 1; i < totalSteps; i++) {
      const step = steps[i]
      const status = preflight.get(step.id)
      if (status?.ready || !step.install) continue
      pendingInstalls++
      minSec += status?.uncertain ? 0 : step.estMin
      maxSec += step.estMax
      if (step.network) network = true
    }
    if (pendingInstalls === 0) return ' | est. remaining <2s'
    const text = formatEstimateRange(minSec, maxSec, network)
    return text ? ` | est. remaining ${text}` : ''
  }

  if (!checkOnly) {
    const startIdx = bootstrapLogged ? 1 : 0
    let readyCount = 0
    let installCount = 0
    let uncertainCount = 0
    let minSec = 0
    let maxSec = 0
    let network = false
    for (let i = startIdx; i < totalSteps; i++) {
      const step = steps[i]
      const status = preflight.get(step.id)
      if (status?.ready) readyCount++
      else if (step.install) {
        installCount++
        if (status?.uncertain) uncertainCount++
        minSec += status?.uncertain ? 0 : step.estMin
        maxSec += step.estMax
        if (step.network) network = true
      }
    }
    if (installCount === 0) {
      console.log(`Plan: ${readyCount}/${totalSteps - startIdx} ${bootstrapLogged ? 'remaining ' : ''}components already installed — verifying only (est. <2s)`)
    } else {
      const est = formatEstimateRange(minSec, maxSec, network)
      const uncertainNote = uncertainCount ? ' (includes browser check after CLI install)' : ''
      console.log(`Plan: ${readyCount} already installed, ${installCount} to install${est ? ` — est. ${est}` : ''}${uncertainNote}`)
    }
  }

  let complete = true
  const counts = { alreadyInstalled: 0, installed: 0, failed: 0 }

  for (let i = 0; i < totalSteps; i++) {
    const step = steps[i]
    const stepNumber = i + 1
    const remaining = totalSteps - stepNumber
    const remText = formatRemainingSteps(remaining)

    if (step.id === 'node' && bootstrapLogged) {
      if (step.check()) counts.installed++
      else {
        complete = false
        counts.failed++
        console.error(`✗ [${stepNumber}/${totalSteps}] ${step.label} — failed (v${process.versions.node} is below 22.19) (${remText} | elapsed ${totalElapsed()})`)
      }
      continue
    }

    const stepStartMs = Date.now()
    const stepElapsed = () => formatDuration(Date.now() - stepStartMs)
    let didInstall = false

    try {
      const alreadyReady = !checkOnly && preflight.get(step.id)?.ready
        ? true
        : Boolean(step.check())

      if (alreadyReady) {
        counts.alreadyInstalled++
        const detail = step.detail ? `${step.detail} | ` : ''
        console.log(`✓ [${stepNumber}/${totalSteps}] ${step.label} — already installed (${detail}${remText} | elapsed ${totalElapsed()}${remainingEstimateAfter(i)})`)
        continue
      }

      if (checkOnly) {
        throw new Error('missing; --check is read-only')
      }
      if (!step.install) {
        throw new Error(step.id === 'node' ? `v${process.versions.node} is below 22.19` : 'missing')
      }

      didInstall = true
      const stepEst = formatEstimateRange(step.estMin, step.estMax, step.network)
      const estPart = stepEst ? `typical ${stepEst} | ` : ''
      console.log(`→ [${stepNumber}/${totalSteps}] ${step.label} — installing (${estPart}${remText} after this | elapsed ${totalElapsed()})`)

      const reporter = {
        phase(message) {
          console.log(`  [${stepNumber}/${totalSteps}] ${message} (step ${stepElapsed()} | total ${totalElapsed()})`)
        },
        progress(message) {
          console.log(`  [${stepNumber}/${totalSteps}] ${message} (step ${stepElapsed()} | total ${totalElapsed()})`)
        },
      }

      await step.install(reporter)
      if (!step.check()) throw new Error('verification failed')
      counts.installed++
      console.log(`✓ [${stepNumber}/${totalSteps}] ${step.label} — installed in ${stepElapsed()} (${remText} | elapsed ${totalElapsed()}${remainingEstimateAfter(i)})`)
    } catch (error) {
      complete = false
      counts.failed++
      const timing = didInstall ? ` after ${stepElapsed()}` : ''
      console.error(`✗ [${stepNumber}/${totalSteps}] ${step.label} — failed${timing} (${error.message}) (${remText} | elapsed ${totalElapsed()})`)
    }
  }

  console.log(`Summary: ${counts.alreadyInstalled} already installed, ${counts.installed} installed, ${counts.failed} failed | elapsed ${totalElapsed()}`)
  return complete
}
