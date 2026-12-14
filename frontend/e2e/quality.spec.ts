/// <reference lib="dom" />
import { test, expect, type Page } from '@playwright/test'
const post = {
  id: 'p',
  slug: 'one',
  title: '第一篇',
  summary: '摘要',
  tags: [{ id: 't', name: 'Vue', slug: 'vue' }],
  category: null,
  publishedAt: '2026-10-05T00:00:00Z',
  updatedAt: '2026-10-05T00:00:00Z',
  contentMarkdown: '## 中文\n\n正文\n\n## 中文\n\n结尾',
}
async function fixture(page: Page, role = 'guest') {
  let total = 21
  await page.addInitScript(() => sessionStorage.setItem('yhimhas:intro:v1', 'seen'))
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.slice(7)
    if (path === '/session') {
      if (request.method() === 'POST') role = 'admin'
      if (role === 'guest') return route.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED' } } })
      return route.fulfill({
        json: { data: { user: { role, id: 'u', username: 'user' }, csrfToken: 'token' } },
      })
    }
    if (path === '/categories')
      return route.fulfill({ json: { data: [{ id: 'c', slug: 'all', name: '同名分类' }] } })
    if (path === '/posts/one') return route.fulfill({ json: { data: post } })
    if (path === '/posts') {
      const q = url.searchParams
      const title =
        q.get('category') === 'all'
          ? '分类结果'
          : q.get('tag') === 'vue'
            ? '标签结果'
            : q.get('page') === '2'
              ? '第二页'
              : post.title
      return route.fulfill({ json: { data: [{ ...post, title }], pagination: { total } } })
    }
    if (path === '/admin/seo')
      return route.fulfill({
        json: {
          data: {
            sourceId: '11111111-2222-3333-4444-555555555555',
            revision: '2',
            appliedRevision: '2',
            lastAttemptAt: null,
            publishedAt: null,
            lastError: '',
          },
        },
      })
    return route.fulfill({ json: { data: [], pagination: { total: 0 } } })
  })
  return () => {
    total--
  }
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}
test('公开统计与故障提示', async ({ page }) => {
  const archive = await fixture(page)
  await page.goto('/about')
  const count = page.locator('.profile-facts strong').first()
  await expect(count).toHaveText('21')
  await expect(page.locator('.profile-facts strong').nth(1)).toHaveText('1')
  archive()
  await page.reload()
  await expect(count).toHaveText('20')
  await page.route('**/api/v1/posts?*', (route) => route.fulfill({ status: 503, json: {} }))
  await page.reload()
  await expect(count).toHaveText('暂不可用')
})
test('真实 all 分类、分页、标签与后退', async ({ page }) => {
  await fixture(page)
  await page.goto('/blog')
  await expect(page.locator('.new-label')).toBeVisible()
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.getByText('第二页', { exact: true })).toBeVisible()
  await expect(page.locator('.new-label')).toHaveCount(0)
  await page.getByRole('tab', { name: '同名分类' }).click()
  await expect(page).toHaveURL(/blog\?category=all$/)
  await expect(page.getByText('分类结果', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '全部文章' }).click()
  await expect(page).toHaveURL(/\/blog$/)
  await page.locator('.tags a').click()
  await expect(page.getByText('标签结果', { exact: true })).toBeVisible()
  await expect(page.locator('.new-label')).toHaveCount(0)
  await page.goBack()
  await expect(page.locator('.new-label')).toBeVisible()
})
test('中文锚点与键盘返回列表', async ({ page }) => {
  await fixture(page)
  await page.goto('/blog/one#heading-中文-2')
  await expect(page.locator('[id="heading-中文-2"]')).toBeVisible()
  await expect(page.locator('[id="heading-中文"]')).toHaveCount(1)
  const link = page.getByRole('link', { name: '返回文章列表' })
  await link.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/blog$/)
})
test('访客登录后返回管理页，390px 仍可编辑', async ({ page }) => {
  await fixture(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/admin')
  await expect(page).toHaveURL(/login\?next=/)
  await page.getByLabel('用户名').fill('owner')
  await page.getByLabel('密码').fill('test-only')
  await page.locator('form button').click()
  await expect(page).toHaveURL(/\/admin$/)
  await page.getByRole('button', { name: '新建文章' }).click()
  await page.getByLabel('Markdown 正文').fill('中文草稿')
  await noOverflow(page)
})
test('普通用户不能打开音乐管理', async ({ page }) => {
  await fixture(page, 'user')
  await page.goto('/admin/music')
  await expect(page.getByText('当前账号没有文章管理权限。')).toBeVisible()
})
async function musicFixture(page: Page) {
  await fixture(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    class FakeAudio extends EventTarget {
      paused = true
      volume = 1
      duration = 60
      currentTime = 0
      src = ''
      async play() {
        this.paused = false
        this.dispatchEvent(new Event('playing'))
      }
      pause() {
        this.paused = true
        this.dispatchEvent(new Event('pause'))
      }
      removeAttribute() {
        return
      }
      load() {
        return
      }
    }
    Object.defineProperty(window, 'Audio', { value: FakeAudio })
  })
  let sessions = 0
  await page.route('**/api/v1/music/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/stop')) return route.fulfill({ status: 204 })
    if (path.includes('playback-sessions')) {
      const sessionId = String(++sessions)
      return route.fulfill({
        json: {
          data: {
            sessionId,
            status: 'ready',
            streamUrl: '/api/v1/music/streams/' + sessionId,
            durationSeconds: 60,
            seekMode: 'restart',
            capability: {
              mediaKind: 'full',
              trackDurationSeconds: 60,
              streamDurationSeconds: 60,
              previewStartSeconds: null,
              previewEndSeconds: null,
            },
          },
        },
      })
    }
    if (path.endsWith('/playlists'))
      return route.fulfill({
        json: {
          libraryVersion: '1',
          data: [
            {
              id: 'source',
              title: 'test',
              provider: 'netease',
              sourceUrl: 'https://music.163.com/playlist?id=1',
              syncStatus: 'ready',
            },
          ],
        },
      })
    if (path.endsWith('/tracks'))
      return route.fulfill({
        json: {
          libraryVersion: '1',
          data: ['A', 'B', 'C'].map((title) => ({
            id: title,
            title,
            provider: 'netease',
            availability: 'unknown',
            sourceUrl: 'https://music.163.com/song?id=1',
          })),
          pagination: { page: 1, pageSize: 50, total: 3 },
        },
      })
    return route.fulfill({ status: 503, json: {} })
  })
  await page.goto('/music')
  return () => sessions
}
test('390px 音乐队列跨页保持暂停并按指定顺序切歌', async ({ page }) => {
  const sessions = await musicFixture(page)
  await page.getByRole('tab', { name: /音乐库/ }).click()
  await page.getByLabel('选择曲目：A').click()
  await page.locator('.music-player-controls').getByText('暂停').click()
  await page.getByLabel('下一首播放：C').click()
  await page.locator('.playback-queue summary').click()
  await expect(page.getByLabel('移出队列：C')).toBeVisible()
  await noOverflow(page)
  await page.getByLabel('返回博客').click()
  await expect(page.locator('.mini-music').getByText('播放', { exact: true })).toBeVisible()
  expect(sessions()).toBe(1)
  await page.locator('.mini-music').getByLabel('下一首').click()
  await expect(page.locator('.mini-music__title')).toContainText('C')
  await page.locator('.mini-music__title').click()
  await expect(page.locator('.music-player-title h2')).toHaveText('C')
  expect(sessions()).toBe(2)
})

