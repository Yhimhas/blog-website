import { ref } from 'vue'
import { blogApi, type AdminPost } from './blogApi.ts'

export function useAdminPostList() {
  const posts = ref<AdminPost[]>([])
  const page = ref(1)
  const statusFilter = ref<AdminPost['status'] | ''>('')
  const total = ref(0)

  async function refreshList() {
    let result = await blogApi.adminPosts(page.value, statusFilter.value)
    const lastPage = Math.max(1, Math.ceil(result.pagination.total / 20))
    if (page.value > lastPage) {
      page.value = lastPage
      result = await blogApi.adminPosts(page.value, statusFilter.value)
    }
    posts.value = result.data
    total.value = result.pagination.total
  }

  function changePage(value: number) {
    page.value = value
    return refreshList()
  }
  function filterPosts(status: typeof statusFilter.value) {
    statusFilter.value = status
    return changePage(1)
  }
  return { posts, page, total, statusFilter, refreshList, changePage, filterPosts }
}
