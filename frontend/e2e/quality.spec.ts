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

async function adminMusicFixture(page: Page) {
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
