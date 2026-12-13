<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from "vue";
import { RouterLink } from "vue-router";
import MusicIcon from "../components/MusicIcon.vue";
import { platformPlaylists } from "../musicSources";
import { shanghaiDate } from "../musicDaily";
import { fetchTodayRecommendations, parseRecommendations, type RecommendedTrack } from "../musicApi";
import { useMusicRecommendations } from "../useMusicRecommendations";
import PortraitMusic, { type Scene } from "../components/portrait-music/PortraitMusic.vue";
import "../assets/music-atlus.css";

const paused = inject("siteMotionPaused", ref(false));
const scenes: Scene[] = [
  {
    id: "discover", kind: "daily", label: "发现", english: "DISCOVER",
    background: "/music-golden-rain.jpeg", backgroundName: "金色雨幕", focalPoint: "68% 42%",
    accent: "#69fff1", theme: "#123cdf",
  },
  {
    id: "library", kind: "library", label: "音乐库", english: "COLLECTION",
    background: "/music-blue-rain.jpeg", backgroundName: "蓝调雨夜", focalPoint: "68% 42%",
    accent: "#90ddff", theme: "#185da7",
  },
  {
    id: "favorites", kind: "favorites", label: "我的收藏", english: "FAVORITES",
    background: "/music-pink-rain.jpeg", backgroundName: "绯色心动", focalPoint: "50% 42%",
    desktopFocalPoint: "30% 42%",
    accent: "#ff9ec9", theme: "#ae185f",
  },
];
const backgroundChoices = ref<Record<string, number>>({ discover: 0, library: 1, favorites: 2 });
const sources = [
  { id: "bilibili", label: "Bilibili" },
  { id: "netease", label: "网易云" },
];
const selectedId = ref("");
const favorites = ref<string[]>([]);
const notice = ref("");
const selectedPlaylistId = ref('');
const neteasePlaylist = platformPlaylists.find(item => item.id === 'netease:595975585');
const pendingSource = neteasePlaylist?.syncStatus === 'pending' ? neteasePlaylist.platform : undefined;
const day = ref(shanghaiDate());
const allTracks = platformPlaylists.flatMap((playlist) =>
  playlist.tracks.map((track) => ({
    ...track,
    playlistId: playlist.id,
    playlistTitle: playlist.title,
    platform: playlist.platform,
  })),
);
const localTracks = [
  ...new Map(allTracks.map((track) => [track.id, track])).values(),
];
const savedRecommendedTracks = ref<RecommendedTrack[]>([]);
const { state: recommendationState, recommendations, recommendationDate, localFallback, reload: loadRecommendations } = useMusicRecommendations({
  mode: import.meta.env.DEV && import.meta.env.VITE_MUSIC_RECOMMENDATIONS_SOURCE === 'local' ? 'local' : 'api',
  day,
  localTracks,
  request: async signal => {
    const result = await fetchTodayRecommendations(signal);
    return { ...result, timezone: 'Asia/Shanghai' as const, items: result.items.map(track => ({ ...track, embedUrl: '' })) };
  },
});

const recommendationError = computed(() => recommendationState.value.status === 'error' ? recommendationState.value.message : '');
const selectedTrack = ref<RecommendedTrack>();
const uniqueTracks = computed(() => [...new Map(
  [...localTracks, ...savedRecommendedTracks.value, ...recommendations.value].map(track => [track.id, track]),
).values()]);
function toTrack({ id, title, artist, platform }: RecommendedTrack) {
  return { id, title, author: artist, source: platform };
}
const tracks = computed(() => uniqueTracks.value.map(toTrack));
const dailyTracks = computed(() => recommendations.value.map(toTrack));
const currentTrack = computed(
  () =>
    selectedPlaylistId.value ? undefined : (selectedTrack.value || uniqueTracks.value.find((track) => track.id === selectedId.value) ||
    recommendations.value[0]),
);
const currentPlaylist = computed(() =>
  platformPlaylists.find((item) => item.id === (selectedPlaylistId.value || currentTrack.value?.playlistId)),
);
const officialUrl = computed(() => currentTrack.value?.url || currentPlaylist.value?.url);
const currentPlatform = computed(() => currentTrack.value?.platform || currentPlaylist.value?.platform);
const platformName = computed(() => currentPlatform.value === 'bilibili' ? 'Bilibili' : '网易云音乐');
const trackQueue = computed(() => currentTrack.value && recommendations.value.some(track => track.id === currentTrack.value?.id)
  ? recommendations.value : currentPlaylist.value?.tracks || []);
