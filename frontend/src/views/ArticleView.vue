<script setup lang="ts">
import SiteIcon from '../components/SiteIcon.vue'
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { blogApi, ApiError, type PostDetail } from '../blogApi'
import { renderMarkdownDocument } from '../markdown'
import { applySeo } from '../pageSeo'
import { articleSeo, routeSeo } from '../seo'
const route = useRoute()
const props = defineProps<{ id: string }>()
const post = ref<PostDetail>()
const loading = ref(true)
const error = ref('')
const missing = ref(false)
const retry = ref(0)
const documentContent = computed(() => renderMarkdownDocument(post.value?.contentMarkdown || ''))
const html = computed(() => documentContent.value.html)
const readingBody = ref<HTMLElement>(),
  progress = ref(0)
let frame = 0
function measure() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const el = readingBody.value
    if (!el) {
      progress.value = 0
      return
    }
    const rect = el.getBoundingClientRect()
    progress.value = Math.round(
      Math.max(0, Math.min(1, -rect.top / Math.max(1, rect.height - window.innerHeight))) * 100,
    )
  })
}
onMounted(() => {
  window.addEventListener('scroll', measure, { passive: true })
  window.addEventListener('resize', measure)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  window.removeEventListener('scroll', measure)
  window.removeEventListener('resize', measure)
})
watch(
  () => [props.id, retry.value],
  async (_, __, cleanup) => {
    const controller = new AbortController()
    cleanup(() => controller.abort())
    loading.value = true
    post.value = undefined
    error.value = ''
    missing.value = false
    try {
      const result = await blogApi.post(props.id, controller.signal)
      if (!controller.signal.aborted) {
        post.value = result
        if (route.path === `/blog/${encodeURIComponent(props.id)}`) applySeo(articleSeo(result))
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        missing.value = e instanceof ApiError && e.status === 404
        error.value = e instanceof Error ? e.message : '文章加载失败。'
        if (route.path === `/blog/${encodeURIComponent(props.id)}`) {
          applySeo({
            ...routeSeo(route.path),
            title: missing.value ? '文章不存在' : '文章暂时不可用',
            noindex: true,
          })
        }
      }
    } finally {
      if (!controller.signal.aborted) {
        loading.value = false
        await nextTick()
        if (!controller.signal.aborted && post.value) {
          if (route.hash) {
            try {
              const id = decodeURIComponent(route.hash.slice(1))
              document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'instant' })
            } catch {
              // A malformed URL fragment must not prevent reading progress updates.
            }
          }
          measure()
        }
      }
    }
  },
  { immediate: true },
)
</script>

<template>
  <section v-if="loading" class="article-page" role="status">正在加载文章…</section>
  <section v-else-if="error && !missing" class="article-page" role="alert">
    {{ error }} <button @click="retry++">重试</button>
  </section>
  <article v-else-if="post" class="article-page">
    <nav class="article-breadcrumb" aria-label="面包屑">
      <RouterLink to="/blog">博客</RouterLink><span aria-hidden="true"> / </span
      ><span>{{ post.category?.name || '未分类' }}</span>
    </nav>
    <header class="article-header">
      <div class="eyebrow">
        JOURNAL /
        <time :datetime="post.publishedAt">{{ new Date(post.publishedAt).toLocaleDateString('zh-CN') }}</time>
      </div>
      <h1>{{ post.title }}</h1>
      <div class="tags">
        <RouterLink v-for="tag in post.tags" :key="tag.id" :to="{ path: '/blog', query: { tag: tag.slug } }"
          ># {{ tag.name }}</RouterLink
        >
      </div>
    </header>
    <div
      class="reading-progress"
      role="progressbar"
      aria-label="阅读进度"
      :aria-valuenow="progress"
      aria-valuemin="0"
      aria-valuemax="100"
    >
      <span :style="{ width: `${progress}%` }" />
    </div>
    <nav v-if="documentContent.headings.length" class="article-toc" aria-label="文章目录">
      <details open>
        <summary>文章目录</summary>
        <ol>
          <li
            v-for="heading in documentContent.headings"
            :key="heading.id"
            :style="{ paddingLeft: `${Math.max(0, heading.level - 2) * 12}px` }"
          >
            <RouterLink :to="{ hash: `#${heading.id}` }">{{ heading.text }}</RouterLink>
          </li>
        </ol>
      </details>
    </nav>
    <div ref="readingBody" class="reading-body">
      <p class="reading-intro">{{ post.summary }}</p>
      <div class="markdown-body" v-html="html" />
    </div>
    <nav class="article-neighbors" aria-label="相邻文章">
      <RouterLink v-if="post.previous" :to="`/blog/${post.previous.slug}`"
        ><small>上一篇</small>{{ post.previous.title }}</RouterLink
      ><RouterLink v-if="post.next" :to="`/blog/${post.next.slug}`"
        ><small>下一篇</small>{{ post.next.title }}</RouterLink
      >
    </nav>
    <div class="article-end">
      <span>— END OF NOTE —</span
      ><RouterLink to="/blog" class="primary-link"><SiteIcon name="back" /> 返回文章列表</RouterLink>
    </div>
  </article>
  <section v-else class="not-found">
    <div class="eyebrow">404 / JOURNAL</div>
    <h1>这篇文章不存在</h1>
    <p>文章地址可能有误，去列表看看其他文字吧。</p>
    <RouterLink class="primary-link" to="/blog">返回文章列表 <SiteIcon name="arrow" /></RouterLink>
  </section>
</template>
<style scoped>
.article-toc {
  margin: 24px 0;
  padding: 20px;
  border: 1px solid #67744d;
}
.article-toc ol {
  padding-left: 20px;
}
.article-toc li {
  margin: 8px 0;
}
.article-toc a {
  color: inherit;
}
.reading-progress {
  position: sticky;
  top: 0;
  height: 3px;
  background: #ffffff20;
  z-index: 20;
}
.reading-progress span {
  display: block;
  height: 100%;
  background: #d4ef37;
}
.article-neighbors {
  display: flex;
  gap: 24px;
  justify-content: space-between;
  margin: 40px 0;
  flex-wrap: wrap;
}
.article-neighbors a {
  flex: 1;
  min-width: 200px;
  color: inherit;
  border-top: 1px solid #67744d;
  padding-top: 16px;
}
.article-neighbors small {
  display: block;
  opacity: 0.65;
  margin-bottom: 8px;
}
:deep(.markdown-body [id]) {
  scroll-margin-top: 100px;
}
</style>
