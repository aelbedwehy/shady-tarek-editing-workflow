import { formatDuration, runSteps } from './progress.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, chmodSync, statSync } from 'node:fs'
import { homedir, arch, platform } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const windows = platform() === 'win32'
const home = homedir()
const runtime = process.env.EDITING_WORKFLOW_HOME || (windows
  ? join(process.env.LOCALAPPDATA, 'Editing Workflow')
  : join(home, 'Library', 'Application Support', 'Editing Workflow'))
const hfVersion = '0.10.15'
const args = process.argv.slice(2)
const checkOnly = args[0] === '--check'
const toolMode = args[0] === '--run' || args[0] === '--paths'
const tools = join(runtime, 'tools')
const media = join(runtime, 'media')
const skills = join(runtime, 'hyperframes', 'skills')
const cli = join(runtime, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs')
const exe = windows ? '.exe' : ''
const nativeArch = arch() === 'arm64' || (windows && (process.env.PROCESSOR_ARCHITEW6432 || process.env.PROCESSOR_ARCHITECTURE) === 'ARM64')
  ? 'arm64' : 'x64'
const mediaBin = windows ? join(media, 'Library', 'bin') : join(media, 'bin')
const tar = windows ? join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar'
const curl = windows ? join(process.env.SystemRoot, 'System32', 'curl.exe') : '/usr/bin/curl'
const windowsAppDir = join(process.env.LOCALAPPDATA || runtime, 'Programs', 'HyperFrames')
const windowsApp = join(windowsAppDir, 'HyperFrames.exe')
const windowsMedia = join(windowsAppDir, 'resources', 'app.asar.unpacked', 'vendor', 'ffmpeg', 'win32-x64')
const macUserApp = join(home, 'Applications', 'HyperFrames.app')
const macSystemApp = '/Applications/HyperFrames.app'
const macExecutable = app => join(app, 'Contents', 'MacOS', 'HyperFrames')

process.env.PATH = [tools, mediaBin, ...(windows ? [windowsMedia] : []), dirname(process.execPath), process.env.PATH,
  ...(!windows ? ['/opt/homebrew/bin', '/usr/local/bin'] : [])].filter(Boolean).join(delimiter)
process.env.CI = '1'
process.env.NO_TELEMETRY = '1'
process.env.DO_NOT_TRACK = '1'

const ansiPattern = /\x1b\[[0-9;?]*[A-Za-z]/g
const whisperModelBytes = 147_951_465


function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}


function parseContentLength(headerFile) {
  if (!existsSync(headerFile)) return 0
  let content = ''
  try { content = readFileSync(headerFile, 'utf8') } catch { return 0 }
  let length = 0
  for (const line of content.split(/\r?\n/)) {
    if (/^HTTP\/\d/i.test(line)) length = 0
    const match = /^content-length:\s*(\d+)/i.exec(line)
    if (match) length = Number(match[1])
  }
  return Number.isFinite(length) && length > 0 ? length : 0
}

function command(program, args, { quiet = false, timeout = 900_000, allowFailure = false } = {}) {
  const result = spawnSync(program, args, {
    cwd: existsSync(runtime) ? runtime : root, encoding: 'utf8', windowsHide: true, timeout,
    stdio: quiet ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
  })
  if (result.status !== 0 && !allowFailure) {
    throw new Error(result.error?.message || result.stderr?.trim() || `${program} exited with status ${result.status}`)
  }
  return result
}

function runCommandAsync(program, args, {
  timeout = 900_000, allowFailure = false, reporter = null,
  heartbeatLabel = null, heartbeatMs = 10_000, streamOutput = false,
} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd: existsSync(runtime) ? runtime : root,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let settled = false
    let timedOut = false
    let lastOutputAt = Date.now()
    let lastRelayAt = 0
    let lastRelayedLine = ''
    const tail = []
    const stderrTail = []
    const pushTail = (list, line) => {
      list.push(line)
      if (list.length > 25) list.shift()
    }
    const handleChunk = (chunk, isErr) => {
      const text = chunk.toString('utf8').replace(ansiPattern, '')
      for (const raw of text.split(/\r\n|\n|\r/)) {
        const line = raw.trim()
        if (!line) continue
        pushTail(tail, line)
        if (isErr) pushTail(stderrTail, line)
        if (streamOutput && reporter) {
          const now = Date.now()
          if (line !== lastRelayedLine && now - lastRelayAt >= 1500) {
            lastRelayAt = now
            lastOutputAt = now
            lastRelayedLine = line
            reporter.progress(line.length > 140 ? line.slice(0, 137) + '…' : line)
          }
        }
      }
    }
    child.stdout?.on('data', chunk => handleChunk(chunk, false))
    child.stderr?.on('data', chunk => handleChunk(chunk, true))

    const heartbeat = reporter && heartbeatLabel
      ? setInterval(() => {
          if (Date.now() - lastOutputAt >= heartbeatMs - 500) {
            lastOutputAt = Date.now()
            reporter.progress(`Still ${heartbeatLabel}…`)
          }
        }, Math.min(heartbeatMs, 5_000))
      : null

    let killTimer = null
    const timeoutTimer = timeout > 0
      ? setTimeout(() => {
          timedOut = true
          child.kill('SIGTERM')
          killTimer = setTimeout(() => child.kill('SIGKILL'), 5_000)
        }, timeout)
      : null

    const cleanup = () => {
      if (heartbeat) clearInterval(heartbeat)
      if (timeoutTimer) clearTimeout(timeoutTimer)
      if (killTimer) clearTimeout(killTimer)
    }

    child.on('error', error => {
      if (settled) return
      settled = true
      cleanup()
      if (allowFailure) resolve({ status: null, error, stderr: stderrTail.join('\n'), stdout: tail.join('\n') })
      else reject(error)
    })

    child.on('close', (code, signal) => {
      if (settled) return
      settled = true
      cleanup()
      const stderr = stderrTail.join('\n')
      const stdout = tail.join('\n')
      if (timedOut) {
        const err = new Error(`${program} timed out after ${Math.round(timeout / 1000)}s`)
        if (allowFailure) resolve({ status: code, signal, error: err, stderr, stdout })
        else reject(err)
        return
      }
      if (code !== 0 && !allowFailure) {
        const detail = stderrTail.at(-1) || tail.at(-1) || `${program} exited with ${signal ? `signal ${signal}` : `status ${code}`}`
        reject(new Error(detail))
        return
      }
      resolve({ status: code, signal, stderr, stdout })
    })
  })
}

