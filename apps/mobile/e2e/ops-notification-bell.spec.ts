import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test, type APIRequestContext } from '@playwright/test'

import { openSignedIn, randomPhone, signUpByApi } from './support/account-fixtures'
import { startDeskReception } from './support/reception-fixtures'
import { PLATFORM_DESK } from './support/support-fixtures'
import { testAdmin } from './support/test-stack'
import { API, apiLogin, BUYER, CITY, databaseAvailable, devPassword, MERCHANT, type Session } from './support/trade-fixtures'

test.use({
  trace: 'off',
  viewport: { width: 1440, height: 900 },
  ...(process.platform === 'win32' ? { launchOptions: { args: ['--disable-gpu'] } } : {}),
})

const endpoint = API + '/api/v1/ops/dashboard/pending'
const fields = [
  'knowledgeReviews', 'videoReviews', 'qualificationReviews', 'merchantProfileReviews',
  'providerProfileReviews', 'pendingFeedback', 'refundFailedOrders',
] as const

async function pending(request: APIRequestContext, headers: Session['headers']) {
  const response = await request.get(endpoint, { headers })
  expect(response.status()).toBe(200)
  const result: Record<typeof fields[number], number> = await response.json()
  for (const field of fields) {
    expect(Number.isSafeInteger(result[field]), field).toBe(true)
    expect(result[field], field).toBeGreaterThanOrEqual(0)
  }
  return result
}

