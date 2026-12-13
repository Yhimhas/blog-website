import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { finish, publish, readJSON, workerAlerts } from './operations.mjs'

const current = process.env.SEO_CURRENT_LINK
const file = join(dirname(current), 'operations/worker.json')
mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
const expectedBuild = process.env.FRONTEND_BUILD_ID
const shutdown = new AbortController()
let child
let state = readJSON(file) || {}
if (state.expectedBuild !== expectedBuild) state = {}
if (state.result !== 'failed') state.retryAt = 0
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    shutdown.abort()
    child?.kill('SIGTERM')
  })
}

function record(change) {
  const manifest = readJSON(join(current, 'seo-release.json'))
  const now = Date.now()
  state = {
    ...state,
    ...change,
    heartbeat: now,
    expectedBuild,
    currentBuild: manifest?.frontendBuildId || '',
    currentRevision: manifest?.revision || '',
  }
  if (
    state.currentBuild !== expectedBuild ||
    state.currentRevision !== state.expectedRevision ||
    manifest?.sourceId !== state.expectedSource
  )
    state.pendingSince ||= now
  state.alerts = workerAlerts(state, now)
  publish(file, state)
  console.log(JSON.stringify({ event: 'seo-worker', ...state }))
}

while (!shutdown.signal.aborted) {
  if (!state.retryAt || Date.now() >= state.retryAt) {
    record({ phase: 'polling', polledAt: Date.now() })
    child = spawn(fileURLToPath(new URL('./bin/seo-refresh', import.meta.url)), ['--supervised'], {
      stdio: ['ignore', 'inherit', 'inherit', 'pipe'],
    })
    const exit = new Promise((resolve) => {
      child.on('error', (error) =>
        console.error(JSON.stringify({ event: 'seo-start-failed', message: error.message })),
      )
      child.once('close', resolve)
    })
    for await (const line of createInterface({ input: child.stdio[3] })) {
      console.log(line)
      const event = JSON.parse(line)
      if (event.msg === 'SEO timeout') state.timeoutMs = event.timeoutMs
      if (event.msg === 'SEO poll')
        record({ expectedRevision: event.revision, expectedSource: event.sourceId })
      if (event.msg === 'SEO build started') record({ phase: 'building', startedAt: Date.now() })
    }
    const code = await exit
    child = undefined
    if (shutdown.signal.aborted) break
    record(finish(state, code, Date.now()))
  } else record({})
  try {
    await sleep(Math.max(0, Math.min(15000, state.retryAt - Date.now())), undefined, {
      signal: shutdown.signal,
    })
  } catch (err) {
    if (!shutdown.signal.aborted) throw err
  }
}