function runCli(args, options) {
  return command(process.execPath, [cli, ...args], options)
}

function runCliAsync(args, options) {
  return runCommandAsync(process.execPath, [cli, ...args], options)
}

function probe(tool, args) {
  return command(tool + exe, args, { quiet: true, timeout: 15_000, allowFailure: true }).status === 0
}

function nodeReady() {
  const [major, minor] = process.versions.node.split('.').map(Number)
  return major > 22 || (major === 22 && minor >= 19)
}

async function hash(file) {
  const sha = createHash('sha256')
  for await (const chunk of createReadStream(file)) sha.update(chunk)
  return sha.digest('hex')
}

async function download(url, output, sha256, { reporter = null, label = null, expectedBytes = 0 } = {}) {
  const display = label || output.split(/[\\/]/).at(-1)
  const headerFile = `${output}.headers`
  const dlStart = Date.now()
  reporter?.phase(`Downloading ${display}${expectedBytes ? ` (${formatBytes(expectedBytes)})` : ''}…`)

  const progressTimer = reporter
    ? setInterval(() => {
        const downloaded = statSync(output, { throwIfNoEntry: false })?.size || 0
        const totalBytes = expectedBytes || parseContentLength(headerFile)
        const dlElapsedSec = (Date.now() - dlStart) / 1000
        if (downloaded <= 0) {
          reporter.progress(`Connecting / waiting for ${display}…`)
          return
        }
        const speed = dlElapsedSec > 0 ? downloaded / dlElapsedSec : 0
        if (totalBytes > 0 && downloaded <= totalBytes) {
          const pct = Math.min(100, Math.round((downloaded / totalBytes) * 100))
          const etaPart = dlElapsedSec >= 2 && speed > 0
            ? `, est. ~${formatDuration(((totalBytes - downloaded) / speed) * 1000)} left`
            : ''
          const speedPart = dlElapsedSec >= 1 && speed > 0 ? `, ${formatBytes(speed)}/s` : ''
          reporter.progress(`Downloading ${display}: ${formatBytes(downloaded)} / ${formatBytes(totalBytes)} (${pct}%${speedPart}${etaPart})`)
        } else {
          const speedPart = dlElapsedSec >= 2 && speed > 0 ? ` (${formatBytes(speed)}/s, total size unknown)` : ''
          reporter.progress(`Downloading ${display}: ${formatBytes(downloaded)} downloaded${speedPart}`)
        }
      }, 4_000)
    : null

  try {
    await runCommandAsync(curl, ['--fail', '--location', '--silent', '--show-error', '--retry', '2',
      '--proto', '=https', '--proto-redir', '=https', '--connect-timeout', '20', '--max-time', '900',
      '--dump-header', headerFile, '--output', output, url], { timeout: 960_000 })
  } finally {
    if (progressTimer) clearInterval(progressTimer)
    rmSync(headerFile, { force: true })
  }

  if (sha256) {
    reporter?.phase(`Verifying SHA-256 checksum for ${display}…`)
    if (await hash(output) !== sha256) throw new Error(`Checksum mismatch for ${url}`)
  }
}

