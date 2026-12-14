import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchMusicLibrary } from '../src/musicLibraryApi.ts'

const playlist = {
  id: 'netease:123',
  provider: 'netease',
  title: '测试歌单',
  sourceUrl: 'https://music.163.com/playlist?id=123',
  syncStatus: 'ready',
  syncedAt: '2026-10-02T00:00:00Z',
}
const rawTrack = (id) => ({
  id: `netease:${id}`,
  title: `song ${id}`,
  provider: 'netease',
  sourceUrl: `https://music.163.com/song?id=${id}`,
  availability: 'unknown',
})
function libraryMock(t, pages) {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/api/v1/music/playlists') return Response.json({ data: [playlist], libraryVersion: '1' })
    assert.ok(url.includes(encodeURIComponent(playlist.id)))
    const page = pages[requests++]
    assert.ok(page, 'no unexpected pagination request')
    return Response.json({
      ...page,
      pagination: { page: requests, pageSize: 50, ...page.pagination },
      libraryVersion: '1',
    })
  })
  return () => requests
}
const load = () => fetchMusicLibrary(new AbortController().signal)

test('reads all 265 tracks in order, keeping metadata availability unknown', async (t) => {
  const all = Array.from({ length: 265 }, (_, i) => rawTrack(i + 1))
  const pages = Array.from({ length: 6 }, (_, i) => ({
    data: all.slice(i * 50, (i + 1) * 50),
    pagination: { total: 265 },
  }))
  const requests = libraryMock(t, pages)
  const result = await load()
  assert.equal(requests(), 6)
  assert.deepEqual(
    result[0].tracks.map((track) => track.id),
    all.map((track) => track.id),
  )
  assert.ok(
    result[0].tracks.every((track) => track.availability === 'unknown' && track.playlistId === playlist.id),
  )
})

test('accepts an explicit complete empty playlist', async (t) => {
  libraryMock(t, [{ data: [], pagination: { total: 0 } }])
  const result = await load()
  assert.deepEqual(result[0].tracks, [])
  assert.equal(result[0].syncedAt, playlist.syncedAt)
})

test('rejects changed totals, duplicate IDs and excess rows without a partial library', async (t) => {
  const first = Array.from({ length: 50 }, (_, i) => rawTrack(i + 1))
  for (const [name, pages, message] of [
    ['wrong page', [{ data: [rawTrack(1)], pagination: { page: 2, total: 1 } }], /分页无效/],
    [
      'wrong playlist',
      [{ data: [{ ...rawTrack(1), playlistId: 'other' }], pagination: { total: 1 } }],
      /来源不符/,
    ],
    [
      'changed count',
      [
        { data: first, pagination: { total: 51 } },
        { data: [rawTrack(51)], pagination: { total: 52 } },
      ],
      /发生变化/,
    ],
    [
      'duplicate across pages',
      [
        { data: first, pagination: { total: 51 } },
        { data: [rawTrack(1)], pagination: { total: 51 } },
      ],
      /重复/,
    ],
    ['excess rows', [{ data: [rawTrack(1), rawTrack(2)], pagination: { total: 1 } }], /数量不一致/],
    [
      'missing page',
      [
        { data: [rawTrack(1)], pagination: { total: 2 } },
        { data: [], pagination: { total: 2 } },
      ],
      /未加载完整/,
    ],
    ['negative count', [{ data: [], pagination: { total: -1 } }], /分页无效/],
    ['excess count', [{ data: [], pagination: { total: 2001 } }], /分页无效/],
    [
      'wrong provider',
      [
        {
          data: [
            {
              ...rawTrack(1),
              provider: 'bilibili',
              sourceUrl: 'https://www.bilibili.com/video/BV1a4MS67Eey/',
            },
          ],
          pagination: { total: 1 },
        },
      ],
      /来源不符/,
    ],
  ]) {
    await t.test(name, async (t) => {
      libraryMock(t, pages)
      await assert.rejects(load(), message)
    })
  }
})

test('pages finish out of order under one global concurrency limit', async (t) => {
  let active = 0,
    peak = 0
  const sources = [playlist, { ...playlist, id: 'other' }]
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/playlists')) return Response.json({ data: sources, libraryVersion: '1' })
    const page = Number(new URL(url, 'https://example.test').searchParams.get('page'))
    peak = Math.max(peak, ++active)
    await new Promise((resolve) => setTimeout(resolve, page === 2 ? 20 : 1))
    active--
    const data = Array.from({ length: 50 }, (_, i) => rawTrack(i + 50 * (page - 1)))
    return Response.json({ data, pagination: { page, pageSize: 50, total: 200 }, libraryVersion: '1' })
  })
  const result = await load()
  assert.equal(peak, 3)
  assert.deepEqual(
    result.map((p) => p.id),
    sources.map((p) => p.id),
  )
  for (const p of result)
    assert.deepEqual(
      p.tracks.map((t) => t.id),
      Array.from({ length: 200 }, (_, i) => rawTrack(i).id),
    )
})
