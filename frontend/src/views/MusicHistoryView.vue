<script setup lang="ts">
import { ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { shanghaiDate } from '../musicDaily'
import { fetchRecommendationsForDate } from '../musicApi'
import type { MusicTrack } from '../musicLibraryApi'
import { useMusicPlayer } from '../useMusicPlayer'
const today = shanghaiDate(),
  dates = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(`${today}T12:00:00+08:00`)
    date.setUTCDate(date.getUTCDate() - i)
    return shanghaiDate(date)
  })
const selected = ref(today),
  items = ref<MusicTrack[]>([]),
  loading = ref(true),
  error = ref(''),
  retry = ref(0),
  player = useMusicPlayer()
watch(
  () => [selected.value, retry.value],
  async (_, __, cleanup) => {
    const c = new AbortController()
    cleanup(() => c.abort())
    loading.value = true
    error.value = ''
    items.value = []
    try {
      const result = await fetchRecommendationsForDate(selected.value, c.signal)
      if (!c.signal.aborted) items.value = result.items
    } catch (e) {
      if (!c.signal.aborted) error.value = e instanceof Error ? e.message : '加载失败'
    } finally {
      if (!c.signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)
</script>
<template>
  <main class="music-history">
    <p class="eyebrow">DAILY MIX ARCHIVE</p>
    <h1>推荐历史</h1>
    <RouterLink to="/music">返回音乐空间 ↗</RouterLink
    ><label
      >上海日期<select v-model="selected">
        <option v-for="date in dates" :key="date" :value="date">{{ date }}</option>
      </select></label
    >
    <p v-if="loading" role="status">正在加载 {{ selected }} 的推荐…</p>
    <p v-else-if="error" role="alert">{{ error }} <button @click="retry++">重试</button></p>
    <p v-else-if="!items.length">这一天没有已发布推荐。可前往音乐库选择曲目。</p>
    <ol v-else>
      <li v-for="t in items" :key="t.id">
        <button @click="player.play(t, items)">
          {{ t.title }} <small>{{ t.artist }} · {{ t.platform }}</small></button
        ><a :href="t.url" target="_blank" rel="noopener noreferrer">原站 ↗</a>
      </li>
    </ol>
    <p>历史保留发布时的曲目信息，当前可播放情况由播放服务重新判断。</p>
  </main>
</template>
<style scoped>
.music-history {
  max-width: 900px;
  margin: auto;
  padding: 100px 24px 80px;
}
h1 {
  font-size: 48px;
}
a {
  color: inherit;
}
label {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 32px 0;
}
select,
button {
  background: #252830;
  border: 1px solid #747983;
  color: white;
  font: inherit;
  padding: 12px;
}
ol {
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 12px 0;
}
li button {
  flex: 1;
  text-align: left;
  cursor: pointer;
}
small {
  display: block;
  opacity: 0.65;
  margin-top: 8px;
}
:focus-visible {
  outline: 2px solid #d4ef37;
}
</style>
