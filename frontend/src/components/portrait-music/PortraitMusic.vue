<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, useId, watch } from 'vue'
import { gsap } from 'gsap'
import { useGsapTransition } from './gsap'
import './portrait-music.css'
import MusicIcon from '../MusicIcon.vue'

export interface Scene {
  id: string
  label: string
  english: string
  kind: 'daily' | 'library' | 'favorites'
  background: string
  backgroundName: string
  focalPoint?: string
  desktopFocalPoint?: string
  accent?: string
  theme?: string
}
export interface Track {
  id: string
  title: string
  author: string
  source: string
}
const props = withDefaults(
  defineProps<{
    scenes: Scene[]
    tracks: Track[]
    recommendations: Track[]
    sources: { id: string; label: string }[]
    favorites?: string[]
    selectedId?: string
    status?: 'ready' | 'empty' | 'loading' | 'error'
    date?: string
    pendingSource?: string
    backgroundChoices: Record<string, number>
    errorMessage?: string
    reduced?: boolean
    duration?: number
  }>(),
  {
    favorites: () => [],
    status: 'ready',
    duration: 640,
    errorMessage: '暂时无法加载，请稍后再试。'
  }
)
const emit = defineEmits<{
  select: [track: Track]
  favorite: [id: string]
  background: [id: string, index: number]
  retry: []
}>()
const root = ref<HTMLElement>()
const uid = useId(),
  panelId = `${uid}-pm-panel`
const active = ref(props.scenes[0]?.id || '')
const source = ref(''),
  query = ref(''),
  systemReduced = ref(false),
  direction = ref(1)
const paused = defineModel<boolean>('paused', { default: false })
const list = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const scene = computed(() => props.scenes.find((item) => item.id === active.value))
const background = computed(
  () => props.scenes[props.backgroundChoices[active.value] ?? -1] ?? scene.value
)
const motionReduced = computed(
  () => paused.value || props.reduced || systemReduced.value
)
const motionDuration = computed(() =>
  Number.isFinite(props.duration) ? Math.min(1600, Math.max(120, props.duration)) : 640
)
const motion = useGsapTransition(root, { reduced: motionReduced, duration: motionDuration })
let media: gsap.MatchMedia | undefined
let backdropTween: gsap.core.Timeline | undefined
const filters = computed(() => [
  { id: '', label: '全部' },
  ...props.sources.filter((item) => item.id !== '')
])
const filterIndex = computed(() =>
  Math.max(
    0,
    filters.value.findIndex((item) => item.id === source.value)
  )
)
const keyword = computed(() => query.value.trim().toLowerCase())
const daily = computed(() => scene.value?.kind === 'daily' && !keyword.value)
const pending = computed(() => scene.value?.kind === 'library' && source.value === props.pendingSource)
const loading = computed(() => daily.value && props.status === 'loading')
const failed = computed(() => daily.value && props.status === 'error')
const visible = computed(() => {
  const pool = daily.value ? props.recommendations : props.tracks
  return pool.filter(
    (track) =>
      (!source.value || track.source === source.value) &&
      (scene.value?.kind !== 'favorites' || props.favorites.includes(track.id)) &&
      `${track.title} ${track.author}`.toLowerCase().includes(keyword.value)
  )
})
const count = computed(() => {
  if (loading.value) return '加载中'
  if (failed.value) return '暂不可用'
  if (pending.value && !visible.value.length) return '待同步'
  return `${String(visible.value.length).padStart(2, '0')} TRACKS`
})
function animateBackground(instant = false) {
  const images = [...(root.value?.querySelectorAll<HTMLImageElement>('.pm-backdrops img') || [])]
  if (!images.length) return
  backdropTween?.kill()
  motion.run(() => {
    backdropTween = gsap.timeline({ defaults: { overwrite: 'auto' } })
    for (const image of images) {
      const selected = image.dataset.scene === background.value?.id
      backdropTween.to(
        image,
        {
          autoAlpha: selected ? 1 : 0,
          duration: instant || motionReduced.value ? 0 : selected ? 0.55 : 0.3,
          ease: 'power2.out'
        },
        0
      )
      if (selected && !motionReduced.value && !instant)
        backdropTween.fromTo(
          image,
          { scale: 1.035, xPercent: -0.5 },
          { scale: 1, xPercent: 0, duration: 0.85, ease: 'power3.out' },
          0
        )
      else backdropTween.set(image, { scale: 1, xPercent: 0 }, 0)
    }
    return backdropTween
  })
}
function animateFilter(instant = false) {
  const indicator = root.value?.querySelector('.pm-filters i')
  if (indicator)
    motion.run(() =>
      gsap.to(indicator, {
        xPercent: filterIndex.value * 100,
        duration: instant || motionReduced.value ? 0 : 0.32,
        overwrite: 'auto',
        ease: 'power3.out'
      })
    )
}
function enterPanel(el: Element, done: () => void) {
  animateFilter(true)
  motion.transition(el, done, true, direction.value)
}
watch(
  () => props.scenes,
  (scenes) => {
    if (!scenes.some((item) => item.id === active.value)) active.value = scenes[0]?.id || ''
  },
  { deep: true }
)
watch(filters, (values) => {
  if (!values.some((item) => item.id === source.value)) source.value = ''
})
watch(filterIndex, () => animateFilter(), { flush: 'post' })
watch(
  () => background.value?.id,
  () => animateBackground(),
  { flush: 'post' }
)
watch(
  motionReduced,
  () => {
    animateBackground(true)
    animateFilter(true)
  },
  { flush: 'post' }
)
onMounted(() => {
  media = gsap.matchMedia()
  media.add(
    { all: '(min-width: 0px)', reduce: '(prefers-reduced-motion: reduce)' },
    (context) => {
      systemReduced.value = Boolean(context.conditions?.reduce)
    },
    root.value
  )
  animateBackground(true)
})
onBeforeUnmount(() => media?.revert())
function selectScene(id: string) {
  if (id === active.value) return
  direction.value =
    props.scenes.findIndex((item) => item.id === id) >=
    props.scenes.findIndex((item) => item.id === active.value)
      ? 1
      : -1
  active.value = id
  query.value = ''
  source.value = ''
}
function keyboard(event: KeyboardEvent) {
  if (
    !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) ||
    !props.scenes.length
  )
    return
  event.preventDefault()
  const index = props.scenes.findIndex((item) => item.id === active.value)
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? props.scenes.length - 1
        : (index +
            (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) +
            props.scenes.length) %
          props.scenes.length
  selectScene(props.scenes[next]!.id)
  ;(event.currentTarget as HTMLElement)
    .querySelectorAll<HTMLButtonElement>('[role=tab]')
    [next]?.focus()
}
function cycleBackground() {
  const index = props.scenes.findIndex((item) => item.id === background.value?.id)
  emit('background', active.value, (index + 1) % props.scenes.length)
}
function resetScroll() {
  if (list.value) list.value.scrollTop = 0
}
function clearSearch() {
  query.value = ''
  search.value?.focus()
}
function discover() {
  const first = props.scenes.find(item => item.kind === 'daily')
  if (first) selectScene(first.id)
  nextTick(() => root.value?.querySelector<HTMLButtonElement>('[role=tab][aria-selected=true]')?.focus())
}
watch(keyword, resetScroll)
</script>