test('运营铃铛汇总客服未读和待办，打开保留计数，按类型退回投稿后逐条消除', async ({ page, request }, info) => {
  test.setTimeout(120_000)
  const password = process.env.DEV_OPERATOR_PASSWORD
  test.skip(!password || !databaseAvailable(), '需要独立验收数据库和运营账号')
  const buyer = await apiLogin(request, BUYER)
  const merchant = await apiLogin(request, MERCHANT)
  const support = await apiLogin(request, 'dev-support')
  if (!buyer || !merchant || !support || !password) throw new Error('请准备验收栈的客户、商家、客服和运营账号')
  expect((await request.get(endpoint)).status()).toBe(401)
  for (const account of [buyer, merchant]) {
    expect((await request.get(endpoint, { headers: account.headers })).status()).toBe(403)
  }
  const login = await request.post(API + '/api/v1/auth/login', { data: { loginName: 'dev-operator', password } })
  expect(login.status()).toBe(200)
  const headers = { Authorization: 'Bearer ' + (await login.json()).accessToken }
  const before = await pending(request, headers)
  expect(before.pendingFeedback).toBe(0)
  const desk = await request.get(API + PLATFORM_DESK, { headers, params: { scope: 'ALL', page: 1, size: 1 } })
  expect(desk.status()).toBe(200)
  const { unreadCount } = await desk.json()
  const baseline = fields.reduce((sum, field) => sum + before[field], Number(unreadCount))

  // 只删除本次通过客户接口创建的两条投稿，保留其他用例已有的待办和会话。
  const created: string[] = []
  const submit = async (type: 'knowledge' | 'video') => {
    const article = type === 'knowledge'
    const asset = article ? 'images/preview/robot-rover.jpg' : 'videos/preview/study-camp-day.mp4'
    const upload = await request.post(API + '/api/v1/content/video-uploads', {
      headers: buyer.headers,
      multipart: { file: {
        name: article ? 'robot.jpg' : 'study.mp4', mimeType: article ? 'image/jpeg' : 'video/mp4',
        buffer: readFileSync(join(__dirname, '../src/static', asset)),
      } },
    })
    expect(upload.status()).toBe(201)
    const { url } = await upload.json()
    const path = API + '/api/v1/content/' + type + '-submissions'
    const response = await request.post(path, {
      headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
      data: {
        cityCode: CITY, title: (article ? '编程机器人入门' : '研学体验记录') + randomUUID().slice(0, 8),
        ...(article
          ? { coverUrl: url, body: '先观察机器人的运行路线，再尝试用图形化编程调整转弯角度。', imageUrls: [] }
          : { videoUrl: url, coverUrl: null, durationSeconds: 10, orientation: 'LANDSCAPE', caption: null }),
      },
    })
    expect(response.status()).toBe(201)
    const { submissionId, status } = await response.json()
    created.push(path + '/' + encodeURIComponent(submissionId))
    expect(status).toBe('PENDING')
    return submissionId
  }
  const byId = (name: string) => page.getByTestId(name)
  const badge = byId('header-message-badge')
  const expectBadge = async (total: number) => {
    if (total === 0) await expect(badge).toHaveCount(0)
    else await expect(badge).toHaveText(total > 99 ? '99+' : String(total))
  }
  const panel = byId('ops-notice-panel')
  async function openPanel(knowledge: number, video: number) {
    const total = baseline + knowledge + video
    await expectBadge(total)
    await byId('header-message-bell').click()
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('button', { name: '刷新' })).toBeEnabled()
    await expect(panel.getByTestId('ops-notice-conversations').locator('.notice-count')).toHaveText(String(unreadCount))
    const expected = { ...before, knowledgeReviews: before.knowledgeReviews + knowledge, videoReviews: before.videoReviews + video }
    for (const field of fields) {
      const row = panel.getByTestId('ops-notice-' + field)
      if (expected[field]) await expect(row.locator('.notice-count')).toHaveText(String(expected[field]))
      else await expect(row).toHaveCount(0)
    }
    await expectBadge(total)
  }
  try {
    const knowledge = await submit('knowledge')
    await page.goto(testAdmin + '/content')
    await page.locator('input[autocomplete=username]').fill('dev-operator')
    await page.locator('input[autocomplete=current-password]').fill(password)
    await page.locator('form').getByRole('button', { name: '登录' }).click()
    await expect(page).toHaveURL(url => url.pathname === '/content')
    await expectBadge(baseline + 1)
    // 收到下一条投稿时不点铃铛、不刷新页面，验证跨端自动同步。
    const video = await submit('video')
    await expect(badge).toHaveText(baseline + 2 > 99 ? '99+' : String(baseline + 2), { timeout: 25_000 })
    expect(await pending(request, headers)).toEqual({
      ...before, knowledgeReviews: before.knowledgeReviews + 1, videoReviews: before.videoReviews + 1,
    })
    expect(await pending(request, support.headers)).toMatchObject({
      knowledgeReviews: 0, videoReviews: 0, qualificationReviews: 0, merchantProfileReviews: 0,
      providerProfileReviews: 0, refundFailedOrders: before.refundFailedOrders,
    })

    await openPanel(1, 1)
    await page.screenshot({ path: info.outputPath('ops-notice-panel.png'), animations: 'disabled' })
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 740 })
      await expect.poll(async () => {
        const bounds = await panel.boundingBox()
        return !!bounds && bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= 740
      }).toBe(true)
      await page.screenshot({ path: info.outputPath('ops-notice-' + width + '.png'), animations: 'disabled' })
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    for (const [type, id] of [['knowledge', knowledge], ['video', video]] as const) {
      await panel.getByTestId('ops-notice-' + type + 'Reviews').click()
      await expect(panel).toBeHidden()
      await expect(page).toHaveURL(url => url.pathname === '/video-reviews' &&
        url.searchParams.get('kind') === type.toUpperCase() && url.searchParams.get('status') === 'PENDING')
      const reject = byId(type + '-review-reject-' + id)
      await reject.click()
      await page.locator('.el-dialog:visible textarea').fill('请补充现场操作步骤')
      const reviewed = page.waitForResponse(r => r.url().endsWith('/' + id + '/reject'))
      await byId('video-review-reject-confirm').click()
      expect((await reviewed).status()).toBe(200)
      await expect(reject).toHaveCount(0)
      await openPanel(0, type === 'knowledge' ? 1 : 0)
    }
    expect(await pending(request, headers)).toEqual(before)
  } finally {
    for (const path of created) {
      expect.soft((await request.delete(path, { headers: buyer.headers })).status()).toBe(200)
    }
  }
})

