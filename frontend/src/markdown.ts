import MarkdownIt from 'markdown-it'

// API content and editor previews share the same renderer. Raw HTML is never enabled.
const markdown = new MarkdownIt({ html: false })
export interface MarkdownHeading {
  id: string
  text: string
  level: number
}
markdown.core.ruler.push('stable-heading-ids', (state) => {
  const used = new Set<string>(),
    headings: MarkdownHeading[] = []
  for (let i = 0; i < state.tokens.length; i++) {
    const token = state.tokens[i]!,
      inline = state.tokens[i + 1]
    if (token.type !== 'heading_open' || inline?.type !== 'inline') continue
    const text =
      (inline.children || [])
        .filter((t) => t.type === 'text' || t.type === 'code_inline' || t.type === 'image')
        .map((t) => t.content)
        .join('') || inline.content
    const base =
      'heading-' +
      (text
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80) || 'section')
    let id = base,
      n = 2
    while (used.has(id)) id = `${base}-${n++}`
    used.add(id)
    token.attrSet('id', id)
    headings.push({ id, text, level: Number(token.tag.slice(1)) })
  }
  state.env.headings = headings
})
export function renderMarkdownDocument(source: string) {
  const env: { headings: MarkdownHeading[] } = { headings: [] }
  return { html: markdown.render(source, env), headings: env.headings }
}
export const renderMarkdown = (source: string) => renderMarkdownDocument(source).html
