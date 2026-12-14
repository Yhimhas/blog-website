import assert from 'node:assert/strict'
import { test } from 'node:test'
import { useAdminPostList } from '../src/useAdminPostList.ts'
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

test('changing status resets pagination and disappearing last page triggers just one correction', async (t) => {
  const calls = []
  const totals = [41, 41, 22, 22, 0]
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    return Response.json({
      data: [{ title: 'result ' + calls.length }],
      pagination: { total: totals.shift() },
    })
  })
  const list = useAdminPostList()
  await list.refreshList()
  await list.changePage(3)
  await list.refreshList()
  assert.equal(list.page.value, 2)
  assert.equal(list.total.value, 22)
  assert.equal(list.posts.value[0].title, 'result 4')
  await list.filterPosts('draft')
  assert.equal(list.page.value, 1)
  assert.equal(list.statusFilter.value, 'draft')
  assert.deepEqual(calls, [
    '/api/v1/admin/posts?page=1&pageSize=20',
    '/api/v1/admin/posts?page=3&pageSize=20',
    '/api/v1/admin/posts?page=3&pageSize=20',
    '/api/v1/admin/posts?page=2&pageSize=20',
    '/api/v1/admin/posts?page=1&pageSize=20&status=draft',
  ])
})
