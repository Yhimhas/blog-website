import { ref, type Ref } from 'vue'
import type { PlaybackMode } from './playbackQueue.ts'
import { mapTrack, type MusicTrack } from './musicLibraryApi.ts'
const preferenceKey = 'lin-music-player-preferences-v1',
  progressKey = 'lin-music-player-progress-v1'
export function usePlaybackPreferences(
  track: Ref<MusicTrack | undefined>,
  currentTime: Ref<number>,
  seekMode: Ref<string>,
) {
  const volume = ref(0.7)
  const mode = ref<PlaybackMode>('sequence'),
    resumeHint = ref<{ track: MusicTrack; seconds: number } | null>(null)
  try {
    const p = JSON.parse(localStorage.getItem(preferenceKey) || '{}')
    if (Number.isFinite(p.volume) && p.volume >= 0 && p.volume <= 1) volume.value = p.volume
    if (['sequence', 'loop', 'single', 'shuffle'].includes(p.mode)) mode.value = p.mode
    const saved = JSON.parse(localStorage.getItem(progressKey) || 'null')
    if (saved && Number.isFinite(saved.seconds) && saved.seconds >= 0 && saved.seconds <= 604800)
      resumeHint.value = { track: mapTrack(saved.track), seconds: saved.seconds }
  } catch {
    /* Browser support is optional. */
  }
  let lastSaved = 0
  function saveProgress() {
    if (!track.value || Date.now() - lastSaved < 5000) return
    lastSaved = Date.now()
    const t = track.value
    try {
      localStorage.setItem(
        progressKey,
        JSON.stringify({
          track: {
            ...t,
            provider: t.platform,
            author: t.artist,
            sourceUrl: t.url,
            availability: t.availability || 'unknown',
          },
          seconds: seekMode.value === 'restart' ? currentTime.value : 0,
        }),
      )
    } catch {
      /* Browser support is optional. */
    }
  }
  function savePreferences() {
    try {
      localStorage.setItem(preferenceKey, JSON.stringify({ volume: volume.value, mode: mode.value }))
    } catch {
      /* Browser support is optional. */
    }
  }
  function setMode(value: PlaybackMode) {
    if (!['sequence', 'loop', 'single', 'shuffle'].includes(value)) return
    mode.value = value
    savePreferences()
  }
  function clearProgress() {
    resumeHint.value = null
    try {
      localStorage.removeItem(progressKey)
    } catch {
      /* Storage may be unavailable. */
    }
  }
  return { volume, mode, resumeHint, saveProgress, savePreferences, setMode, clearProgress }
}
