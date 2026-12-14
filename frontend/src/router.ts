import { createRouter, createWebHistory } from 'vue-router'
import { waitForPage } from './pageTransition'
import { authSession } from './authSession'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/login', component: () => import('./views/LoginView.vue'), meta: { title: '用户登录' } },
    { path: '/', component: () => import('./views/HomeView.vue'), meta: { title: '首页' } },
    { path: '/blog', component: () => import('./views/BlogView.vue'), meta: { title: '博客' } },
    {
      path: '/blog/:id',
      component: () => import('./views/ArticleView.vue'),
      props: true,
      meta: { title: '文章' },
    },
    { path: '/admin', component: () => import('./views/AdminView.vue'), meta: { title: '文章管理' } },
    {
      path: '/admin/music',
      component: () => import('./views/AdminMusicView.vue'),
      meta: { title: '音乐管理' },
    },
    { path: '/music', component: () => import('./views/MusicView.vue'), meta: { title: '音乐' } },
    {
      path: '/music/history',
      component: () => import('./views/MusicHistoryView.vue'),
      meta: { title: '推荐历史' },
    },
    { path: '/about', component: () => import('./views/AboutView.vue'), meta: { title: '关于' } },
    {
      path: '/admin/local',
      component: () => import('./views/LocalAdminView.vue'),
      meta: { title: '本地草稿' },
    },
    {
      path: '/:pathMatch(.*)*',
      component: () => import('./views/NotFoundView.vue'),
      meta: { title: '页面不存在' },
    },
  ],
  async scrollBehavior(to, from, savedPosition) {
    if (to.hash && !savedPosition && to.path === from.path) {
      try {
        return { el: decodeURIComponent(to.hash), top: 100, behavior: 'instant' }
      } catch {
        return false
      }
    }
    if (to.path === from.path) return savedPosition ? { ...savedPosition, behavior: 'instant' } : false
    if (from.matched.length) await waitForPage(to.path)
    // Ignore scroll requests superseded by rapid navigation.
    if (router.currentRoute.value.fullPath !== to.fullPath) return false
    // ArticleView scrolls after its asynchronous Markdown render.
    if (to.hash && !savedPosition && to.path.startsWith('/blog/')) return false
    if (to.hash && !savedPosition) {
      try {
        return { el: decodeURIComponent(to.hash), top: 100, behavior: 'instant' }
      } catch {
        return false
      }
    }
    return savedPosition ? { ...savedPosition, behavior: 'instant' } : { top: 0, behavior: 'instant' }
  },
})

router.beforeEach(async (to) => {
  if (to.path === '/admin' || to.path.startsWith('/admin/')) {
    try {
      await authSession.restore()
    } catch {
      return { path: '/login', query: { next: to.path } }
    }
    if (!authSession.isAdmin.value) return { path: '/login', query: { next: to.path } }
  }
})
