<script setup lang="ts">
defineProps<{tabs:{id:string;label:string;en:string}[];activeTab:string;backgroundName:string}>();
const emit=defineEmits<{switchTab:[id:string];moveTab:[event:KeyboardEvent];cycleBackground:[]}>();
const switchTab=(id:string)=>emit('switchTab',id),moveTab=(e:KeyboardEvent)=>emit('moveTab',e),cycleBackground=()=>emit('cycleBackground');
</script>
<template>
      <aside class="music-menu">
        <div class="music-menu-heading"></div>
        <nav
          class="music-scene-nav"
          role="tablist"
          aria-label="音乐栏目"
          @keydown="moveTab"
        >
          <button
            v-for="(tab, index) in tabs"
            :id="`music-tab-${tab.id}`"
            :key="tab.id"
            type="button"
            role="tab"
            :aria-selected="activeTab === tab.id"
            aria-controls="music-panel"
            :tabindex="activeTab === tab.id ? 0 : -1"
            :class="{ 'is-active': activeTab === tab.id }"
            @click="switchTab(tab.id)"
          >
            <span class="music-nav-number">0{{ index + 1 }}</span
            ><span class="music-nav-label"
              ><b>{{ tab.en }}</b
              ><span>{{ tab.label }}</span></span
            ><span class="music-nav-arrow" aria-hidden="true">↗</span>
          </button>
        </nav>
        <p class="music-scene-caption"></p>
        <button class="music-background-choice" @click="cycleBackground">
          <span aria-hidden="true">◈</span> 切换背景 <b>{{ backgroundName }}</b
          ><span aria-hidden="true">↗</span>
        </button>
      </aside>
</template>
