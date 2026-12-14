import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAdminBackup } from '../src/adminBackup.ts'

test('backup captures only editor fields, preserving versions, partial input and independent copies', () => {
  const article = {
    id: 'a',
    version: 7,
    slug: '',
    title: '草稿',
    summary: '',
    contentMarkdown: '##',
    categoryId: null,
    tagIds: ['t'],
  }
  const term = { kind: 'tags', id: null, name: '标签', slug: '' }
  const entry = { id: 't', name: '标签', slug: 'tag' }
  const exportedAt = '2026-12-14T00:00:00Z'
  const data = createAdminBackup({
    exportedAt,
    article: { ...article, password: 'private' },
    term: { ...term, csrfToken: 'private' },
    tags: [{ ...entry, secret: 'private' }],
    categories: [],
  })
  article.tagIds.push('new')
  assert.deepEqual(data, {
    schemaVersion: 1,
    exportedAt,
    article: { ...article, tagIds: ['t'] },
    term,
    tags: [entry],
    categories: [],
  })
})
