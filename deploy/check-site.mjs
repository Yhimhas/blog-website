import { createHash } from 'node:crypto'
import { readlinkSync, createReadStream, readFileSync, readdirSync, statfsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { publish, readJSON, workerAlerts } from './operations.mjs'

export function backupAlert(meta, hash, age) {
  if (!meta || age > 30 * 3600000 || age < 0) return 'backup-overdue'
  if (meta.sha256 !== hash) return 'backup-corrupt'
}

async function latestBackup(dir, now) {
  const name = readdirSync(dir)
    .filter((n) => /^\d{8}T\d{6}Z-[\da-f]{6}\.json$/.test(n))
    .sort()
    .pop()
  if (!name) return 'backup-overdue'
  const meta = readJSON(join(dir, name))
  if (meta?.file !== name.replace('.json', '.dump')) return 'backup-corrupt'
  const path = join(dir, meta.file)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  const stat = statSync(path)
  if (stat.size !== meta.bytes) return 'backup-corrupt'
  return backupAlert(meta, hash.digest('hex'), now - stat.mtimeMs)
}

export function capacityAlert(percent) {
  return percent >= 90 ? 'disk-critical' : percent >= 80 ? 'disk-warning' : undefined
}

function bytes(path) {
  let size = 0
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name)
    if (entry.isDirectory()) size += bytes(child)
    if (entry.isFile()) size += statSync(child).size
  }
  return size
}

export function verifyRelease(manifest, receipt, id, origin) {
  return Boolean(
    id &&
    receipt?.sourceId &&
    receipt.revision &&
    !receipt.lastError &&
    manifest?.frontendBuildId === id &&
    manifest.origin === origin &&
    manifest.preview === false &&
    manifest.sourceId === receipt.sourceId &&
    manifest.revision === receipt.revision &&
    receipt.revision === receipt.appliedRevision,
  )
}

export async function probe(origin, build, request = fetch, files = []) {
  if (!origin.startsWith('https://') || new URL(origin).origin !== origin)
    throw Error('HTTPS origin required')
  async function get(path, status = 200) {
    const response = await request(origin + path, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
    if (response.status !== status) throw Error(path)
    return response
  }
  await get('/api/v1/ready')
  await get('/seo-release.json', 404)
  const resources = new Set(
    files.filter((name) => /^assets\/MusicView-[\w-]+\.(js|css)$/.test(name)).map((name) => '/' + name),
  )
  for (const page of ['/', '/music']) {
    const html = await (await get(page)).text()
    const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)]
    if (
      !build ||
      !html.includes('<meta name="frontend-build-id" content="' + build + '">') ||
      !refs.some((m) => m[1].endsWith('.js'))
    )
      throw Error(page)
    for (const match of refs) resources.add(match[1])
  }
  for (const path of resources) {
    const response = await get(path)
    if (
      response.headers.get('content-type')?.includes('text/html') ||
      !(await response.arrayBuffer()).byteLength
    )
      throw Error(path)
  }
}

async function main() {
  const {
    BLOG_SITE_DIR: site,
    BLOG_BACKUP_OUTPUT: backups,
    VITE_SITE_URL: origin,
    FRONTEND_BUILD_ID: id,
  } = process.env
  const now = Date.now()
  const worker = readJSON(join(site, 'operations/worker.json'))
  // Docker's current link is absolute inside the container mount namespace.
  let current = join(site, 'current')
  try {
    const target = readlinkSync(current)
    if (/^\/site\/releases\/[^/]+$/.test(target)) current = join(site, target.slice(6))
  } catch {
    /* A missing link fails the checks below. */
  }
  const manifest = readJSON(join(current, 'seo-release.json'))
  const alerts = workerAlerts(worker, now)
  const report = { checkedAt: now, alerts, usage: {} }
  const verify = process.argv.includes('--verify')
  if (verify && !verifyRelease(manifest, JSON.parse(readFileSync(0, 'utf8')), id, origin))
    alerts.push('receipt-mismatch')
  if (
    verify &&
    (worker?.expectedBuild !== id ||
      worker?.currentBuild !== id ||
      worker?.currentRevision !== manifest?.revision ||
      worker?.expectedSource !== manifest?.sourceId ||
      worker?.pendingSince ||
      worker?.result !== 'ok')
  )
    alerts.push('worker-unconfirmed')
  try {
    await probe(origin, verify ? id : manifest?.frontendBuildId, fetch, manifest?.files)
  } catch {
    alerts.push('site-unavailable')
  }
  try {
    const problem = await latestBackup(backups, Date.now())
    if (problem) alerts.push(problem)
  } catch {
    alerts.push('backup-unreadable')
  }
  for (const [name, dir] of Object.entries({ site, backups })) {
    try {
      const disk = statfsSync(dir)
      const percent = 100 * (1 - disk.bavail / disk.blocks)
      report.usage[name + 'Percent'] = +percent.toFixed(2)
      const warning = capacityAlert(percent)
      if (warning) alerts.push(name + '-' + warning)
    } catch {
      alerts.push(name + '-disk-unreadable')
    }
  }
  try {
    report.usage.backupBytes = bytes(backups)
    report.usage.assetBytes = bytes(join(site, 'assets'))
    const releases = join(site, 'releases')
    report.usage.releaseBytes = report.usage.incompleteBytes = 0
    for (const dir of readdirSync(releases, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue
      const path = join(releases, dir.name)
      const key = readJSON(join(path, 'seo-release.json')) ? 'releaseBytes' : 'incompleteBytes'
      report.usage[key] += bytes(path)
    }
  } catch {
    alerts.push('capacity-scan-failed')
  }
  console.log(JSON.stringify(report))
  publish(join(site, 'operations/check.json'), report)
  if (alerts.length) process.exitCode = 1
}

if (import.meta.main) await main()
