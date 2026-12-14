<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { musicAdminApi, type AdminMusicSource, type MusicSyncRun } from '../musicAdminApi'
import { useMusicAdminStatus } from '../useMusicAdminStatus'
import { useMusicSourceEditor } from '../useMusicSourceEditor'
import { authSession } from '../authSession'
const { sources, runs, selected, page, total, systemStatus, refresh, showError, loading, error, needsLogin } =
  useMusicAdminStatus()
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
const outcome = (r: MusicSyncRun) =>
  ({
    changed: '已更新',
    unchanged: '无变化',
    waiting_empty_confirmation: '空结果待复核',
    cancelled: '已取消',
    failed: '失败',
    interrupted: '已中断',
  })[r.outcome || ''] || r.status
async function act(fn: () => Promise<unknown>, message: string) {
  if (busy.value) return
  busy.value = true
  notice.value = ''
  try {
    await fn()
    notice.value = message
    await refresh()
  } catch (e) {
    showError(e)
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
      <form
        @submit.prevent="
          act(async () => {
            await musicAdminApi.create(url, name)
            url = ''
            name = ''
          }, '来源已添加，可立即同步或开启自动同步。')
        "
      >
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
      <section v-for="s in sources" :key="s.id" class="source-card">
        <h2>
          {{ s.title }}
          <small>{{ s.provider }} · {{ s.trackCount }} 首 · {{ s.enabled ? '启用' : '停用' }}</small>
        </h2>
        <a :href="s.sourceUrl" target="_blank" rel="noopener noreferrer">查看原站</a>
        <dl>
          <div>
            <dt>最近检查</dt>
            <dd>{{ time(s.lastCheckedAt) }}</dd>
          </div>
          <div>
            <dt>最近成功</dt>
            <dd>{{ time(s.syncedAt) }}</dd>
          </div>
          <div>
            <dt>最近变化</dt>
            <dd>{{ time(s.lastChangedAt) }}</dd>
          </div>
          <div>
            <dt>下次检查</dt>
            <dd>{{ s.autoSyncEnabled ? time(s.nextSyncAt) : '自动同步已关闭' }}</dd>
          </div>
          <div>
            <dt>状态</dt>
            <dd>{{ s.runId ? '同步中' : s.syncStatus }} · 连续失败 {{ s.consecutiveFailures }} 次</dd>
          </div>
        </dl>
        <p v-if="s.syncErrorCode" class="error">
          {{ s.syncErrorCode }}；保留最近成功曲库。{{ cooling(s) ? `冷却至 ${time(s.cooldownUntil)}` : '' }}
        </p>
        <div class="actions">
          <button
            :disabled="busy || !!s.runId || !s.enabled || cooling(s)"
            @click="act(() => musicAdminApi.sync(s.id), '同步任务已接收，状态会自动更新。')"
          >
            立即同步</button
          ><button
            :disabled="busy"
            @click="
              act(
                () => musicAdminApi.patch(s.id, { version: s.version, autoSyncEnabled: !s.autoSyncEnabled }),
                s.autoSyncEnabled ? '自动同步已关闭。' : '自动同步已开启。',
              )
            "
          >
            {{ s.autoSyncEnabled ? '关闭' : '开启' }}自动同步</button
          ><button
            :disabled="busy"
            @click="
              act(
                () => musicAdminApi.patch(s.id, { version: s.version, enabled: !s.enabled }),
                s.enabled ? '来源已停用。' : '来源已启用。',
              )
            "
          >
            {{ s.enabled ? '停用' : '启用' }}来源</button
          ><button @click="edit(s)">编辑显示名与周期</button
          ><button
            @click="
              selected = s.id
              page = 1
              refresh()
            "
          >
            查看记录
          </button>
        </div>
        <form v-if="editing?.id === s.id" @submit.prevent="save">
          <label
            >显示名<input
              v-model="editing.displayName"
              :disabled="busy"
              maxlength="160"
              placeholder="留空跟随原站" /></label
          ><label
            >同步周期（分钟）<input
              v-model.number="editing.minutes"
              :disabled="busy"
              type="number"
              min="5"
              max="1440"
              required /></label
          ><button :disabled="busy">保存</button
          ><button type="button" @click="editing = null">取消编辑</button>
        </form>
      </section>
      <section>
        <h2>同步记录</h2>
        <label
          >来源<select
            v-model="selected"
            @change="
              page = 1
              refresh()
            "
          >
            <option value="">全部来源</option>
            <option v-for="s in sources" :key="s.id" :value="s.id">{{ s.title }}</option>
          </select></label
        >
        <div class="history">
          <table>
            <thead>
              <tr>
                <th>开始（上海时间）</th>
                <th>来源 / 触发</th>
                <th>结果</th>
                <th>增 / 删 / 改</th>
                <th>有效 / 源总数 / 跳过</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in runs" :key="r.runId">
                <td>{{ time(r.startedAt) }}</td>
                <td>{{ r.sourceId }} / {{ r.triggerKind }}</td>
                <td>{{ outcome(r) }}<br />{{ r.errorCode }}</td>
                <td>{{ r.addedCount }} / {{ r.removedCount }} / {{ r.updatedCount }}</td>
                <td>{{ r.candidateCount }} / {{ r.sourceCount }} / {{ r.skippedCount }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!runs.length">暂无同步记录。</p>
        <div class="actions">
          <button
            :disabled="page <= 1"
            @click="
              page--
              refresh()
            "
          >
            上一页</button
          ><span>{{ page }} / {{ Math.max(1, Math.ceil(total / 10)) }}</span
          ><button
            :disabled="page * 10 >= total"
            @click="
              page++
              refresh()
            "
          >
            下一页
          </button>
        </div>
      </section>
      <form
        @submit.prevent="act(() => musicAdminApi.fillEmpty(reason), '今日空推荐已补齐；发布后保持固定。')"
      >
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
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}
form,
section {
  margin: 24px 0;
  padding: 24px;
  background: #15171c;
  color: #eaeaea;
  border: 1px solid #454950;
  border-radius: 8px;
}
label {
  display: grid;
  gap: 8px;
  margin: 16px 0;
}
input,
select {
  width: 100%;
  background: #252830;
  border: 1px solid #747983;
  color: white;
  padding: 12px;
  border-radius: 4px;
  font: inherit;
}
button {
  padding: 10px 14px;
  border: 1px solid #878d99;
  background: #272b34;
  color: white;
  border-radius: 4px;
  cursor: pointer;
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
a {
  color: #315752;
}
.source-card a {
  color: #b4d6ff;
}
.error {
  color: #a12c24;
}
.source-card .error {
  color: #ffc3b8;
}
small {
  font-size: 0.85rem;
  font-weight: 400;
  color: #b1b9c8;
}
dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
}
dt {
  color: #aeb9ce;
}
dd {
  margin: 6px 0;
}
.history {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}
td,
th {
  padding: 12px;
  border-bottom: 1px solid #454950;
  white-space: nowrap;
}
:focus-visible {
  outline: 2px solid #b4d6ff;
  outline-offset: 3px;
}
@media (max-width: 600px) {
  .admin-music {
    padding: 90px 12px 36px;
  }
  form,
  section {
    padding: 16px;
  }
}
</style>
