import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'

const key = 'yhimhas:editor:drafts:v1'
const draft = {
  id: 'old',
  title: '旧稿',
  slug: 'my-draft',
  published: '2026-12-13',
  category: '开发笔记',
  summary: '简介',
  tags: 'Vue，测试,Vue',
  body: '## 内容',
  updated: '2026-12-13T03:00:00.000Z',
}

async function open(page: Page, raw?: string, denied: 'read' | 'write' | null = null) {
  const writes: string[] = []
  await page.route('**/api/v1/**', (route) => {
    if (route.request().method() !== 'GET') writes.push(route.request().url())
    if (!route.request().url().endsWith('/session'))
      return route.fulfill({ json: { data: [], pagination: { total: 0 } } })
    return route.fulfill({
      json: { data: { user: { id: 'u', username: 'admin', role: 'admin' }, csrfToken: 'fixture' } },
    })
  })
  await page.addInitScript(
    ({ key, raw, denied }) => {
      sessionStorage.setItem('yhimhas:intro:v1', 'seen')
      if (raw !== undefined) localStorage.setItem(key, raw)
      const get = Storage.prototype.getItem,
        set = Storage.prototype.setItem
      Storage.prototype.getItem = function (k) {
        if (k === key && denied === 'read') throw new DOMException('denied', 'SecurityError')
        return get.call(this, k)
      }
      Storage.prototype.setItem = function (k, value) {
        if (k === key && denied === 'write') throw new DOMException('full', 'QuotaExceededError')
        set.call(this, k, value)
      }
    },
    { key, raw, denied },
  )
  await page.goto('/admin/local')
  await expect(page.getByRole('heading', { name: /内容管理/ })).toBeVisible()
  return writes
}
async function editOld(page: Page) {
  await page.getByText(/本地草稿 · 1/).click()
  await page.getByLabel('编辑草稿：旧稿').click()
  await expect(page.getByLabel('文章标题')).toBeFocused()
  await page.getByLabel('文章标题').fill('改稿')
}
async function download(page: Page) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: /导出 Markdown/ }).click()
  const file = await pending
  expect(file.suggestedFilename()).toBe('my-draft.md')
  const content = await readFile(await file.path(), 'utf8')
  expect(content).toContain('title: 改稿')
  expect(content).toContain('slug: my-draft')
  expect(content).toContain('## 内容')
  await expect(page.getByText(/✓ 已保存或导出/)).toBeVisible()
}

test('旧草稿按 ID 更新，非法内容或重复 slug 不下载', async ({ page }) => {
  const writes = await open(page, JSON.stringify([draft]))
  await editOld(page)
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText(/已保存到此浏览器/)).toBeVisible()
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key)
  expect(saved).toEqual([{ ...draft, title: '改稿', updated: expect.any(String) }])
  const downloads: string[] = []
  page.on('download', (file) => downloads.push(file.suggestedFilename()))
  const slug = page.getByPlaceholder('my-new-post')
  for (const [value, error] of [
    ['building', 'slug 与已收录文章重复'],
    ['Bad_slug', 'slug 仅支持'],
  ] as const) {
    await slug.fill(value)
    await page.getByRole('button', { name: /导出 Markdown/ }).click()
    await expect(page.getByRole('status').filter({ hasText: error })).toBeVisible()
    await expect(page.getByText(/● 尚未保存/)).toBeVisible()
  }
  await slug.fill('my-draft')
  await download(page)
  expect(downloads).toEqual(['my-draft.md'])
  expect(writes).toEqual([])
})

