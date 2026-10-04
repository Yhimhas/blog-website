<script setup lang="ts">
import MusicIcon from './MusicIcon.vue';
import { useMusicPlayer } from '../useMusicPlayer';
import type { MusicTrack } from '../musicLibraryApi';
defineProps<{visibleTracks:MusicTrack[];showingDaily:boolean;selectedId:string;favorites:string[]}>();
const player=useMusicPlayer();
const emit=defineEmits<{choose:[id:string];favorite:[id:string]}>();
const choose=(id:string)=>emit('choose',id),favorite=(id:string)=>emit('favorite',id);
</script>
<template>
              <article
                v-for="(track, index) in visibleTracks"
                :key="track.id"
                :class="[
                  'music-track',
                  { 'is-selected': player.track.value?.id === track.id },
                ]"
              >
                <button
                  class="music-track-pick"
                  :aria-label="`选择曲目：${track.title}`"
                  :aria-current="selectedId === track.id ? 'true' : undefined"
                  @click="choose(track.id)"
                >
                  <span class="music-track-number">{{
                    String(index + 1).padStart(2, "0")
                  }}</span
                  ><span class="music-track-copy"
                    ><span v-if="showingDaily" class="music-daily-tag">{{
                      ["TODAY’S OPENING", "A LITTLE DETOUR", "ONE MORE REPEAT"][
                        index
                      ]
                    }}</span
                    ><strong>{{ track.title }}</strong><small v-if="track.removedFromLibrary">曲库已移除，保留收藏记录与原站入口。</small>
                    <small
                      >{{ track.artist }} <span>/</span>
                      {{
                        track.platform === "bilibili"
                          ? "Bilibili"
                          : "网易云音乐"
                      }}</small
                    ></span
                  ><span aria-hidden="true">↗</span>
                </button>
                <button
                  class="music-favorite"
                  :aria-label="`${favorites.includes(track.id) ? '取消收藏' : '收藏'}：${track.title}`"
                  :aria-pressed="favorites.includes(track.id)"
                  @click="favorite(track.id)"
                >
                  <MusicIcon name="heart" />
                </button>
                <button class="music-queue-next" :aria-label="`下一首播放：${track.title}`" @click="player.playNext(track)">下一首</button>
              </article>
</template>
<style scoped>.music-queue-next{font:inherit;background:transparent;color:inherit;border:0;font-size:11px;padding:6px;cursor:pointer}:focus-visible{outline:2px solid currentColor}</style>
