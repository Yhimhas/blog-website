import { onScopeDispose, watch, type Ref } from 'vue'
import type { MusicTrack } from './musicLibraryApi.ts'

export function useMediaSession({
  track,
  state,
  currentTime,
  duration,
  canSeek,
  toggle,
  pause,
  stop,
  step,
  seek,
}: {
  track: Ref<MusicTrack | undefined>
  state: Ref<string>
  currentTime: Ref<number>
  duration: Ref<number>
  canSeek: Ref<boolean>
  toggle: () => void
  pause: () => void
  stop: () => void
  step: (offset: number) => void
  seek: (seconds: number) => void
}) {
  const media =
    typeof navigator !== 'undefined'
      ? 'mediaSession' in navigator
        ? navigator.mediaSession
        : undefined
      : undefined
  function register(action: MediaSessionAction, handler: MediaSessionActionHandler) {
    try {
      media?.setActionHandler(action, handler)
    } catch {
      /* Browser support is optional. */
    }
  }
  if (media) {
    register('play', () => {
      if (state.value !== 'playing') void toggle()
    })
    register('pause', pause)
    register('stop', stop)
    register('previoustrack', () => step(-1))
    register('nexttrack', () => step(1))
    register('seekto', (d) => {
      if (typeof d.seekTime === 'number') void seek(d.seekTime)
    })
    register('seekbackward', (d) => void seek(currentTime.value - (d.seekOffset || 10)))
    register('seekforward', (d) => void seek(currentTime.value + (d.seekOffset || 10)))
  }
  watch([track, state, currentTime, duration], () => {
    if (!media) return
    try {
      media.playbackState =
        state.value === 'playing' ? 'playing' : state.value === 'paused' ? 'paused' : 'none'
      if (track.value && typeof MediaMetadata !== 'undefined')
        media.metadata = new MediaMetadata({
          title: track.value.title,
          artist: track.value.artist,
          album: 'Lin Music',
        })
      if (canSeek.value && duration.value > 0)
        media.setPositionState({
          duration: duration.value,
          position: Math.min(currentTime.value, duration.value),
          playbackRate: 1,
        })
    } catch {
      /* Browser support is optional. */
    }
  })
  onScopeDispose(() => {
    if (media) {
      for (const action of [
        'play',
        'pause',
        'stop',
        'previoustrack',
        'nexttrack',
        'seekto',
        'seekbackward',
        'seekforward',
      ] as MediaSessionAction[]) {
        try {
          media.setActionHandler(action, null)
        } catch {
          /* Browser support is optional. */
        }
      }
    }
  })
}
