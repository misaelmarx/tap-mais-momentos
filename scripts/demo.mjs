import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import sharp from 'sharp'
import { database, getEvent, newEvent, random } from '../lib/db.mjs'
import { covers } from '../lib/covers.mjs'

process.env.TAP_DATA_DIR = process.env.TAP_DEMO_DATA_DIR || '.tap-data/demo'
process.env.TAP_DEMO = '1'
delete process.env.TAP_PUBLIC_URL
const db = database()
const events = [
  ['laura-miguel','Laura & Miguel','2026-12-12','review'],
  ['formatura-ana','Formatura da Ana','2026-12-11','auto'],
  ['noite-celebracao','Noite de Celebração','2026-12-10','review'],
]

for (const [id, name, date, mode] of events) {
  if (getEvent(id)) continue
  newEvent({name, date, mode}, id)
  const photo = await sharp(resolve('public' + covers[id])).jpeg({quality: 84}).toBuffer()
  const thumb = await sharp(photo).resize({width:480}).jpeg().toBuffer()
  const insert = db.prepare('INSERT INTO photos (id,event_id,upload_key,status,created,published,photo,thumb) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const now = Date.now()
  insert.run(random(15), id, random(15), 'visible', now, now, photo, thumb)
  if (mode === 'review') {
    const vertical = await sharp(photo).extract({left: 654, top: 0, width: 230, height: 341}).resize(640)
      .jpeg({quality: 90}).toBuffer()
    const preview = await sharp(vertical).resize({height: 320}).jpeg().toBuffer()
    insert.run(random(15), id, random(15), 'pending', now + 1, null, vertical, preview)
  }
}

const port = process.env.TAP_DEMO_PORT || '3000'
const entry = process.argv.includes('--production') ? 'start' : 'dev'
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', entry, '--hostname', '127.0.0.1', '--port', port], {
  env: {...process.env, TAP_PUBLIC_URL: ''}, stdio: 'inherit',
})
child.on('exit', code => {process.exitCode = code ?? 1})