test('配额不足保留原列表，阻止切换与离开，导出后允许离开', async ({ page }) => {
  const raw = JSON.stringify([draft])
  const writes = await open(page, raw, 'write')
  await editOld(page)
  await page.getByRole('button', { name: /新建草稿/ }).click()
  await expect(page.getByText(/保存失败，浏览器存储/)).toBeVisible()
  await expect(page.getByLabel('编辑草稿：旧稿')).toBeVisible()
  await expect(page.getByLabel('文章标题')).toHaveValue('改稿')
  await page.getByRole('link', { name: /查看博客/ }).click()
  await expect(page).toHaveURL(/admin\/local$/)
  expect(
    await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))),
  ).toBe(false)
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(raw)
  await download(page)
  await page.getByRole('link', { name: /查看博客/ }).click()
  await expect(page).toHaveURL(/\/blog$/)
  expect(writes).toEqual([])
})

for (const [scenario, raw] of [
  ['无效 JSON', '{'],
  ['空存储值', ''],
  ['字段缺失', '[{}]'],
  ['重复 ID', JSON.stringify([draft, draft])],
  ['拒绝读取', '[]'],
] as const) {
  test('不可读草稿保护原值并可导出 · ' + scenario, async ({ page }) => {
    const writes = await open(page, raw, scenario === '拒绝读取' ? 'read' : null)
    await expect(page.getByText(/无法读取本地草稿/)).toBeVisible()
    await page.getByRole('button', { name: /新建草稿/ }).click()
    await page.getByLabel('文章标题').fill('改稿')
    await page.getByPlaceholder('my-new-post').fill('my-draft')
    await page.getByLabel('文章摘要').fill('简介')
    await page.getByLabel(/标签（逗号分隔）/).fill('Vue')
    await page.getByLabel(/正文 \/ Markdown/).fill('## 内容')
    await page.getByRole('button', { name: '保存草稿' }).click()
    await expect(page.getByText(/本地存储不可用/)).toBeVisible()
    await expect(page.getByText(/● 尚未保存/)).toBeVisible()
    await download(page)
    expect(await page.evaluate((key) => localStorage[key], key)).toBe(raw)
    expect(writes).toEqual([])
  })
}

async function stored(page: Page): Promise<(typeof draft)[]> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key)
}

test('两个标签页分别保存草稿时合并最新列表', async ({ page, context }) => {
  const other = await context.newPage()
  await open(page, '[]')
  await open(other)
  for (const [tab, title] of [
    [page, '甲'],
    [other, '乙'],
  ] as const) {
    await tab.getByRole('button', { name: /新建草稿/ }).click()
    await tab.getByLabel('文章标题').fill(title)
  }
  await Promise.all([page, other].map((tab) => tab.getByRole('button', { name: '保存草稿' }).click()))
  for (const tab of [page, other]) await expect(tab.getByText(/已保存到此浏览器/)).toBeVisible()
  expect((await stored(page)).map((item) => item.title).sort()).toEqual(['乙', '甲'])
  await expect(page.getByLabel('编辑草稿：乙')).toBeVisible()
  await expect(other.getByLabel('编辑草稿：甲')).toBeVisible()
  await page.getByLabel('文章标题').fill('甲二稿')
  await other.getByLabel('文章标题').fill('乙二稿')
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByLabel('编辑草稿：甲二稿')).toBeVisible()
  await other.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByLabel('编辑草稿：乙二稿')).toBeVisible()
  expect((await stored(page)).map((item) => item.title).sort()).toEqual(['乙二稿', '甲二稿'])
})

