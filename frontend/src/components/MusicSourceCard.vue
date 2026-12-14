<script setup lang="ts">
import type { AdminMusicSource } from '../musicAdminApi'
defineProps<{
  source: AdminMusicSource
  editing: Readonly<{ displayName: string; minutes: number | '' }> | null
  busy: boolean
  cooling: boolean
  time: (value: string | null) => string
}>()
const emit = defineEmits<{
  sync: []
  'toggle-auto': []
  'toggle-enabled': []
  edit: []
  history: []
  rename: [name: string]
  'change-minutes': [minutes: number | '']
  save: []
  cancel: []
}>()
function updateMinutes(event: Event) {
  const input = event.target as HTMLInputElement
  emit('change-minutes', input.value === '' ? '' : input.valueAsNumber)
}
</script>
<template>
  <section class="source-card">
    <h2>
      {{ source.title }}
      <small
        >{{ source.provider }} · {{ source.trackCount }} 首 · {{ source.enabled ? '启用' : '停用' }}</small
      >
    </h2>
    <a :href="source.sourceUrl" target="_blank" rel="noopener noreferrer">查看原站</a>
    <dl>
      <div>
        <dt>最近检查</dt>
        <dd>{{ time(source.lastCheckedAt) }}</dd>
      </div>
      <div>
        <dt>最近成功</dt>
        <dd>{{ time(source.syncedAt) }}</dd>
      </div>
      <div>
        <dt>最近变化</dt>
        <dd>{{ time(source.lastChangedAt) }}</dd>
      </div>
      <div>
        <dt>下次检查</dt>
        <dd>{{ source.autoSyncEnabled ? time(source.nextSyncAt) : '自动同步已关闭' }}</dd>
      </div>
      <div>
        <dt>状态</dt>
        <dd>
          {{ source.runId ? '同步中' : source.syncStatus }} · 连续失败 {{ source.consecutiveFailures }} 次
        </dd>
      </div>
    </dl>
    <p v-if="source.syncErrorCode" class="error">
      {{ source.syncErrorCode }}；保留最近成功曲库。{{
        cooling ? `冷却至 ${time(source.cooldownUntil)}` : ''
      }}
    </p>
    <div class="actions">
      <button :disabled="busy || !!source.runId || !source.enabled || cooling" @click="emit('sync')">
        立即同步
      </button>
      <button :disabled="busy" @click="emit('toggle-auto')">
        {{ source.autoSyncEnabled ? '关闭' : '开启' }}自动同步
      </button>
      <button :disabled="busy" @click="emit('toggle-enabled')">
        {{ source.enabled ? '停用' : '启用' }}来源
      </button>
      <button @click="emit('edit')">编辑显示名与周期</button>
      <button @click="emit('history')">查看记录</button>
    </div>
    <form v-if="editing" @submit.prevent="emit('save')">
      <label
        >显示名<input
          :value="editing.displayName"
          @input="emit('rename', ($event.target as HTMLInputElement).value)"
          :disabled="busy"
          maxlength="160"
          placeholder="留空跟随原站" /></label
      ><label
        >同步周期（分钟）<input
          :value="editing.minutes"
          @input="updateMinutes"
          :disabled="busy"
          type="number"
          min="5"
          max="1440"
          required /></label
      ><button :disabled="busy">保存</button><button type="button" @click="emit('cancel')">取消编辑</button>
    </form>
  </section>
</template>
<style scoped>
.source-card a {
  color: #b4d6ff;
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
</style>