test('390px 键盘切换栏目，暂停定位后跨文章页保留音量和队列', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const sessions = await musicFixture(page)
  await page.getByRole('tab', { name: /发现/ }).press('ArrowRight')
  await expect(page.getByRole('tab', { name: /音乐库/, selected: true })).toBeFocused()
  await page.getByLabel('选择曲目：A').click()
  await page.locator('.music-player-controls').getByText('暂停').click()
  await page.getByLabel('音量').fill('0.35')
  await page.getByLabel('播放进度').fill('15')
  await expect(page.locator('#music-playback-status')).toContainText('已定位')
  await page.getByLabel('下一首播放：C').click()
  await page.getByLabel('返回博客').click()
  await page.getByRole('link', { name: post.title, exact: true }).click()
  await expect(page).toHaveURL(/\/blog\/one$/)
  const mini = page.locator('.mini-music')
  await expect(mini.getByRole('button', { name: '播放', exact: true })).toBeVisible()
  await expect(mini.getByLabel('播放进度')).toHaveValue('15')
  await expect(mini.locator('.mini-music__title')).toContainText('A')
  expect(sessions()).toBe(2)
  await mini.locator('.mini-music__title').click()
  await expect(page.getByLabel('音量')).toHaveValue('0.35')
  await page.locator('.music-player-controls').getByLabel('下一首').click()
  await expect(page.locator('.music-player-title h2')).toHaveText('C')
  await expect(page.locator('.music-player-controls').getByText('暂停')).toBeVisible()
  expect(sessions()).toBe(3)
})

