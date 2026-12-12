import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const cookieArgs = []
if (args[0] === '--cookies') {
  const [, browser] = args.splice(0, 2)
  if (!['chrome', 'safari', 'firefox', 'edge'].includes(browser)) {
    console.error('Choose a supported browser: chrome, safari, firefox, edge.')
    process.exit(2)
  }
  cookieArgs.push('--cookies-from-browser', browser)
}
if (!args.length) {
  console.error('Usage: download-video [--cookies <browser>] <url> [url ...]')
  process.exit(2)
}

const output = join(homedir(), 'Downloads')
mkdirSync(output, { recursive: true })
const date = new Date().toISOString().slice(0, 10)
for (const value of args) {
  const url = URL.parse(value)
  const site = url?.hostname.match(/(?:^|\.)(tiktok|instagram)\.com$/)?.[1]
  if (!site || url.protocol !== 'https:' || url.username || url.password) {
    console.error(`Invalid TikTok or Instagram URL: ${value}`)
    process.exitCode = 1
    continue
  }
  const result = spawnSync(platform() === 'win32' ? 'yt-dlp.exe' : 'yt-dlp', [
    ...cookieArgs, '--no-playlist', '--restrict-filenames', '-S', 'res,vcodec:h264,acodec:aac',
    '--merge-output-format', 'mp4', '-P', output,
    '-o', `${date}-${site}-%(uploader|uploader_id|NA)s-%(id)s.%(ext)s`,
    '--print', 'after_move:filepath', '--', value,
  ], { stdio: 'inherit', windowsHide: true })
  if (result.status !== 0) {
    process.exitCode = 1
    if (result.error) console.error(result.error.message)
  }
}