test('客户反馈和客服未读分别计数，处理反馈和阅读消息后各自消除', async ({ page, context, request }) => {
  test.setTimeout(120_000)
  test.skip(process.env.E2E_OPS_CONTENT_TEST !== '1' || !databaseAvailable(), '需要独立验收栈')
  const customer = await signUpByApi(request, randomPhone())
  const tag = randomUUID().slice(0, 8)
  const comment = '希望改进预约说明 ' + tag
  const question = '怎样查看预约记录 ' + tag
  const desk = await context.newPage()
  await desk.goto(testAdmin + '/support/conversations')
  await desk.locator('input[autocomplete=username]').fill('dev-support')
  await desk.locator('input[autocomplete=current-password]').fill(devPassword())
  await desk.locator('form').getByRole('button', { name: '登录' }).click()
  await startDeskReception(desk)
  await desk.goto(testAdmin + '/')
  const badge = desk.getByTestId('header-message-badge')
  const bell = desk.getByTestId('header-message-bell')
  const panel = desk.getByTestId('ops-notice-panel')
  const feedback = panel.getByTestId('ops-notice-pendingFeedback')
  const inbox = panel.getByTestId('ops-notice-conversations')
  await bell.click()
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('button', { name: '刷新' })).toBeEnabled()
  const unread = Number(await inbox.locator('.notice-count').innerText())
  const pendingCount = await feedback.count() ? Number(await feedback.locator('.notice-count').innerText()) : 0
  await bell.click()
  await openSignedIn(page, customer.token, '/pages/mine/help')
  await page.getByTestId('help-feedback').click()
  await page.getByTestId('help-feedback-type-display').click()
  await page.getByTestId('help-feedback-text').locator('textarea').fill(comment)
  await page.getByTestId('help-feedback-submit').click()
  await expect(page.getByTestId('help-feedback-sent')).toBeVisible()
  await page.getByTestId('help-contact-platform').click()
  await page.getByTestId('support-chat-input').locator('textarea').fill(question)
  await page.getByTestId('support-chat-send').click()
  await expect(page.getByTestId('support-chat')).toContainText(question)
  await desk.bringToFront()
  await bell.click()
  await expect(feedback.locator('.notice-count')).toHaveText(String(pendingCount + 1))
  await expect(inbox.locator('.notice-count')).toHaveText(String(unread + 1))
  await expect(panel.getByText('知识待审核')).toHaveCount(0)
  const counts = await panel.locator('.notice-count').allTextContents()
  const sum = counts.reduce((result, text) => result + Number(text), 0)
  const checkTotal = async (value: number) => {
    if (!value) await expect(badge).toHaveCount(0)
    else await expect(badge).toHaveText(value > 99 ? '99+' : String(value))
  }
  await checkTotal(sum)
  await feedback.click()
  await expect(desk).toHaveURL(testAdmin + '/feedback?handleStatus=PENDING')
  const row = desk.locator('.el-table__row').filter({ hasText: comment })
  await row.getByRole('button', { name: '处理', exact: true }).click()
  const dialog = desk.getByRole('dialog', { name: '标为已处理' })
  await dialog.locator('textarea').fill('已核对预约说明')
  await dialog.getByRole('button', { name: '标为已处理' }).click()
  await desk.locator('.el-message-box').getByRole('button', { name: '标为已处理' }).click()
  await expect(row).toHaveCount(0)
  await checkTotal(sum - 1)
  await bell.click()
  await inbox.click()
  await expect(desk).toHaveURL(testAdmin + '/support/conversations?scope=MINE&queue=UNREAD')
  await desk.locator('button[data-conversation-id]').filter({ hasText: question }).click()
  await expect(desk.locator('.thread__messages')).toContainText(question)
  await checkTotal(sum - 2)
})