async function staging(action) {
  const stage = mkdtempSync(join(runtime, 'install-'))
  try { return await action(stage) }
  finally { rmSync(stage, { recursive: true, force: true }) }
}

function desktopApp() {
  const candidates = windows
    ? [windowsApp, join(process.env.ProgramFiles || runtime, 'HyperFrames', 'HyperFrames.exe')]
    : [macExecutable(macSystemApp), macExecutable(macUserApp)]
  return candidates.find(existsSync)
}

async function installDesktop(reporter) {
  await staging(async stage => {
    const source = 'https://static.heygen.ai/hyperframes-oss/desktop/'
    const manifest = join(stage, 'latest.json')
    await download(source + 'latest.json', manifest, null, { reporter, label: 'desktop release manifest' })
    const release = JSON.parse(readFileSync(manifest, 'utf8'))
    const asset = windows ? release.windowsZip : release[nativeArch]
    if (!asset?.url?.startsWith(source) || !/^[0-9a-f]{64}$/.test(asset.sha256)) {
      throw new Error('The official download manifest lacks a valid desktop package for this platform.')
    }
    const archive = join(stage, 'desktop.zip')
    await download(asset.url, archive, asset.sha256, { reporter, label: 'HyperFrames desktop archive' })
    reporter?.phase('Extracting HyperFrames desktop archive…')
    await runCommandAsync(tar, ['-xf', archive, '-C', stage], {
      reporter, heartbeatLabel: 'extracting HyperFrames desktop archive',
    })
    if (windows) {
      // Install the official portable build where the HyperFrames CLI looks for the app.
      const packageDir = join(stage, 'HyperFrames-win32-x64')
      if (!existsSync(join(packageDir, 'HyperFrames.exe'))) {
        throw new Error('HyperFrames.exe is missing from the official ZIP.')
      }
      reporter?.phase('Installing HyperFrames portable build…')
      mkdirSync(dirname(windowsAppDir), { recursive: true })
      if (existsSync(windowsAppDir)) {
        renameSync(windowsAppDir, join(dirname(windowsAppDir), `HyperFrames.previous-${Date.now()}`))
      }
      renameSync(packageDir, windowsAppDir)
    } else {
      const app = join(stage, 'HyperFrames.app')
      reporter?.phase('Verifying HyperFrames.app code signature…')
      await runCommandAsync('/usr/bin/codesign', ['--verify', '--strict', '-R=identifier "dev.hyperframes.desktop" and certificate leaf[subject.OU] = "2VW993BDT8"', app], {
        reporter, heartbeatLabel: 'verifying code signature',
      })
      reporter?.phase('Moving HyperFrames.app to ~/Applications…')
      mkdirSync(dirname(macUserApp), { recursive: true })
      renameSync(app, macUserApp)
    }
  })
}

