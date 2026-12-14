import { ref, onMounted, onBeforeUnmount } from 'vue'
import { musicAdminApi, type AdminMusicSource, type MusicSyncRun } from './musicAdminApi.ts'
import { ApiError } from './blogApi.ts'
export function useMusicAdminStatus() {
  const loading = ref(true),
    error = ref(''),
    needsLogin = ref(false)
  const sources = ref<AdminMusicSource[]>([]),
    runs = ref<MusicSyncRun[]>([]),
    selected = ref(''),
    page = ref(1),
    total = ref(0)
  const systemStatus = ref<Awaited<ReturnType<typeof musicAdminApi.status>>>()
  let disposed = false,
    timer: ReturnType<typeof setTimeout> | undefined,
    request: AbortController | undefined
  function selectSource(id: string) {
    selected.value = id
    return changePage(1)
  }
  function changePage(next: number) {
    page.value = next
    return refresh()
  }
  async function refresh() {
    if (disposed) return
    clearTimeout(timer)
    request?.abort()
    const c = new AbortController()
    request = c
    try {
      const [data, history, system] = await Promise.all([
        musicAdminApi.sources(c.signal),
        musicAdminApi.runs(selected.value, page.value, c.signal),
        musicAdminApi.status(c.signal),
      ])
      if (disposed || c.signal.aborted) return
      sources.value = data
      runs.value = history.data
      systemStatus.value = system
      total.value = history.pagination.total
      needsLogin.value = false
      error.value = ''
    } catch (e) {
      if (!disposed && !c.signal.aborted) showError(e)
    } finally {
      if (!disposed && request === c) {
        loading.value = false
        if (!needsLogin.value)
          timer = setTimeout(() => void refresh(), sources.value.some((s) => s.runId) ? 2000 : 30000)
      }
    }
  }
  function showError(e: unknown) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) needsLogin.value = true
    error.value = e instanceof Error ? e.message : '操作失败，请稍后重试。'
  }
  onMounted(() => void refresh())
  onBeforeUnmount(() => {
    disposed = true
    clearTimeout(timer)
    request?.abort()
  })
  return {
    sources,
    runs,
    selected,
    selectSource,
    changePage,
    page,
    total,
    systemStatus,
    refresh,
    showError,
    loading,
    error,
    needsLogin,
  }
}
