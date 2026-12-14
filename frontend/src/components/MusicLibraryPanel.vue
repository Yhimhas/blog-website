<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { gsap } from 'gsap'
import MusicIcon from './MusicIcon.vue'
import TrackList from './TrackList.vue'
import PlaylistStatus from './PlaylistStatus.vue'
import { useGsapTransition } from './portrait-music/gsap'
import type { Scene } from './portrait-music/PortraitMusic.vue'
import type { MusicTrack, MusicPlaylist } from '../musicLibraryApi'

type Platform = 'all' | MusicPlaylist['platform']
const props = defineProps<{
  uid: string
  reduced: boolean
  direction: number
  sources: MusicPlaylist[]
  activeTab: Scene['id']
  panelEnglish: string
  panelTitle: string
  showingDaily: boolean
  recommendationDate?: string
  recommendationLoading: boolean
  recommendationWaiting: boolean
  recommendationError: string
  localFallback: boolean
  platforms: { id: Platform; name: string }[]
  platformIndex: number
  favoriteCount: number
  uniqueCount: number
  libraryStatus: string
  libraryError: string
  visibleTracks: MusicTrack[]
  playlistSyncNotices: { playlist: MusicPlaylist; label: string; message: string }[]
  selectedId: string
  favorites: string[]
  libraryUpdated: string
  refreshError: string
  refreshing: boolean
}>()
const emit = defineEmits<{
  choose: [id: string]
  favorite: [id: string]
  open: [id: string]
  reload: []
  recommendations: []
  switchTab: [id: Scene['id']]
}>()
const query = defineModel<string>('query', { required: true })
const platform = defineModel<Platform>('platform', { required: true })
const searching = computed(() => !!query.value.trim())
const loading = computed(() =>
  props.showingDaily ? props.recommendationLoading : props.libraryStatus === 'loading',
)
const error = computed(() => (props.showingDaily ? props.recommendationError : props.libraryError))
const filteredSources = computed(() =>
  props.activeTab === 'library'
    ? props.sources.filter((p) => platform.value === 'all' || p.platform === platform.value)
    : [],
)
const root = ref<HTMLElement>()
const list = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const motion = useGsapTransition(root, { reduced: computed(() => props.reduced), duration: ref(640) })

function animateFilter(instant = false) {
  const indicator = root.value?.querySelector('.pm-filters i')
  if (!indicator) return
  motion.run(() =>
    gsap.to(indicator, {
      xPercent: props.platformIndex * 100,
      duration: instant || props.reduced ? 0 : 0.32,
      overwrite: 'auto',
      ease: 'power3.out',
    }),
  )
}
function enterPanel(el: Element, done: () => void) {
  animateFilter(true)
  motion.transition(el, done, true, props.direction)
}
function resetScroll() {
  if (list.value) list.value.scrollTop = 0
}
function clearSearch() {
  query.value = ''
  search.value?.focus()
}
function navigate(id: Scene['id']) {
  emit('switchTab', id)
  nextTick(() => document.getElementById(`${props.uid}-pm-tab-${id}`)?.focus())
}
watch(query, resetScroll)
watch(
  () => props.platformIndex,
  () => animateFilter(),
  { flush: 'post' },
)
</script>

