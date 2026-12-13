import { boomFps, maxBoomerang, maxFrames, maxTile, sheetColumns } from './event-options.mjs'

function loadVideo(video, source) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('O vídeo demorou para abrir. Tente um clipe menor.')), 8000)
    const ready = () => finish()
    const failed = () => finish(new Error('O navegador não conseguiu ler este vídeo.'))
    function finish(error) {
      clearTimeout(timeout)
      video.removeEventListener('loadeddata', ready)
      video.removeEventListener('error', failed)
      if (error) reject(error)
      else resolve()
    }
    video.addEventListener('loadeddata', ready, {once: true})
    video.addEventListener('error', failed, {once: true})
    video.src = source
  })
}

function jpeg(canvas, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
}

function captureFrames(video, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width * sheetColumns
  canvas.height = height * Math.ceil(maxFrames / sheetColumns)
  const context = canvas.getContext('2d', {alpha: false})
  return new Promise((resolve, reject) => {
    let frames = 0
    let callback
    let nextTime = 0
    let closed = false
    const timeout = setTimeout(() => finish(new Error('A leitura do vídeo foi interrompida. Tente novamente.')), 12_000)
    const ended = () => finish()
    const failed = () => finish(new Error('O navegador não conseguiu reproduzir este vídeo.'))

    function finish(error) {
      if (closed) return
      closed = true
      clearTimeout(timeout)
      cancelAnimationFrame(callback)
      video.removeEventListener('ended', ended)
      video.removeEventListener('error', failed)
      video.pause()
      if (error) reject(error)
      else resolve({canvas, frames})
    }

    function sample(time) {
      if (time >= 3 || frames >= maxFrames) return finish()
      if (time + .01 >= nextTime) {
        context.drawImage(video, (frames % sheetColumns) * width, Math.floor(frames / sheetColumns) * height, width, height)
        frames++
        nextTime += 1 / boomFps
      }
      callback = requestAnimationFrame(() => sample(video.currentTime))
    }

    video.addEventListener('ended', ended, {once: true})
    video.addEventListener('error', failed, {once: true})
    sample(0)
    video.play().catch(failed)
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

export async function makeBoomerang(file) {
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
  try {
    video.defaultMuted = true
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    await loadVideo(video, url)
    if (!video.videoWidth || !video.videoHeight) throw new Error('O arquivo não contém vídeo.')
    const ratio = Math.min(1, maxTile / Math.max(video.videoWidth, video.videoHeight))
    const width = Math.max(2, Math.round(video.videoWidth * ratio))
    const height = Math.max(2, Math.round(video.videoHeight * ratio))
    const {canvas, frames} = await captureFrames(video, width, height)
    if (frames < 3) throw new Error('Escolha um vídeo válido de pelo menos 0,3 segundo.')

    const sheet = resizeSheet(canvas, width, height, frames, 1)
    for (const quality of [.78, .6, .43, .3]) {
      const result = await jpeg(sheet.canvas, quality)
      if (result?.size <= maxBoomerang) return {file: result, animation: [width, height, frames].join(',')}
    }
    const compact = resizeSheet(canvas, width, height, frames, .55)
    const result = await jpeg(compact.canvas, .55)
    if (result?.size <= maxBoomerang) return {file: result, animation: [compact.width, compact.height, frames].join(',')}
    throw new Error('O boomerang ficou grande demais. Experimente um clipe mais curto.')
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

