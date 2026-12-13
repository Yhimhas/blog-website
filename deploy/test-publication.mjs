import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readlinkSync } from 'node:fs'
import { probe, verifyRelease } from './check-site.mjs'
import { readJSON } from './operations.mjs'

const { VITE_SITE_URL: origin, SEO_CURRENT_LINK: current } = process.env
assert.equal(origin, 'https://127.0.0.1:18443')
const headers = { Origin: origin, 'Content-Type': 'application/json' }
async function request(path, method = 'GET', body, status = 200) {
  const response = await fetch(origin + '/api/v1' + path, { method, headers, body: JSON.stringify(body) })
  assert.equal(response.status, status, path)
  if (status === 413) return
  if (response.headers.has('set-cookie')) headers.Cookie = response.headers.get('set-cookie').split(';')[0]
  return (await response.json()).data
}
function release(id) {
  const env = { ...process.env, FRONTEND_BUILD_ID: id }
  execFileSync('seo-refresh', [], { env })
  const receipt = JSON.parse(execFileSync('seo-refresh', ['--status'], { env }))
  assert.ok(verifyRelease(readJSON(current + '/seo-release.json'), receipt, id, origin))
  console.log('release', id, receipt.appliedRevision)
}
await probe(origin, 'ci-A')
const first = readlinkSync(current)
// A failed frontend-only release must leave all old entry points available.
assert.throws(() => execFileSync('seo-refresh', [], {
  env: { ...process.env, FRONTEND_BUILD_ID: 'failed-test', SEO_API_ORIGIN: 'http://127.0.0.1:1' },
  stdio: 'pipe',
}), (error) => error.status === 1)
assert.equal(readlinkSync(current), first)
await probe(origin, 'ci-A')
release('ci-B')
assert.notEqual(readlinkSync(current), first)
const second = readlinkSync(current)
release('ci-B')
assert.equal(readlinkSync(current), second)
await probe(origin, 'ci-B')
await request('/session', 'POST', { username: 'quality', password: 'quality-test-only' })
headers['X-CSRF-Token'] = (await request('/session')).csrfToken
const markdown = '"\\'.repeat(100 * 1024)
assert.ok(JSON.stringify(markdown).length > 256 * 1024)
const input = {
  title: 'original',
  slug: 'smoke',
  summary: '',
  contentMarkdown: markdown,
  categoryId: null,
  tagIds: [],
}
const post = await request('/admin/posts', 'POST', input, 201)
const path = '/admin/posts/' + post.id
assert.equal(post.contentMarkdown, markdown)
const update = (contentMarkdown) => ({ version: post.version, contentMarkdown })
await request(path, 'PATCH', update('x'.repeat(2 * 1024 * 1024)), 413)
await request(path + '/publish', 'POST', update('x'.repeat(300 * 1024)), 413)
const draft = await request(path, 'PATCH', update(markdown.slice(2)))
const live = await request(path + '/publish', 'POST', { version: draft.version })
const revision = await request(path, 'PATCH', {
  version: live.version,
  title: 'revised',
  contentMarkdown: 'updated',
})
assert.equal((await request('/posts/smoke')).title, 'original')
const next = await request(path + '/publish', 'POST', { version: revision.version })
release('ci-B')
const article = origin + '/blog/smoke'
assert.match(await (await fetch(article)).text(), /revised/)
await request(path + '/archive', 'POST', { version: next.version })
release('ci-A')
assert.equal((await fetch(article)).status, 404)
await probe(origin, 'ci-A')
console.log('HTTPS publish, revision isolation, archive, rollback and body limits passed')
