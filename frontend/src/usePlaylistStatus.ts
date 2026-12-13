import { computed, type Ref } from 'vue'
import { playlistSyncFailureMessage, type MusicPlaylist } from './musicLibraryApi.ts'
export function usePlaylistStatus(
  playlists: Ref<MusicPlaylist[]>,
  scene: Ref<string>,
  platform: Ref<string>,
  status: Ref<string>,
  error: Ref<string>,
) {
  return computed(() => {
    if (scene.value !== 'library' || status.value === 'loading' || error.value) return []
    return playlists.value
      .filter((p) => (platform.value === 'all' || p.platform === platform.value) && p.syncStatus !== 'ready')
      .map((playlist) => {
        const hasTracks = playlist.tracks.length > 0
        switch (playlist.syncStatus) {
          case 'pending':
            return {
              playlist,
              label: '待同步',
              message: hasTracks
                ? '歌单待同步，已收录曲目仍可搜索和选择。'
                : '歌单已添加，曲目列表待同步。可先前往原站查看。',
            }
          case 'running':
            return {
              playlist,
              label: '同步中',
              message: hasTracks
                ? '歌单正在同步，已收录曲目仍可搜索和选择。'
                : '歌单正在同步，曲目列表尚未就绪。可先前往原站查看。',
            }
          case 'failed':
            return { playlist, label: '同步失败', message: playlistSyncFailureMessage(playlist) }
          default:
            return {
              playlist,
              label: '同步状态未知',
              message: '暂时无法确认歌单同步状态，请重新加载或前往原站查看。',
            }
        }
      })
  })
}