<template>
  <div ref="root">
    <Transition
      :css="false"
      mode="out-in"
      @enter="enterPanel"
      @leave="(el, done) => motion.transition(el, done, false, direction)"
      @enter-cancelled="motion.cancel"
      @leave-cancelled="motion.cancel"
    >
      <section
        :key="activeTab"
        :id="`${uid}-pm-panel`"
        class="pm-panel"
        role="tabpanel"
        :aria-labelledby="`${uid}-pm-tab-${activeTab}`"
      >
        <p v-if="libraryUpdated || refreshError || refreshing" role="status" class="music-refresh-status">
          {{ refreshing ? '正在检查曲库…' : refreshError || libraryUpdated }}
        </p>
        <div class="pm-meta">
          <span
            >{{ panelEnglish }} /
            {{
              showingDaily ? recommendationDate?.replaceAll('-', '.') || '等待服务端日期' : 'SOUND ARCHIVE'
            }}</span
          >
          <span v-if="loading">加载中</span>
          <span v-else-if="error">暂不可用</span>
          <span v-else>{{ String(visibleTracks.length).padStart(2, '0') }} TRACKS</span>
        </div>
        <h1 data-motion-layer>
          {{ panelTitle }}<span aria-hidden="true">↗</span>
          <MusicIcon name="sparkle" />
        </h1>
        <label class="pm-search" data-motion-layer>
          <MusicIcon name="search" />
          <input
            ref="search"
            v-model="query"
            type="search"
            aria-label="搜索音乐"
            :placeholder="activeTab === 'favorites' ? '搜索我的收藏…' : '搜索歌名、作者…'"
          />
        </label>
        <div
          v-if="activeTab !== 'discover'"
          class="pm-filters"
          role="group"
          aria-label="筛选来源"
          :style="{ '--pm-index': platformIndex, '--pm-count': platforms.length }"
        >
          <i aria-hidden="true" />
          <button
            v-for="item in platforms"
            :key="item.id"
            type="button"
            :aria-pressed="platform === item.id"
            @click="platform = item.id"
          >
            {{ item.name }}
          </button>
        </div>
        <div
          ref="list"
          class="pm-list"
          :class="{ 'pm-daily': showingDaily }"
          aria-live="polite"
          :aria-busy="loading"
        >
          <Transition
            :css="false"
            mode="out-in"
            @before-enter="resetScroll"
            @enter="(el, done) => motion.transition(el, done, true, 1, true)"
            @leave="(el, done) => motion.transition(el, done, false, 1, true)"
            @enter-cancelled="motion.cancel"
            @leave-cancelled="motion.cancel"
          >
            <div :key="platform">
              <PlaylistStatus
                :sources="filteredSources"
                :notices="playlistSyncNotices"
                @open="emit('open', $event)"
                @reload="emit('reload')"
              />
              <TrackList
                :visible-tracks="visibleTracks"
                :showing-daily="showingDaily"
                :selected-id="selectedId"
                :favorites="favorites"
                @choose="emit('choose', $event)"
                @favorite="emit('favorite', $event)"
              />
              <p v-if="loading" class="pm-empty">
                {{ showingDaily ? '正在加载每日推荐…' : '正在加载音乐库…' }}
              </p>
              <div v-else-if="error" class="pm-empty">
                <p>{{ error }}</p>
                <button @click="showingDaily ? emit('recommendations') : emit('reload')">重新加载 ↗</button>
              </div>
              <div
                v-else-if="!visibleTracks.length && (searching || !playlistSyncNotices.length)"
                class="pm-empty"
              >
                <p v-if="showingDaily">
                  {{
                    recommendationWaiting
                      ? '正在等待通过公共播放检查的候选曲目，可以先进入音乐库收听。'
                      : '今天暂无推荐曲目，可以先逛逛音乐库。'
                  }}
                </p>
                <template v-else-if="searching">
                  <strong>暂时没有找到这段旋律</strong>
                  <p>换一个歌名或作者试试。</p>
                  <button @click="clearSearch">清空搜索 ↗</button>
                </template>
                <template v-else-if="activeTab === 'favorites'">
                  <p>
                    {{ platform === 'all' ? '点击曲目旁的爱心，就能把它收藏到这里。' : '这个来源还没有收藏' }}
                  </p>
                  <button @click="navigate('discover')">去发现音乐 ↗</button>
                </template>
                <p v-else>这里还没有曲目，试试其他来源。</p>
              </div>
            </div>
          </Transition>
        </div>
        <div v-if="activeTab === 'discover'" class="music-library-links">
          <RouterLink to="/music/history">最近 30 天推荐 ↗</RouterLink>
          <button v-if="showingDaily && !loading && !visibleTracks.length" @click="navigate('library')">
            进入音乐库 ↗
          </button>
        </div>
        <div class="pm-footnote">
          <template v-if="showingDaily">{{
            localFallback ? '开发期本地 fallback · 非 API 推荐' : '服务端每日推荐 · Asia/Shanghai'
          }}</template>
          <template v-else>{{
            activeTab === 'favorites' ? `${favoriteCount} 首收藏` : `${uniqueCount} 首收录`
          }}</template>
        </div>
      </section>
    </Transition>
  </div>
</template>