async function installMedia(reporter) {
  const wanted = []
  if (!probe('ffmpeg', ['-version']) || !probe('ffprobe', ['-version'])) wanted.push('ffmpeg')
  if (!probe('whisper-cli', ['--help'])) {
    // Select the CPU build on Windows so setup works on machines without CUDA.
    wanted.push(windows ? 'whisper.cpp=1.9.3=h378067f_0' : 'whisper.cpp')
  }
  if (!wanted.length) return
  const packages = {
    'osx-arm64': 'acef4eaab19ec2174ad5a449e5aad981ca326270db819502ff096a92fc31caa6',
    'osx-64': '17b20c4271d65c030a5c86788f5ca86eb575187209f626edabdb8c6a875c6838',
    'win-64': '6283f25f8142606d86e81a43c7103b5d4f1d5c2027e3f9d7326eff23b33930d8',
  }
  const subdir = windows ? 'win-64' : nativeArch === 'arm64' ? 'osx-arm64' : 'osx-64'
  await staging(async stage => {
    const archive = join(stage, 'micromamba.tar.bz2')
    const entry = windows ? 'Library/bin/micromamba.exe' : 'bin/micromamba'
    await download(`https://conda.anaconda.org/conda-forge/${subdir}/micromamba-2.10.0-0.tar.bz2`, archive, packages[subdir], {
      reporter, label: 'micromamba bootstrap',
    })
    reporter?.phase('Extracting micromamba…')
    await runCommandAsync(tar, ['-xf', archive, '-C', stage, entry], {
      reporter, heartbeatLabel: 'extracting micromamba',
    })
    reporter?.phase(`Installing ${wanted.join(', ')} via micromamba…`)
    await runCommandAsync(join(stage, entry), [existsSync(join(media, 'conda-meta')) ? 'install' : 'create',
      '--yes', '--no-rc', '--override-channels', '-c', 'https://conda.anaconda.org/conda-forge',
      '--root-prefix', join(runtime, 'conda'), '--prefix', media, ...wanted], {
      reporter, streamOutput: true, heartbeatLabel: `installing ${wanted.join(', ')} via micromamba`,
    })
  })
}

async function installDownloader(reporter) {
  let asset = 'yt-dlp_macos'
  let sha256 = '57654854886d0398a798895aadf5173e2749fbb5e249b9f3728022ab376e11fb'
  if (windows) {
    asset = nativeArch === 'arm64' ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe'
    sha256 = nativeArch === 'arm64' ? '9bb324203d02970b70dab6c9f6a48bd5ff185db7859d562cdacd1dc655ccb72a'
      : '622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c'
  }
  await staging(async stage => {
    const file = join(stage, asset)
    await download(`https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/${asset}`, file, sha256, {
      reporter, label: asset,
    })
    if (!windows) chmodSync(file, 0o755)
    renameSync(file, join(tools, 'yt-dlp' + exe))
  })
}

const whisperModelDir = join(process.env.HYPERFRAMES_CACHE_DIR || join(home, '.cache', 'hyperframes'), 'whisper', 'models')
const whisperModel = join(whisperModelDir, 'ggml-base.bin')
const whisperModelReady = () => statSync(whisperModel, { throwIfNoEntry: false })?.size === whisperModelBytes
async function installWhisperModel(reporter) {
  // Stage next to the destination to allow an atomic rename across different runtime locations.
  mkdirSync(whisperModelDir, { recursive: true, mode: 0o700 })
  const stage = mkdtempSync(join(whisperModelDir, 'download-'))
  try {
    const file = join(stage, 'ggml-base.bin')
    await download('https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base.bin',
      file, '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe', {
        reporter, label: 'ggml-base.bin', expectedBytes: whisperModelBytes,
      })
    renameSync(file, whisperModel)
  } finally { rmSync(stage, { recursive: true, force: true }) }
}

