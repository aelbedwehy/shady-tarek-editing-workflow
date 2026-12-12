import { cpSync, existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const folders = ['projects', 'exports', 'inbox']

function inspect(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) inspect(path)
    else if (!entry.isFile()) throw new Error(`Move linked or special files manually: ${path}`)
  }
}

try {
  const next = realpathSync(process.argv[2])
  if (next === root || dirname(next) !== dirname(root)) throw new Error('Extract the new version beside this workspace')
  if (!['setup.sh', 'setup.cmd', 'scripts/setup.mjs', 'AGENTS.md'].every(file => lstatSync(join(next, file)).isFile())) {
    throw new Error('Not a workflow installation')
  }
  const selected = folders.filter(name => existsSync(join(root, name)))
  for (const name of selected) {
    const source = join(root, name)
    if (!lstatSync(source).isDirectory() || lstatSync(join(next, name), { throwIfNoEntry: false })) {
      throw new Error(`Expected a fresh destination and real source folder: ${name}`)
    }
    inspect(source)
  }
  for (const [index, name] of selected.entries()) {
    console.log(`[${index + 1}/${selected.length}] Copying ${name}…`)
    cpSync(join(root, name), join(next, name), { recursive: true, force: false, errorOnExist: true, preserveTimestamps: true })
  }
  console.log(`Original retained. Open ${next} and run setup. Verify project media paths before retiring the old folder.`)
} catch (error) {
  console.error(`Upgrade stopped. Original retained. ${error.message}`)
  process.exitCode = 1
}