async function adminMusicFixture(page: Page, active = false) {
  await fixture(page, 'admin')
  const history: string[] = []
  const patches: unknown[] = []
  let finishSave!: () => void
  const saving = new Promise<void>((resolve) => {
    finishSave = resolve
  })
  let finishOld!: () => void
  const old = new Promise<void>((resolve) => {
    finishOld = resolve
  })
  let oldReturned!: () => void
  const delivered = new Promise<void>((resolve) => {
    oldReturned = resolve
  })
  let refreshes = 0
  await page.route('**/api/v1/admin/music/**', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'PATCH') {
      patches.push([url.pathname, route.request().postDataJSON()])
      await saving
      return route.fulfill({ status: 204 })
    }
    if (url.pathname.endsWith('/playlists')) {
      refreshes++
      return route.fulfill({
        json: {
          data: ['one', 'two'].map((id) => ({
            id,
            version: refreshes,
            runId: active && refreshes === 1 ? 'running' : null,
            title: id,
            displayName: 'remote-' + refreshes,
            provider: 'netease',
            syncIntervalSeconds: 300,
            enabled: true,
            sourceUrl: 'https://music.163.com/',
          })),
        },
      })
    }
    if (url.pathname.endsWith('/status')) return route.fulfill({ json: { data: { heapBytes: 0 } } })
    const sourceId = url.searchParams.get('sourceId')
    const current = url.searchParams.get('page')
    history.push([sourceId, current, url.searchParams.get('pageSize')].join('/'))
    if (sourceId === 'one') await old
    await route.fulfill({
      json: {
        data: sourceId
          ? [
              {
                runId: sourceId,
                sourceId,
                triggerKind: 'manual',
                status: 'ready',
                startedAt: '2026-12-13T04:10:00Z',
              },
            ]
          : [],
        pagination: { total: 11 },
      },
    })
    if (sourceId === 'one') oldReturned()
  })
  await page.goto('/admin/music')
  const first = page.locator('.source-card').first(),
    second = page.locator('.source-card').last()
  await first.getByText('编辑显示名与周期').click()
  await first.getByLabel('显示名').fill('尚未保存')
  await first.getByLabel('同步周期').fill('17')
  return { first, second, history, patches, finishSave, finishOld, delivered }
}

