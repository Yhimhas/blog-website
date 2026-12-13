import { ref, onScopeDispose } from 'vue'
import {
  fetchVersionedMusicLibrary,
  fetchMusicSources,
  MusicLibraryChanged,
  type MusicPlaylist,
} from './musicLibraryApi.ts'
export function useMusicLibrary() {
  const playlists = ref<MusicPlaylist[]>([]),
    status = ref('loading'),
    error = ref(''),
    refreshError = ref(''),
    refreshing = ref(false),
    updated = ref('')
  let request: AbortController | undefined,
    generation = 0,
    version = '',
    initialized = false,
    disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
  function schedule() {
    clearTimeout(timer)
    if (!disposed && typeof document !== 'undefined' && visible())
      timer = setTimeout(() => void reload(false), 60000)
  }
  async function reload(force = true) {
    if (disposed || !visible()) return
    clearTimeout(timer)
    const g = ++generation
    request?.abort()
    const c = new AbortController()
    request = c
    if (!initialized) {
      status.value = 'loading'
      error.value = ''
    } else refreshing.value = true
    const timeout = setTimeout(() => c.abort(), 20000)
    try {
      let sources = await fetchMusicSources(c.signal)
      c.signal.throwIfAborted()
      if (!force && initialized && sources.version === version) {
        if (
          sources.playlists.length !== playlists.value.length ||
          sources.playlists.some(
            (p, i) => p.id !== playlists.value[i]?.id || p.platform !== playlists.value[i]?.platform,
          )
        )
          throw Error('来源列表与曲库版本不一致')
        if (g !== generation) return
        const existing = new Map(playlists.value.map((p) => [p.id, p.tracks]))
        playlists.value = sources.playlists.map((p) => ({ ...p, tracks: existing.get(p.id) || [] }))
      } else {
        let data
        try {
          data = await fetchVersionedMusicLibrary(c.signal, sources)
        } catch (e) {
          if (!(e instanceof MusicLibraryChanged) || c.signal.aborted) throw e
          sources = await fetchMusicSources(c.signal)
          data = await fetchVersionedMusicLibrary(c.signal, sources)
        }
        if (g !== generation) return
        if (initialized && version && data.version !== version) updated.value = '曲库已更新'
        playlists.value = data.playlists
        version = data.version
        initialized = true
      }
      if (g !== generation) return
      status.value = playlists.value.some((p) => p.tracks.length) ? 'ready' : 'empty'
      error.value = ''
      refreshError.value = ''
    } catch {
      if (g !== generation) return
      if (initialized) refreshError.value = '更新检查暂时失败，已保留当前曲库。'
      else {
        status.value = 'error'
        error.value = '音乐库暂时无法加载，请重试。'
      }
    } finally {
      clearTimeout(timeout)
      if (g === generation) {
        refreshing.value = false
        request = undefined
        schedule()
      }
    }
  }
  function visibility() {
    if (!visible()) {
      clearTimeout(timer)
      ++generation
      request?.abort()
      request = undefined
      refreshing.value = false
    } else void reload(false)
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibility)
  void reload()
  onScopeDispose(() => {
    disposed = true
    ++generation
    clearTimeout(timer)
    request?.abort()
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibility)
  })
  return { playlists, status, error, reload, refreshing, refreshError, updated }
}
