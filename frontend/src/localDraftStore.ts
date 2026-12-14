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
const storageKey = 'yhimhas:editor:drafts:v1'

type DraftStorage = Pick<Storage, 'getItem' | 'setItem'>

function isDraft(value: unknown): value is Draft {
  if (!value || typeof value !== 'object') return false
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
  return fields.every((field) => typeof (value as Record<string, unknown>)[field] === 'string')
}

// A failed read never hands a writer to the editor.
export function openDraftStore(storage: DraftStorage) {
  const raw = storage.getItem(storageKey)
  const data: unknown = raw === null ? [] : JSON.parse(raw)
  if (!Array.isArray(data) || !data.every(isDraft) || new Set(data.map((d) => d.id)).size !== data.length) {
    throw new Error('本地草稿字段缺失或 ID 重复')
  }
  let drafts: Draft[] = data
  function save(input: Draft) {
    const draft = { ...input, updated: new Date().toISOString() }
    const next = [draft, ...drafts.filter((d) => d.id !== draft.id)]
    storage.setItem(storageKey, JSON.stringify(next))
    drafts = next
    return drafts
  }
  return {
    get drafts() {
      return drafts
    },
    save,
  }
}
