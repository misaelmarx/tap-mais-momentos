'use client'

import { useEffect, useRef } from 'react'
import { boomFps, sheetColumns } from '../lib/event-options.mjs'

export function Boomerang({src, frames, paused = false, className, label = 'Boomerang'}) {
  const canvas = useRef(null)
  const {width, height, frames: count} = frames
  useEffect(() => {
    const node = canvas.current
    const context = node.getContext('2d')
    const image = new window.Image()
    const columns = Math.min(count, sheetColumns)
    let animation
    image.onload = () => {
      let start
      let last
      function draw(now) {
        start ??= now
        const phase = paused ? 0 : Math.floor((now - start) * boomFps / 1000) % (count * 2 - 2)
        const index = phase < count ? phase : count * 2 - 2 - phase
        if (last !== index) {
          context.drawImage(image, (index % columns) * width, Math.floor(index / columns) * height, width, height,
            0, 0, width, height)
          last = index
        }
        if (!paused) animation = requestAnimationFrame(draw)
      }
      draw(performance.now())
    }
    image.src = src
    return () => {image.onload = null; cancelAnimationFrame(animation)}
  }, [src, width, height, count, paused])
  return <canvas ref={canvas} className={className} width={width} height={height} role="img" aria-label={label} />
}

