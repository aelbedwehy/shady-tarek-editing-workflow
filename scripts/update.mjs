import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const WINDOWS = process.platform === 'win32'
const DEFAULT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const DEFAULT_LAUNCHER = WINDOWS ? 'setup.cmd' : 'bash setup.sh'
const MAX_LISTED_ITEMS = 15
const GIT_ENV_SCRUB = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_COMMON_DIR',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
]
const IN_PROGRESS_MARKERS = [
  { file: 'MERGE_HEAD', label: 'merge' },
  { file: 'REBASE_HEAD', label: 'rebase' },
  { file: 'rebase-merge', label: 'rebase' },
  { file: 'rebase-apply', label: 'rebase or am' },
  { file: 'CHERRY_PICK_HEAD', label: 'cherry-pick' },
  { file: 'REVERT_HEAD', label: 'revert' },
  { file: 'BISECT_LOG', label: 'bisect' },
]

function safeLstat(targetPath) {
  try {
    return lstatSync(targetPath)
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null
    throw error
  }
}

function safeRealpath(targetPath) {
  const absolute = resolve(targetPath)
  try {
    return realpathSync.native ? realpathSync.native(absolute) : realpathSync(absolute)
  } catch {
    return absolute
  }
}

function samePath(a, b) {
  const left = safeRealpath(a)
  const right = safeRealpath(b)
  return WINDOWS ? left.toLowerCase() === right.toLowerCase() : left === right
}

function makeGitEnv(baseEnv = process.env) {
  const env = { ...baseEnv, GIT_TERMINAL_PROMPT: '0' }
  for (const key of GIT_ENV_SCRUB) delete env[key]
  return env
}

