<script setup lang="ts">
import type { AdminMusicSource, MusicSyncRun } from '../musicAdminApi'
defineProps<{
  sources: AdminMusicSource[]
  runs: MusicSyncRun[]
  selected: string
  page: number
  total: number
  time: (value: string | null) => string
}>()
const emit = defineEmits<{
  'select-source': [id: string]
  'change-page': [page: number]
}>()
const outcome = (r: MusicSyncRun) =>
  ({
    changed: '已更新',
    unchanged: '无变化',
    waiting_empty_confirmation: '空结果待复核',
    cancelled: '已取消',
    failed: '失败',
    interrupted: '已中断',
  })[r.outcome || ''] || r.status
</script>
<template>
  <section>
    <h2>同步记录</h2>
    <label
      >来源<select
        :value="selected"
        @change="emit('select-source', ($event.target as HTMLSelectElement).value)"
      >
        <option value="">全部来源</option>
        <option v-for="s in sources" :key="s.id" :value="s.id">{{ s.title }}</option>
      </select></label
    >
    <div class="history" tabindex="0" role="region" aria-label="同步记录表">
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
      <button :disabled="page <= 1" @click="emit('change-page', page - 1)">上一页</button
      ><span>{{ page }} / {{ Math.max(1, Math.ceil(total / 10)) }}</span
      ><button :disabled="page * 10 >= total" @click="emit('change-page', page + 1)">下一页</button>
    </div>
  </section>
</template>
<style scoped>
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
</style>
