<script setup lang="ts">
import type { Scene } from './portrait-music/PortraitMusic.vue'

defineProps<{ uid: string; tabs: Scene[]; activeTab: Scene['id']; backgroundName: string }>()
defineEmits<{ switchTab: [id: Scene['id']]; moveTab: [event: KeyboardEvent]; cycleBackground: [] }>()
</script>

<template>
  <nav class="pm-tabs" role="tablist" aria-label="音乐栏目" @keydown="$emit('moveTab', $event)">
    <button
      v-for="tab in tabs"
      :key="tab.id"
      :id="`${uid}-pm-tab-${tab.id}`"
      type="button"
      role="tab"
      :aria-selected="activeTab === tab.id"
      :tabindex="activeTab === tab.id ? 0 : -1"
      :aria-controls="`${uid}-pm-panel`"
      @click="$emit('switchTab', tab.id)"
    >
      <b>{{ tab.en }}</b>
      <span>{{ tab.label }}</span>
    </button>
  </nav>
  <button type="button" class="pm-background" @click="$emit('cycleBackground')">
    切换背景 <b>{{ backgroundName }}</b><span aria-hidden="true">↗</span>
  </button>
</template>
