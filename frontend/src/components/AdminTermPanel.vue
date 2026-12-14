<script setup lang="ts">
import { useTemplateRef } from 'vue'
import type { Term, TermKind } from '../blogApi'
defineProps<{
  authenticated: boolean
  busy: boolean
  categoryCount: number
  tagCount: number
  termKind: TermKind
  termLabel: string
  termItems: Term[]
  termEditing: boolean
  termId?: string
  termDirty: boolean
}>()
const name = defineModel<string>('name', { required: true })
const slug = defineModel<string>('slug', { required: true })
const emit = defineEmits<{
  edit: [term?: Term, kind?: TermKind]
  remove: [term: Term]
  save: []
  cancel: []
}>()
const details = useTemplateRef<HTMLDetailsElement>('details')
function open() {
  const panel = details.value
  if (!panel) return
  panel.open = true
  panel.scrollIntoView({ block: 'start' })
  panel.querySelector('summary')?.focus()
}
defineExpose({ open })
</script>
<template>
  <details
    v-show="authenticated || termEditing"
    ref="details"
    class="term-manager"
    :open="(!authenticated && termEditing) || undefined"
  >
    <summary>分类与标签管理 · {{ categoryCount }} 个分类 / {{ tagCount }} 个标签</summary>
    <p>
      名称和 slug 的修改会立即影响公开分类标签；修改 slug
      后原筛选链接将不再匹配。已被文章或修订草稿使用的项目不能删除。
    </p>
    <div v-if="authenticated" class="admin-actions">
      <button
        :disabled="busy"
        :aria-pressed="termKind === 'categories'"
        @click="emit('edit', undefined, 'categories')"
      >
        管理分类</button
      ><button :disabled="busy" :aria-pressed="termKind === 'tags'" @click="emit('edit', undefined, 'tags')">
        管理标签</button
      ><button :disabled="busy" @click="emit('edit')">新增{{ termLabel }}</button>
    </div>
    <ul v-if="authenticated" class="term-list">
      <li v-for="term in termItems" :key="term.id">
        <span
          ><strong>{{ term.name }}</strong> <small>{{ term.slug }}</small></span
        ><button :disabled="busy" @click="emit('edit', term)">编辑</button
        ><button :disabled="busy" @click="emit('remove', term)">删除</button>
      </li>
    </ul>
    <p v-if="authenticated && !termItems.length">暂无{{ termLabel }}。</p>
    <form v-if="termEditing" @submit.prevent="emit('save')">
      <fieldset :disabled="busy">
        <legend>{{ termId ? '编辑' : '新增' }}{{ termLabel }}{{ termDirty ? ' · 未保存' : '' }}</legend>
        <label>名称<input v-model="name" required maxlength="160" /></label>
        <label
          >slug<input
            v-model="slug"
            required
            maxlength="100"
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            placeholder="development"
        /></label>
        <div class="admin-actions">
          <button type="submit" :disabled="!authenticated">保存{{ termLabel }}</button
          ><button type="button" @click="emit('cancel')">取消编辑</button>
        </div>
      </fieldset>
    </form>
  </details>
</template>
<style scoped>
.term-manager {
  border-top: 1px solid #777;
  padding-top: 24px;
}
.term-manager summary {
  cursor: pointer;
  font-weight: bold;
}
.term-list {
  list-style: none;
  padding: 0;
}
.term-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid #aaa;
}
.term-list span {
  flex: 1;
  min-width: 150px;
  overflow-wrap: anywhere;
}
.term-manager form {
  max-width: 600px;
  margin-top: 24px;
}
small {
  font-size: 12px;
  opacity: 0.8;
}
</style>
