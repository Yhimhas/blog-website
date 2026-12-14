<script setup lang="ts">
import SiteIcon from '../components/SiteIcon.vue'
import { RouterLink } from 'vue-router'
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { blogApi, type PublicPost } from '../blogApi'
const recent = ref<PublicPost[]>([]),
  loading = ref(true),
  error = ref('')
let request: AbortController | undefined
async function load() {
  request?.abort()
  const c = new AbortController()
  request = c
  loading.value = true
  error.value = ''
  try {
    const result = await blogApi.posts(new URLSearchParams({ page: '1', pageSize: '3' }), c.signal)
    if (!c.signal.aborted) recent.value = result.data
  } catch (e) {
    if (!c.signal.aborted) error.value = e instanceof Error ? e.message : '最近文章暂时无法加载。'
  } finally {
    if (!c.signal.aborted) loading.value = false
  }
}
onMounted(() => void load())
onBeforeUnmount(() => request?.abort())
</script>
<template>
  <section id="home" class="hero">
    <div class="hero-copy">
      <div class="eyebrow">
        <SiteIcon class="small-cross" name="sparkle" /> A PERSONAL SPACE ON THE INTERNET
      </div>
      <h1>
        在代码与旋律之间，<br />记录<span class="outlined">正在发生</span>的生活<span class="accent-square"
          >.</span
        >
      </h1>
      <div class="hero-actions">
        <RouterLink class="primary-link" to="/blog">探索我的文字 <SiteIcon name="arrow" /></RouterLink
        ><RouterLink class="quiet-link" to="/music">听见日常 <SiteIcon name="arrow" /></RouterLink>
      </div>
      <div class="hero-footnote">
        <span>独立记录 / 持续生长</span><span>EST. 2026 <i>↘</i></span>
      </div>
    </div>
    <!-- <FieldProvider theme="dark" :paused="paused" class="hero-visual">
          <div class="visual-top"><span>FIELD / 001</span><span><b class="status-dot" /> EXPLORING</span></div>
          <div class="orbital-label">THOUGHTS IN ORBIT</div>
          <OrbitField variant="core" :density="1400" color="#bfc9b5" accent="#d4ef37" class="hero-orbit" />
          <div class="visual-caption"><span>让好奇心<br><strong>保持运行。</strong></span><span class="coordinate">PERSONAL / ARCHIVE<br>IDEAS · CODE · SOUND</span></div>
          <span class="visual-cross">+</span>
        </FieldProvider> -->
  </section>
  <div class="index-strip">
    <span><b>01—04</b> PERSONAL ARCHIVE</span><span>BUILD THINGS. COLLECT MOMENTS.</span
    ><RouterLink to="/blog">进入博客 <SiteIcon name="arrow" /></RouterLink>
  </div>
  <section class="home-recent">
    <header>
      <div class="eyebrow">LATEST NOTES</div>
      <h2>最近文章</h2>
    </header>
    <p v-if="loading" role="status">正在加载最近文章…</p>
    <p v-else-if="error" role="alert">{{ error }} <button @click="load">重试</button></p>
    <p v-else-if="!recent.length">还没有公开文章，先去音乐空间逛逛。</p>
    <div v-else class="recent-grid">
      <article v-for="post in recent" :key="post.id">
        <time :datetime="post.publishedAt">{{ new Date(post.publishedAt).toLocaleDateString('zh-CN') }}</time>
        <h3>
          <RouterLink :to="`/blog/${post.slug}`">{{ post.title }}</RouterLink>
        </h3>
        <p>{{ post.summary }}</p>
      </article>
    </div>
    <RouterLink to="/music" class="primary-link">进入音乐空间 <SiteIcon name="arrow" /></RouterLink>
  </section>
  <!-- <section id="about" class="about-section">
        <div>
          <div class="eyebrow">03 / BEHIND THE SCREEN</div>
          <h2>保持好奇。<br />慢慢构建，认真生活。</h2>
        </div>
        <div class="about-copy">
          <p>
            我是
            Lin，一个正在探索前端开发的人。这个小站是我的数字自留地：存放学到的知识、喜欢的音乐，以及不想忘记的瞬间。
          </p>
          <p>
            不追求一次完成所有事情，只希望每一次更新，都比上一次更接近自己的想法。
          </p>
          <div class="about-tags">
            <span>Vue 3</span><span>TypeScript</span><span>Music lover</span
            ><span>Lifelong learner</span>
          </div>
        </div>
      </section> -->
</template>
<style scoped>
.home-recent {
  padding: 48px 0;
}
.recent-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 24px;
  margin-bottom: 32px;
}
.recent-grid article {
  border-top: 1px solid #67744d;
  padding: 20px 0;
}
.recent-grid a {
  color: inherit;
}
time {
  opacity: 0.6;
  font-size: 12px;
}
h3 {
  font-size: 22px;
}
</style>
