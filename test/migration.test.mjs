import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { database, eventInfo, getEvent, photoList } from '../lib/db.mjs'

test('preserva os registros de uma instalação anterior ao adicionar os novos campos', () => {
  const directory = mkdtempSync(join(tmpdir(), 'tap-migration-'))
  process.env.TAP_DATA_DIR = directory
  try {
    const legacy = new DatabaseSync(join(directory, 'tap.sqlite'))
    legacy.exec(`
      CREATE TABLE events (id TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL,
        mode TEXT NOT NULL, backdrop TEXT NOT NULL DEFAULT 'dark', seconds INTEGER NOT NULL DEFAULT 6,
        open INTEGER NOT NULL DEFAULT 1, password TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE photos (id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id), upload_key TEXT NOT NULL,
        status TEXT NOT NULL, created INTEGER NOT NULL, published INTEGER, photo BLOB NOT NULL, thumb BLOB NOT NULL,
        UNIQUE(event_id, upload_key));
      CREATE TABLE screen (event_id TEXT PRIMARY KEY REFERENCES events(id), photo_id TEXT, seen INTEGER NOT NULL);
      INSERT INTO events VALUES ('old','Evento existente','2026-12-01','review','dark',6,1,'hash-anterior',10);
      INSERT INTO photos VALUES ('photo','old','key','visible',10,10,X'1234',X'12');
      INSERT INTO screen VALUES ('old','photo',10);
    `)
    legacy.close()
    const db = database()
    assert.deepEqual(eventInfo(getEvent('old')).challenges, [])
    assert.equal(eventInfo(getEvent('old')).layout, 'single')
    assert.equal(getEvent('old').password, 'hash-anterior')
    const [photo] = photoList('old', true)
    assert.equal(photo.kind, 'photo')
    assert.equal(photo.caption, '')
    assert.equal(db.prepare("SELECT length(photo) AS size FROM photos WHERE id='photo'").get().size, 2)
    assert.equal(db.prepare("SELECT media_json FROM screen WHERE event_id='old'").get().media_json, '[]')
    db.close()
  } finally {
    delete process.env.TAP_DATA_DIR
    rmSync(directory, {recursive: true, force: true})
  }
})