test('来源轮询保留编辑内容，迟到的同步记录不会覆盖新选择', async ({ page }) => {
  const { first, second, history, finishOld, delivered } = await adminMusicFixture(page)
  await first.getByText('查看记录').click()
  await expect.poll(() => history.at(-1)).toBe('one/1/10')
  await second.getByText('查看记录').click()
  await expect(page.locator('.history')).toContainText('two / manual')
  finishOld()
  await delivered
  await expect(page.locator('.history')).toContainText('two / manual')
  await expect(page.locator('.history')).toContainText('12:10:00')
  await expect(first.getByLabel('显示名')).toHaveValue('尚未保存')
  await expect(first.getByLabel('同步周期')).toHaveValue('17')
  expect(history).toEqual(['/1/10', 'one/1/10', 'two/1/10'])
  await noOverflow(page)
})

test('来源切换只刷新一次并重置页码，保存旧来源不关闭新表单', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { first, second, history, patches, finishSave } = await adminMusicFixture(page)
  await page.getByRole('button', { name: '下一页' }).click()
  await expect.poll(() => history.at(-1)).toBe('/2/10')
  const select = page.getByRole('combobox')
  await select.focus()
  await select.selectOption('two')
  await expect(select).toBeFocused()
  await expect(page.locator('.history')).toContainText('two / manual')
  await expect(page.getByRole('button', { name: '上一页' })).toBeDisabled()
  await noOverflow(page)
  await first.getByRole('button', { name: '保存' }).click()
  await expect
    .poll(() => patches)
    .toEqual([
      [
        '/api/v1/admin/music/playlists/one',
        { version: 1, displayName: '尚未保存', syncIntervalSeconds: 1020 },
      ],
    ])
  await second.getByText('编辑显示名与周期').click()
  const field = second.getByLabel('显示名')
  await expect(field).toBeDisabled()
  const before = await field.inputValue()
  finishSave()
  await expect(field).toBeEnabled()
  await expect(field).toHaveValue(before)
  expect(history).toEqual(['/1/10', '/2/10', 'two/1/10', 'two/1/10'])
  expect(patches).toHaveLength(1)
})

test('分类面板展开并聚焦，标签冲突不锁定文章或覆盖输入', async ({ page }) => {
  await fixture(page, 'admin')
  await page.route('**/api/v1/admin/tags', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 409, json: { error: { code: 'CONFLICT' } } })
      : route.fulfill({ json: { data: [] } }),
  )
  await page.goto('/admin')
  await page.getByRole('button', { name: '新建文章' }).click()
  const title = page.getByLabel('标题', { exact: true })
  await title.fill('不覆盖此标题')
  await page.getByRole('button', { name: '分类与标签管理' }).click()
  const panel = page.locator('.term-manager')
  await expect(panel.locator('summary')).toBeFocused()
  await panel.getByRole('button', { name: '管理标签' }).click()
  await panel.getByLabel('名称').fill('同名标签')
  await panel.getByLabel('slug').fill('same')
  await panel.getByRole('button', { name: '保存标签' }).click()
  await expect(page.getByText(/这个分类或标签 slug 已被使用/)).toBeVisible()
  await expect(panel.getByLabel('名称')).toHaveValue('同名标签')
  await expect(title).toHaveValue('不覆盖此标题')
  await expect(page.getByRole('button', { name: '保存文章' })).toBeEnabled()
})

