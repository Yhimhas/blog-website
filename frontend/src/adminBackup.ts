import type { PostInput, Term, TermKind } from './blogApi.ts'

interface BackupInput {
  exportedAt: string
  article: (PostInput & { id: string | null; version: number | null }) | null
  term: (Pick<Term, 'name' | 'slug'> & { id: string | null; kind: TermKind }) | null
  categories: Term[]
  tags: Term[]
}

function copyTerm({ id, name, slug }: Term) {
  return { id, name, slug }
}

export function createAdminBackup({ exportedAt, article, term, categories, tags }: BackupInput) {
  return {
    schemaVersion: 1,
    exportedAt,
    article: article
      ? {
          id: article.id,
          version: article.version,
          slug: article.slug,
          title: article.title,
          summary: article.summary,
          contentMarkdown: article.contentMarkdown,
          categoryId: article.categoryId,
          tagIds: [...article.tagIds],
        }
      : null,
    term: term ? { kind: term.kind, id: term.id, name: term.name, slug: term.slug } : null,
    categories: categories.map(copyTerm),
    tags: tags.map(copyTerm),
  }
}
