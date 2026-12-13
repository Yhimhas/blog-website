import { readFileSync, writeFileSync, renameSync } from 'node:fs'

export function readJSON(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

export function publish(path, state) {
  const stage = path + '.' + process.pid + '.tmp'
  writeFileSync(stage, JSON.stringify(state), { mode: 0o600 })
  renameSync(stage, path)
}

export function finish(state, code, now) {
  const result = code === 0 ? 'ok' : code === 75 ? 'busy' : code === 76 ? 'stale' : 'failed'
  const failures = result === 'ok' ? 0 : (state.failures || 0) + Number(result === 'failed')
  const delay = result === 'failed' ? [30, 60, 120, 300][Math.min(failures - 1, 3)] : 15
  return {
    ...state,
    result,
    failures,
    phase: 'idle',
    finishedAt: now,
    busy: (state.busy || 0) + Number(result === 'busy'),
    stale: (state.stale || 0) + Number(result === 'stale'),
    pendingSince: result === 'ok' ? 0 : state.pendingSince || state.polledAt || now,
    retryAt: now + delay * 1000,
  }
}

export function workerAlerts(state, now) {
  if (!state?.heartbeat) return ['worker-missing']
  const alerts = []
  if (state.phase === 'building') {
    if (now - state.startedAt > state.timeoutMs + 60000) alerts.push('build-timeout')
  } else if (now - state.heartbeat > 90000) alerts.push('worker-stopped')
  if (state.pendingSince && now - state.pendingSince >= 600000) alerts.push('release-overdue')
  if (state.failures >= 3) alerts.push('repeated-failure')
  return alerts
}
