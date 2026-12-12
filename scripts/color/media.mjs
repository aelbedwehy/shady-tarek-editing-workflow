import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'

export async function digest(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

function run(tool, args, cwd) {
  const result = spawnSync(tool, ['-v', 'error', ...args], { cwd, maxBuffer: 8 * 1024 * 1024 })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr.toString() || `${tool} failed`)
  return result.stdout
}

export function probe(input) {
  const data = JSON.parse(run('ffprobe', ['-show_streams', '-show_format', '-of', 'json', input]))
  const video = data.streams.find(stream => stream.codec_type === 'video')
  if (!video) throw new Error(`No video: ${input}`)
  const [frames, seconds] = video.avg_frame_rate.split('/').map(Number)
  const duration = Number(video.duration ?? data.format.duration)
  const fps = frames / seconds
  if (![fps, duration].every(value => Number.isFinite(value) && value > 0)) throw new Error(`Unknown timing: ${input}`)
  const copyAudio = data.streams.every(stream => stream.codec_type !== 'audio' || stream.codec_name === 'aac')
  return { duration, fps, transfer: video.color_transfer, copyAudio }
}

function ffmpeg(dir, args) {
  return run('ffmpeg', ['-nostdin', '-n', ...args], dir)
}

export function sample(input, dir, time = 0, base = 'null') {
  const pixels = ffmpeg(dir, ['-ss', String(time), '-i', input, '-map', '0:v:0', '-frames:v', '1',
    '-vf', `${base},scale=96:96:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'])
  if (!pixels.length) throw new Error(`No frame at ${time}s: ${input}`)
  return pixels
}

export function compare(input, dir, scene, filters) {
  const graph = `[0:v:0]split[raw][src];[src]${filters}[graded];` +
    '[raw]format=rgb24[before];[graded]format=rgb24[after];' +
    '[before][after]hstack,scale=w=min(1800\\,iw):h=-2[out]'
  ffmpeg(dir, ['-ss', String(scene.time), '-i', input, '-filter_complex', graph,
    '-map', '[out]', '-frames:v', '1', '-update', '1', scene.image])
}

export function still(input, dir, time, name, base) {
  ffmpeg(dir, ['-ss', String(time), '-i', input, '-map', '0:v:0', '-frames:v', '1',
    '-vf', `${base},scale=512:512:force_original_aspect_ratio=decrease`, '-q:v', '3', '-update', '1', name])
}

export function render(input, dir, graphFile, output) {
  const audio = probe(input).copyAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k']
  ffmpeg(dir, ['-i', input, '-map', '0:v:0', '-map', '0:a?', '-/filter:v', graphFile,
    '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-fps_mode', 'passthrough',
    ...audio, '-movflags', '+faststart', output])
}
