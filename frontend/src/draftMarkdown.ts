import { stringify } from 'yaml'
import { loadPosts } from './content/library.ts'
import type { Draft } from './localDraftStore.ts'

export function draftMarkdown(editor: Draft, posts: readonly { slug: string }[]) {
  const source = `---\n${stringify({
    title: editor.title.trim(),
    slug: editor.slug.trim(),
    published: editor.published,
    category: editor.category.trim(),
    summary: editor.summary.trim(),
    tags: [
      ...new Set(
        editor.tags
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ],
  })}---\n\n${editor.body.trim()}\n`
  loadPosts({ 'draft.md': source })
  if (posts.some((p) => p.slug === editor.slug.trim()))
    throw new Error('slug 与已收录文章重复，请使用新的地址。')
  return source
}
