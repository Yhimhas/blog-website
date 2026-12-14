<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import MusicIcon from '../components/MusicIcon.vue'
import PortraitMusic, { type Scene } from '../components/portrait-music/PortraitMusic.vue'
import MusicSidebar from '../components/MusicSidebar.vue'
import MusicLibraryPanel from '../components/MusicLibraryPanel.vue'
import PlayerPanel from '../components/PlayerPanel.vue'
import { useMusicLibrary } from '../useMusicLibrary'
import { useMusicPlayer } from '../useMusicPlayer'
import { migrateFavoriteID, legacyFavorite, missingFavorite, readFavoriteSnapshots } from '../musicFavorites'
import type { MusicTrack } from '../musicLibraryApi'
import { usePlaylistStatus } from '../usePlaylistStatus'
const {
  playlists: platformPlaylists,
  status: libraryStatus,
  error: libraryError,
  reload: loadLibrary,
  refreshing,
  refreshError,
  updated: libraryUpdated,
} = useMusicLibrary()
const player = useMusicPlayer()
import { shanghaiDate } from '../musicDaily'
import { fetchTodayRecommendations } from '../musicApi'
import { useMusicRecommendations } from '../useMusicRecommendations'
import '../assets/music-atlus.css'

const paused = inject('siteMotionPaused', ref(false))
const tabs: Scene[] = [
  {
    id: 'discover',
    label: '发现',
    en: 'DISCOVER',
    url: '/music-golden-rain.webp',
    mobile: '/music-golden-rain-mobile.webp',
    name: '金色雨幕',
    focalPoint: '68% 42%',
    accent: '#69fff1',
    theme: '#123cdf',
  },
  {
    id: 'library',
    label: '音乐库',
    en: 'COLLECTION',
    url: '/music-blue-rain.webp',
    mobile: '/music-blue-rain-mobile.webp',
    name: '蓝调雨夜',
    focalPoint: '68% 42%',
    accent: '#90ddff',
    theme: '#185da7',
  },
  {
    id: 'favorites',
    label: '我的收藏',
    en: 'FAVORITES',
    url: '/music-pink-rain.webp',
    mobile: '/music-pink-rain-mobile.webp',
    name: '绯色心动',
    focalPoint: '50% 42%',
    desktopFocalPoint: '30% 42%',
    accent: '#ff9ec9',
    theme: '#ae185f',
  },
]
const backgroundChoices = ref<Record<Scene['id'], number>>({
  discover: 0,
  library: 1,
  favorites: 2,
})
const activeTab = ref<Scene['id']>('discover')
const scene = computed(() => tabs.find((tab) => tab.id === activeTab.value)!)
const backgroundIndex = computed(() => backgroundChoices.value[activeTab.value])
const background = computed(() => tabs[backgroundIndex.value]!)
const direction = ref(1)
const query = ref('')
const platform = ref<'all' | 'netease' | 'bilibili'>('all')
const platforms = [
  { id: 'all' as const, name: '全部' },
  { id: 'bilibili' as const, name: 'Bilibili' },
  { id: 'netease' as const, name: '网易云' },
]
const platformIndex = computed(() => platforms.findIndex((item) => item.id === platform.value))
const selectedId = ref('')
const favorites = ref<string[]>([])
const notice = ref('')
const selectedPlaylistId = ref('')
const playlistSyncNotices = usePlaylistStatus(
  platformPlaylists,
  activeTab,
  platform,
  libraryStatus,
  libraryError,
)
const day = ref(shanghaiDate())
const localTracks = computed(() => [
  ...new Map(platformPlaylists.value.flatMap((p) => p.tracks).map((t) => [t.id, t])).values(),
])
const savedRecommendedTracks = ref<MusicTrack[]>([])
const {
  state: recommendationState,
  recommendations,
  recommendationDate,
  localFallback,
  reload: loadRecommendations,
} = useMusicRecommendations({
  mode: 'api',
  day,
  localTracks: [],
  request: async (signal) => {
    const result = await fetchTodayRecommendations(signal)
    return {
      ...result,
      readiness: result.status,
      timezone: 'Asia/Shanghai' as const,
      items: result.items.map((track) => ({ ...track, embedUrl: '' })),
    }
  },
})
const recommendationLoading = computed(() => recommendationState.value.status === 'loading')
const recommendationError = computed(() =>
  recommendationState.value.status === 'error' ? recommendationState.value.message : '',
)
const recommendationWaiting = computed(
  () =>
    'data' in recommendationState.value && recommendationState.value.data.readiness === 'waiting_candidates',
)
const selectedTrack = ref<MusicTrack>()
const uniqueTracks = computed<MusicTrack[]>(() =>
  [
    ...new Map(
      [...savedRecommendedTracks.value, ...recommendations.value, ...localTracks.value].map((track) => [
        track.id,
        track,
      ]),
    ).values(),
  ].map((t) => ({
    ...t,
    removedFromLibrary:
      ['ready', 'empty'].includes(libraryStatus.value) && !localTracks.value.some((live) => live.id === t.id),
  })),
)
const currentTrack = computed(() =>
  selectedPlaylistId.value
    ? undefined
    : player.track.value ||
      selectedTrack.value ||
      uniqueTracks.value.find((track) => track.id === selectedId.value) ||
      recommendations.value[0],
)
const currentPlaylist = computed(() =>
  platformPlaylists.value.find(
    (item) => item.id === (selectedPlaylistId.value || currentTrack.value?.playlistId),
  ),
)
const officialUrl = computed(() => currentTrack.value?.url || currentPlaylist.value?.url)
const currentPlatform = computed(() => currentTrack.value?.platform || currentPlaylist.value?.platform)
const platformName = computed(() => (currentPlatform.value === 'bilibili' ? 'Bilibili' : '网易云音乐'))
function openPlaylist(id: string) {
  player.stop()
  selectedPlaylistId.value = id
  selectedId.value = ''
  selectedTrack.value = undefined
}
const favoriteCount = computed(
  () => uniqueTracks.value.filter((track) => favorites.value.includes(track.id)).length,
)
const searching = computed(() => Boolean(query.value.trim()))
const showingDaily = computed(() => activeTab.value === 'discover' && !searching.value)
const visibleTracks = computed(() => {
  const source = showingDaily.value
    ? recommendations.value
    : activeTab.value === 'favorites'
      ? uniqueTracks.value
      : localTracks.value
  return source.filter(
    (track) =>
      (activeTab.value !== 'favorites' || favorites.value.includes(track.id)) &&
      (activeTab.value === 'discover' || platform.value === 'all' || track.platform === platform.value) &&
      `${track.title} ${track.artist}`.toLowerCase().includes(query.value.trim().toLowerCase()),
  )
})
const panelTitle = computed(() =>
  searching.value ? '搜索结果' : showingDaily.value ? '每日推荐' : scene.value.label,
)
const panelEnglish = computed(() =>
  searching.value ? 'SEARCH RESULTS' : showingDaily.value ? 'DAILY MIX' : scene.value.en,
)
function switchTab(id: Scene['id']) {
  if (activeTab.value === id) return
  direction.value =
    tabs.findIndex((tab) => tab.id === id) >= tabs.findIndex((tab) => tab.id === activeTab.value) ? 1 : -1
  activeTab.value = id
  query.value = ''
  platform.value = 'all'
}
function moveTab(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const index = tabs.findIndex((tab) => tab.id === activeTab.value)
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + tabs.length) % tabs.length
  switchTab(tabs[next]!.id)
  const buttons = (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]')
  buttons[next]?.focus()
}
function choose(id: string) {
  selectedPlaylistId.value = ''
  selectedId.value = id
  selectedTrack.value = uniqueTracks.value.find((track) => track.id === id)
  if (selectedTrack.value) void player.play(selectedTrack.value, visibleTracks.value)
}
function favorite(id: string) {
  favorites.value = favorites.value.includes(id)
    ? favorites.value.filter((item) => item !== id)
    : [...favorites.value, id]
  savedRecommendedTracks.value = [
    ...new Map(
      [...savedRecommendedTracks.value, ...uniqueTracks.value]
        .filter((track) => favorites.value.includes(track.id))
        .map((track) => [track.id, track]),
    ).values(),
  ]
  saveFavorites()
}
function saveFavorites() {
  try {
    localStorage.setItem(
      'lin-music-favorite-snapshots-v2',
      JSON.stringify({
        data: {
          date: day.value,
          timezone: 'Asia/Shanghai',
          status: 'ready',
          items: savedRecommendedTracks.value.map((track) => ({
            id: track.id,
            title: track.title,
            author: track.artist,
            provider: track.platform,
            sourceUrl: track.url,
            playlistId: track.playlistId,
            availability: track.availability || 'unknown',
            externalId: track.externalId,
            partId: track.partId,
            durationSeconds: track.durationSeconds,
          })),
        },
      }),
    )
    localStorage.setItem('lin-music-favorites-v2', JSON.stringify(favorites.value))
  } catch {
    notice.value = '收藏暂时无法保存到浏览器，本次浏览仍可使用。'
  }
}
function cycleBackground() {
  backgroundChoices.value[activeTab.value] = (backgroundIndex.value + 1) % tabs.length
  try {
    localStorage.setItem('yhimhas:music-backgrounds:v1', JSON.stringify(backgroundChoices.value))
  } catch {
    notice.value = '背景偏好暂时无法保存，本次浏览仍可切换。'
  }
}
function updateDay() {
  if (document.visibilityState === 'hidden') return
  const today = shanghaiDate()
  if (today !== day.value) day.value = today
  else if (recommendationError.value || recommendationState.value.status === 'empty')
    void loadRecommendations()
}
let dayTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  try {
    const snapshots =
      localStorage.getItem('lin-music-favorite-snapshots-v2') ||
      localStorage.getItem('lin-music-favorite-snapshots')
    if (snapshots) savedRecommendedTracks.value = readFavoriteSnapshots(JSON.parse(snapshots))
  } catch {
    notice.value = '部分收藏曲目信息暂时无法读取。'
  }
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem('lin-music-favorites-v2') || localStorage.getItem('lin-music-favorites') || '[]',
    )
    if (Array.isArray(saved))
      favorites.value = [
        ...new Set(saved.filter((id): id is string => typeof id === 'string').map(migrateFavoriteID)),
      ]
    if (Array.isArray(saved)) {
      for (const id of saved) {
        if (typeof id !== 'string') continue
        const t = legacyFavorite(id) || missingFavorite(migrateFavoriteID(id))
        if (!savedRecommendedTracks.value.some((x) => x.id === t.id)) savedRecommendedTracks.value.push(t)
      }
      saveFavorites()
    }
    const choices: unknown = JSON.parse(localStorage.getItem('yhimhas:music-backgrounds:v1') || '{}')
    if (choices && typeof choices === 'object') {
      for (const tab of tabs) {
        const value = (choices as Record<string, unknown>)[tab.id]
        if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < tabs.length)
          backgroundChoices.value[tab.id] = value
      }
    }
  } catch {
    notice.value = '浏览器偏好暂时无法读取，已使用默认设置。'
  }
  dayTimer = setInterval(updateDay, 30_000)
  document.addEventListener('visibilitychange', updateDay)
})
onBeforeUnmount(() => {
  clearInterval(dayTimer)
  document.removeEventListener('visibilitychange', updateDay)
})
</script>

