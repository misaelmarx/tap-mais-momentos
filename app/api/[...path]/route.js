import { NextResponse } from 'next/server'
import sharp from 'sharp'
import QRCode from 'qrcode'
import { Zip, ZipPassThrough } from 'fflate'
import {
  auth, database, digest, eventInfo, getEvent, match, newEvent, photoList, random, rateLimit,
  startSession, stopSession, verifyPassword,
} from '../../../lib/db.mjs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const maxUpload = 12 * 1024 * 1024
const eventLimit = 2000
const busyUploads = {count: 0}
const json = (data, status = 200) => NextResponse.json(data, {status, headers: {'Cache-Control': 'no-store'}})
const failure = (error, status = 400) => json({error}, status)
const forbidden = () => failure('Entre para acessar esta área.', 401)
const missing = () => failure('Evento ou foto indisponível.', 404)
const duration = [3, 4, 5, 6, 8, 10, 12, 15]
function eventLink(request, id) {
  const host = request.headers.get('host')
  const requestOrigin = host && /^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d{1,5})?$/i.test(host)
    ? request.nextUrl.protocol + '//' + host : request.nextUrl.origin
  return (process.env.TAP_PUBLIC_URL || requestOrigin).replace(/\/$/, '') + '/e/' + id
}

function demoAvailable(request) {
  return process.env.TAP_DEMO === '1' &&
    !process.env.TAP_PUBLIC_URL && ['localhost', '127.0.0.1', '[::1]'].includes(request.nextUrl.hostname)
}

function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const parsed = new Date(date)
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date
}

async function readBytes(request, max) {
  const reader = request.body?.getReader()
  if (!reader) throw new Error('no body')
  const parts = []
  let size = 0
  for (;;) {
    const {done, value} = await reader.read()
    if (done) return Buffer.concat(parts, size)
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      throw new RangeError('body too large')
    }
    parts.push(value)
  }
}

async function body(request) {
  try {
    return JSON.parse((await readBytes(request, 8192)).toString('utf8')) ?? {}
  } catch {
    return {}
  }
}

async function upload(request, event) {
  if (!event.open) return failure('Os envios deste evento estão encerrados.', 409)
  const key = request.headers.get('x-upload-id')
  if (!key || !/^[a-zA-Z0-9-]{20,64}$/.test(key)) return failure('Selecione a foto novamente.')
  const db = database()
  const find = db.prepare('SELECT id, status FROM photos WHERE event_id = ? AND upload_key = ?')
  const known = find.get(event.id, key)
  if (known) return json(known)
  if (Number(request.headers.get('content-length')) > maxUpload) return failure('A foto deve ter até 12 MB.', 413)
  if (busyUploads.count >= 8) return failure('Muitos envios neste momento. Tente novamente em alguns segundos.', 429)
  if (!rateLimit('upload:' + event.id, 240)) return failure('Muitos envios neste evento. Tente novamente em instantes.', 429)
  busyUploads.count++
  const uploadMode = event.mode
  try {
    const bytes = await readBytes(request, maxUpload)
    const image = sharp(bytes, {limitInputPixels: 60_000_000})
    const metadata = await image.metadata()
    if (!['jpeg', 'png', 'webp', 'heif', 'avif'].includes(metadata.format)) {
      return failure('Envie uma foto em JPEG, PNG, WebP, AVIF ou HEIF.', 415)
    }
    const normalized = await image.autoOrient().resize({
      width: 2160, height: 2160, fit: 'inside', withoutEnlargement: true,
    }).flatten({background: '#101726'}).jpeg({quality: 86, mozjpeg: true}).toBuffer()
    const thumb = await sharp(normalized).resize({width: 480, height: 320, fit: 'inside', withoutEnlargement: true})
      .jpeg({quality: 76}).toBuffer()
    const id = random(15)
    const status = uploadMode === 'auto' ? 'visible' : 'pending'
    const now = Date.now()
    const result = db.prepare(`
      INSERT INTO photos (id,event_id,upload_key,status,created,published,photo,thumb)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT open FROM events WHERE id = ?) = 1
      AND (SELECT COUNT(*) FROM photos WHERE event_id = ?) < ?
      ON CONFLICT(event_id, upload_key) DO NOTHING
    `).run(id, event.id, key, status, now, status === 'visible' ? now : null, normalized, thumb, event.id, event.id, eventLimit)
    if (result.changes) return json({id, status}, 201)
    const retry = find.get(event.id, key)
    if (retry) return json(retry)
    return failure(getEvent(event.id).open ? 'O evento atingiu o limite de fotos.' : 'Os envios foram encerrados.', 409)
  } catch (error) {
    if (error instanceof RangeError) return failure('A foto deve ter até 12 MB.', 413)
    if (error?.code?.startsWith('ERR_SQLITE')) throw error
    return failure('Não foi possível ler essa imagem. Tente selecionar uma foto em JPEG ou PNG.', 422)
  } finally {
    busyUploads.count--
  }
}