test('取消或保存失败不发布，创建成功后发布失败可按原版本重试', async ({ page }) => {
  await fixture(page, 'admin')
  const writes: string[] = []
  const saved = {
    ...post,
    id: 'saved',
    categoryId: null,
    tagIds: [],
    version: 4,
    revision: null,
    status: 'draft',
  }
  await page.route('**/api/v1/admin/posts**', async (route) => {
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ json: { data: [], pagination: { total: 0 } } })
    const path = new URL(request.url()).pathname.slice('/api/v1/admin/posts'.length)
    writes.push(
      [request.method(), 'posts' + path, request.postDataJSON().version]
        .filter((v) => v !== undefined)
        .join(' '),
    )
    if (writes.length === 1 || writes.length === 3)
      return route.fulfill({ status: 503, json: { error: { code: 'NOT_READY', message: '请稍后再试' } } })
    await route.fulfill({ json: { data: path ? { ...saved, version: 5, status: 'published' } : saved } })
  })
  await page.goto('/admin')
  await page.getByRole('button', { name: '新建文章' }).click()
  await page.getByLabel('标题', { exact: true }).fill('第一篇')
  await page.getByPlaceholder('my-first-post').fill('one')
  await page.getByLabel('Markdown 正文').fill('正文')
  const publish = page.getByRole('button', { name: '确认发布' })
  page.once('dialog', (dialog) => dialog.dismiss())
  await publish.click()
  expect(writes).toEqual([])
  page.on('dialog', (dialog) => dialog.accept())
  await publish.click()
  await expect(page.getByText('请稍后再试')).toBeVisible()
  expect(writes).toEqual(['POST posts'])
  await publish.click()
  await expect(page.getByText('文章已保存。')).toBeVisible()
  await expect(page.getByText('请稍后再试')).toBeVisible()
  await expect(page.getByText(/已发布到数据库/)).toHaveCount(0)
  await publish.click()
  await expect(page.getByText(/^文章已发布到数据库/)).toBeVisible()
  expect(writes).toEqual([
    'POST posts',
    'POST posts',
    'POST posts/saved/publish 4',
    'POST posts/saved/publish 4',
  ])
})

test('已修改文章先更新，再用新版本发布并归档', async ({ page }) => {
  await fixture(page, 'admin')
  const writes: unknown[] = []
  let saved = { ...post, categoryId: null, tagIds: [], version: 4, revision: null, status: 'draft' }
  await page.route('**/api/v1/admin/posts**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.slice('/api/v1/admin/posts'.length)
    if (!path) return route.fulfill({ json: { data: [saved], pagination: { total: 1 } } })
    if (request.method() !== 'GET') {
      const { version, title } = request.postDataJSON()
      writes.push([request.method(), path, version])
      saved = {
        ...saved,
        title: title ?? saved.title,
        version: version + 1,
        status: path.endsWith('/publish') ? 'published' : path.endsWith('/archive') ? 'archived' : 'draft',
      }
    }
    return route.fulfill({ json: { data: saved } })
  })
  await page.goto('/admin')
  await page.getByRole('button', { name: /第一篇/ }).click()
  await page.getByLabel('标题', { exact: true }).fill('新标题')
  page.on('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: '确认发布' }).click()
  await expect(page.getByText(/^文章已发布到数据库/)).toBeVisible()
  await page.getByRole('button', { name: '归档文章' }).click()
  await expect(page.getByText(/^文章已归档，公开 API/)).toBeVisible()
  expect(writes).toEqual([
    ['PATCH', '/p', 4],
    ['POST', '/p/publish', 5],
    ['POST', '/p/archive', 6],
  ])
})

test('同步轮询从两秒转为空闲三十秒，离开音乐管理时取消在途保存', async ({ page }) => {
  await page.clock.install()
  const { first, history, patches, finishSave } = await adminMusicFixture(page, true)
  await page.clock.fastForward(2100)
  await expect.poll(() => history.length).toBe(2)
  await expect(first.getByRole('button', { name: '立即同步' })).toBeEnabled()
  await page.clock.fastForward(10000)
  expect(history).toHaveLength(2)
  await page.clock.fastForward(20500)
  await expect.poll(() => history.length).toBe(3)
  await expect(first.getByLabel('显示名')).toHaveValue('尚未保存')
  await first.getByRole('button', { name: '保存' }).click()
  await expect.poll(() => patches.length).toBe(1)
  const failed = page.waitForEvent('requestfailed', {
    predicate: (request) => request.method() === 'PATCH',
    timeout: 5000,
  })
  try {
    await page.locator('.admin-music').getByRole('link', { name: '文章管理' }).click()
    await expect(page).toHaveURL(/\/admin$/)
    await failed
  } finally {
    finishSave()
  }
  await page.clock.fastForward(31000)
  expect(history).toHaveLength(3)
})