<template>
  <PortraitMusic v-model:paused="paused" :scene="scene" :background="background">
    <template #back>
      <RouterLink to="/blog" class="music-exit" aria-label="返回博客">
        <MusicIcon name="back" /><span>返回博客</span>
      </RouterLink>
      <RouterLink to="/" class="music-wordmark" aria-label="返回首页">
        <strong>YHIMHAS<small>MUSIC ROOM</small></strong>
      </RouterLink>
    </template>

    <template #default="{ uid, reduced }">
      <MusicSidebar
        :uid="uid"
        :tabs="tabs"
        :active-tab="activeTab"
        :background-name="background.name"
        @switch-tab="switchTab"
        @move-tab="moveTab"
        @cycle-background="cycleBackground"
      />
      <MusicLibraryPanel
        :uid="uid"
        :reduced="reduced"
        :direction="direction"
        :sources="platformPlaylists"
        v-model:query="query"
        v-model:platform="platform"
        :active-tab="activeTab"
        :panel-english="panelEnglish"
        :panel-title="panelTitle"
        :showing-daily="showingDaily"
        :recommendation-date="recommendationDate"
        :recommendation-loading="recommendationLoading"
        :recommendation-waiting="recommendationWaiting"
        :recommendation-error="recommendationError"
        :local-fallback="localFallback"
        :platforms="platforms"
        :platform-index="platformIndex"
        :favorite-count="favoriteCount"
        :unique-count="localTracks.length"
        :library-status="libraryStatus"
        :library-error="libraryError"
        :visible-tracks="visibleTracks"
        :playlist-sync-notices="playlistSyncNotices"
        :selected-id="selectedPlaylistId ? '' : player.track.value?.id || selectedId"
        :favorites="favorites"
        :library-updated="libraryUpdated"
        :refresh-error="refreshError"
        :refreshing="refreshing"
        @choose="choose"
        @favorite="favorite"
        @open="openPlaylist"
        @reload="loadLibrary()"
        @recommendations="loadRecommendations"
        @switch-tab="switchTab"
      />
    </template>

    <template #player>
      <PlayerPanel
        :current-track="currentTrack"
        :current-playlist="currentPlaylist"
        :official-url="officialUrl"
        :current-platform="currentPlatform"
        :platform-name="platformName"
        :favorites="favorites"
        @choose="choose"
        @favorite="favorite"
      />
      <p v-if="notice" class="music-notice" role="status">{{ notice }}</p>
    </template>
  </PortraitMusic>
</template>