<template>
  <section
    ref="root"
    class="pm-room"
    :class="{ 'pm-paused': motionReduced }"
    :style="{
      '--pm-accent': scene?.accent || '#69fff1',
      '--pm-theme': scene?.theme || '#123cdf'
    }"
    aria-label="音乐空间"
  >
    <div class="pm-backdrops" aria-hidden="true">
      <img
        v-for="item in scenes"
        :key="item.id"
        :data-scene="item.id"
        :src="item.background"
        alt=""
        :style="{ '--pm-focal': item.focalPoint, '--pm-desktop-focal': item.desktopFocalPoint }"
        :class="{ active: item.id === background?.id }"
      />
    </div>
    <header class="pm-masthead">
      <slot name="back" />
      <button type="button" :aria-pressed="paused" @click="paused = !paused">
        <i aria-hidden="true" />{{
          paused ? '动态已暂停' : motionReduced ? '已减少动态' : '动态开启'
        }}
      </button>
    </header>
    <div class="pm-column">
      <nav class="pm-tabs" role="tablist" aria-label="音乐栏目" @keydown="keyboard">
        <button
          v-for="item in scenes"
          :key="item.id"
          :id="`${uid}-pm-tab-${item.id}`"
          type="button"
          role="tab"
          :aria-selected="item.id === active"
          :tabindex="item.id === active ? 0 : -1"
          :aria-controls="panelId"
          @click="selectScene(item.id)"
        >
          <b>{{ item.english }}</b
          ><span>{{ item.label }}</span>
        </button>
      </nav>
      <button v-if="scenes.length > 1" type="button" class="pm-background" @click="cycleBackground">
        切换背景 <b>{{ background?.backgroundName }}</b><span aria-hidden="true">↗</span>
      </button>
      <Transition
        :css="false"
        mode="out-in"
        @enter="enterPanel"
        @leave="(el, done) => motion.transition(el, done, false, direction)"
        @enter-cancelled="motion.cancel"
        @leave-cancelled="motion.cancel"
      >
        <section
          v-if="scene"
          :key="scene.id"
          :id="panelId"
          class="pm-panel"
          role="tabpanel"
          :aria-labelledby="`${uid}-pm-tab-${scene.id}`"
        >
          <div class="pm-meta">
            <span v-if="daily">DAILY MIX / {{ date?.replaceAll('-', '.') || '等待服务端日期' }}</span>
            <span v-else>{{ keyword ? 'SEARCH RESULTS' : scene.english }} / SOUND ARCHIVE</span>
            <span>{{ count }}</span>
          </div>
          <h1 data-motion-layer>
            {{ keyword ? '搜索结果' : daily ? '每日推荐' : scene.label }}<span aria-hidden="true">↗</span>
            <MusicIcon name="sparkle" />
          </h1>
          <label class="pm-search" data-motion-layer>
            <MusicIcon name="search" />
            <input
              ref="search"
              v-model="query"
              type="search"
              aria-label="搜索音乐"
              :placeholder="scene.kind === 'favorites' ? '搜索我的收藏…' : '搜索歌名、作者…'"
            />
          </label>
          <div
            v-if="scene.kind !== 'daily'"
            class="pm-filters"
            :style="{ '--pm-index': filterIndex, '--pm-count': filters.length }"
            role="group"
            aria-label="筛选来源"
          >
            <i aria-hidden="true" />
            <button
              v-for="item in filters"
              :key="item.id"
              type="button"
              :aria-pressed="source === item.id"
              @click="source = item.id"
            >
              {{ item.label }}
            </button>
          </div>
          <div
            ref="list"
            class="pm-list"
            :class="{ 'pm-daily': daily }"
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
              <div :key="source">
                <p v-if="loading" class="pm-empty" role="status">
                  正在加载每日推荐…
                </p>
                <div v-else-if="failed" class="pm-empty">
                  <p>{{ errorMessage }}</p>
                  <button type="button" @click="emit('retry')">重新加载 ↗</button>
                </div>
                <template v-else>
                  <article
                    v-for="(track, index) in visible"
                    :key="track.id"
                    class="pm-track"
                    data-motion-item
                    :class="{ selected: selectedId === track.id }"
                  >
                    <button
                      type="button"
                      class="pm-pick"
                      :aria-current="selectedId === track.id ? 'true' : undefined"
                      :aria-label="`选择曲目：${track.title}`"
                      @click="emit('select', track)"
                    >
                      <em>{{ String(index + 1).padStart(2, '0') }}</em>
                      <span>
                        <strong>{{ track.title }}</strong>
                        <small>{{ track.author }} · {{ track.source === 'bilibili' ? 'Bilibili' : '网易云音乐' }}</small>
                      </span>
                      <span aria-hidden="true">↗</span>
                    </button>
                    <button
                      type="button"
                      class="pm-heart"
                      :aria-label="`${favorites.includes(track.id) ? '取消收藏' : '收藏'}：${track.title}`"
                      :aria-pressed="favorites.includes(track.id)"
                      @click="emit('favorite', track.id)"
                    >
                      <MusicIcon name="heart" />
                    </button>
                    <slot v-if="selectedId === track.id && !daily" name="selected" />
                  </article>
                  <div v-if="pending" :class="visible.length ? 'pm-sync' : 'pm-empty'">
                    <slot name="pending" />
                  </div>
                  <div v-else-if="!visible.length" class="pm-empty">
                    <template v-if="keyword">
                      <p>没有找到相关曲目</p>
                      <button type="button" @click="clearSearch">清空搜索 ↗</button>
                    </template>
                    <p v-else-if="daily">今天暂无推荐曲目，可以先逛逛音乐库。</p>
                    <template v-else-if="scene.kind === 'favorites'">
                      <p>{{ source ? '这个来源还没有收藏' : '点击曲目旁的爱心，就能把它收藏到这里。' }}</p>
                      <button type="button" @click="discover">去发现音乐 ↗</button>
                    </template>
                    <p v-else>这里还没有曲目</p>
                  </div>
                </template>
              </div>
            </Transition>
          </div>
          <div class="pm-footnote"><slot name="note" :daily="daily">LISTEN / REPEAT</slot></div>
        </section>
      </Transition>
      <section v-if="$slots.player" class="pm-player" aria-label="曲目信息与控制">
        <slot name="player" />
      </section>
    </div>
  </section>
</template>