async function installCli(reporter) {
  const nodeDir = dirname(process.execPath)
  const npmPath = join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const npmArgs = ['install', '--prefix', runtime, '--no-audit', '--no-fund', '--no-progress', `hyperframes@${hfVersion}`]
  reporter?.phase(`Running npm install hyperframes@${hfVersion}…`)
  const options = { reporter, streamOutput: true, heartbeatLabel: `installing hyperframes@${hfVersion} via npm` }
  if (windows) await runCommandAsync(process.execPath, [npmPath, ...npmArgs], options)
  else await runCommandAsync('npm', npmArgs, options)
}

const skillNames = ['hyperframes', 'hyperframes-cli', 'hyperframes-registry', 'media-use']
const skillsReady = () => skillNames.every(name => existsSync(join(skills, name, 'SKILL.md')))
async function installSkills(reporter) {
  await staging(async stage => {
    const archive = join(stage, 'skills.zip')
    await download(`https://github.com/heygen-com/hyperframes/releases/download/v${hfVersion}/hyperframes-agent-plugin.zip`,
      archive, 'b7b4823766a8b1e52ef4f8aa8fa5aaf0b1fc931da2dfb3a6c0239f5067e4ada7', {
        reporter, label: 'HyperFrames skills bundle',
      })
    reporter?.phase('Extracting HyperFrames skills…')
    await runCommandAsync(tar, ['-xf', archive, '-C', stage], {
      reporter, heartbeatLabel: 'extracting HyperFrames skills',
    })
    const bundle = join(stage, 'hyperframes')
    if (existsSync(dirname(skills))) {
      renameSync(dirname(skills), join(runtime, `hyperframes.previous-${Date.now()}`))
    }
    renameSync(bundle, dirname(skills))
  })
}

const cliOptions = { quiet: true, timeout: 20_000, allowFailure: true }
const cliReady = () => existsSync(cli) && runCli(['--version'], cliOptions).stdout?.trim() === hfVersion
function browserReady() {
  if (!cliReady()) return false
  const result = runCli(['browser', 'path'], cliOptions)
  return result.status === 0 && existsSync(result.stdout.trim().split(/\r?\n/).at(-1))
}

async function installBrowser(reporter) {
  reporter?.phase('Checking and downloading local preview browser…')
  await runCliAsync(['browser', 'ensure'], {
    reporter, streamOutput: true, heartbeatLabel: 'ensuring local preview browser',
  })
}

function bundledFilesReady() {
  const manifestPath = join(root, 'references', 'manifest.json')
  if (!existsSync(manifestPath)) return false
  const catalog = JSON.parse(readFileSync(manifestPath, 'utf8'))
  return Array.isArray(catalog.icons?.files)
    && catalog.icons.files.every(file => existsSync(join(root, 'references', 'icons', file + '.svg')))
    && existsSync(join(root, 'references', 'icons', 'LICENSE'))
    && existsSync(join(root, 'skills', 'editing-workflow', 'SKILL.md'))
    && ['STYLE.md', 'frame.md', 'shady-tarek.css', 'dark.json', 'fonts/ArefRuqaa-Bold.ttf', 'presets/add.sh'].every(file =>
      existsSync(join(root, 'styles', 'shady-tarek', file)))
}

const workflowFolders = [join(home, 'Downloads'), join(root, 'projects'), join(root, 'exports')]
const foldersReady = () => workflowFolders.every(folder => statSync(folder, { throwIfNoEntry: false })?.isDirectory())
async function installFolders(reporter) {
  const missing = workflowFolders.filter(folder => !statSync(folder, { throwIfNoEntry: false })?.isDirectory())
  if (!missing.length) return
  reporter?.phase(`Creating ${missing.length} missing workflow ${missing.length === 1 ? 'folder' : 'folders'}…`)
  for (const folder of missing) mkdirSync(folder, { recursive: true })
}

