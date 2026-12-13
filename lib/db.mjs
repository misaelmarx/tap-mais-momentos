import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto'

let db
export const dataDirectory = () => resolve(process.env.TAP_DATA_DIR || '.tap-data')
export const random = (size = 24) => randomBytes(size).toString('base64url')
export const digest = value => createHash('sha256').update(value).digest('hex')
export const match = (a, b) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)))

export function passwordHash(password, salt = random()) {
  return salt + ':' + scryptSync(password, salt, 32).toString('hex')
}

export function verifyPassword(password, hash) {
  return hash && match(passwordHash(password, hash.split(':')[0]), hash)
}

export function database() {
  if (db) return db
  const dir = dataDirectory()
  mkdirSync(dir, {recursive: true, mode: 0o700})
  db = new DatabaseSync(resolve(dir, 'tap.sqlite'))
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('auto','review')),
      backdrop TEXT NOT NULL DEFAULT 'dark' CHECK(backdrop IN ('dark','blur')),
      seconds INTEGER NOT NULL DEFAULT 6, open INTEGER NOT NULL DEFAULT 1,
      password TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
      upload_key TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('visible','pending','removed')),
      created INTEGER NOT NULL, published INTEGER, photo BLOB NOT NULL, thumb BLOB NOT NULL,
      UNIQUE(event_id, upload_key)
    );
    CREATE INDEX IF NOT EXISTS photos_event ON photos(event_id, created);
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, scope TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS screen (
      event_id TEXT PRIMARY KEY REFERENCES events(id),
      photo_id TEXT, seen INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate (
      scope TEXT PRIMARY KEY, window INTEGER NOT NULL, attempts INTEGER NOT NULL
    );
  `)
  db.exec('BEGIN IMMEDIATE')
  try {
    extendTable('events', {
      layout: "TEXT NOT NULL DEFAULT 'single'", qr_position: "TEXT NOT NULL DEFAULT 'off'",
      qr_size: 'INTEGER NOT NULL DEFAULT 14', qr_label: "TEXT NOT NULL DEFAULT 'Envie sua foto'",
      ad_every: 'INTEGER NOT NULL DEFAULT 8', ad_seconds: 'INTEGER NOT NULL DEFAULT 5',
      challenges: "TEXT NOT NULL DEFAULT '[]'", highlight: 'TEXT',
    })
    extendTable('screen', {media_json: "TEXT NOT NULL DEFAULT '[]'", ad_id: 'TEXT'})
    extendTable('photos', {
      caption: "TEXT NOT NULL DEFAULT ''", challenge: "TEXT NOT NULL DEFAULT ''",
      kind: "TEXT NOT NULL DEFAULT 'photo'", frames: 'TEXT',
    })
    db.exec(`
      CREATE TABLE IF NOT EXISTS event_assets (
        id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
        kind TEXT NOT NULL CHECK(kind IN ('frame','ad')), label TEXT NOT NULL,
        content BLOB NOT NULL, created INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS event_assets_event ON event_assets(event_id, kind, created);
    `)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    db.close()
    db = undefined
    throw error
  }
  return db
}

function extendTable(table, columns) {
  const existing = new Set(db.prepare('PRAGMA table_info(' + table + ')').all().map(column => column.name))
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.has(name)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + definition)
  }
}

export const getEvent = id => database().prepare('SELECT * FROM events WHERE id = ?').get(id)

export function newEvent({name, date, mode, password = random(12)}, id = random(9)) {
  database().prepare('INSERT INTO events (id,name,date,mode,password,created) VALUES (?,?,?,?,?,?)')
    .run(id, name, date, mode, passwordHash(password), Date.now())
  return {id, password}
}

export function eventInfo(event) {
  const {id, name, date, mode, backdrop, seconds, open, layout, qr_position, qr_size, qr_label,
    ad_every, ad_seconds, challenges, highlight} = event
  return {id, name, date, mode, backdrop, seconds, open: Boolean(open), layout,
    qrPosition: qr_position, qrSize: qr_size, qrLabel: qr_label,
    adEvery: ad_every, adSeconds: ad_seconds, challenges: JSON.parse(challenges), highlight}
}

export function photoList(id, visibleOnly = false) {
  const filter = visibleOnly ? "AND status = 'visible'" : ''
  return database().prepare(`
    SELECT id, status, created, published, caption, challenge, kind, frames FROM photos WHERE event_id = ? ${filter} ORDER BY created DESC, rowid DESC
  `).all(id)
}

export function rateLimit(scope, limit, duration = 60_000) {
  const now = Date.now()
  const row = database().prepare(`
    INSERT INTO rate VALUES (?, ?, 1)
    ON CONFLICT(scope) DO UPDATE SET
    attempts = CASE WHEN window <= ? THEN 1 ELSE attempts + 1 END,
    window = CASE WHEN window <= ? THEN excluded.window ELSE window END
    RETURNING attempts
  `).get(scope, now, now - duration, now - duration)
  return row.attempts <= limit
}

export function auth(request, eventId) {
  const cookies = request.cookies
  const choices = [['tap_admin', 'admin']]
  if (eventId) choices.push(['tap_e_' + eventId, eventId])
  const lookup = database().prepare('SELECT scope FROM sessions WHERE token = ? AND expires > ?')
  for (const [key, scope] of choices) {
    const token = cookies.get(key)?.value
    if (token && lookup.get(digest(token), Date.now())?.scope === scope) return scope
  }
  return null
}

export function startSession(response, request, scope) {
  const token = random()
  const maxAge = 60 * 60 * 48
  const now = Date.now()
  database().prepare('DELETE FROM sessions WHERE expires <= ?').run(now)
  database().prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token), scope, now + maxAge * 1000)
  response.cookies.set(scope === 'admin' ? 'tap_admin' : 'tap_e_' + scope, token, {
    httpOnly: true, sameSite: 'lax', secure: isHttps(request), path: '/', maxAge,
  })
  return response
}

export function isHttps(request) {
  return request.nextUrl.protocol === 'https:' || process.env.TAP_PUBLIC_URL?.startsWith('https://')
}

export function stopSession(response, request, id) {
  const names = id ? ['tap_e_' + id] : request.cookies.getAll().map(({name}) => name).filter(
    name => name === 'tap_admin' || name.startsWith('tap_e_'),
  )
  for (const name of names) {
    const token = request.cookies.get(name)?.value
    if (token) database().prepare('DELETE FROM sessions WHERE token = ?').run(digest(token))
    response.cookies.set(name, '', {maxAge: 0, path: '/', httpOnly: true, sameSite: 'lax', secure: isHttps(request)})
  }
  return response
}

