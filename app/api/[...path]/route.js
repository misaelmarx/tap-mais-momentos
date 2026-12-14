import { NextResponse } from 'next/server'
import sharp from 'sharp'
import QRCode from 'qrcode'
import { Zip, ZipPassThrough } from 'fflate'
import {
  auth, database, digest, eventInfo, getEvent, match, newEvent, photoList, random, rateLimit,
  startSession, stopSession, verifyPassword, passwordHash,
} from '../../../lib/db.mjs'
import { eventOptions, qrPositions, maxBoomerang, maxCaption, readBoomerang, sheetColumns } from '../../../lib/event-options.mjs'
import { storageUsage } from '../../../lib/usage.mjs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const maxUpload = 12 * 1024 * 1024
const eventLimit = 2000
const maxArtwork = 6 * 1024 * 1024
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

function validPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 256 && Boolean(password.trim())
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

function readTextHeader(request, name, max) {
  const value = decodeURIComponent(request.headers.get(name) || '').trim()
  if (value.length > max || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('Texto inválido.')
  return value
}

async function upload(request, event) {
  if (!event.open) return failure('Os envios deste evento estão encerrados.', 409)
  const key = request.headers.get('x-upload-id')
  if (!key || !/^[a-zA-Z0-9-]{20,64}$/.test(key)) return failure('Selecione a foto novamente.')
  const db = database()
  const find = db.prepare('SELECT id, status FROM photos WHERE event_id = ? AND upload_key = ?')
  const known = find.get(event.id, key)
  if (known) return json(known)
  const animation = request.headers.get('x-boomerang')
  const frames = animation === null ? null : readBoomerang(animation)
  if (animation !== null && !frames) return failure('Boomerang inválido.')
  const maxBytes = frames ? maxBoomerang : maxUpload
  const sizeError = frames ? 'O boomerang deve ter até 1 MB.' : 'A foto deve ter até 12 MB.'
  if (Number(request.headers.get('content-length')) > maxBytes) return failure(sizeError, 413)
  let caption, challenge
  try {
    caption = readTextHeader(request, 'x-caption', maxCaption)
    challenge = readTextHeader(request, 'x-challenge', 100)
  } catch (error) {return failure(error.message)}
  if (challenge && !JSON.parse(event.challenges).includes(challenge)) return failure('O desafio mudou. Escolha novamente.', 409)
  if (busyUploads.count >= 8) return failure('Muitos envios neste momento. Tente novamente em alguns segundos.', 429)
  if (!rateLimit('upload:' + event.id, 240)) return failure('Muitos envios neste evento. Tente novamente em instantes.', 429)
  busyUploads.count++
  const uploadMode = event.mode
  try {
    const bytes = await readBytes(request, maxBytes)
    const image = sharp(bytes, {limitInputPixels: 60_000_000})
    const metadata = await image.metadata()
    if (!['jpeg', 'png', 'webp', 'heif', 'avif'].includes(metadata.format)) {
      return failure('Envie uma foto em JPEG, PNG, WebP, AVIF ou HEIF.', 415)
    }
    let normalized, thumb
    if (frames) {
      const columns = Math.min(frames.frames, sheetColumns)
      const rows = Math.ceil(frames.frames / columns)
      if (metadata.format !== 'jpeg' || metadata.width !== columns * frames.width || metadata.height !== rows * frames.height) {
        return failure('Os quadros do boomerang não correspondem ao arquivo.', 422)
      }
      normalized = bytes
      thumb = await image.extract({left: 0, top: 0, width: frames.width, height: frames.height}).jpeg({quality: 76}).toBuffer()
    } else {
      normalized = await image.autoOrient().resize({
        width: 2160, height: 2160, fit: 'inside', withoutEnlargement: true,
      }).flatten({background: '#101726'}).jpeg({quality: 86, mozjpeg: true}).toBuffer()
      thumb = await sharp(normalized).resize({width: 480, height: 320, fit: 'inside', withoutEnlargement: true})
        .jpeg({quality: 76}).toBuffer()
    }
    const id = random(15)
    const status = uploadMode === 'auto' ? 'visible' : 'pending'
    const now = Date.now()
    const result = db.prepare(`
      INSERT INTO photos (id,event_id,upload_key,status,created,published,photo,thumb,caption,challenge,kind,frames)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT open FROM events WHERE id = ?) = 1
      AND (SELECT COUNT(*) FROM photos WHERE event_id = ?) < ?
      ON CONFLICT(event_id, upload_key) DO NOTHING
    `).run(id, event.id, key, status, now, status === 'visible' ? now : null, normalized, thumb, caption, challenge, frames ? 'boomerang' : 'photo', animation, event.id, event.id, eventLimit)
    if (result.changes) return json({id, status}, 201)
    const retry = find.get(event.id, key)
    if (retry) return json(retry)
    return failure(getEvent(event.id).open ? 'O evento atingiu o limite de fotos.' : 'Os envios foram encerrados.', 409)
  } catch (error) {
    if (error instanceof RangeError) return failure(sizeError, 413)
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
  const read = db.prepare('SELECT photo, thumb FROM photos WHERE event_id = ? AND id = ?')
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
      const media = read.get(event.id, entry.id)
      file.push(entry.kind === 'boomerang' ? media.thumb : media.photo, true)
      if (entry.kind === 'boomerang') {
        const name = 'boomerangs/' + String(index).padStart(4, '0')
        const sheet = new ZipPassThrough(name + '-quadros.jpg')
        archive.add(sheet)
        sheet.push(media.photo, true)
        const metadata = new ZipPassThrough(name + '.json')
        archive.add(metadata)
        metadata.push(Buffer.from(JSON.stringify(readBoomerang(entry.frames))), true)
      }
    },
    cancel() {archive.terminate()},
  })
  return new Response(stream, {headers: {
    'Content-Type': 'application/zip',
    'Content-Disposition': 'attachment; filename="tap-momentos-' + event.id + '.zip"',
    'Cache-Control': 'no-store',
  }})
}

