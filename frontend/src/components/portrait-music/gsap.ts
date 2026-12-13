import { gsap } from 'gsap'
import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'

type Motion = { reduced: Readonly<Ref<boolean>>; duration: Readonly<Ref<number>> }
type Animation = gsap.core.Animation

/** One component owns its animations. No global defaults, selectors or ticker changes. */
export function useGsapScope(root: Ref<HTMLElement | undefined>, reduced: Readonly<Ref<boolean>>) {
  let context: gsap.Context | undefined
  const running = new Set<Animation>()
  onMounted(() => {
    context = gsap.context(() => {}, root.value)
  })
  function run(create: () => Animation | void) {
    const result: { animation?: Animation } = {}
    context?.add(() => {
      const animation = create()
      if (animation) result.animation = animation
    })
    if (result.animation) {
      const animation = result.animation
      running.add(animation)
      const complete = animation.eventCallback('onComplete')
      const interrupt = animation.eventCallback('onInterrupt')
      animation.eventCallback('onComplete', () => {
        running.delete(animation)
        complete?.call(animation)
      })
      animation.eventCallback('onInterrupt', () => {
        running.delete(animation)
        interrupt?.call(animation)
      })
    }
    return result.animation
  }
  function finish() {
    for (const animation of [...running]) animation.totalProgress(1)
  }
  watch(
    reduced,
    (value) => {
      if (value) finish()
    },
    { flush: 'sync' }
  )
  onBeforeUnmount(() => {
    context?.revert()
    running.clear()
  })
  return { run, finish }
}

/** Vue JS hooks retain out-in semantics and always release Vue's completion callback. */
export function useGsapTransition(root: Ref<HTMLElement | undefined>, motion: Motion) {
  const scope = useGsapScope(root, motion.reduced)
  const transitions = new Map<Element, Animation>()
  function cancel(element: Element) {
    transitions.get(element)?.kill()
    transitions.delete(element)
    gsap.set([element, ...element.querySelectorAll('[data-motion-item], [data-motion-layer]')], {
      clearProps: 'transform,opacity,visibility,willChange'
    })
  }
  function transition(
    element: Element,
    done: () => void,
    enter: boolean,
    direction = 1,
    source = false
  ) {
    cancel(element)
    // out-in's afterLeave can re-enter Vue's patch if done fires synchronously.
    if (motion.reduced.value) {
      queueMicrotask(done)
      return
    }
    const el = element as HTMLElement
    const distance = source ? 8 : 28 * direction
    const base = motion.duration.value / 1000
    const rows = [...el.querySelectorAll<HTMLElement>('[data-motion-item]')].slice(0, 8)
    const layers = [...el.querySelectorAll<HTMLElement>('[data-motion-layer]')].slice(0, 5)
    const targets = [el, ...rows, ...layers]
    const animation = scope.run(() => {
      const tl = gsap.timeline({
        defaults: { ease: 'power3.out' },
        onComplete: () => {
          transitions.delete(element)
          gsap.set(targets, { clearProps: 'transform,opacity,visibility,willChange' })
          queueMicrotask(done)
        }
      })
      gsap.set(el, { willChange: 'transform,opacity' })
      if (enter) {
        tl.fromTo(
          el,
          { autoAlpha: 0, x: source ? 0 : distance, y: source ? distance : 0 },
          { autoAlpha: 1, x: 0, y: 0, duration: base * (source ? 0.36 : 0.65) },
          0
        )
        if (layers.length)
          tl.fromTo(
            layers,
            { autoAlpha: 0, y: 12 },
            { autoAlpha: 1, y: 0, duration: base * 0.48, stagger: 0.045 },
            base * 0.12
          )
        if (rows.length)
          tl.fromTo(
            rows,
            { autoAlpha: 0, y: 9 },
            {
              autoAlpha: 1,
              y: 0,
              duration: base * 0.36,
              stagger: { amount: Math.min(0.14, rows.length * 0.022) }
            },
            base * 0.12
          )
      } else
        tl.to(el, {
          autoAlpha: 0,
          x: source ? 0 : -distance * 0.55,
          y: source ? -5 : 0,
          duration: base * 0.22,
          ease: 'power2.in'
        })
      return tl
    })
    if (animation) transitions.set(element, animation)
    else queueMicrotask(done)
  }
  onBeforeUnmount(() => transitions.clear())
  return { ...scope, transition, cancel }
}
