<script setup lang="ts">
import { useMusicPlayer, type PlaybackMode } from '../useMusicPlayer'
const player = useMusicPlayer()
const modes: { value: PlaybackMode; label: string }[] = [
  { value: 'sequence', label: '顺序播放' },
  { value: 'loop', label: '列表循环' },
  { value: 'single', label: '单曲循环' },
  { value: 'shuffle', label: '随机播放' },
]
</script>
<template>
  <details class="playback-queue">
    <summary>播放队列 · {{ player.queue.value.length }} 首</summary>
    <label
      >播放模式
      <select
        :value="player.mode.value"
        @change="player.setMode(($event.target as HTMLSelectElement).value as PlaybackMode)"
      >
        <option v-for="m in modes" :key="m.value" :value="m.value">{{ m.label }}</option>
      </select></label
    >
    <p v-if="!player.queue.value.length">选择曲目后会建立队列。</p>
    <ol>
      <li v-for="t in player.queue.value" :key="t.id">
        <button
          :aria-current="player.track.value?.id === t.id ? 'true' : undefined"
          @click="player.play(t, player.queue.value)"
        >
          {{ t.title }} <small>{{ t.artist }}</small></button
        ><button :aria-label="`移出队列：${t.title}`" @click="player.removeFromQueue(t.id)">移出</button>
      </li>
    </ol>
  </details>
</template>
<style scoped>
.playback-queue {
  padding: 12px 18px;
  color: inherit;
  border-top: 1px solid #ffffff35;
}
summary {
  cursor: pointer;
  font-size: 13px;
}
label {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 0;
}
select {
  padding: 6px;
  background: #242424;
  color: white;
  border: 1px solid #888;
}
ol {
  max-height: 200px;
  overflow: auto;
  padding-left: 24px;
}
li {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 6px 0;
}
button {
  font: inherit;
  background: transparent;
  border: 1px solid #777;
  padding: 6px;
  color: inherit;
  cursor: pointer;
}
li button:first-child {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  text-align: left;
}
small {
  display: block;
  opacity: 0.7;
}
:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>
