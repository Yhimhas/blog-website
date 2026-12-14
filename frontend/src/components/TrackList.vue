<script setup lang="ts">
import MusicIcon from './MusicIcon.vue'
import { useMusicPlayer } from '../useMusicPlayer'
import type { MusicTrack } from '../musicLibraryApi'

defineProps<{ visibleTracks: MusicTrack[]; showingDaily: boolean; selectedId: string; favorites: string[] }>()
defineEmits<{ choose: [id: string]; favorite: [id: string] }>()
const player = useMusicPlayer()
const dailyTags = ['TODAY’S OPENING', 'A LITTLE DETOUR', 'ONE MORE REPEAT']
</script>

<template>
  <article
    v-for="(track, index) in visibleTracks"
    :key="track.id"
    data-motion-item
    class="pm-track"
    :class="{ selected: selectedId === track.id }"
  >
    <button
      type="button"
      class="pm-pick"
      :aria-label="`选择曲目：${track.title}`"
      :aria-current="selectedId === track.id ? 'true' : undefined"
      @click="$emit('choose', track.id)"
    >
      <em>{{ String(index + 1).padStart(2, '0') }}</em>
      <span>
        <small v-if="showingDaily && dailyTags[index]" aria-hidden="true">{{ dailyTags[index] }}</small>
        <strong>{{ track.title }}</strong>
        <small v-if="track.removedFromLibrary">曲库已移除，保留收藏记录与原站入口。</small>
        <small>{{ track.artist }} · {{ track.platform === 'bilibili' ? 'Bilibili' : '网易云音乐' }}</small>
      </span>
    </button>
    <button
      type="button"
      class="pm-heart"
      :aria-label="`${favorites.includes(track.id) ? '取消收藏' : '收藏'}：${track.title}`"
      :aria-pressed="favorites.includes(track.id)"
      @click="$emit('favorite', track.id)"
    >
      <MusicIcon name="heart" />
    </button>
    <button
      type="button"
      class="music-queue-next"
      :aria-label="`下一首播放：${track.title}`"
      @click="player.playNext(track)"
    >
      下一首
    </button>
    <a
      v-if="selectedId === track.id && track.url && !showingDaily"
      class="music-selected-link"
      :href="track.url"
      target="_blank"
      rel="noopener noreferrer"
      >在{{ track.platform === 'bilibili' ? 'Bilibili' : '网易云音乐' }}打开 ↗</a
    >
  </article>
</template>
