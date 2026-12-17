import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

import { API, CITY, databaseAvailable } from './support/trade-fixtures'
import { testAdmin } from './support/test-stack'

test.use({
  trace: 'off',
  viewport: { width: 1366, height: 900 },
  // Windows 无头 Chrome 在首屏截图时可能无法读取 GPU 帧，仅此组浏览器测试使用软件渲染。
  ...(process.platform === 'win32' ? { launchOptions: { args: ['--disable-gpu'] } } : {}),
})

for (const collection of ['articles', 'videos'] as const) {
  test('运营从列表编辑已上线内容、取消删除、确认下线并删除 ' + collection, async ({ page, request }, info) => {
    test.setTimeout(100_000)
    const password = process.env.DEV_OPERATOR_PASSWORD
    test.skip(!password || !databaseAvailable(), '需要本机独立验收库和运营账号')
    const login = await request.post(API + '/api/v1/auth/login', { data: { loginName: 'dev-operator', password } })
    expect(login.ok()).toBe(true)
    const headers = { Authorization: 'Bearer ' + (await login.json()).accessToken }
    const video = collection === 'videos'
    const title = (video ? '视频' : '知识') + '列表验收-' + randomUUID().slice(0, 8)
    const changed = title + '已修改'
    async function upload(name: string, mimeType: string) {
      const path = join(__dirname, '../src/static', mimeType.startsWith('video') ? 'videos' : 'images', 'preview', name)
      const response = await request.post(API + '/api/v1/ops/media', {
        headers, multipart: { file: { name, mimeType, buffer: readFileSync(path) } },
      })
      expect(response.status()).toBe(201)
      return (await response.json()).url
    }
    const base = API + '/api/v1/ops/content/' + collection
    const draft = await request.post(base, { headers, data: {
      title, cityCode: CITY, authorKind: 'PLATFORM', authorName: '平台运营', sample: true,
      coverUrl: await upload('robot-rover.jpg', 'image/jpeg'),
      ...(video
        ? { playUrl: await upload('study-camp-day.mp4', 'video/mp4'), durationSeconds: 10, orientation: 'PORTRAIT' }
        : { kind: 'KNOWLEDGE', blocks: [{ type: 'PARAGRAPH', text: '验证在列表修改标题和撤下文章。' }] }),
    } })
    expect(draft.status()).toBe(201)
    const created = await draft.json()
    const id = video ? created.videoId : created.articleId
    expect(id).toBeTruthy()
    const item = base + '/' + id
    const adminItem = testAdmin + new URL(item).pathname
    const publicItem = API + '/api/v1/content/' + collection + '/' + id + '?cityCode=' + CITY
    try {
      const publish = await request.post(item + '/publish', { headers, data: { version: created.version } })
      expect(publish.ok()).toBe(true)
      await page.goto(testAdmin + '/content?tab=' + collection)
      await page.locator('input[autocomplete=username]').fill('dev-operator')
      await page.locator('input[autocomplete=current-password]').fill(password!)
      await page.locator('form').getByRole('button', { name: '登录' }).click()
      const row = page.getByRole('row').filter({ hasText: title })
      const edit = row.getByRole('button', { name: '编辑', exact: true })
      const remove = row.getByRole('button', { name: '删除', exact: true })
      const dialog = page.locator('.el-message-box:visible')
      await expect(edit).toBeVisible()
      await expect(remove).toBeVisible()
      await expect(page.locator('.el-loading-mask:visible')).toHaveCount(0)
      await expect(row).toContainText('业务录入')
      const dataOrigin = row.getByRole('cell', { name: '业务录入' })
      const actions = row.getByRole('cell').filter({ has: page.getByRole('button', { name: '编辑', exact: true }) })
      const originBox = await dataOrigin.boundingBox()
      const actionBox = await actions.boundingBox()
      expect(originBox!.x + originBox!.width).toBeLessThanOrEqual(actionBox!.x + 1)
      // Chrome 在刚完成路由切换时偶尔拒绝取帧。只重试截图，业务操作始终执行一次。
      await expect(async () => {
        await page.screenshot({ path: info.outputPath(collection + '.png'), animations: 'disabled' })
      }).toPass({ intervals: [250, 500], timeout: 5000 })
      await edit.click()
      await expect(page).toHaveURL(testAdmin + '/content/' + collection + '/' + id)
      const field = page.locator('.el-form-item').filter({ has: page.getByText('标题', { exact: true }) }).locator('input')
      await expect(field).toHaveValue(title)
      await field.fill(changed)
      await page.getByRole('button', { name: '保存', exact: true }).click()
      const saved = page.waitForResponse(r => r.url() === adminItem && r.request().method() === 'PUT')
      await dialog.getByRole('button', { name: '保存', exact: true }).click()
      expect((await saved).ok()).toBe(true)
      await page.getByRole('button', { name: '返回列表' }).click()
      await expect(row).toContainText(changed)
      await remove.click()
      await expect(dialog).toContainText(changed)
      await dialog.getByRole('button', { name: '取消' }).click()
      await expect(dialog).toHaveCount(0)
      expect(await (await request.get(publicItem)).json()).toMatchObject({ title: changed })
      await remove.click()
      const deleted = page.waitForResponse(r => r.url().startsWith(adminItem + '?') && r.request().method() === 'DELETE')
      await dialog.getByRole('button', { name: '下线并删除', exact: true }).click()
      expect((await deleted).ok()).toBe(true)
      await expect(row).toHaveCount(0)
      expect((await request.get(publicItem)).status()).toBe(404)
      expect((await request.get(item, { headers })).status()).toBe(404)
      await page.reload()
      await expect(page.getByRole('table').first()).toBeVisible()
      await expect(row).toHaveCount(0)
    } finally {
      // 测试中途失败时仅清理本次创建的记录。
      const remaining = await request.get(item, { headers })
      if (remaining.ok()) {
        let content = await remaining.json()
        if (content.status === 'PUBLISHED') {
          content = await (await request.post(item + '/offline', { headers, data: { version: content.version } })).json()
        }
        expect((await request.delete(item, { headers, params: { version: content.version } })).ok()).toBe(true)
      }
    }
  })
}
