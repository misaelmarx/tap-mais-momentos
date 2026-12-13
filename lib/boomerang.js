import { boomFps, maxBoomerang, maxFrames, maxTile, sheetColumns } from './event-options.mjs'

function jpeg(canvas, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
}


export function captureFrames(video, live, signal, progress) {
  const ratio = Math.min(1, maxTile / Math.max(video.videoWidth, video.videoHeight))
  const width = Math.max(2, Math.round(video.videoWidth * ratio))
  const height = Math.max(2, Math.round(video.videoHeight * ratio))
  const canvas = document.createElement('canvas')
  canvas.width = width * sheetColumns
  canvas.height = height * Math.ceil(maxFrames / sheetColumns)
  const context = canvas.getContext('2d', {alpha: false})
  return new Promise((resolve, reject) => {
    const start = performance.now()
    let frames = 0
    let callback
    const ended = () => finish()
    const failed = () => finish(new Error('A captura foi interrompida. Tente novamente.'))
    const timeout = setTimeout(live ? ended : failed, live ? 3000 : 12000)
    function finish(error) {
      clearTimeout(timeout)
      cancelAnimationFrame(callback)
      signal.removeEventListener('abort', failed)
      video.removeEventListener('ended', ended)
      video.removeEventListener('error', failed)
      video.pause()
      if (error) reject(error)
      else if (frames < 3) reject(new Error('Escolha um vídeo de pelo menos 0,3 segundo.'))
      else resolve({canvas, width, height, frames})
    }
    function sample() {
      const time = live ? (performance.now() - start) / 1000 : video.currentTime
      if (time >= 3 || video.ended) return finish()
      if (frames < maxFrames && video.readyState >= 2 && time + .005 >= frames / boomFps) {
        try {
          context.drawImage(video, (frames % sheetColumns) * width, Math.floor(frames / sheetColumns) * height, width, height)
        } catch {return failed()}
        frames++
        progress(Math.round(time / 3 * 100))
      }
      callback = requestAnimationFrame(sample)
    }
    signal.addEventListener('abort', failed, {once: true})
    video.addEventListener('ended', ended, {once: true})
    video.addEventListener('error', failed, {once: true})
    sample()
  })
}

function resizeSheet(canvas, width, height, frames, ratio) {
  const smallWidth = Math.max(2, Math.floor(width * ratio))
  const smallHeight = Math.max(2, Math.floor(height * ratio))
  const compact = document.createElement('canvas')
  const columns = Math.min(sheetColumns, frames)
  const rows = Math.ceil(frames / columns)
  compact.width = smallWidth * columns
  compact.height = smallHeight * rows
  compact.getContext('2d', {alpha: false}).drawImage(canvas, 0, 0, width * columns, height * rows,
    0, 0, compact.width, compact.height)
  return {canvas: compact, width: smallWidth, height: smallHeight}
}

export async function compressFrames({canvas, width, height, frames}) {
  const sheet = resizeSheet(canvas, width, height, frames, 1)
  for (const quality of [.78, .6, .43, .3]) {
    const result = await jpeg(sheet.canvas, quality)
    if (result?.size <= maxBoomerang) return {file: result, animation: [width, height, frames].join(',')}
  }
  const compact = resizeSheet(canvas, width, height, frames, .55)
  const result = await jpeg(compact.canvas, .55)
  if (result?.size <= maxBoomerang) return {file: result, animation: [compact.width, compact.height, frames].join(',')}
  throw new Error('O boomerang ficou grande demais. Experimente um clipe mais curto.')
}