process.env.EDITING_PRESETS_HOME ||= join(root, '..', 'creator-editing-presets')

function reportPaths() {
  console.log(JSON.stringify({ desktop: desktopApp(), skills, downloads: join(home, 'Downloads'), presets: process.env.EDITING_PRESETS_HOME }))
}

if (toolMode) {
  if (args[0] === '--paths') reportPaths()
  else if (!['hyperframes', 'ffmpeg', 'ffprobe', 'yt-dlp', 'whisper-cli', 'download-video', 'color', 'update'].includes(args[1])) {
    throw new Error('Usage: setup --run <hyperframes|ffmpeg|ffprobe|yt-dlp|whisper-cli|download-video|color|update> [arguments]')
  } else {
    const [tool, ...parameters] = args.slice(1)
    const script = {
      hyperframes: cli, 'download-video': join(root, 'skills', 'download-video', 'download.mjs'),
      color: join(root, 'scripts', 'color', 'cli.mjs'),
      update: join(root, 'scripts', parameters[0] === '--to' ? 'upgrade-folder.mjs' : 'update.mjs')
    }[tool]
    if (tool === 'update' && parameters[0] === '--to') {
      if (parameters.length !== 2) throw new Error('Usage: update --to <fresh-sibling-folder>')
      parameters.shift()
    }
    const processArgs = script ? [script, ...parameters] : parameters
    // Keep the caller's project directory for HyperFrames commands.
    const result = spawnSync(script ? process.execPath : tool + exe, processArgs, { stdio: 'inherit', windowsHide: true })
    process.exitCode = result.status ?? 1
    if (result.error) console.error(result.error.message)
  }
} else {
  if (!checkOnly) {
    for (const folder of [runtime, tools]) mkdirSync(folder, { recursive: true })
  }

  const steps = [
    { id: 'node', label: 'Node.js runtime', detail: `v${process.versions.node}`, check: nodeReady, install: null, estMin: 15, estMax: 60, network: true },
    { id: 'desktop', label: 'HyperFrames desktop app', check: desktopApp, install: installDesktop, estMin: 30, estMax: 120, network: true },
    { id: 'media', label: 'FFmpeg, FFprobe and Whisper', check: () => probe('ffmpeg', ['-version'])
      && probe('ffprobe', ['-version']) && probe('whisper-cli', ['--help']), install: installMedia, estMin: 60, estMax: 180, network: true },
    { id: 'whisper-model', label: 'Multilingual Whisper base model', check: whisperModelReady, install: installWhisperModel, estMin: 15, estMax: 60, network: true },
    { id: 'downloader', label: 'Video downloader', check: () => probe('yt-dlp', ['--version']), install: installDownloader, estMin: 5, estMax: 25, network: true },
    { id: 'cli', label: 'HyperFrames CLI', check: cliReady, install: installCli, estMin: 20, estMax: 60, network: true },
    { id: 'skills', label: 'HyperFrames skills', check: skillsReady, install: installSkills, estMin: 5, estMax: 20, network: true },
    { id: 'browser', label: 'Local preview browser', check: browserReady, install: installBrowser, estMin: 30, estMax: 120, network: true, dependsOnCli: true },
    { id: 'references', label: 'Reference pack and workflow skill', check: bundledFilesReady, install: null, estMin: 0, estMax: 1, network: false },
    { id: 'folders', label: 'Workflow folders', check: foldersReady, install: installFolders, estMin: 0, estMax: 1, network: false },
  ]
  const complete = await runSteps(steps, checkOnly, nativeArch)
  if (complete) reportPaths()
  console.log(complete ? 'READY — Editing Workflow is ready to use.' : 'INCOMPLETE — setup could not verify every required component.')
  process.exitCode = complete ? 0 : 1
}
