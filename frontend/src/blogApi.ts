export interface Term {
  id: string
  slug: string
  name: string
}
export type TermKind = 'categories' | 'tags'
export interface SessionUser {
  id: string
  username: string
  role: 'user' | 'admin'
}
export interface PublicPost {
  id: string
  slug: string
  title: string
  summary: string
  category: Term | null
  tags: Term[]
  publishedAt: string
  updatedAt: string
}
export interface PostDetail extends PublicPost {
  contentMarkdown: string
  previous?: { slug: string; title: string } | null
  next?: { slug: string; title: string } | null
}
export interface PostInput {
  slug: string
  title: string
  summary: string
  contentMarkdown: string
  categoryId: string | null
  tagIds: string[]
}
export interface AdminPost extends PostInput {
  id: string
  status: 'draft' | 'published' | 'archived'
  version: number
  publishedAt: string | null
  createdAt: string
  updatedAt: string
  revision: (Omit<PostInput, 'slug'> & { updatedAt: string }) | null
}
export interface Page<T> {
  data: T[]
  pagination: { page: number; pageSize: number; total: number }
}
export interface SeoPublication {
  operations?: {
    expectedBuild: string
    currentBuild: string
    currentRevision: string
    phase: string
    heartbeat: number
    pendingSince: number
    failures: number
    busy: number
    stale: number
    alerts: string[]
  }
  sourceId: string
  revision: string
  appliedRevision: string
  lastAttemptAt: string | null
  publishedAt: string | null
  lastError: string
}
export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}
let csrf = ''
export { request as sessionRequest }
function validSeoPublication(value: unknown): value is SeoPublication {
  if (!value || typeof value !== 'object') return false
  const data = value as Partial<SeoPublication>
  const timestamp = (value: unknown) =>
    value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)))
  const ops = data.operations
  if (
    ops !== undefined &&
    (!ops ||
      typeof ops.expectedBuild !== 'string' ||
      typeof ops.currentBuild !== 'string' ||
      typeof ops.currentRevision !== 'string' ||
      !Number.isFinite(ops.pendingSince) ||
      !Array.isArray(ops.alerts) ||
      !ops.alerts.every((code) => typeof code === 'string'))
  )
    return false
  return (
    typeof data.sourceId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(data.sourceId) &&
    typeof data.revision === 'string' &&
    /^[1-9][0-9]{0,18}$/.test(data.revision) &&
    typeof data.appliedRevision === 'string' &&
    /^(0|[1-9][0-9]{0,18})$/.test(data.appliedRevision) &&
    BigInt(data.appliedRevision) <= BigInt(data.revision) &&
    timestamp(data.lastAttemptAt) &&
    timestamp(data.publishedAt) &&
    typeof data.lastError === 'string'
  )
}
async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' && csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接博客服务，请稍后重试。')
  }
  if (response.status === 204) return undefined as T
  if (response.status === 413)
    throw new ApiError(413, 'BODY_TOO_LARGE', '请求体过大，请缩短正文后重试。当前输入已保留。')
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401) csrf = ''
    throw new ApiError(
      response.status,
      payload?.error?.code || 'HTTP_ERROR',
      payload?.error?.message || '博客服务暂时不可用。',
    )
  }
  if (!payload || typeof payload !== 'object' || !('data' in payload))
    throw new ApiError(502, 'INVALID_RESPONSE', '博客服务返回了无效数据。')
  return payload as T
}
export const blogApi = {
  posts: (query: URLSearchParams, signal?: AbortSignal) =>
    request<Page<PublicPost>>(`/posts?${query}`, 'GET', undefined, signal),
  post: async (slug: string, signal?: AbortSignal) =>
    (await request<{ data: PostDetail }>(`/posts/${encodeURIComponent(slug)}`, 'GET', undefined, signal))
      .data,
  terms: async (kind: 'categories' | 'tags') => (await request<{ data: Term[] }>(`/${kind}`)).data,
  async session() {
    const result = await request<{ data: { user: SessionUser; csrfToken: string } }>('/session')
    csrf = result.data.csrfToken
    return result.data
  },
  async login(username: string, password: string) {
    csrf = ''
    await request('/session', 'POST', { username, password })
    return this.session()
  },
  async logout() {
    await request('/session/logout', 'POST', {})
    csrf = ''
  },
  adminPosts: (page: number, status: AdminPost['status'] | '' = '') =>
    request<Page<AdminPost>>(`/admin/posts?page=${page}&pageSize=20${status ? `&status=${status}` : ''}`),
  async seoPublication(signal?: AbortSignal) {
    const { data } = await request<{ data: unknown }>('/admin/seo', 'GET', undefined, signal)
    if (!validSeoPublication(data))
      throw new ApiError(502, 'INVALID_RESPONSE', '静态页面状态返回了无效数据。')
    return data
  },
  saveTerm: async (kind: TermKind, input: Omit<Term, 'id'>, id?: string) =>
    (
      await request<{ data: Term }>(
        `/admin/${kind}${id ? `/${encodeURIComponent(id)}` : ''}`,
        id ? 'PUT' : 'POST',
        input,
      )
    ).data,
  deleteTerm: (kind: TermKind, id: string) =>
    request<void>(`/admin/${kind}/${encodeURIComponent(id)}`, 'DELETE'),
  adminPost: async (id: string) =>
    (await request<{ data: AdminPost }>(`/admin/posts/${encodeURIComponent(id)}`)).data,
  create: async (input: PostInput) =>
    (await request<{ data: AdminPost }>('/admin/posts', 'POST', input)).data,
  update: async (id: string, version: number, input: Omit<PostInput, 'slug'>) =>
    (
      await request<{ data: AdminPost }>(`/admin/posts/${encodeURIComponent(id)}`, 'PATCH', {
        ...input,
        version,
      })
    ).data,
  publish: async (id: string, version: number) =>
    (
      await request<{ data: AdminPost }>(`/admin/posts/${encodeURIComponent(id)}/publish`, 'POST', {
        version,
      })
    ).data,
  archive: async (id: string, version: number) =>
    (
      await request<{ data: AdminPost }>(`/admin/posts/${encodeURIComponent(id)}/archive`, 'POST', {
        version,
      })
    ).data,
}
