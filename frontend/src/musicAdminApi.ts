import { sessionRequest, type Page } from './blogApi.ts'
export interface AdminMusicSource {
  id: string
  provider: 'netease' | 'bilibili'
  title: string
  sourceUrl: string
  enabled: boolean
  version: number
  autoSyncEnabled: boolean
  syncIntervalSeconds: number
  syncStatus: string
  syncErrorCode: string | null
  syncedAt: string | null
  lastCheckedAt: string | null
  lastChangedAt: string | null
  nextSyncAt: string | null
  cooldownUntil: string | null
  consecutiveFailures: number
  displayName: string | null
  remoteTitle: string | null
  trackCount: number
  runId: string | null
}
export interface MusicSyncRun {
  runId: string
  sourceId: string
  status: string
  startedAt: string
  finishedAt: string | null
  triggerKind: string
  outcome: string | null
  errorCode: string | null
  addedCount: number
  removedCount: number
  updatedCount: number
  candidateCount: number
  sourceCount: number
  skippedCount: number
}
export interface MusicSourcePatch {
  version: number
  displayName?: string
  enabled?: boolean
  autoSyncEnabled?: boolean
  syncIntervalSeconds?: number
}
export const musicAdminApi = {
  status: async (signal?: AbortSignal) =>
    (
      await sessionRequest<{
        data: { syncEnabled: boolean; candidateChecksEnabled: boolean; heapBytes: number; goroutines: number }
      }>('/admin/music/status', 'GET', undefined, signal)
    ).data,
  sources: async (signal?: AbortSignal) =>
    (await sessionRequest<{ data: AdminMusicSource[] }>('/admin/music/playlists', 'GET', undefined, signal))
      .data,
  create: (url: string, displayName: string, signal?: AbortSignal) =>
    sessionRequest('/admin/music/playlists', 'POST', { url, displayName }, signal),
  patch: (id: string, p: MusicSourcePatch, signal?: AbortSignal) =>
    sessionRequest<void>(`/admin/music/playlists/${encodeURIComponent(id)}`, 'PATCH', p, signal),
  sync: async (id: string, signal?: AbortSignal) =>
    (
      await sessionRequest<{ data: { runId: string; status: string } }>(
        `/admin/music/playlists/${encodeURIComponent(id)}/sync`,
        'POST',
        {},
        signal,
      )
    ).data,
  run: async (id: string, signal?: AbortSignal) =>
    (
      await sessionRequest<{ data: MusicSyncRun }>(
        `/admin/music/sync-runs/${encodeURIComponent(id)}`,
        'GET',
        undefined,
        signal,
      )
    ).data,
  runs: (sourceId: string, page: number, signal?: AbortSignal) =>
    sessionRequest<Page<MusicSyncRun>>(
      `/admin/music/sync-runs?sourceId=${encodeURIComponent(sourceId)}&page=${page}&pageSize=10`,
      'GET',
      undefined,
      signal,
    ),
  fillEmpty: (reason: string, signal?: AbortSignal) =>
    sessionRequest<void>('/admin/music/recommendations/today/fill-empty', 'POST', { reason }, signal),
}
