import test from 'node:test'
import assert from 'node:assert/strict'
import { renderMarkdown, renderMarkdownDocument } from '../src/markdown.ts'
test('shared renderer produces stable collision-free Chinese anchors and escaped headings', () => {
  const source = '# 开始\n## Same\n## Same\n## Same-2\n## **粗体** `code`\n## <script>alert(1)</script>'
  const result = renderMarkdownDocument(source)
  assert.equal(result.html, renderMarkdown(source))
  const ids = result.headings.map((h) => h.id)
  assert.equal(ids.length, new Set(ids).size)
  assert.deepEqual(
    ids,
    renderMarkdownDocument(source).headings.map((h) => h.id),
  )
  assert.ok(result.html.includes('id="heading-开始"'))
  assert.doesNotMatch(result.html, /<script>/)
  assert.equal(result.headings[4].text, '粗体 code')
})