function openPlaylist(id: string) {
  selectedPlaylistId.value = id;
  selectedId.value = '';
  selectedTrack.value = undefined;
}
function choose(id: string) {
  selectedPlaylistId.value = '';
  selectedId.value = id;
  selectedTrack.value = uniqueTracks.value.find(track => track.id === id);
}
function stepTrack(direction: number) {
  const queue = trackQueue.value;
  if (queue.length < 2) return;
  const index = queue.findIndex((track) => track.id === currentTrack.value?.id);
  const track = queue[(index + direction + queue.length) % queue.length];
  if (track) choose(track.id);
}
function favorite(id: string) {
  favorites.value = favorites.value.includes(id)
    ? favorites.value.filter((item) => item !== id)
    : [...favorites.value, id];
  savedRecommendedTracks.value = [...new Map(
    [...savedRecommendedTracks.value, ...recommendations.value]
      .filter(track => favorites.value.includes(track.id)).map(track => [track.id, track]),
  ).values()];
  try {
    localStorage.setItem('lin-music-favorite-snapshots', JSON.stringify({ data: {
      date: day.value, timezone: 'Asia/Shanghai', status: 'ready',
      items: savedRecommendedTracks.value.map(track => ({
        id: track.id, title: track.title, author: track.artist, provider: track.platform,
        sourceUrl: track.url, playlistId: track.playlistId, availability: 'available',
      })),
    } }));
    localStorage.setItem(
      "lin-music-favorites",
      JSON.stringify(favorites.value),
    );
  } catch {
    notice.value = "收藏暂时无法保存到浏览器，本次浏览仍可使用。";
  }
}
function setBackground(sceneId: string, index: number) {
  backgroundChoices.value[sceneId] = index;
  try {
    localStorage.setItem(
      "yhimhas:music-backgrounds:v1",
      JSON.stringify(backgroundChoices.value),
    );
  } catch {
    notice.value = "背景偏好暂时无法保存，本次浏览仍可切换。";
  }
}
function updateDay() {
  if (document.visibilityState === 'hidden') return;
  const today = shanghaiDate();
  if (today !== day.value) day.value = today;
  else if (recommendationError.value) void loadRecommendations();
}
let dayTimer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  try {
    const snapshots = localStorage.getItem('lin-music-favorite-snapshots');
    if (snapshots) savedRecommendedTracks.value = parseRecommendations(JSON.parse(snapshots)).items;
  } catch {
    notice.value = '部分收藏曲目信息暂时无法读取。';
  }
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem("lin-music-favorites") || "[]",
    );
    if (Array.isArray(saved))
      favorites.value = [
        ...new Set(saved.filter((id): id is string => typeof id === "string")),
      ];
    const choices: unknown = JSON.parse(
      localStorage.getItem("yhimhas:music-backgrounds:v1") || "{}",
    );
    if (choices && typeof choices === "object") {
      for (const tab of scenes) {
        const value = (choices as Record<string, unknown>)[tab.id];
        if (
          typeof value === "number" &&
          Number.isInteger(value) &&
          value >= 0 &&
          value < scenes.length
        )
          backgroundChoices.value[tab.id] = value;
      }
    }
  } catch {
    notice.value = "浏览器偏好暂时无法读取，已使用默认设置。";
  }
  dayTimer = setInterval(updateDay, 30_000);
  document.addEventListener("visibilitychange", updateDay);
});
onBeforeUnmount(() => {
  clearInterval(dayTimer);
  document.removeEventListener("visibilitychange", updateDay);
});
</script>

