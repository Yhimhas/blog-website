<script setup lang="ts">
import { computed } from 'vue'
import MusicIcon from './MusicIcon.vue'
import MusicSeek from './MusicSeek.vue'
import PlaybackQueue from './PlaybackQueue.vue'
import { useMusicPlayer } from '../useMusicPlayer'
import type { MusicTrack, MusicPlaylist } from '../musicLibraryApi'
defineProps<{
  currentTrack?: MusicTrack
  currentPlaylist?: MusicPlaylist
  officialUrl?: string
  currentPlatform?: string
  platformName: string
  favorites: string[]
}>()
const player = useMusicPlayer()
const {
  state: playerState,
  message: playerMessage,
  volume,
  capability: playbackCapability,
  queue: trackQueue,
} = player
const mediaKindLabel = computed(() =>
  playbackCapability.value.mediaKind === 'full'
    ? '完整音源'
    : playbackCapability.value.mediaKind === 'preview'
      ? '试听片段'
      : '完整性未确认',
)
const timeLabel = (v: number) => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`
const emit = defineEmits<{ choose: [id: string]; favorite: [id: string] }>()
const choose = (id: string) => emit('choose', id),
  favorite = (id: string) => emit('favorite', id),
  stepTrack = (d: number) => player.step(d)
</script>
<template>
  <section class="music-player" aria-label="曲目信息与控制" aria-describedby="music-playback-status">
    <div class="music-player-strip">
      <div class="music-player-title" aria-live="polite">
        <span>{{ currentTrack ? '当前曲目' : currentPlaylist ? '当前歌单' : '尚未选择曲目' }}</span>
        <h2>{{ currentTrack?.title || currentPlaylist?.title || '选择一首，开始今天的旋律' }}</h2>
        <div v-if="officialUrl" class="music-player-attribution">
          <span v-if="currentTrack">{{ currentTrack.artist }} · </span>
          <span>{{ platformName }} · </span>
          <a :href="officialUrl" target="_blank" rel="noopener noreferrer"
            >{{ currentTrack ? (currentPlatform === 'bilibili' ? '原视频' : '原曲目') : '原歌单' }} ↗</a
          >
        </div>
      </div>
      <div class="music-player-controls">
        <button
          :disabled="!currentTrack || playerState === 'preparing'"
          @click="player.track.value ? player.toggle() : currentTrack && choose(currentTrack.id)"
        >
          {{
            playerState === 'playing' || playerState === 'buffering'
              ? '暂停'
              : playerState === 'blocked'
                ? '继续播放'
                : '播放'
          }}
        </button>
        <button :disabled="!player.track.value" @click="player.stop">停止</button>
        <button
          v-if="playerState === 'error' && player.track.value"
          @click="player.play(player.track.value, player.queue.value)"
        >
          重新播放
        </button>
        <button
          :disabled="!currentTrack"
          class="music-favorite"
          :aria-label="
            currentTrack && favorites.includes(currentTrack.id) ? '取消收藏当前曲目' : '收藏当前曲目'
          "
          :aria-pressed="!!currentTrack && favorites.includes(currentTrack.id)"
          @click="currentTrack && favorite(currentTrack.id)"
        >
          <MusicIcon name="heart" />
        </button>
        <button :disabled="!trackQueue.length" aria-label="上一首" @click="stepTrack(-1)">
          <MusicIcon name="previous" />
        </button>
        <a
          v-if="officialUrl"
          class="music-player-open"
          :href="officialUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>在{{ platformName }}打开 ↗</span>
        </a>
        <button :disabled="!trackQueue.length" aria-label="下一首" @click="stepTrack(1)">
          <MusicIcon name="next" />
        </button>
      </div>
    </div>
    <div class="music-playback-progress">
      <MusicSeek />
      <label
        >音量
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          :value="volume"
          @input="player.setVolume(Number(($event.target as HTMLInputElement).value))"
      /></label>
    </div>
    <p id="music-playback-status" class="music-player-status">
      {{ playerMessage }}
    </p>
    <p v-if="player.track.value" class="music-player-status" aria-live="polite">
      {{ mediaKindLabel }}
      <span
        v-if="
          playbackCapability.mediaKind === 'preview' &&
          playbackCapability.previewStartSeconds !== null &&
          playbackCapability.previewEndSeconds !== null
        "
      >
        · {{ timeLabel(playbackCapability.previewStartSeconds) }}–{{
          timeLabel(playbackCapability.previewEndSeconds)
        }}</span
      >
    </p>
    <PlaybackQueue />
    <p v-if="player.resumeHint.value" class="music-player-status">
      上次播放 {{ player.resumeHint.value.track.title }} · {{ timeLabel(player.resumeHint.value.seconds) }}
      <button @click="player.resumeSaved">点击继续</button>
    </p>
  </section>
</template>
