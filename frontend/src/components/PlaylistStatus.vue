<script setup lang="ts">
import type { MusicPlaylist } from '../musicLibraryApi'
defineProps<{
  notices: { playlist: MusicPlaylist; label: string; message: string }[]
  sources: MusicPlaylist[]
}>()
const time = (value: string) =>
  new Date(value).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
const emit = defineEmits<{ open: [id: string]; reload: [] }>()
const openPlaylist = (id: string) => emit('open', id),
  loadLibrary = () => emit('reload')
</script>
<template>
  <div v-if="sources.length" class="music-source-summary">
    <p v-for="source in sources" :key="source.id">
      {{ source.title }} · {{ source.syncedAt ? `最近成功同步 ${time(source.syncedAt)}` : '等待首次同步' }}
    </p>
  </div>
  <div v-for="item in notices" :key="item.playlist.id" class="music-playlist-status" role="status">
    <strong>{{ item.playlist.title }} · {{ item.label }}</strong>
    <p>{{ item.message }}</p>
    <div class="music-playlist-actions">
      <button @click="openPlaylist(item.playlist.id)">选择此歌单</button>
      <button @click="loadLibrary">重新加载</button>
      <a :href="item.playlist.url" target="_blank" rel="noopener noreferrer"
        >在{{ item.playlist.platform === 'netease' ? '网易云' : 'Bilibili' }}查看歌单 ↗</a
      >
    </div>
  </div>
</template>
<style scoped>
.music-source-summary {
  font-size: 11px;
  line-height: 1.7;
  opacity: 0.7;
  margin: 10px 0;
}
.music-source-summary p {
  margin: 4px 0;
}
</style>