<template>
  <PortraitMusic
    v-model:paused="paused"
    :scenes="scenes"
    :background-choices="backgroundChoices"
    :tracks="tracks"
    :recommendations="dailyTracks"
    :sources="sources"
    :pending-source="pendingSource"
    :favorites="favorites"
    :selected-id="selectedId"
    :status="recommendationState.status"
    :error-message="recommendationError"
    :date="recommendationDate"
    @background="setBackground"
    @select="choose($event.id)"
    @favorite="favorite"
    @retry="loadRecommendations"
  >
    <template #back>
      <RouterLink to="/blog" class="music-exit" aria-label="返回博客">
        <MusicIcon name="back" /><span>返回博客</span>
      </RouterLink>
      <RouterLink to="/" class="music-wordmark" aria-label="返回首页">
        <strong>YHIMHAS<small>MUSIC ROOM</small></strong>
      </RouterLink>
    </template>
    <template #pending>
      <div v-if="neteasePlaylist" class="music-playlist">
        <strong>{{ neteasePlaylist.title }}</strong>
        <p>歌单已添加，曲目列表待同步。可前往网易云查看和播放。</p>
        <button type="button" @click="openPlaylist(neteasePlaylist.id)">选择此歌单</button>
        <a :href="neteasePlaylist.url" target="_blank" rel="noopener noreferrer">在网易云查看歌单 ↗</a>
      </div>
    </template>
    <template #note="{ daily }">
      <template v-if="daily">{{ localFallback ? "开发期本地 fallback · 非 API 推荐" : "服务端每日推荐 · Asia/Shanghai" }}</template>
      <template v-else>YHIMHAS / MUSIC ROOM · {{ day }}</template>
    </template>
    <template #selected>
      <a v-if="officialUrl" class="music-selected-link" :href="officialUrl" target="_blank" rel="noopener noreferrer">
        在{{ platformName }}打开 ↗
      </a>
    </template>
    <template #player>
      <div class="music-player-strip">
        <div class="music-player-title" aria-live="polite">
          <span>{{ currentTrack ? "当前曲目" : currentPlaylist ? "当前歌单" : "尚未选择曲目" }}</span>
          <h2>{{ currentTrack?.title || currentPlaylist?.title || "选择一首，开始今天的旋律" }}</h2>
          <div v-if="officialUrl" class="music-player-attribution">
            <span v-if="currentTrack">{{ currentTrack.artist }} · </span>
            <span>{{ platformName }} · </span>
            <a :href="officialUrl" target="_blank" rel="noopener noreferrer">
              {{ currentTrack ? (currentPlatform === 'bilibili' ? '原视频' : '原曲目') : '原歌单' }} ↗
            </a>
          </div>
        </div>
        <div class="music-player-controls">
          <button
            :disabled="!currentTrack"
            class="music-favorite"
            :aria-label="
              currentTrack && favorites.includes(currentTrack.id)
                ? '取消收藏当前曲目'
                : '收藏当前曲目'
            "
            :aria-pressed="
              !!currentTrack && favorites.includes(currentTrack.id)
            "
            @click="currentTrack && favorite(currentTrack.id)"
          >
            <MusicIcon name="heart" />
          </button>
          <button
            :disabled="trackQueue.length < 2"
            aria-label="上一首"
            @click="stepTrack(-1)"
          >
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
          <button
            :disabled="trackQueue.length < 2"
            aria-label="下一首"
            @click="stepTrack(1)"
          >
            <MusicIcon name="next" />
          </button>
        </div>
      </div>
      <p class="music-player-status">
        上一首和下一首仅切换选曲。请在官方页面播放和控制音频。
      </p>
      <p v-if="notice" class="music-notice" role="status">{{ notice }}</p>
    </template>
  </PortraitMusic>
</template>
