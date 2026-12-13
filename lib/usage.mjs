import { cpus, freemem, totalmem } from 'node:os'
import { readFile, readdir, stat, statfs } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { database, dataDirectory } from './db.mjs'

let previous
let usageCache
let pending
let installation

function hostLoad() {
  const host = cpus().reduce((sum, {times}) => {
    sum.idle += times.idle
    sum.total += Object.values(times).reduce((a, b) => a + b, 0)
    return sum
  }, {idle: 0, total: 0})
  const processCpu = process.cpuUsage()
  const now = performance.now()
  const base = previous
  previous = {host, processCpu, now}
  const elapsed = base && now - base.now
  const hostDelta = base && host.total - base.host.total
  return {
    host: hostDelta > 0 ? Math.round(100 * (1 - (host.idle - base.host.idle) / hostDelta)) : null,
    process: elapsed > 0 ? Math.round(((processCpu.user + processCpu.system) -
      (base.processCpu.user + base.processCpu.system)) / elapsed / 10) : null,
  }
}

async function directorySize(path, data) {
  if (path === data) return 0
  let total = 0
  for (const entry of await readdir(path, {withFileTypes: true})) {
    if (entry.name === '.git') continue
    const child = join(path, entry.name)
    if (entry.isDirectory()) total += await directorySize(child, data)
    if (entry.isFile()) total += (await stat(child)).size
  }
  return total
}

async function collect() {
  const dir = dataDirectory()
  const db = database()
  const events = db.prepare(`
    WITH submissions AS (
      SELECT event_id, COUNT(*) AS count, SUM(length(photo) + length(thumb)) AS bytes
      FROM photos GROUP BY event_id
    ), assets AS (
      SELECT event_id, SUM(length(content)) AS bytes FROM event_assets GROUP BY event_id
    )
    SELECT e.id, e.name, COALESCE(s.count, 0) AS count,
      COALESCE(s.bytes, 0) + COALESCE(a.bytes, 0) AS bytes
    FROM events e LEFT JOIN submissions s ON s.event_id=e.id LEFT JOIN assets a ON a.event_id=e.id
    ORDER BY bytes DESC, e.name
  `).all()
  const cpu = hostLoad()
  installation ||= {at: 0, value: null}
  if (Date.now() - installation.at > 600_000) {
    installation.at = Date.now()
    directorySize(resolve('.'), dir).then(value => {installation.value = value}).catch(() => {})
  }
  const [dataBytes, volume, memInfo] = await Promise.all([
    Promise.all(['tap.sqlite', 'tap.sqlite-wal', 'tap.sqlite-shm'].map(name =>
      stat(join(dir, name)).then(info => info.size).catch(() => 0))).then(sizes => sizes.reduce((a,b) => a+b, 0)),
    statfs(dir),
    readFile('/proc/meminfo','utf8').catch(() => ''),
  ])
  const available = /\bMemAvailable:\s+(\d+)/.exec(memInfo)
  return {
    at: Date.now(),
    events,
    app: {cpu: cpu.process, memory: process.memoryUsage().rss, data: dataBytes, installation: installation.value},
    host: {cpu: cpu.host, memory: totalmem() - (available ? Number(available[1]) * 1024 : freemem()),
      memoryTotal: totalmem(), storage: (volume.blocks - volume.bfree) * volume.bsize,
      storageTotal: volume.blocks * volume.bsize, storageFree: volume.bavail * volume.bsize},
  }
}

export async function storageUsage() {
  if (usageCache && Date.now() - usageCache.at < 12_000) return usageCache
  pending ||= collect().then(usage => (usageCache = usage)).finally(() => {pending = null})
  return pending
}