function eventAssets(id) {
  return database().prepare('SELECT id, kind, label FROM event_assets WHERE event_id=? ORDER BY created, id').all(id)
}

async function addArtwork(request, id, kind) {
  if (!['frame', 'ad'].includes(kind)) return missing()
  let label
  try {label = readTextHeader(request, 'x-caption', 64)}
  catch (error) {return failure(error.message)}
  if (Number(request.headers.get('content-length')) > maxArtwork) return failure('O arquivo deve ter até 6 MB.', 413)
  if (busyUploads.count >= 8) return failure('Muitos envios neste momento. Tente novamente.', 429)
  busyUploads.count++
  let content
  try {
    const image = sharp(await readBytes(request, maxArtwork), {limitInputPixels: 24_000_000})
    const info = await image.metadata()
    if (kind === 'frame' && (!['png','webp'].includes(info.format) || !info.hasAlpha)) {
      return failure('Envie uma moldura PNG ou WebP com transparência.', 415)
    }
    if (kind === 'ad' && !['jpeg', 'png', 'webp', 'avif'].includes(info.format)) return failure('Envie um anúncio em imagem.', 415)
    content = await image.autoOrient().resize({width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true})
      .webp({quality: 86}).toBuffer()
  } catch (error) {
    return error instanceof RangeError ? failure('O arquivo deve ter até 6 MB.', 413) : failure('Imagem inválida.', 422)
  } finally {busyUploads.count--}
  const db = database()
  const asset = random(12)
  db.exec('BEGIN IMMEDIATE')
  try {
    if (kind === 'frame') db.prepare("DELETE FROM event_assets WHERE event_id=? AND kind='frame'").run(id)
    const result = db.prepare(`
      INSERT INTO event_assets (id,event_id,kind,label,content,created) SELECT ?,?,?,?,?,?
      WHERE (SELECT COUNT(*) FROM event_assets WHERE event_id=? AND kind=?) < 8
    `).run(asset, id, kind, label || (kind === 'frame' ? 'Moldura' : 'Publicidade'), content, Date.now(), id, kind)
    db.exec('COMMIT')
    return result.changes ? json({id: asset}, 201) : failure('Limite de 8 anúncios por evento.', 409)
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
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
  if (group === 'usage' && path.length === 1 && method === 'GET') {
    return auth(request) === 'admin' ? json(await storageUsage()) : forbidden()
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
      if (input.password && !validPassword(input.password)) return failure('A senha deve ter entre 8 e 256 caracteres.')
      return json(newEvent({...input, name, password: input.password || undefined}), 201)
    }
    return missing()
  }
  const event = /^[a-zA-Z0-9_-]{1,68}$/.test(id) && getEvent(id)
  if (!event) return missing()
  if (action === 'guest' && method === 'GET') {
    const {name, date, open, mode, challenges} = eventInfo(event)
    return json({id, name, date, open, mode, challenges})
  }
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
  if (action === 'art' && method === 'POST') return addArtwork(request, id, photoId)
  if (action === 'art' && method === 'GET') {
    const row = db.prepare('SELECT content FROM event_assets WHERE event_id=? AND id=?').get(id, photoId)
    return row ? new Response(row.content, {headers: {'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store'}}) : missing()
  }
  if (action === 'art' && method === 'DELETE') {
    const result = db.prepare('DELETE FROM event_assets WHERE event_id=? AND id=?').run(id, photoId)
    return result.changes ? json({ok: true}) : missing()
  }
  if (action === 'qr-position' && method === 'PATCH') {
    const {position} = await body(request)
    if (!qrPositions.includes(position)) return failure('Escolha uma posição válida para o QR Code.')
    db.prepare('UPDATE events SET qr_position=? WHERE id=?').run(position, id)
    return json({ok: true})
  }
  if (action === 'highlight' && method === 'PATCH') {
    const {photo} = await body(request)
    if (photo !== null && (typeof photo !== 'string' || !db.prepare(
      "SELECT 1 FROM photos WHERE event_id=? AND id=? AND status='visible'",
    ).get(id, photo))) return failure('Escolha uma imagem liberada para o telão.', 409)
    db.prepare('UPDATE events SET highlight=? WHERE id=?').run(photo, id)
    return json({ok: true})
  }

  if (!action && method === 'GET') {
    const screen = db.prepare('SELECT photo_id, seen, media_json, ad_id FROM screen WHERE event_id = ?').get(id)
    return json({
      event: eventInfo(event), admin: scope === 'admin', guestUrl: eventLink(request, id), photos: photoList(id), assets: eventAssets(id),
      live: screen && Date.now() - screen.seen < 12_000
        ? {photo_id: screen.photo_id, media: JSON.parse(screen.media_json), ad: screen.ad_id, seen: screen.seen}
        : null,
    })
  }
  if (action === 'qr' && method === 'GET') {
    const png = await QRCode.toBuffer(eventLink(request, id), {width: 680, margin: 3, errorCorrectionLevel: 'M'})
    return new Response(png, {headers: {'Content-Type': 'image/png', 'Cache-Control': 'private, no-cache'}})
  }
  if (action === 'archive' && method === 'GET') return album(event)
  if (action === 'screen' && method === 'GET') {
    const photos = photoList(id, true)
    const data = {event: eventInfo(event), photos, assets: eventAssets(id)}
    const etag = '"' + digest(JSON.stringify(data)) + '"'
    if (request.headers.get('if-none-match') === etag) return new Response(null, {status: 304, headers: {etag}})
    return NextResponse.json(data, {headers: {etag, 'Cache-Control': 'private, no-cache'}})
  }
  if (action === 'screen' && method === 'POST') {
    const {current, media, advertisement} = await body(request)
    const candidates = Array.isArray(media) ? media.slice(0,4) : [current]
    const find = db.prepare("SELECT 1 FROM photos WHERE event_id=? AND id=? AND status='visible'")
    const visible = [...new Set(candidates)].filter(photo => typeof photo === 'string' && find.get(id, photo))
    const ad = typeof advertisement === 'string' && db.prepare(
      "SELECT 1 FROM event_assets WHERE event_id=? AND id=? AND kind='ad'",
    ).get(id, advertisement) ? advertisement : null
    db.prepare(`
      INSERT INTO screen (event_id,photo_id,seen,media_json,ad_id) VALUES (?,?,?,?,?)
      ON CONFLICT(event_id) DO UPDATE SET photo_id=excluded.photo_id, seen=excluded.seen,
        media_json=excluded.media_json, ad_id=excluded.ad_id
    `).run(id, visible[0] || null, Date.now(), JSON.stringify(visible), ad)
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
    if (result.changes && status === 'removed') db.prepare('UPDATE events SET highlight=NULL WHERE id=? AND highlight=?').run(id, photoId)
    return result.changes ? json({ok: true}) : missing()
  }
  if (action === 'settings' && method === 'PATCH') {
    const input = await body(request)
    const {mode, backdrop, seconds, open} = input
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (input.name !== undefined && (!name || name.length > 100)) {
      return failure('Informe um nome de evento com até 100 caracteres.')
    }
    if (!['auto', 'review'].includes(mode) || !['dark', 'blur'].includes(backdrop) ||
        !duration.includes(seconds) || typeof open !== 'boolean') return failure('Revise as configurações.')
    const options = eventOptions({...eventInfo(event), ...input})
    if (!options) return failure('Revise as opções do telão e dos desafios.')
    db.prepare(`
      UPDATE events SET name=COALESCE(?, name), mode=?, backdrop=?, seconds=?, open=?, layout=?, qr_position=?, qr_size=?,
        qr_label=?, ad_every=?, ad_seconds=?, challenges=? WHERE id=?
    `).run(name || null, mode, backdrop, seconds, Number(open), options.layout, options.qrPosition, options.qrSize,
      options.qrLabel, options.adEvery, options.adSeconds, JSON.stringify(options.challenges), id)
    return json({ok: true})
  }
  if (action === 'operator' && method === 'POST' && scope === 'admin') {
    const input = await body(request)
    if (input.password !== undefined && !validPassword(input.password)) return failure('A senha deve ter entre 8 e 256 caracteres.')
    const password = input.password ?? random(12)
    const hash = passwordHash(password)
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('UPDATE events SET password=? WHERE id=?').run(hash, id)
      db.prepare('DELETE FROM sessions WHERE scope=?').run(id)
      db.exec('COMMIT')
      return json(input.password === undefined ? {password} : {ok: true})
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

