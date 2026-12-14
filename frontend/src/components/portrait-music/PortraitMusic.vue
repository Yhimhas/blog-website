<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useFieldMotion } from '@field-lab/vue'
import { gsap } from 'gsap'
import { useGsapScope } from './gsap'
import './portrait-music.css'

export interface Scene {
  id: 'discover' | 'library' | 'favorites'
  label: string
  en: string
  url: string
  mobile: string
  name: string
  focalPoint: string
  desktopFocalPoint?: string
  accent: string
  theme: string
}

defineProps<{ scene: Scene; background: Scene }>()
const paused = defineModel<boolean>('paused', { default: false })
const uid = useId()
const root = ref<HTMLElement>()
const field = useFieldMotion()
const reduced = computed(() => paused.value || field.reduced.value)
const motion = useGsapScope(root, reduced)
const transitions = new WeakMap<Element, gsap.core.Animation>()

function cancel(el: Element) {
  transitions.get(el)?.kill()
  transitions.delete(el)
}

function backdrop(el: Element, done: () => void, enter: boolean) {
  cancel(el)
  if (reduced.value) {
    queueMicrotask(done)
    return
  }
  const image = el.querySelector('img')!
  const animation = motion.run(() => {
    const timeline = gsap.timeline({
      onComplete: () => {
        transitions.delete(el)
        queueMicrotask(done)
      },
    })
    if (enter) {
      timeline.fromTo(image, { opacity: 0 }, { opacity: 1, duration: 0.55, ease: 'power2.out' })
      timeline.fromTo(
        image,
        { scale: 1.035, xPercent: -0.5 },
        { scale: 1, xPercent: 0, duration: 0.85, ease: 'power3.out', clearProps: 'transform' },
        0,
      )
    } else {
      timeline.to(image, { opacity: 0, duration: 0.3, ease: 'power2.out' })
    }
    return timeline
  })
  if (animation) transitions.set(el, animation)
  else queueMicrotask(done)
}
</script>

<template>
  <section
    ref="root"
    class="pm-room"
    :class="{ 'pm-paused': reduced }"
    :style="{ '--pm-accent': scene.accent, '--pm-theme': scene.theme }"
    aria-label="音乐空间"
  >
    <div class="pm-backdrops" aria-hidden="true">
      <Transition
        :css="false"
        @enter="(el, done) => backdrop(el, done, true)"
        @leave="(el, done) => backdrop(el, done, false)"
        @enter-cancelled="cancel"
        @leave-cancelled="cancel"
      >
        <picture :key="background.url">
          <source media="(max-width: 700px)" :srcset="background.mobile" />
          <img
            :src="background.url"
            alt=""
            decoding="async"
            :style="{
              '--pm-focal': background.focalPoint,
              '--pm-desktop-focal': background.desktopFocalPoint,
            }"
          />
        </picture>
      </Transition>
    </div>
    <header class="pm-masthead">
      <slot name="back" />
      <button type="button" :aria-pressed="paused" @click="paused = !paused">
        <i aria-hidden="true" />{{ paused ? '动态已暂停' : reduced ? '已减少动态' : '动态开启' }}
      </button>
    </header>
    <div class="pm-column">
      <slot :uid="uid" :reduced="reduced" />
      <div class="pm-player"><slot name="player" /></div>
    </div>
  </section>
</template>
