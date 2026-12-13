import { computed, onBeforeUnmount, reactive, ref, watch, type Ref } from 'vue'
import { blogApi, type AdminPost, type PostInput } from './blogApi.ts'

export function useArticleEditor(
  authenticated: Ref<boolean>,
  busy: Ref<boolean>,
  conflict: Ref<boolean>,
  handleError: (e: unknown) => void,
) {
  const selected = ref<AdminPost>()
  const editing = ref(false)
  const blank = (): PostInput => ({
    slug: '',
    title: '',
    summary: '',
    contentMarkdown: '',
    categoryId: null,
    tagIds: [],
  })
  const form = reactive<PostInput>(blank())
  const snapshot = ref(JSON.stringify(form))
  const dirty = computed(() => editing.value && snapshot.value !== JSON.stringify(form))
  const autoSaveEnabled = ref(false),
    autoSaveMessage = ref(''),
    autoSavePaused = ref(false),
    autoSaving = ref(false)
  let autoSaveTimer: ReturnType<typeof setTimeout> | undefined
  watch(
    () => [
      JSON.stringify(form),
      authenticated.value,
      autoSaveEnabled.value,
      conflict.value,
      busy.value,
      autoSaving.value,
      selected.value?.id,
    ],
    () => {
      clearTimeout(autoSaveTimer)
      if (
        autoSaveEnabled.value &&
        !autoSavePaused.value &&
        authenticated.value &&
        selected.value &&
        dirty.value &&
        !conflict.value &&
        !busy.value &&
        !autoSaving.value
      )
        autoSaveTimer = setTimeout(() => void autoSaveRevision(), 2000)
    },
  )
  watch(autoSaveEnabled, () => {
    autoSavePaused.value = false
    autoSaveMessage.value = autoSaveEnabled.value ? '输入变化后自动保存修订，不自动发布。' : ''
  })
  async function autoSaveRevision() {
    const current = selected.value
    if (
      !autoSaveEnabled.value ||
      autoSavePaused.value ||
      !current ||
      !authenticated.value ||
      !dirty.value ||
      conflict.value ||
      busy.value ||
      autoSaving.value
    )
      return
    const captured = JSON.stringify(form),
      { slug, ...input } = JSON.parse(captured) as PostInput
    autoSaving.value = true
    autoSaveMessage.value = '正在保存修订…'
    try {
      if (new TextEncoder().encode(input.contentMarkdown).length > 200 * 1024)
        throw new Error('正文最多 200 KiB，当前输入已保留。')
      const result = await blogApi.update(current.id, current.version, input)
      if (selected.value?.id !== current.id) return
      selected.value = result
      snapshot.value = captured
      autoSaveMessage.value = dirty.value
        ? '上一版已保存，仍有新输入待保存。'
        : '修订已自动保存，公开内容未改变。'
    } catch (e) {
      autoSavePaused.value = true
      autoSaveMessage.value = '自动保存已暂停，输入保留；处理错误后重新开启。'
      handleError(e)
    } finally {
      autoSaving.value = false
    }
  }
  onBeforeUnmount(() => clearTimeout(autoSaveTimer))
  function fill(post?: AdminPost) {
    selected.value = post
    const content = post?.revision ?? post
    Object.assign(
      form,
      post
        ? {
            slug: post.slug,
            title: content!.title,
            summary: content!.summary,
            contentMarkdown: content!.contentMarkdown,
            categoryId: content!.categoryId,
            tagIds: [...content!.tagIds],
          }
        : blank(),
    )
    snapshot.value = JSON.stringify(form)
    editing.value = true
    conflict.value = false
  }
  return {
    selected,
    editing,
    blank,
    form,
    snapshot,
    dirty,
    autoSaveEnabled,
    autoSaveMessage,
    autoSavePaused,
    autoSaving,
    autoSaveRevision,
    fill,
  }
}