test('两个标签页修改同一草稿时保留先保存的版本和本页输入，允许另存副本', async ({ page, context }) => {
  const other = await context.newPage()
  await open(page, JSON.stringify([draft]))
  await open(other)
  await editOld(page)
  await editOld(other)
  await page.getByLabel('文章标题').fill('先保存')
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText(/已保存到此浏览器/)).toBeVisible()
  const first = await stored(page)
  await other.getByRole('button', { name: '保存草稿' }).click()
  await expect(other.getByText(/其他标签页/)).toBeVisible()
  await other.getByRole('button', { name: /新建草稿/ }).click()
  await other.getByRole('link', { name: /查看博客/ }).click()
  await expect(other).toHaveURL(/admin\/local$/)
  await expect(other.getByLabel('文章标题')).toHaveValue('改稿')
  await expect(other.getByText(/● 尚未保存/)).toBeVisible()
  expect(
    await other.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))),
  ).toBe(false)
  expect(await stored(other)).toEqual(first)
  await other.getByRole('button', { name: '另存为新草稿' }).click()
  await expect(other.getByText(/✓ 已保存或导出/)).toBeVisible()
  const [copy, original] = await stored(page)
  expect(original).toEqual(first[0])
  expect(copy.id).not.toBe(draft.id)
  expect(copy.title).toBe('改稿')
  await other.getByLabel('文章标题').fill('副本二稿')
  await other.getByRole('button', { name: '保存草稿' }).click()
  await expect(other.getByLabel('编辑草稿：副本二稿')).toBeVisible()
  expect(await stored(page)).toEqual([{ ...copy, title: '副本二稿', updated: expect.any(String) }, original])
})

test('等待写锁时继续输入，保存只确认提交时的快照，关闭页面不会绕过锁', async ({ page, context }) => {
  const other = await context.newPage()
  await open(page, JSON.stringify([draft]))
  await open(other)
  await editOld(page)
  await other.evaluate(
    (key) =>
      new Promise<void>((acquired) => {
        void navigator.locks.request(
          key,
          () =>
            new Promise<void>((release) => {
              window.addEventListener('release-lock', () => release(), { once: true })
              acquired()
            }),
        )
      }),
    key,
  )
  try {
    await page.getByRole('button', { name: '保存草稿' }).click()
    await expect
      .poll(() =>
        page.evaluate(
          async (key) => (await navigator.locks.query()).pending?.some((lock) => lock.name === key),
          key,
        ),
      )
      .toBe(true)
    await page.getByLabel('文章标题').fill('等待时继续改稿')
    expect(
      await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))),
    ).toBe(false)
    expect(await stored(other)).toEqual([draft])
  } finally {
    await other.evaluate(() => window.dispatchEvent(new Event('release-lock')))
  }
  await expect(page.getByText(/后续输入仍需保存/)).toBeVisible()
  await expect(page.getByLabel('文章标题')).toHaveValue('等待时继续改稿')
  expect((await stored(other))[0].title).toBe('改稿')
  await page.getByRole('link', { name: /查看博客/ }).click()
  await expect(page).toHaveURL(/\/blog$/)
  expect((await stored(other))[0].title).toBe('等待时继续改稿')
})

for (const [scenario, latest] of [
  ['同时间戳但正文改变', [{ ...draft, body: '另一个页面的正文' }]],
  ['原稿移除', []],
] as const) {
  test('没有收到 storage 通知时，保存仍检查最新数据 · ' + scenario, async ({ page }) => {
    await open(page, JSON.stringify([draft]))
    await editOld(page)
    // Same-document writes do not dispatch a storage event to this page.
    await page.evaluate(({ key, latest }) => localStorage.setItem(key, JSON.stringify(latest)), {
      key,
      latest,
    })
    await page.getByRole('button', { name: '保存草稿' }).click()
    await expect(page.getByText(/保存冲突/)).toBeVisible()
    expect(await stored(page)).toEqual(latest)
    await download(page)
    expect(await stored(page)).toEqual(latest)
  })
}

test('保存前存储损坏时保持原值并提示读取故障', async ({ page }) => {
  await open(page, JSON.stringify([draft]))
  await editOld(page)
  await page.evaluate((key) => localStorage.setItem(key, '{'), key)
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText(/无法读取本地草稿/)).toBeVisible()
  await expect(page.getByLabel('文章标题')).toHaveValue('改稿')
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe('{')
  await download(page)
})
test('无法获取跨标签页锁时保留原稿且仍可导出', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  await open(page, JSON.stringify([draft]))
  await editOld(page)
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText(/无法协调多个标签页/)).toBeVisible()
  expect(await stored(page)).toEqual([draft])
  await download(page)
})
