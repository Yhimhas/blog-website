<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import { RouterLink } from 'vue-router'
import { musicAdminApi, type AdminMusicSource } from '../musicAdminApi'
import { useMusicAdminStatus } from '../useMusicAdminStatus'
import { useMusicSourceEditor } from '../useMusicSourceEditor'
import { authSession } from '../authSession'
import MusicSourceCard from '../components/MusicSourceCard.vue'
import MusicSyncHistory from '../components/MusicSyncHistory.vue'
const {
  sources,
  runs,
  selectSource,
  changePage,
  selected,
  page,
  total,
  systemStatus,
  refresh,
  showError,
  loading,
  error,
  needsLogin,
} = useMusicAdminStatus()
const { editing, edit, save } = useMusicSourceEditor(act)
const busy = ref(false),
  notice = ref('')
const url = ref(''),
  name = ref(''),
  reason = ref('导入曲库后补齐当天空推荐'),
  username = ref(''),
  password = ref('')
const time = (s: string | null) =>
  s ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '—'
const lifetime = new AbortController()
onBeforeUnmount(() => lifetime.abort())
async function act(fn: (signal: AbortSignal) => Promise<unknown>, message: string) {
  if (busy.value) return
  busy.value = true
  notice.value = ''
  try {
    await fn(lifetime.signal)
    if (lifetime.signal.aborted) return
    notice.value = message
    await refresh()
  } catch (e) {
    if (!lifetime.signal.aborted) showError(e)
  } finally {
    busy.value = false
  }
}
async function login() {
  await act(async () => {
    await authSession.login(username.value, password.value)
    password.value = ''
    if (!authSession.isAdmin.value) throw new Error('此账号没有管理权限')
    needsLogin.value = false
  }, '已重新登录，输入已保留。')
}
function cooling(s: AdminMusicSource) {
  return !!s.cooldownUntil && Date.parse(s.cooldownUntil) > Date.now()
}
function createSource() {
  return act(async (signal) => {
    await musicAdminApi.create(url.value, name.value, signal)
    url.value = ''
    name.value = ''
  }, '来源已添加，可立即同步或开启自动同步。')
}
function sync(s: AdminMusicSource) {
  return act((signal) => musicAdminApi.sync(s.id, signal), '同步任务已接收，状态会自动更新。')
}
function toggleAuto(s: AdminMusicSource) {
  return act(
    (signal) =>
      musicAdminApi.patch(s.id, { version: s.version, autoSyncEnabled: !s.autoSyncEnabled }, signal),
    s.autoSyncEnabled ? '自动同步已关闭。' : '自动同步已开启。',
  )
}
function toggleEnabled(s: AdminMusicSource) {
  return act(
    (signal) => musicAdminApi.patch(s.id, { version: s.version, enabled: !s.enabled }, signal),
    s.enabled ? '来源已停用。' : '来源已启用。',
  )
}
function fillEmpty() {
  return act((signal) => musicAdminApi.fillEmpty(reason.value, signal), '今日空推荐已补齐；发布后保持固定。')
}
</script>
<template>
  <main class="admin-music page-shell">
    <header>
      <p class="eyebrow">MUSIC MANAGEMENT</p>
      <h1>音乐管理</h1>
      <nav>
        <RouterLink to="/admin">文章管理</RouterLink><RouterLink to="/music">音乐库</RouterLink
        ><button @click="refresh">刷新状态</button>
      </nav>
    </header>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <form v-if="needsLogin" @submit.prevent="login">
      <h2>重新登录</h2>
      <p>登录状态已失效，当前输入保留。</p>
      <label>账号<input v-model="username" autocomplete="username" required /></label
      ><label>密码<input v-model="password" type="password" autocomplete="current-password" required /></label
      ><button :disabled="busy">登录并继续</button>
    </form>
    <template v-else>
      <p v-if="systemStatus" role="status">
        独立同步调度 {{ systemStatus.syncEnabled ? '已开启' : '未开启（来源开关暂不执行自动任务）' }} ·
        候选检查 {{ systemStatus.candidateChecksEnabled ? '已开启' : '未开启' }} · API heap
        {{ (systemStatus.heapBytes / 1024 / 1024).toFixed(1) }} MiB / {{ systemStatus.goroutines }} goroutines
      </p>
      <form @submit.prevent="createSource">
        <h2>添加歌单</h2>
        <label
          >原站歌单 URL<input
            v-model="url"
            type="url"
            placeholder="网易云歌单或 Bilibili 收藏夹的完整 HTTPS URL"
            required /></label
        ><label>自定义显示名<input v-model="name" maxlength="160" placeholder="留空跟随原站名称" /></label
        ><button :disabled="busy">添加来源</button>
      </form>
      <p v-if="loading" role="status">正在加载来源…</p>
      <p v-else-if="!sources.length">尚未添加音乐来源。</p>
      <MusicSourceCard
        v-for="source in sources"
        :key="source.id"
        :source="source"
        :editing="editing?.id === source.id ? editing : null"
        :busy="busy"
        :cooling="cooling(source)"
        :time="time"
        @sync="sync(source)"
        @toggle-auto="toggleAuto(source)"
        @toggle-enabled="toggleEnabled(source)"
        @edit="edit(source)"
        @history="selectSource(source.id)"
        @rename="editing && (editing.displayName = $event)"
        @change-minutes="editing && (editing.minutes = $event)"
        @save="save"
        @cancel="editing = null"
      />
      <MusicSyncHistory
        :sources="sources"
        :selected="selected"
        :runs="runs"
        :page="page"
        :total="total"
        :time="time"
        @select-source="selectSource"
        @change-page="changePage"
      />
      <form @submit.prevent="fillEmpty">
        <h2>补齐今日空推荐</h2>
        <p>仅在今天结果为空且已有公共可用候选时生效；操作会留存记录。</p>
        <label>操作原因<input v-model="reason" maxlength="300" required /></label
        ><button :disabled="busy">补齐今日空推荐</button>
      </form>
    </template>
  </main>
</template>
<style scoped>
.admin-music {
  max-width: 1200px;
  margin: auto;
  padding: 100px 24px 60px;
  color: #171b19;
}
.admin-music h1 {
  font-size: clamp(2rem, 5vw, 3.4rem);
}
nav,
.admin-music :deep(.actions) {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}
.admin-music :deep(form),
section {
  margin: 24px 0;
  padding: 24px;
  background: #15171c;
  color: #eaeaea;
  border: 1px solid #454950;
  border-radius: 8px;
}
.admin-music :deep(label) {
  display: grid;
  gap: 8px;
  margin: 16px 0;
}
.admin-music :deep(input),
.admin-music :deep(select) {
  width: 100%;
  background: #252830;
  border: 1px solid #747983;
  color: white;
  padding: 12px;
  border-radius: 4px;
  font: inherit;
}
.admin-music :deep(button) {
  padding: 10px 14px;
  border: 1px solid #878d99;
  background: #272b34;
  color: white;
  border-radius: 4px;
  cursor: pointer;
}
.admin-music :deep(button:disabled) {
  opacity: 0.45;
  cursor: default;
}
a {
  color: #315752;
}
.error {
  color: #a12c24;
}
.admin-music :deep(:focus-visible) {
  outline: 2px solid #b4d6ff;
  outline-offset: 3px;
}
@media (max-width: 600px) {
  .admin-music {
    padding: 90px 12px 36px;
  }
  .admin-music :deep(form),
  section {
    padding: 16px;
  }
}
</style>
