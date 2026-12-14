import QRCode from 'qrcode'

const navy = '#082e5c'
const teal = '#00817e'
const family = '"Plus Jakarta Sans Variable"'

function label(ctx, value, y, size, color = navy, weight = 800) {
  ctx.font = weight + ' ' + size + 'px ' + family
  ctx.fillStyle = color
  ctx.fillText(value, 1200, y)
}

// Fit two lines at a word boundary, including unbroken names and accented text.
function eventName(ctx, name) {
  const chars = Array.from(name)
  for (let size = 120; size >= 32; size -= 2) {
    ctx.font = '800 ' + size + 'px ' + family
    const fits = text => ctx.measureText(text).width <= 2050
    if (fits(name)) return label(ctx, name, 574, size, teal)
    const splits = chars.map((_, i) => i).filter(i => i && (chars[i] === ' ' || size <= 56))
    splits.sort((a, b) => Math.abs(a - chars.length / 2) - Math.abs(b - chars.length / 2))
    for (const index of splits) {
      const first = chars.slice(0, index).join('').trim()
      const second = chars.slice(index).join('').trim()
      if (fits(first) && fits(second)) {
        label(ctx, first, 540 - size * .27, size, teal)
        label(ctx, second, 540 + size, size, teal)
        return
      }
    }
  }
}

function decoration(ctx) {
  ctx.save()
  ctx.lineCap = 'round'
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < 5; i++) {
      ctx.beginPath()
      ctx.moveTo(-40, 410 - i * 57)
      ctx.bezierCurveTo(220, 366 - i * 57, 105, 80 - i * 39, 520 - i * 70, -30)
      ctx.strokeStyle = ['#09bfb1', '#9adeda', '#c9e1f4', '#2479ac', navy][i]
      ctx.lineWidth = i === 4 ? 27 : 12
      ctx.stroke()
    }
    ctx.translate(2400, 3200)
    ctx.rotate(Math.PI)
  }
  ctx.restore()
}

function code(ctx, url) {
  const matrix = QRCode.create(url, {errorCorrectionLevel: 'M'}).modules
  // Whole pixels per module and at least four clear modules on every side.
  const pitch = Math.floor(1540 / (matrix.size + 8))
  const offset = Math.floor(pitch * matrix.size / 2)
  ctx.fillStyle = '#061c35'
  for (let row = 0; row < matrix.size; row++) {
    for (let col = 0; col < matrix.size; col++) {
      if (matrix.get(row, col)) ctx.fillRect(1200 - offset + col * pitch, 1790 - offset + row * pitch, pitch, pitch)
    }
  }
  ctx.save()
  ctx.translate(1200, 1790)
  ctx.lineWidth = 24
  ctx.lineCap = 'round'
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = i % 2 ? '#00669c' : '#00b7aa'
    ctx.beginPath()
    ctx.moveTo(-780, -567)
    ctx.arcTo(-780, -780, -567, -780, 91)
    ctx.lineTo(-567, -780)
    ctx.stroke()
    ctx.rotate(Math.PI / 2)
  }
  ctx.restore()
}

export async function guestPoster(name, url) {
  const logo = new Image()
  logo.src = '/brand/tap-momentos.svg'
  await Promise.all([logo.decode(), ...[600, 800].map(weight => document.fonts.load(weight + ' 100px ' + family, name + 'Sua foto no telão'))])
  const canvas = document.createElement('canvas')
  canvas.width = 2400
  canvas.height = 3200
  const ctx = canvas.getContext('2d', {alpha: false})
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 2400, 3200)
  ctx.textAlign = 'center'
  decoration(ctx)
  ctx.drawImage(logo, 678.5, 170, 1043, 157.5)
  eventName(ctx, name)
  label(ctx, 'Sua foto no telão', 864, 209)
  code(ctx, url)
  label(ctx, 'Aponte a câmera do celular', 2800, 108)
  label(ctx, 'para o QR Code e envie sua foto.', 2952, 100, navy, 600)
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob)
    else reject(new Error('PNG indisponível'))
  }, 'image/png'))
}
