export const layouts = ['single', 'pair', 'grid', 'auto']
export const qrPositions = ['off', 'top-left', 'top-right', 'bottom-left', 'bottom-right']
export const maxCaption = 160
export const maxBoomerang = 1024 * 1024
export const boomFps = 10
export const maxFrames = 3 * boomFps
export const maxTile = 480
export const sheetColumns = 6

export function readBoomerang(value) {
  if (typeof value !== 'string' || !/^\d{1,3},\d{1,3},\d{1,2}$/.test(value)) return null
  const [width, height, frames] = value.split(',').map(Number)
  if (width < 2 || height < 2 || Math.max(width, height) > maxTile || frames < 3 || frames > maxFrames) return null
  return {width, height, frames}
}

export function eventOptions(options) {
  const {layout, qrPosition, qrSize, qrLabel, adEvery, adSeconds, challenges} = options
  if (!layouts.includes(layout) || !qrPositions.includes(qrPosition) || ![10, 14, 18, 22].includes(qrSize) ||
    typeof qrLabel !== 'string' || qrLabel.length > 42 ||
    !Number.isInteger(adEvery) || adEvery < 1 || adEvery > 50 || ![3, 5, 8, 10, 15].includes(adSeconds) ||
    !Array.isArray(challenges) || challenges.length > 6 ||
    challenges.some(text => typeof text !== 'string' || !text.trim() || text.length > 100)) return null
  return {layout, qrPosition, qrSize, qrLabel: qrLabel.trim(), adEvery, adSeconds, challenges: [...new Set(challenges.map(text => text.trim()))]}
}