function album(event) {
  const db = database()
  const photos = photoList(event.id)
  let index = 0
  const read = db.prepare('SELECT photo FROM photos WHERE event_id = ? AND id = ?')
  let archive
  const stream = new ReadableStream({
    start(controller) {
      archive = new Zip((error, chunk, final) => {
        if (error) controller.error(error)
        else {
          if (chunk.length) controller.enqueue(chunk)
          if (final) controller.close()
        }
      })
    },
    pull() {
      if (index === photos.length) {
        index++
        archive.end()
        return
      }
      const entry = photos[index++]
      if (!entry) return
      const file = new ZipPassThrough('foto-' + String(index).padStart(4, '0') + '.jpg')
      archive.add(file)
      file.push(read.get(event.id, entry.id).photo, true)
    },
    cancel() {archive.terminate()},
  })
  return new Response(stream, {headers: {
    'Content-Type': 'application/zip',
    'Content-Disposition': 'attachment; filename="tap-momentos-' + event.id + '.zip"',
    'Cache-Control': 'no-store',
  }})
}

async function route(request, context) {
  const {path} = await context.params
  const [group, id, action, photoId, variant] = path
  const method = request.method
  if (method !== 'GET') {
    const origin = request.headers.get('origin')
    const hosts = [process.env.TAP_PUBLIC_URL, request.nextUrl.origin, 'http://' + request.headers.get('host')]
      .filter(Boolean).map(value => value.replace(/\/$/, ''))
    if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && !hosts.includes(origin))) {
      return failure('Origem inválida.', 403)
    }
  }
  if (group === 'session' && path.length === 1) {
    if (method === 'GET') return json({admin: auth(request) === 'admin', demo: demoAvailable(request)})
    if (method === 'DELETE') return stopSession(json({ok: true}), request)
    if (method === 'POST') {
      const input = await body(request)
      if (input.demo && demoAvailable(request)) return startSession(json({ok: true}), request, 'admin')
      if (!rateLimit('admin-login', 20)) return failure('Muitas tentativas. Aguarde um minuto.', 429)
      const password = process.env.TAP_ADMIN_PASSWORD
      if (!password || password.length < 12) return failure('Configure a senha de administrador antes de entrar.', 503)
      if (typeof input.password !== 'string' || !match(input.password, password)) return failure('Senha incorreta.', 401)
      return startSession(json({ok: true}), request, 'admin')
    }
  }
  if (group !== 'events') return missing()
  const db = database()
  if (!id) {
    if (auth(request) !== 'admin') return forbidden()
    if (method === 'GET') {
      return json(db.prepare(`
        SELECT e.*, (SELECT COUNT(*) FROM photos p WHERE p.event_id=e.id) AS count
        FROM events e ORDER BY date DESC, created DESC
      `).all().map(e => ({...eventInfo(e), count: e.count})))
    }
    if (method === 'POST') {
      const input = await body(request)
      const name = typeof input.name === 'string' ? input.name.trim() : ''
      if (!name || name.length > 100 || !validDate(input.date) || !['auto', 'review'].includes(input.mode)) {
        return failure('Informe um nome, uma data válida e um modo de recebimento.')
      }
      return json(newEvent({...input, name}), 201)
    }
    return missing()
  }
  const event = /^[a-zA-Z0-9_-]{1,68}$/.test(id) && getEvent(id)
  if (!event) return missing()
  if (action === 'guest' && method === 'GET') return json(eventInfo(event))
  if (action === 'upload' && method === 'POST') return upload(request, event)

  if (action === 'login' && method === 'POST') {
    if (!rateLimit('event-login:' + id, 20)) return failure('Muitas tentativas. Aguarde um minuto.', 429)
    const {password} = await body(request)
    if (typeof password !== 'string' || !verifyPassword(password, event.password)) return failure('Senha incorreta.', 401)
    return startSession(json({ok: true}), request, id)
  }
  const scope = auth(request, id)
  if (!scope) return forbidden()
  if (action === 'logout' && method === 'DELETE') return stopSession(json({ok: true}), request, id)

  if (!action && method === 'GET') {
    const screen = db.prepare('SELECT photo_id, seen FROM screen WHERE event_id = ?').get(id)
    return json({
      event: eventInfo(event), admin: scope === 'admin', guestUrl: eventLink(request, id), photos: photoList(id),
      live: screen && Date.now() - screen.seen < 12_000 ? screen : null,
    })
  }
  if (action === 'qr' && method === 'GET') {
    const png = await QRCode.toBuffer(eventLink(request, id), {width: 680, margin: 3, errorCorrectionLevel: 'M'})
    return new Response(png, {headers: {'Content-Type': 'image/png', 'Cache-Control': 'private, no-cache'}})
  }
  if (action === 'archive' && method === 'GET') return album(event)
  if (action === 'screen' && method === 'GET') {
    const photos = photoList(id, true)
    const data = {event: eventInfo(event), photos}
    const etag = '"' + digest(JSON.stringify(data)) + '"'
    if (request.headers.get('if-none-match') === etag) return new Response(null, {status: 304, headers: {etag}})
    return NextResponse.json(data, {headers: {etag, 'Cache-Control': 'private, no-cache'}})
  }
  if (action === 'screen' && method === 'POST') {
    const {current} = await body(request)
    const visible = typeof current === 'string' && db.prepare(
      "SELECT id FROM photos WHERE event_id = ? AND id = ? AND status = 'visible'",
    ).get(id, current)
    db.prepare(`
      INSERT INTO screen VALUES (?, ?, ?)
      ON CONFLICT(event_id) DO UPDATE SET photo_id=excluded.photo_id, seen=excluded.seen
    `).run(id, visible ? current : null, Date.now())
    return new Response(null, {status: 204})
  }
  if (action === 'photo' && method === 'GET' && ['full', 'thumb'].includes(variant)) {
    const column = variant === 'thumb' ? 'thumb' : 'photo'
    const row = db.prepare('SELECT ' + column + ' AS image FROM photos WHERE event_id = ? AND id = ?').get(id, photoId)
    return row ? new Response(row.image, {headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store',
    }}) : missing()
  }
  if (action === 'photo' && method === 'PATCH' && photoId) {
    const {status} = await body(request)
    if (!['visible', 'removed'].includes(status)) return failure('Ação inválida.')
    const result = db.prepare(`
      UPDATE photos SET status=?, published=CASE WHEN status=? THEN published ELSE ? END
      WHERE id=? AND event_id=?
    `).run(status, status, status === 'visible' ? Date.now() : null, photoId, id)
    return result.changes ? json({ok: true}) : missing()
  }
  if (action === 'settings' && method === 'PATCH') {
    const {mode, backdrop, seconds, open} = await body(request)
    if (!['auto', 'review'].includes(mode) || !['dark', 'blur'].includes(backdrop) ||
        !duration.includes(seconds) || typeof open !== 'boolean') return failure('Revise as configurações.')
    db.prepare('UPDATE events SET mode=?, backdrop=?, seconds=?, open=? WHERE id=?')
      .run(mode, backdrop, seconds, Number(open), id)
    return json({ok: true})
  }
  if (action === 'operator' && method === 'POST' && scope === 'admin') {
    const {passwordHash} = await import('../../../lib/db.mjs')
    const password = random(12)
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('UPDATE events SET password=? WHERE id=?').run(passwordHash(password), id)
      db.prepare('DELETE FROM sessions WHERE scope=?').run(id)
      db.exec('COMMIT')
      return json({password})
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return missing()
}

async function handle(request, context) {
  try {
    return await route(request, context)
  } catch (error) {
    console.error(error)
    return failure('Algo deu errado. Tente novamente.', 500)
  }
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE }

