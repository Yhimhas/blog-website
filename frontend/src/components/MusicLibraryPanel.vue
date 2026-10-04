<script setup lang="ts">
import {computed,ref} from 'vue';
import {RouterLink} from 'vue-router';
import MusicIcon from './MusicIcon.vue';
import TrackList from './TrackList.vue';
import PlaylistStatus from './PlaylistStatus.vue';
import type {MusicTrack,MusicPlaylist} from '../musicLibraryApi';
defineProps<{sources:MusicPlaylist[];activeTab:string;panelEnglish:string;panelTitle:string;showingDaily:boolean;recommendationDate?:string;recommendationLoading:boolean;recommendationWaiting:boolean;recommendationError:string;localFallback:boolean;platforms:{id:'all'|'netease'|'bilibili';name:string}[];platformIndex:number;favoriteCount:number;uniqueCount:number;libraryStatus:string;libraryError:string;visibleTracks:MusicTrack[];playlistSyncNotices:{playlist:MusicPlaylist;label:string;message:string}[];selectedId:string;favorites:string[];libraryUpdated:string;refreshError:string;refreshing:boolean}>();
const query=defineModel<string>('query',{required:true}),platform=defineModel<'all'|'netease'|'bilibili'>('platform',{required:true});
const searching=computed(()=>!!query.value.trim()),trackList=ref<HTMLElement>();
const resetTrackScroll=()=>{if(trackList.value)trackList.value.scrollTop=0};
const emit=defineEmits<{choose:[id:string];favorite:[id:string];open:[id:string];reload:[];recommendations:[];switchTab:[id:'discover'|'library'|'favorites']}>();
const choose=(id:string)=>emit('choose',id),favorite=(id:string)=>emit('favorite',id),openPlaylist=(id:string)=>emit('open',id),loadLibrary=()=>emit('reload'),loadRecommendations=()=>emit('recommendations'),switchTab=(id:'discover'|'library'|'favorites')=>emit('switchTab',id);
</script>
<template>
      <div class="music-content-shell">
        <Transition name="music-panel" mode="out-in">
          <section
            :key="activeTab"
            id="music-panel"
            class="music-content"
            role="tabpanel"
            :aria-labelledby="`music-tab-${activeTab}`"
          >
            <p v-if="libraryUpdated || refreshError || refreshing" role="status" class="music-refresh-status">{{ refreshing ? '正在检查曲库…' : refreshError || libraryUpdated }}</p>
            <div class="music-panel-meta">
              <span
                >{{ panelEnglish }} /
                {{
                  showingDaily ? (recommendationDate?.replaceAll("-", ".") || "等待服务端日期") : "YOUR SOUND ARCHIVE"
                }}</span
              ><span
                >{{
                  `${String(visibleTracks.length).padStart(2, "0")} TRACKS`
                }}
                </span
              >
            </div>
            <header class="music-panel-heading">
              <div>
                <h2>{{ panelTitle }}<span aria-hidden="true">↗</span></h2>
                <!-- <p>
                  {{
                    showingDaily
                      ? "每天三首，从熟悉的收藏里听见新鲜感。"
                      : activeTab === "favorites"
                        ? "那些舍不得跳过的声音。"
                        : "找到你此刻想听的那一首。"
                  }}
                </p> -->
              </div>
              <span class="music-panel-star" aria-hidden="true"><MusicIcon name="sparkle" /></span>
            </header>
            <label class="music-search"
              ><MusicIcon name="search" /><input
                v-model="query"
                type="search"
                :placeholder="
                  activeTab === 'favorites'
                    ? '搜索我的收藏…'
                    : '搜索歌名、作者…'
                "
                aria-label="搜索音乐"
              /><span aria-hidden="true">SEARCH</span></label
            >
            <div
              v-if="activeTab !== 'discover'"
              class="music-platform-filter"
              aria-label="筛选来源"
            >
              <div class="music-platform-switch" :style="{ '--platform-index': platformIndex }">
              <span class="music-platform-indicator" aria-hidden="true" />
              <button
                v-for="item in platforms"
                :key="item.id"
                :aria-pressed="platform === item.id"
                @click="platform = item.id"
              >
                {{ item.name }}
              </button>
              </div>
              <span>{{
                activeTab === "favorites"
                  ? `${favoriteCount} 首收藏`
                  : `${uniqueCount} 首收录`
              }}</span>
            </div>
            <div
              ref="trackList"
              :class="['music-track-list', { 'is-daily': showingDaily }]"
              aria-live="polite"
              :aria-busy="showingDaily && recommendationLoading"
            >
              <Transition name="music-source" mode="out-in" @before-enter="resetTrackScroll">
              <div :key="platform" class="music-source-results">
              <PlaylistStatus :sources="activeTab==='library'?sources.filter(p=>platform==='all'||p.platform===platform):[]" :notices="playlistSyncNotices" @open="openPlaylist" @reload="loadLibrary()" />
              <TrackList :visible-tracks="visibleTracks" :showing-daily="showingDaily" :selected-id="selectedId" :favorites="favorites" @choose="choose" @favorite="favorite" />
              <div v-if="!showingDaily && libraryStatus === 'loading'" class="music-empty">正在加载音乐库…</div>
              <div v-if="!showingDaily && libraryError" class="music-empty"><p>{{ libraryError }}</p><button @click="loadLibrary()">重新加载</button></div>
              <div v-if="!visibleTracks.length && (showingDaily || (libraryStatus !== 'loading' && !libraryError))" class="music-empty">
                <span aria-hidden="true">{{
                  activeTab === "favorites" ? "♡" : "↗"
                }}</span>
                <h3>
                  {{
                    showingDaily ? (recommendationLoading ? '正在加载每日推荐' : recommendationError ? '今日推荐暂不可用' : '今天暂无推荐曲目') : searching
                      ? "暂时没有找到这段旋律"
                      : platform === "netease" && activeTab === 'favorites'
                        ? "还没有收藏的网易云曲目"
                        : activeTab === "favorites"
                          ? "下一次心动，留在这里"
                          : "歌单正在等待第一首歌"
                  }}
                </h3>
                <p>
                  {{
                    showingDaily ? (recommendationLoading ? '稍等片刻，正在获取今天的歌单。' : recommendationError || (recommendationWaiting ? '正在等待通过公共播放检查的候选曲目，可以先进入音乐库收听。' : '暂时没有可推荐的曲目，可以先逛逛音乐库。')) : searching
                      ? "换一个歌名或作者试试。"
                      : activeTab === "favorites"
                        ? "点击曲目旁的爱心，就能在这里再次遇见。"
                        : "试试其他来源，或稍后再来。"
                  }}
                </p>
                <button v-if="showingDaily && recommendationError && !recommendationLoading" @click="loadRecommendations">重新加载 ↗</button>
                <button
                  v-if="
                    activeTab === 'favorites' &&
                    !searching &&
                    platform === 'all'
                  "
                  @click="switchTab('discover')"
                >
                  去发现音乐 ↗</button
                ><button v-if="searching" @click="query = ''">
                  清空搜索 ↗
                </button>
              </div>
              </div>
              </Transition>
            </div>
            <RouterLink v-if="activeTab==='discover'" to="/music/history" class="music-history-link">最近 30 天推荐 ↗</RouterLink>
            <button v-if="showingDaily && !recommendationLoading && !visibleTracks.length" @click="switchTab('library')">进入音乐库 ↗</button>
            <footer class="music-panel-footer">
              <span>{{
                showingDaily
                  ? (localFallback ? "开发期本地 fallback · 非 API 推荐" : "服务端每日推荐 · Asia/Shanghai")
                  : "所有喜欢，都值得被记住。"
              }}</span
              ><span aria-hidden="true">LISTEN / REPEAT</span>
            </footer>
          </section>
        </Transition>
      </div>
</template>
