import assert from 'node:assert/strict'
import test from 'node:test'
import { finish, workerAlerts } from './operations.mjs'
import { backupAlert, capacityAlert, probe, verifyRelease } from './check-site.mjs'

test('backoff, lock contention, stale snapshots and recovery', () => {
  let state = { polledAt: 1, heartbeat: 1 }
  for (const delay of [30, 60, 120, 300, 300]) {
    state = finish(state, 1, 1000)
    assert.equal(state.retryAt, 1000 + delay * 1000)
  }
  assert.deepEqual(workerAlerts(state, 601000), ['worker-stopped', 'release-overdue', 'repeated-failure'])
  state = finish(finish(state, 75, 2), 76, 3)
  assert.deepEqual([state.busy, state.stale, state.failures], [1, 1, 5])
  state = finish(state, 0, 4)
  assert.deepEqual(workerAlerts(state, 4), [])
  assert.equal(state.retryAt, 15004)
  assert.deepEqual(workerAlerts({ ...state, phase: 'building', startedAt: 1, timeoutMs: 300000 }, 360002), [
    'build-timeout',
  ])
})

test('backup integrity, freshness and capacity alarms clear on recovery', () => {
  assert.equal(backupAlert({ sha256: 'x' }, 'x', 31 * 3600000), 'backup-overdue')
  assert.equal(backupAlert({ sha256: 'x' }, 'y', 1), 'backup-corrupt')
  assert.equal(backupAlert({ sha256: 'x' }, 'x', 1), undefined)
  assert.deepEqual([79, 80, 90].map(capacityAlert), [undefined, 'disk-warning', 'disk-critical'])
})

test('old site stays available but cannot confirm the desired deployment', async () => {
  const origin = 'https://test.invalid'
  const receipt = { sourceId: 'one', revision: '1', appliedRevision: '1' }
  const manifest = { ...receipt, frontendBuildId: 'A', preview: false, origin }
  assert.equal(verifyRelease(manifest, receipt, 'A', origin), true)
  assert.equal(verifyRelease(manifest, receipt, 'B', origin), false)
  assert.equal(verifyRelease(manifest, { ...receipt, appliedRevision: '0' }, 'A', origin), false)
  const request = async (url) =>
    url.endsWith('seo-release.json')
      ? new Response('', { status: 404 })
      : new Response('<meta name="frontend-build-id" content="A"><script src="/assets/app.js"></script>')
  await probe(origin, 'A', request)
  await assert.rejects(probe(origin, 'B', request))
  await assert.rejects(
    probe(origin, 'A', (url) => (url.endsWith('.js') ? new Response('', { status: 404 }) : request(url))),
  )
})
