import { ref } from 'vue'
import { musicAdminApi, type AdminMusicSource } from './musicAdminApi.ts'
export function useMusicSourceEditor(
  act: (fn: (signal: AbortSignal) => Promise<unknown>, message: string) => Promise<void>,
) {
  const editing = ref<{ id: string; version: number; displayName: string; minutes: number | '' } | null>(null)
  function edit(s: AdminMusicSource) {
    editing.value = {
      id: s.id,
      version: s.version,
      displayName: s.displayName || '',
      minutes: s.syncIntervalSeconds / 60,
    }
  }
  async function save() {
    const d = editing.value
    if (!d || d.minutes === '') return
    const { displayName, minutes } = d
    await act(async (signal) => {
      await musicAdminApi.patch(
        d.id,
        {
          version: d.version,
          displayName,
          syncIntervalSeconds: Math.round(minutes * 60),
        },
        signal,
      )
      if (!signal.aborted && editing.value === d) editing.value = null
    }, '来源配置已保存。')
  }
  return { editing, edit, save }
}
