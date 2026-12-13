import type { MusicTrack } from './musicLibraryApi.ts'
export type PlaybackMode = 'sequence' | 'loop' | 'single' | 'shuffle'

// When the playing item is absent, gap is the position its successor occupies.
export interface QueueCursor {
  gap?: number
  priority?: string
}
export function removeQueued(
  list: MusicTrack[],
  current: string | undefined,
  cursor: QueueCursor,
  id: string,
) {
  const index = list.findIndex((t) => t.id === id)
  if (index < 0) return { list, cursor }
  let gap = cursor.gap
  if (id === current) gap = index
  else if (gap !== undefined && index < gap) gap--
  return {
    list: list.filter((t) => t.id !== id),
    cursor: { gap, priority: cursor.priority === id ? undefined : cursor.priority },
  }
}
export function enqueueNext(
  list: MusicTrack[],
  current: string | undefined,
  cursor: QueueCursor,
  item: MusicTrack,
) {
  if (item.id === current) return { list, cursor }
  const removed = removeQueued(list, current, cursor, item.id)
  const next = removed.cursor.gap ?? removed.list.findIndex((t) => t.id === current) + 1
  const ordered = [...removed.list]
  ordered.splice(next, 0, item)
  return { list: ordered, cursor: { gap: removed.cursor.gap, priority: item.id } }
}
export function pickTrack(
  list: MusicTrack[],
  current: MusicTrack | undefined,
  cursor: QueueCursor,
  mode: PlaybackMode,
  offset: number,
  automatic: boolean,
  random = Math.random(),
) {
  if (automatic && mode === 'single') return current
  if (!list.length) return
  if (offset > 0 && cursor.priority) {
    const preferred = list.find((t) => t.id === cursor.priority)
    if (preferred) return preferred
  }
  if (mode === 'shuffle') {
    const choices = list.filter((t) => t.id !== current?.id)
    return choices[Math.floor(random * choices.length)] || list[0]
  }
  const index = list.findIndex((t) => t.id === current?.id)
  const next =
    index < 0 && cursor.gap !== undefined ? cursor.gap + offset - (offset > 0 ? 1 : 0) : index + offset
  if (mode === 'loop' || mode === 'single') return list[(next + list.length) % list.length]
  return list[next]
}
