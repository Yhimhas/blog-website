import { computed, reactive, ref, type Ref } from 'vue'
import type { Term, TermKind } from './blogApi.ts'

export function useTermEditor(categories: Ref<Term[]>, tags: Ref<Term[]>, busy: Ref<boolean>) {
  const termKind = ref<TermKind>('categories')
  const termPanel = ref<HTMLDetailsElement>()
  const termEditing = ref(false)
  const termId = ref<string>()
  const termForm = reactive({ name: '', slug: '' })
  const termSnapshot = ref(JSON.stringify(termForm))
  const termDirty = computed(() => termEditing.value && termSnapshot.value !== JSON.stringify(termForm))
  const termItems = computed(() => (termKind.value === 'categories' ? categories.value : tags.value))
  const termLabel = computed(() => (termKind.value === 'categories' ? '分类' : '标签'))
  function editTerm(term?: Term, kind = termKind.value) {
    if (busy.value || (termDirty.value && !window.confirm('分类标签有未保存的修改，确定放弃这些修改吗？')))
      return
    termKind.value = kind
    termId.value = term?.id
    Object.assign(termForm, { name: term?.name ?? '', slug: term?.slug ?? '' })
    termSnapshot.value = JSON.stringify(termForm)
    termEditing.value = true
  }
  function openTermManager() {
    if (!termPanel.value) return
    termPanel.value.open = true
    termPanel.value.scrollIntoView({ block: 'start' })
    termPanel.value.querySelector('summary')?.focus()
  }
  function cancelTerm() {
    if (termDirty.value && !window.confirm('确定放弃尚未保存的分类标签修改吗？')) return
    termEditing.value = false
  }
  return {
    termKind,
    termPanel,
    termEditing,
    termId,
    termForm,
    termSnapshot,
    termDirty,
    termItems,
    termLabel,
    editTerm,
    openTermManager,
    cancelTerm,
  }
}
