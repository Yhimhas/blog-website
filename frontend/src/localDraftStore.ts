export type Draft = {
  id: string
  title: string
  slug: string
  published: string
  category: string
  summary: string
  tags: string
  body: string
  updated: string
}
export const draftStorageKey = 'yhimhas:editor:drafts:v1'
type DraftStorage = Pick<Storage, 'getItem' | 'setItem'>
const fields: (keyof Draft)[] = [
  'id',
  'title',
  'slug',
  'published',
  'category',
  'summary',
  'tags',
  'body',
  'updated',
]

function isDraft(value: unknown): value is Draft {
  if (!value || typeof value !== 'object') return false
  return fields.every((field) => typeof (value as Record<string, unknown>)[field] === 'string')
}

// Compare the whole opened version. Two edits may have the same millisecond timestamp.
export function sameDraft(a: Draft | undefined, b: Draft | undefined) {
  if (!a || !b) return a === b
  return fields.every((field) => a[field] === b[field])
}

export class DraftReadError extends Error {}

export function openDraftStore(storage: DraftStorage, locks: Pick<LockManager, 'request'>) {
  function read(): Draft[] {
    let data: unknown
    try {
      const raw = storage.getItem(draftStorageKey)
      data = raw === null ? [] : JSON.parse(raw)
    } catch (cause) {
      throw new DraftReadError('本地草稿无法读取或解析', { cause })
    }
    if (!Array.isArray(data) || !data.every(isDraft) || new Set(data.map((d) => d.id)).size !== data.length) {
      throw new DraftReadError('本地草稿字段缺失或 ID 重复')
    }
    return data
  }

  function save(input: Draft, original: Draft | undefined) {
    const snapshot = { ...input }
    // A storage event may still be queued. Always re-read and merge inside the same exclusive lock.
    return locks.request(draftStorageKey, () => {
      const latest = read()
      const current = latest.find((item) => item.id === snapshot.id)
      if (!sameDraft(current, original)) return { drafts: latest, saved: undefined }
      const saved = { ...snapshot, updated: new Date().toISOString() }
      const drafts = [saved, ...latest.filter((item) => item.id !== saved.id)]
      storage.setItem(draftStorageKey, JSON.stringify(drafts))
      return { drafts, saved }
    })
  }

  return { read, save }
}