function runGit(cwd, args, { timeout = 30_000, env } = {}) {
  return spawnSync('git', ['-C', cwd, '-c', 'core.quotepath=false', ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    env: makeGitEnv(env),
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function gitAvailable(env) {
  const result = spawnSync('git', ['--version'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10_000,
    env: makeGitEnv(env),
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return !result.error && result.status === 0
}

function gitErrorText(result) {
  if (result.error) return result.error.message
  const stderr = result.stderr?.trim()
  const stdout = result.stdout?.trim()
  return stderr || stdout || `git exited with status ${result.status ?? 'unknown'}`
}

function findEnclosingGitRoot(realRoot) {
  let current = dirname(realRoot)
  let previous = realRoot
  while (current !== previous) {
    if (lstatSync(join(current, '.git'), { throwIfNoEntry: false })) {
      return current
    }
    previous = current
    current = dirname(current)
  }
  return null
}

function parseStatusZ(output) {
  const entries = []
  const tokens = output.split('\0')
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token) continue
    const status = token.slice(0, 2)
    const filePath = token.slice(3)
    if (status[0] === 'R' || status[0] === 'C' || status[1] === 'R' || status[1] === 'C') {
      const origPath = tokens[++i] || ''
      entries.push({ status, path: filePath, origPath })
    } else {
      entries.push({ status, path: filePath })
    }
  }
  return entries
}

function parseDiffNameStatusZ(output) {
  const entries = []
  const tokens = output.split('\0')
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const status = tokens[i]
    const filePath = tokens[i + 1]
    if (!status || !filePath) continue
    entries.push({ status, path: filePath })
  }
  return entries
}

function parseLsFilesVerboseZ(output) {
  const masked = []
  for (const token of output.split('\0')) {
    if (!token || token.length < 3) continue
    const tag = token[0]
    const filePath = token.slice(2)
    if (tag === 'S' || tag === 'h') {
      masked.push({ tag, path: filePath })
    }
  }
  return masked
}

function formatList(items, limit = MAX_LISTED_ITEMS) {
  const shown = items.slice(0, limit)
  const lines = shown.map(item => `  - ${item}`)
  if (items.length > limit) {
    lines.push(`  - ... and ${items.length - limit} more`)
  }
  return lines
}

function detectUserFolders(realRoot) {
  const candidates = ['projects', 'exports', 'modules', 'presets', 'colors', 'inbox']
  return candidates.filter(name => {
    const st = lstatSync(join(realRoot, name), { throwIfNoEntry: false })
    return Boolean(st)
  })
}

function directoryHasNonDeletedContent(realRoot, relDir, headTrackedDirs, incomingDeleted) {
  if (!headTrackedDirs.has(relDir)) {
    // Directory is not tracked in HEAD (e.g. ignored projects/, exports/, presets/, or custom dir).
    return true
  }

  const stack = [relDir]
  while (stack.length > 0) {
    const currentRel = stack.pop()
    const entries = readdirSync(join(realRoot, currentRel), { withFileTypes: true })
    for (const entry of entries) {
      const childRel = `${currentRel}/${entry.name}`
      if (entry.isDirectory()) {
        if (!headTrackedDirs.has(childRel)) return true
        stack.push(childRel)
      } else if (!incomingDeleted.has(childRel)) {
        return true
      }
    }
  }
  return false
}

function findIncomingLocalCollisions(realRoot, headSha, upstreamSha, env) {
  const diffResult = runGit(realRoot, ['diff', '--name-status', '-z', '--no-renames', headSha, upstreamSha], { env })
  if (diffResult.status !== 0) {
    throw new Error(`Could not inspect incoming changes: ${gitErrorText(diffResult)}`)
  }

  const entries = parseDiffNameStatusZ(diffResult.stdout)
  const incomingDeleted = new Set()
  const incomingAdded = []
  for (const entry of entries) {
    if (entry.status === 'D') incomingDeleted.add(entry.path)
    else if (entry.status === 'A') incomingAdded.push(entry.path)
  }

  let headTrackedDirs = null
  const getHeadTrackedDirs = () => {
    if (headTrackedDirs) return headTrackedDirs
    const lsTree = runGit(realRoot, ['ls-tree', '-r', '-z', '--name-only', headSha], { env })
    if (lsTree.status !== 0) {
      throw new Error(`Could not list tracked files at HEAD: ${gitErrorText(lsTree)}`)
    }
    headTrackedDirs = new Set()
    for (const filePath of lsTree.stdout.split('\0')) {
      if (!filePath) continue
      const segments = filePath.split('/')
      for (let i = 1; i < segments.length; i++) {
        headTrackedDirs.add(segments.slice(0, i).join('/'))
      }
    }
    return headTrackedDirs
  }

  const collisions = []
  const seen = new Set()
  const recordCollision = (localPath, reason) => {
    const key = `${localPath}::${reason}`
    if (seen.has(key)) return
    seen.add(key)
    collisions.push({ localPath, reason })
  }

  for (const relPath of incomingAdded) {
    const segments = relPath.split('/')
    let nonDirAncestor = false
    for (let i = 1; i < segments.length; i++) {
      const ancestor = segments.slice(0, i).join('/')
      const st = safeLstat(join(realRoot, ancestor))
      if (st && !st.isDirectory()) {
        nonDirAncestor = true
        if (!incomingDeleted.has(ancestor)) {
          const kind = st.isSymbolicLink() ? 'local symlink' : 'local file'
          recordCollision(ancestor, `${kind} blocks incoming path '${relPath}'`)
        }
        break
      }
    }
    if (nonDirAncestor) continue

    const st = safeLstat(join(realRoot, relPath))
    if (!st) continue

    if (!st.isDirectory()) {
      const kind = st.isSymbolicLink() ? 'local symlink' : 'existing local/ignored file'
      recordCollision(relPath, `${kind} would be overwritten`)
    } else if (directoryHasNonDeletedContent(realRoot, relPath, getHeadTrackedDirs(), incomingDeleted)) {
      recordCollision(`${relPath}/`, `existing local/ignored directory conflicts with incoming file '${relPath}'`)
    }
  }

  return { entries, collisions }
}

function buildZipGuidanceLines(realRoot, launcher) {
  const folderName = basename(realRoot)
  const parentDir = dirname(realRoot)
  const siblingExample = join(parentDir, `${folderName}-new`)
  const detectedFolders = detectUserFolders(realRoot)
  const checkCmd = `${launcher} --check`
  const docsPath = join(realRoot, 'docs', 'update.md')

  const lines = [
    `Folder: ${realRoot}`,
    'This workflow folder is not a Git checkout (no .git metadata found), so automatic in-place updates are not available.',
    'No files were downloaded, overwritten, or modified.',
    '',
    'Safe side-by-side upgrade steps:',
    '1. Get the latest workflow ZIP archive from the same trusted source or maintainer you received it from.',
    `2. Extract the new ZIP into a NEW sibling folder (for example: ${siblingExample}).`,
    `   Do not extract it on top of ${realRoot}; keep the old folder intact as a backup.`,
    `3. From the old folder: ${launcher} --run update --to "${siblingExample}"`,
    '   - This copies projects/, exports/ and inbox/ to a fresh sibling. Check free space first.',
    '   - Keep presets outside both installations. Migrate legacy local styles separately.',
    '   - Any other personal notes or local customizations (merge rather than overwriting updated workflow docs)',
    '   - Footage in ~/Downloads/ and shared runtime tools live outside this folder and stay intact.',
    `4. Open a terminal in the new folder and verify setup with: ${checkCmd}`,
    `   (Run \`${launcher}\` without --check if any bundled tool version needs an update.)`,
    '5. Confirm your projects, exports, and custom creator modules work in the new folder before archiving or removing the old folder.',
  ]

  if (detectedFolders.length > 0) {
    lines.splice(
      4,
      0,
      `Detected local folders in this installation: ${detectedFolders.map(name => `${name}/`).join(', ')}`,
      '',
    )
  }

  lines.push(
    '',
    `Tip: If you have Git access to your workflow repository, cloning it into a fresh standalone folder enables future fast-forward updates via \`${launcher} --run update\`.`,
  )
  if (existsSync(docsPath)) {
    lines.push(`Full guide: ${docsPath}`)
  }
  lines.push('', 'MANUAL UPGRADE REQUIRED — Follow the side-by-side ZIP upgrade steps above.')
  return lines
}

export function parseArgs(argv) {
  let checkOnly = false
  let help = false
  for (const arg of argv) {
    if (arg === '--check') checkOnly = true
    else if (arg === '--help' || arg === '-h') help = true
    else {
      return { ok: false, error: `Unknown argument: ${arg}` }
    }
  }
  return { ok: true, checkOnly, help }
}

export function formatUsage(launcher = DEFAULT_LAUNCHER) {
  return [
    `Usage: ${launcher} --run update [--check]`,
    '',
    'Options:',
    '  --check      Fetch upstream and verify whether a safe fast-forward update is available without modifying files.',
    '  -h, --help   Show this help message.',
  ].join('\n')
}

export function runUpdate({
  root = DEFAULT_ROOT,
  checkOnly = false,
  launcher = DEFAULT_LAUNCHER,
  env = process.env,
  stdout = line => console.log(line),
  stderr = line => console.error(line),
} = {}) {
  const realRoot = safeRealpath(root)
  const log = line => stdout(line)
  const err = line => stderr(line)

  log(`Editing Workflow — ${checkOnly ? 'update check' : 'update'}`)
  log('Checking installation type…')

  const ownGitStat = lstatSync(join(realRoot, '.git'), { throwIfNoEntry: false })
  const hasOwnGit = Boolean(ownGitStat)
  const enclosingGitRoot = findEnclosingGitRoot(realRoot)
  const hasGit = gitAvailable(env)

  if (!hasOwnGit) {
    let gitDetectedParent = null
    if (hasGit) {
      const top = runGit(realRoot, ['rev-parse', '--show-toplevel'], { env })
      if (top.status === 0 && top.stdout.trim()) {
        const resolvedTop = safeRealpath(top.stdout.trim())
        if (!samePath(resolvedTop, realRoot)) {
          gitDetectedParent = resolvedTop
        }
      }
    }

    const parentRepo = enclosingGitRoot || gitDetectedParent
    if (parentRepo) {
      err(`✗ Nested checkout detected: ${realRoot} is inside a parent Git repository (${parentRepo}).`)
      err('Refusing to run Git updates inside a parent repository.')
      err('Move this workflow into its own standalone folder, or if this came from a ZIP archive, follow the side-by-side upgrade steps in docs/update.md.')
      err('UPDATE BLOCKED — Nested checkouts are not supported.')
      return { exitCode: 1, status: 'blocked', reason: 'nested-checkout' }
    }

    for (const line of buildZipGuidanceLines(realRoot, launcher)) {
      log(line)
    }
    return { exitCode: 1, status: 'manual-upgrade', reason: 'zip-install' }
  }

  if (!hasGit) {
    err('✗ Git is not installed or not available on PATH.')
    err('Install Git and retry to update this Git checkout.')
    err('UPDATE FAILED — Git executable not found.')
    return { exitCode: 1, status: 'failed', reason: 'git-missing' }
  }

  // Verify standalone Git worktree (not bare, not nested inside a parent repo, not a submodule).
  const insideWorkTree = runGit(realRoot, ['rev-parse', '--is-inside-work-tree'], { env })
  const bareCheck = runGit(realRoot, ['rev-parse', '--is-bare-repository'], { env })
  if (insideWorkTree.status !== 0 || insideWorkTree.stdout.trim() !== 'true' || bareCheck.stdout.trim() === 'true') {
    err(`✗ Invalid Git checkout at ${realRoot}: ${gitErrorText(insideWorkTree)}`)
    err('UPDATE FAILED — Could not verify Git working tree.')
    return { exitCode: 1, status: 'failed', reason: 'invalid-git-worktree' }
  }

  const topResult = runGit(realRoot, ['rev-parse', '--show-toplevel'], { env })
  if (topResult.status !== 0 || !samePath(topResult.stdout.trim(), realRoot)) {
    err(`✗ Nested checkout detected: Git root (${topResult.stdout.trim() || 'unknown'}) does not match workflow folder (${realRoot}).`)
    err('UPDATE BLOCKED — Nested checkouts are not supported.')
    return { exitCode: 1, status: 'blocked', reason: 'nested-checkout' }
  }

  const superprojectResult = runGit(realRoot, ['rev-parse', '--show-superproject-working-tree'], { env })
  if (superprojectResult.status === 0 && superprojectResult.stdout.trim()) {
    err(`✗ Nested checkout detected: this folder is a Git submodule inside ${superprojectResult.stdout.trim()}.`)
    err('Update it through its parent repository or use a standalone clone.')
    err('UPDATE BLOCKED — Nested checkouts are not supported.')
    return { exitCode: 1, status: 'blocked', reason: 'nested-checkout' }
  }

  let nestedParent = enclosingGitRoot
  const parentDir = dirname(realRoot)
  if (!nestedParent && parentDir !== realRoot) {
    const parentTop = runGit(parentDir, ['rev-parse', '--show-toplevel'], { env })
    if (parentTop.status === 0 && parentTop.stdout.trim()) {
      nestedParent = safeRealpath(parentTop.stdout.trim())
    }
  }
  if (nestedParent) {
    err(`✗ Nested checkout detected: ${realRoot} is nested inside parent Git repository ${nestedParent}.`)
    err('Move the workflow checkout outside the parent repository before running automatic updates.')
    err('UPDATE BLOCKED — Nested checkouts are not supported.')
    return { exitCode: 1, status: 'blocked', reason: 'nested-checkout' }
  }

  log(`✓ Standalone Git checkout (${realRoot})`)

  // Check for in-progress Git operations.
  const gitDirResult = runGit(realRoot, ['rev-parse', '--git-dir'], { env })
  if (gitDirResult.status !== 0) {
    err(`✗ Could not locate Git metadata directory: ${gitErrorText(gitDirResult)}`)
    err('UPDATE FAILED — Could not inspect Git metadata.')
    return { exitCode: 1, status: 'failed', reason: 'git-dir-error' }
  }
  const gitDir = resolve(realRoot, gitDirResult.stdout.trim())
  const activeOp = IN_PROGRESS_MARKERS.find(marker => existsSync(join(gitDir, marker.file)))
  if (activeOp) {
    err(`✗ A Git ${activeOp.label} is currently in progress.`)
    err('Finish or abort that operation manually before updating. This updater never runs git reset or git stash.')
    err('UPDATE BLOCKED — Git operation in progress.')
    return { exitCode: 1, status: 'blocked', reason: 'git-op-in-progress' }
  }

  // Check HEAD commit, local branch, and configured upstream.
  const headCheck = runGit(realRoot, ['rev-parse', '--verify', 'HEAD^{commit}'], { env })
  if (headCheck.status !== 0) {
    err('✗ This Git repository has no commits on HEAD yet.')
    err('UPDATE BLOCKED — Unborn HEAD cannot be fast-forwarded.')
    return { exitCode: 1, status: 'blocked', reason: 'unborn-head' }
  }

  const branchResult = runGit(realRoot, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { env })
  if (branchResult.status !== 0 || !branchResult.stdout.trim()) {
    err('✗ HEAD is detached (not on a local branch).')
    err('Switch to a local branch with a configured upstream tracking branch before updating.')
    err('UPDATE BLOCKED — Detached HEAD.')
    return { exitCode: 1, status: 'blocked', reason: 'detached-head' }
  }
  const branch = branchResult.stdout.trim()

  const upstreamShortResult = runGit(realRoot, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { env })
  const upstreamFullResult = runGit(realRoot, ['rev-parse', '--symbolic-full-name', '@{u}'], { env })
  const remoteResult = runGit(realRoot, ['config', '--get', `branch.${branch}.remote`], { env })
  if (
    upstreamShortResult.status !== 0
    || upstreamFullResult.status !== 0
    || remoteResult.status !== 0
    || !remoteResult.stdout.trim()
  ) {
    err(`✗ Branch '${branch}' has no configured upstream tracking branch.`)
    err(`Configure an upstream first (for example: git branch --set-upstream-to=<remote>/${branch}) and retry.`)
    err('UPDATE BLOCKED — No configured upstream.')
    return { exitCode: 1, status: 'blocked', reason: 'no-upstream' }
  }
  const upstreamName = upstreamShortResult.stdout.trim()
  const upstreamFullRef = upstreamFullResult.stdout.trim()
  const remoteName = remoteResult.stdout.trim()
  log(`✓ Branch '${branch}' tracks '${upstreamName}'`)

  // Reject dirty working tree, staged changes, untracked files, or skip-worktree/assume-unchanged flags.
  const statusResult = runGit(
    realRoot,
    ['status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none', '-z'],
    { env },
  )
  if (statusResult.status !== 0) {
    err(`✗ Could not inspect working tree status: ${gitErrorText(statusResult)}`)
    err('UPDATE FAILED — Git status check failed.')
    return { exitCode: 1, status: 'failed', reason: 'status-failed' }
  }

  const dirtyEntries = parseStatusZ(statusResult.stdout)
  if (dirtyEntries.length > 0) {
    const modified = dirtyEntries.filter(entry => entry.status !== '??')
    const untracked = dirtyEntries.filter(entry => entry.status === '??')
    err('✗ Working tree has uncommitted or untracked changes:')
    if (modified.length > 0) {
      err('  Modified / staged:')
      for (const line of formatList(modified.map(entry => `${entry.status} ${entry.path}`))) err(`  ${line}`)
    }
    if (untracked.length > 0) {
      err('  Untracked files:')
      for (const line of formatList(untracked.map(entry => entry.path))) err(`  ${line}`)
    }
    err('Commit, move, or back up your local changes before updating. This updater never runs git reset, git stash, or git push.')
    err('UPDATE BLOCKED — Working tree is dirty.')
    return { exitCode: 1, status: 'blocked', reason: 'dirty' }
  }

  const lsFilesResult = runGit(realRoot, ['ls-files', '-v', '-z'], { env })
  if (lsFilesResult.status !== 0) {
    err(`✗ Could not inspect tracked index flags: ${gitErrorText(lsFilesResult)}`)
    err('UPDATE FAILED — Git index check failed.')
    return { exitCode: 1, status: 'failed', reason: 'index-check-failed' }
  }
  const maskedEntries = parseLsFilesVerboseZ(lsFilesResult.stdout)
  if (maskedEntries.length > 0) {
    err('✗ Tracked files have skip-worktree or assume-unchanged flags set:')
    for (const line of formatList(maskedEntries.map(entry => `${entry.tag === 'S' ? 'skip-worktree' : 'assume-unchanged'}: ${entry.path}`))) {
      err(line)
    }
    err('Clear those flags and commit or back up any local edits before updating.')
    err('UPDATE BLOCKED — Masked local file flags detected.')
    return { exitCode: 1, status: 'blocked', reason: 'masked-files' }
  }

  log('✓ Working tree is clean')

  // Fetch configured upstream remote (unless tracking a local branch on remote ".").
  if (remoteName === '.') {
    log(`✓ Upstream '${upstreamName}' is a local branch (no remote fetch required)`)
  } else {
    log(`Fetching '${remoteName}'…`)
    const fetchResult = runGit(realRoot, ['fetch', '--', remoteName], { timeout: 120_000, env })
    if (fetchResult.status !== 0) {
      err(`✗ Failed to fetch from '${remoteName}': ${gitErrorText(fetchResult)}`)
      err('Check your network connection, remote URL, or credentials and retry.')
      err('UPDATE FAILED — Fetch failed.')
      return { exitCode: 1, status: 'failed', reason: 'fetch-failed' }
    }
    log(`✓ Fetched '${remoteName}'`)
  }

  const headShaResult = runGit(realRoot, ['rev-parse', '--verify', 'HEAD^{commit}'], { env })
  const upstreamShaResult = runGit(realRoot, ['rev-parse', '--verify', `${upstreamFullRef}^{commit}`], { env })
  if (headShaResult.status !== 0 || upstreamShaResult.status !== 0) {
    err(`✗ Could not resolve upstream ref '${upstreamName}' after fetch: ${gitErrorText(upstreamShaResult)}`)
    err('UPDATE FAILED — Upstream ref could not be resolved.')
    return { exitCode: 1, status: 'failed', reason: 'upstream-missing' }
  }
  const headSha = headShaResult.stdout.trim()
  const upstreamSha = upstreamShaResult.stdout.trim()
  const headShort = headSha.slice(0, 7)
  const upstreamShort = upstreamSha.slice(0, 7)

  const countsResult = runGit(realRoot, ['rev-list', '--left-right', '--count', `${headSha}...${upstreamSha}`], { env })
  if (countsResult.status !== 0) {
    err(`✗ Could not compare HEAD with '${upstreamName}': ${gitErrorText(countsResult)}`)
    err('UPDATE FAILED — Commit comparison failed.')
    return { exitCode: 1, status: 'failed', reason: 'rev-list-failed' }
  }
  const [aheadStr, behindStr] = countsResult.stdout.trim().split(/\s+/)
  const ahead = Number.parseInt(aheadStr, 10)
  const behind = Number.parseInt(behindStr, 10)
  if (!Number.isFinite(ahead) || !Number.isFinite(behind)) {
    err(`✗ Unexpected commit count output from Git: ${countsResult.stdout.trim()}`)
    err('UPDATE FAILED — Could not parse ahead/behind counts.')
    return { exitCode: 1, status: 'failed', reason: 'rev-list-parse' }
  }

  if (ahead === 0 && behind === 0) {
    log(`✓ Already at ${headShort} (${upstreamName})`)
    log('UP TO DATE — Already on the latest upstream commit.')
    return { exitCode: 0, status: 'up-to-date', ahead, behind, headSha, upstreamSha }
  }

  if (ahead > 0 && behind === 0) {
    log(`✓ Branch '${branch}' (${headShort}) already contains '${upstreamName}' (${upstreamShort})`)
    log(`UP TO DATE — Local branch is ${ahead} commit(s) ahead of '${upstreamName}' (0 behind). Local commits were preserved and nothing was pushed.`)
    return { exitCode: 0, status: 'ahead', ahead, behind, headSha, upstreamSha }
  }

  if (ahead > 0 && behind > 0) {
    const mergeBase = runGit(realRoot, ['merge-base', headSha, upstreamSha], { env })
    const unrelated = mergeBase.status !== 0
    if (unrelated) {
      err(`✗ Branch '${branch}' (${headShort}) and '${upstreamName}' (${upstreamShort}) have unrelated histories.`)
    } else {
      err(`✗ Branch '${branch}' (${headShort}) has diverged from '${upstreamName}' (${upstreamShort}): ${ahead} commit(s) ahead and ${behind} commit(s) behind.`)
    }
    err('Fast-forward update is not possible. This updater never runs git reset, git stash, git rebase, or git push.')
    err(`Inspect the difference with: git log --oneline --left-right --graph ${headShort}...${upstreamShort}`)
    err('UPDATE BLOCKED — Local and upstream branches have diverged.')
    return { exitCode: 1, status: 'blocked', reason: 'diverged', ahead, behind, headSha, upstreamSha }
  }

  // ahead === 0 && behind > 0: check for collisions with ignored/local user material before touching the working tree.
  log(`Checking ${behind} incoming commit(s) against local and ignored material…`)
  let diffSummary
  try {
    diffSummary = findIncomingLocalCollisions(realRoot, headSha, upstreamSha, env)
  } catch (error) {
    err(`✗ ${error.message}`)
    err('UPDATE FAILED — Could not audit incoming file changes.')
    return { exitCode: 1, status: 'failed', reason: 'audit-failed' }
  }

  if (diffSummary.collisions.length > 0) {
    err('✗ Incoming update would overwrite or collide with existing local/ignored user material:')
    for (const line of formatList(diffSummary.collisions.map(item => `${item.localPath} (${item.reason})`))) {
      err(line)
    }
    err('Protected local folders such as projects/, exports/, modules/, and presets/ were not touched.')
    err('Move, rename, or back up the conflicting local paths before retrying.')
    err('UPDATE BLOCKED — Local or ignored user material would be overwritten.')
    return {
      exitCode: 1,
      status: 'blocked',
      reason: 'ignored-collision',
      collisions: diffSummary.collisions,
      ahead,
      behind,
      headSha,
      upstreamSha,
    }
  }

  log('✓ Incoming changes do not collide with local or ignored files')

  const logResult = runGit(realRoot, ['log', '--oneline', '-n', '10', `${headSha}..${upstreamSha}`], { env })
  const commitLines = logResult.status === 0
    ? logResult.stdout.trim().split(/\r?\n/).filter(Boolean)
    : []

  if (commitLines.length > 0) {
    log(`Incoming commits (${headShort}..${upstreamShort}, ${behind} total):`)
    for (const line of commitLines) log(`  ${line}`)
    if (behind > commitLines.length) {
      log(`  ... and ${behind - commitLines.length} more commit(s)`)
    }
  }

  if (checkOnly) {
    log(`UPDATE AVAILABLE — ${behind} commit(s) ready to fast-forward from '${upstreamName}' (${headShort}..${upstreamShort}).`)
    log(`Run \`${launcher} --run update\` to apply the update.`)
    return { exitCode: 0, status: 'update-available', ahead, behind, headSha, upstreamSha }
  }

  log(`Fast-forwarding '${branch}' to '${upstreamName}' (${upstreamShort})…`)
  const mergeResult = runGit(realRoot, ['-c', 'merge.ff=only', 'merge', '--ff-only', '--', upstreamSha], { env })
  if (mergeResult.status !== 0) {
    err(`✗ Fast-forward merge failed: ${gitErrorText(mergeResult)}`)
    err('No reset or stash was performed.')
    err('UPDATE FAILED — Fast-forward merge could not be completed.')
    return { exitCode: 1, status: 'failed', reason: 'merge-failed' }
  }

  log(`✓ Fast-forwarded '${branch}' from ${headShort} to ${upstreamShort} (${behind} commit(s))`)
  log(`UPDATED — Fast-forward update complete. Run \`${launcher} --check\` to verify local tools.`)
  return { exitCode: 0, status: 'updated', ahead, behind, headSha, upstreamSha }
}

function isMainModule() {
  if (!process.argv[1]) return false
  return samePath(process.argv[1], fileURLToPath(import.meta.url))
}

if (isMainModule()) {
  const parsed = parseArgs(process.argv.slice(2))
  if (!parsed.ok) {
    console.error(parsed.error)
    console.error(formatUsage())
    process.exit(2)
  }
  if (parsed.help) {
    console.log(formatUsage())
    process.exit(0)
  }
  const result = runUpdate({ checkOnly: parsed.checkOnly })
  process.exitCode = result.exitCode
}
