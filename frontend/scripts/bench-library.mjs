import { AsyncLocalStorage } from 'node:async_hooks'
import { setTimeout as wait } from 'node:timers/promises'
import { fetchVersionedMusicLibrary } from '../src/musicLibraryApi.ts'

const run = new AsyncLocalStorage()
globalThis.fetch = async (url, { signal }) => {
  const trial = run.getStore()
  trial.requests++
  trial.peak = Math.max(trial.peak, ++trial.active)
  try {
    await wait(trial.delay, undefined, { signal })
  } finally {
    trial.active--
  }
  const base = { provider: 'netease', title: 'sample', sourceUrl: 'https://music.163.com/' }
  const result = { libraryVersion: '1' }
  if (url.endsWith('/playlists'))
    return Response.json({ ...result, data: trial.sizes.map((_, i) => ({ ...base, id: String(i) })) })
  const index = Number(url.split('/')[5])
  const page = Number(new URL(url, 'https://test.invalid').searchParams.get('page'))
  const total = trial.sizes[index]
  const data = Array.from({ length: Math.min(50, total - (page - 1) * 50) }, (_, i) => ({
    ...base,
    id: String(page * 50 + i),
    availability: 'unknown',
  }))
  return Response.json({ ...result, data, pagination: { page, pageSize: 50, total } })
}
async function measure(sizes, delay) {
  const times = []
  let peak = 0,
    requests = 0
  for (let i = 0; i < 10; i++) {
    const trial = { sizes, delay, requests: 0, active: 0, peak: 0 }
    const start = performance.now()
    await run.run(trial, () => fetchVersionedMusicLibrary(AbortSignal.timeout(20000)))
    times.push(Math.round(performance.now() - start))
    requests = trial.requests
    peak = Math.max(peak, trial.peak)
  }
  times.sort((a, b) => a - b)
  console.log(
    JSON.stringify({
      sizes,
      delay,
      completed: times.length,
      medianMs: (times[4] + times[5]) / 2,
      maxMs: times[9],
      requests,
      peak,
    }),
  )
}
await Promise.all(
  [[51, 268], [2000], [2000, 2000]].flatMap((sizes) => [250, 600].map((delay) => measure(sizes, delay))),
)
