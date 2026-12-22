import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

import { testAdmin } from './support/test-stack'
import {
  API,
  BUYER,
  MERCHANT,
  apiLogin,
  databaseAvailable,
  devPassword,
  fakeWechatAvailable,
  fakeWechatPays,
  fakeWechatRefunds,
  latestRefundNo,
  offerId,
  openPaymentNo,
  psql,
  readOrderByApi,
  submitOrderByApi,
  type Session,
} from './support/trade-fixtures'

// S5-5 课程（docs/redesign/09-课程实现说明.md）：商城结果的课程类目 → 商城“课程”页（子类目、价格排序、录播课详情）→
// 课程详情（先试听、购课确认）→ 登录 → 收银台 → 支付结果 → 课程学习（播放、播完记进度）→ 申请退款；体验中心“课程试听”；
// 我的 → 我的课程（附带课程随商城订单完成开通）。真实后端 + 本机模拟微信（FAKE_WECHAT=1）。
// 示例数据：R__dev_course.sql（无人机飞行原理 线上课 ¥199，试听 2 课；编程机器人入门课随“编程机器人探索套装”附带）。
// 每条用例前后把 dev-customer 的开通记录和课程、商城订单删掉。
const FLY = 'd7c00000-0000-4000-8000-000000000001'
const ROBOT = 'd7c00000-0000-4000-8000-000000000002'
const CAMP = 'd7c00000-0000-4000-8000-000000000003'
const CERT = 'd7c00000-0000-4000-8000-000000000004'
const TRIAL_ENTRY = 'b1000000-0000-4000-8000-000000000005'
const ROBOT_KIT = 'c2000000-0000-4000-8000-000000000101'
const ROBOT_KIT_OFFER = offerId('101', '1')
const compareOutput = process.env.COURSE_SCREENSHOTS || resolve(__dirname, '../../../.planning/style-compare/course')

const buyerId = () => `(SELECT id FROM identity_user WHERE login_name = '${BUYER}')`

function cleanup(): void {
  psql(`
    BEGIN;
    CREATE TEMP TABLE e2e_orders ON COMMIT DROP AS
      SELECT id FROM trade_order WHERE buyer_id = ${buyerId()} AND source IN ('COURSE', 'MALL');
    SELECT count(*) FROM (SELECT id FROM trade_order WHERE id IN (SELECT id FROM e2e_orders) FOR UPDATE) locked;
    DELETE FROM course_lesson_progress WHERE enrollment_id IN (SELECT id FROM course_enrollment WHERE account_id = ${buyerId()});
    DELETE FROM course_enrollment_event WHERE enrollment_id IN (SELECT id FROM course_enrollment WHERE account_id = ${buyerId()});
    DELETE FROM course_enrollment WHERE account_id = ${buyerId()};
    DELETE FROM trade_channel_notification
      WHERE out_trade_no IN (SELECT out_trade_no FROM trade_payment WHERE order_id IN (SELECT id FROM e2e_orders))
         OR out_refund_no IN (SELECT out_refund_no FROM trade_refund WHERE order_id IN (SELECT id FROM e2e_orders));
    DELETE FROM trade_state_transition WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_refund WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_payment WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_order_delivery WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_order_line WHERE order_id IN (SELECT id FROM e2e_orders);
    DELETE FROM trade_order WHERE id IN (SELECT id FROM e2e_orders);
    COMMIT;
  `)
}

async function signIn(page: Page, session: Session): Promise<void> {
  await page.addInitScript((token) => {
    localStorage.setItem('inspection.accessToken', token)
  }, session.token)
}

// A whole new document every time: a hash-only goto keeps the uni page that is already there (and
// its query), and the token set by signIn() only lands on a fresh load.
let loads = 0
async function open(page: Page, hashPath: string): Promise<void> {
  loads += 1
  await page.goto(`/?e2e=${Date.now()}-${loads}#${hashPath}`)
}

/** A query value of the hash route (the page address lives after the #). */
function hashParam(page: Page, name: string): string {
  return new URL(page.url().split('#')[1] ?? '', 'http://hash.local').searchParams.get(name) ?? ''
}

async function noHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
}

/** The tall scrolling area of a page grown to its content for one picture, then put back. */
async function tallShot(page: Page, scroller: string, path: string): Promise<void> {
  const viewport = page.viewportSize() as { width: number; height: number }
  const height = await page.evaluate((selector) => {
    // uni's scroll-view scrolls an inner element; its height is the content's.
    const element = document.querySelector(`${selector} .uni-scroll-view-content`) ?? document.querySelector(selector)
    const outer = document.querySelector(selector)
    const chrome = document.documentElement.clientHeight - (outer ? outer.getBoundingClientRect().height : 0)
    return element ? element.scrollHeight + chrome : document.documentElement.scrollHeight
  }, scroller)
  await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, Math.ceil(height)) })
  await page.waitForTimeout(300)
  await page.screenshot({ path })
  await page.setViewportSize(viewport)
}

/** The uni video wraps a native element; its end is what the page records as 学完. */
async function videoEnds(page: Page, testId: string): Promise<void> {
  await page.locator(`[data-testid="${testId}"] video`).first().evaluate((video) => {
    video.dispatchEvent(new Event('ended'))
  })
}

async function enrollmentOf(request: APIRequestContext, session: Session, courseId: string): Promise<{ enrollmentId: string | null; status: string | null }> {
  const mine = await request.get(`${API}/api/v1/courses/${courseId}/me`, { headers: session.headers })
  return mine.json()
}

test.describe('课程', () => {
  test.describe.configure({ mode: 'serial' })

  let buyer: Session

  test.beforeEach(async ({ request }) => {
    const signedIn = await apiLogin(request, BUYER)
    test.skip(!signedIn, '本地后端没有开发账号（不是 dev 配置）')
    test.skip(!databaseAvailable(), '没有本地开发数据库')
    test.skip(!(await fakeWechatAvailable(request)), '没有本地模拟微信（FAKE_WECHAT=1）')
    const courses = await request.get(`${API}/api/v1/courses?cityCode=370500`)
    test.skip(!courses.ok(), '后端没有课程模块（S5-5）')
    buyer = signedIn as Session
    cleanup()
    mkdirSync(compareOutput, { recursive: true })
  })

  test.afterEach(() => {
    if (buyer) cleanup()
  })

  test('商城课程列表只提供录播课，筛选和价格排序不展示历史活动卡', async ({ page }) => {
    await open(page, '/pages/mall/index?category=COURSE')
    await expect(page.getByTestId('course-list')).toBeVisible()
    await expect(page.getByTestId('mall-category-course')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('[data-testid^="course-topic-"]')).toHaveText(['全部', '机器人', '编程', '考证', '无人机'])
    const fly = page.getByTestId(`course-card-${FLY}`)
    await expect(fly).toContainText('无人机飞行原理 线上课')
    await expect(fly).toContainText('¥199')
    await expect(fly).toContainText('12 课时')
    await expect(fly).toContainText('线上')
    await expect(page.getByTestId(`course-card-action-${FLY}`)).toHaveText('立即购买')
    await expect(page.getByTestId(`course-card-${CAMP}`)).toHaveCount(0)
    await expect(page.getByTestId(`course-card-${CERT}`)).toHaveCount(0)
    await expect(page.getByTestId('course-list')).not.toContainText(/立即报名|开班|联系询价/)
    // 只随商品附带的课不在列表里。
    await expect(page.getByTestId(`course-card-${ROBOT}`)).toHaveCount(0)
    await noHorizontalOverflow(page)
    await page.screenshot({ path: `${compareOutput}/MallCourse-app.png` })

    await page.getByTestId('course-topic-certificate').click()
    await expect(page.getByTestId(`course-card-${CERT}`)).toHaveCount(0)
    await expect(page.getByTestId(`course-card-${FLY}`)).toHaveCount(0)
    await page.getByTestId('course-topic-all').click()
    await page.getByTestId('course-sort-price').click()
    await expect(fly).toBeVisible()
    await expect(page.locator('[data-mode="OFFLINE"]')).toHaveCount(0)
    await fly.locator('.course-card__name').click()
    await expect(page).toHaveURL(new RegExp(`/pages/course/detail\\?courseId=${FLY}`))
  })

  for (const scope of ['ops', 'provider'] as const) {
    const platform = scope === 'ops'
    test(`${platform ? '平台' : '机构'}课程管理只维护录播课，旧课程入口已关闭`, async ({ page, request }) => {
      test.setTimeout(120_000)
      const password = platform ? process.env.DEV_OPERATOR_PASSWORD : devPassword()
      test.skip(!password, '需要独立测试栈账号')
      await page.setViewportSize({ width: 1480, height: 1000 })
      await page.goto(`${testAdmin}${platform ? '/courses' : '/workbench/courses'}`)
      await page.locator('input[autocomplete=username]').fill(platform ? 'dev-operator' : MERCHANT)
      await page.locator('input[autocomplete=current-password]').fill(password!)
      const auth = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login'))
      await page.locator('form').getByRole('button', { name: '登录' }).click()
      const { accessToken } = await (await auth).json()
      const headers = { Authorization: `Bearer ${accessToken}` }
      const base = `${API}/api/v1/${scope}/courses`
      const list = await request.get(base, { headers })
      expect(list.ok()).toBeTruthy()
      const { items } = await list.json()
      expect(items.length).toBeGreaterThan(0)
      expect(items.every((item: { mode: string }) => item.mode === 'ONLINE')).toBe(true)
      const legacyId = platform ? CAMP : 'd7c00000-0000-4000-8000-000000000005'
      expect((await request.get(`${base}/${legacyId}`, { headers })).status()).toBe(404)
      expect((await request.get(`${base}?mode=OFFLINE`, { headers })).status()).toBe(400)
      const organizationId = platform ? 'a1000000-0000-4000-8000-000000000003' : null
      const legacy = await request.post(base, { headers, data: {
        mode: 'OFFLINE', topic: 'ROBOT', title: '历史班级', organizationId,
        activityId: 'a2000000-0000-4000-8000-000000000002',
      } })
      expect(legacy.status()).toBe(400)
      await expect(page.locator('.el-table')).toContainText(items[0].title, { timeout: 40_000 })
      await expect(page.locator('body')).not.toContainText(/上课方式|取自活动|线下班/)
      await page.getByRole('button', { name: '新建课程' }).click()
      const dialog = page.getByRole('dialog', { name: '新建课程' })
      await expect(dialog).toContainText('课程名称')
      await expect(dialog).not.toContainText(/上课方式|线下班|挂靠的活动|卡片文字/)
      await expect(dialog.getByText('开课机构', { exact: true })).toHaveCount(platform ? 1 : 0)
      if (process.env.COURSE_SCREENSHOTS) {
        await dialog.screenshot({ path: `${compareOutput}/CourseCreate-${scope}.png` })
      }

      const data = { mode: 'ONLINE', topic: 'ROBOT', title: '机械臂录播课', organizationId }
      const created = await request.post(base, { headers, data })
      expect(created.status()).toBe(201)
      const draft = await created.json()
      const url = `${base}/${draft.courseId}`
      try {
        expect(draft).toMatchObject({ mode: 'ONLINE', status: 'DRAFT', activityId: null })
        const updated = await request.put(url, { headers, data: {
          version: draft.version, organizationId, topic: data.topic, title: data.title, sortOrder: 5,
          priceAmountMinor: 1290, galleryUrls: [], includes: [], extraSpecs: [], intro: [],
        } })
        expect(updated.ok()).toBe(true)
        expect(await updated.json()).toMatchObject({ priceAmountMinor: 1290, mode: 'ONLINE', activityId: null })
      } finally {
        const { version } = await (await request.get(url, { headers })).json()
        expect((await request.delete(`${url}?version=${version}`, { headers })).ok()).toBe(true)
      }
    })
  }

  test('课程详情 → 试听 → 购课确认 → 登录 → 收银台 → 支付结果 → 课程学习，播完记进度，7 天内没开始学可退款', async ({ page, request }) => {
    await open(page, `/pages/course/detail?courseId=${FLY}`)
    await expect(page.getByTestId('course-detail-price')).toHaveText('¥199')
    await expect(page.getByTestId('course-detail-trial')).toHaveText('免费试听')
    await expect(page.getByTestId('course-detail-pack')).toContainText('2 节可试听')
    await expect(page.getByTestId('course-detail-trial-3')).toHaveCount(0)
    await noHorizontalOverflow(page)
    await tallShot(page, '.course-detail__scroll', `${compareOutput}/CourseFly-app.png`)

    await expect(page.getByTestId('course-detail-action')).toHaveText('立即购买')
    await expect(page.getByTestId('course-detail-pack')).toContainText('课程目录')
    await expect(page.getByText('升力从哪里来')).toBeVisible()
    await page.getByTestId('course-detail-pack').click()
    await expect(page.getByText('升力从哪里来')).toHaveCount(0)
    await page.getByTestId('course-detail-pack').click()
    await expect(page.getByText('升力从哪里来')).toBeVisible()
    await page.getByTestId('course-detail-trial').click()
    await expect(page).toHaveURL(/\/pages\/course\/trial\?courseId=/)
    await expect(page.getByTestId('course-trial-lesson-1')).toContainText('升力从哪里来')
    await expect(page.getByTestId('course-trial-lesson-2')).toContainText('四旋翼怎样保持平衡')
    await expect(page.getByTestId('course-trial-lesson-3')).toHaveCount(0)
    await page.screenshot({ path: `${compareOutput}/CourseTrial-app.png` })
    await page.getByTestId('course-trial-buy').click()

    // 没登录：购买前先登录，登录后回到详情，购课确认还开着。
    await expect(page.getByTestId('course-buy-sheet')).toBeVisible()
    await expect(page.getByTestId('course-buy-guest')).toBeVisible()
    await expect(page.getByTestId('course-buy-submit')).toHaveText('登录后购买')
    await page.screenshot({ path: `${compareOutput}/PdSkuCourseFly-app.png` })
    await page.getByTestId('course-buy-submit').click()
    await expect(page).toHaveURL(/\/pages\/service\/inspection\/login\?returnUrl=/)

    await signIn(page, buyer)
    await open(page, `/pages/course/detail?courseId=${FLY}&buy=1`)
    await expect(page.getByTestId('course-buy-sheet')).toBeVisible()
    await expect(page.getByTestId('course-buy-guest')).toHaveCount(0)
    const sheet = page.getByTestId('course-buy-sheet')
    await expect(sheet).toContainText('确认购课')
    await expect(sheet).toContainText('无人机飞行原理 线上课')
    await expect(sheet).toContainText('支付后立即开通')
    await expect(sheet.getByTestId('order-owner')).toContainText('购买身份')
    await expect(sheet.getByTestId('order-owner')).toContainText('个人')
    await expect(sheet).not.toContainText(/规格|单人账号|发货|运费/)
    await expect(sheet.getByText('¥199', { exact: true })).toHaveCount(1)
    await expect(sheet.getByTestId('course-buy-submit')).toHaveText('去支付')
    await noHorizontalOverflow(page)
    await page.screenshot({ path: `${compareOutput}/CourseBuy-app.png` })
    await page.getByTestId('course-buy-submit').click()
    await expect(page).toHaveURL(/\/pages\/trade\/cashier\?orderId=/)
    const orderId = hashParam(page, 'orderId')
    const order = await readOrderByApi(request, buyer, orderId)
    expect(order.orderNo.startsWith('CO')).toBe(true)
    await expect(page.getByTestId('cashier-amount')).toHaveText('¥199')
    await expect(page.getByTestId('cashier-payee')).toContainText('示例培训机构')
    await expect(page.getByTestId('cashier-course')).toContainText('无人机飞行原理 线上课')
    await expect(page.getByTestId('cashier-course-option')).toContainText('支付后立即开通')
    await page.screenshot({ path: `${compareOutput}/Cashier-course-app.png` })

    // 回到试听页仍可继续支付原订单。
    await open(page, `/pages/course/trial?courseId=${FLY}`)
    await expect(page.getByTestId('course-trial-buy')).toHaveText('继续支付')
    await page.getByTestId('course-trial-buy').click()
    await expect(page.getByTestId('cashier-pay')).toBeVisible()
    expect(hashParam(page, 'orderId')).toBe(orderId)

    // H5 调不起微信：页面发起支付后由模拟微信替买家付款，页面只认服务端查单的结果。
    await page.getByTestId('cashier-pay').click()
    await expect.poll(() => openPaymentNo(orderId)).not.toBe('')
    await fakeWechatPays(request, openPaymentNo(orderId))
    await expect.poll(async () => (await enrollmentOf(request, buyer, FLY)).status).toBe('ACTIVE')
    await open(page, `/pages/trade/pay-result?orderId=${orderId}`)
    await expect(page.getByTestId('pay-result-paid-title')).toHaveText('课程已开通')
    await expect(page.getByTestId('pay-result-view-order')).toHaveText('开始学习')
    await expect(page.getByTestId('pay-result-course')).toContainText('无人机飞行原理 线上课')
    await expect(page.getByTestId('pay-result-payer')).toHaveText('个人')
    await noHorizontalOverflow(page)
    await page.screenshot({ path: `${compareOutput}/CoursePaid-app.png` })
    await page.getByTestId('pay-result-view-order').click()
    await expect(page).toHaveURL(/\/pages\/course\/learn\?enrollmentId=/)

    const progress = page.getByTestId('course-learn-progress')
    await expect(progress).toContainText('已学 0 / 12 课时')
    await expect(page.getByTestId('course-learn-lesson-1')).toContainText('开始学习')
    await expect(page.getByTestId('course-learn-rules')).toContainText('可申请全额退款')
    // 第 1 课是试听课：播放不影响退款；播完记一节。
    await page.getByTestId('course-learn-play').click()
    await expect(page.getByTestId('course-learn-video').first()).toBeVisible()
    await videoEnds(page, 'course-learn-video')
    await expect(progress).toContainText('已学 1 / 12 课时')
    await expect(progress).toContainText('继续学习 · 第 2 课')
    await expect(page.getByTestId('course-learn-lesson-1')).toHaveAttribute('data-state', 'COMPLETED')
    await noHorizontalOverflow(page)
    await tallShot(page, '.course-learn__scroll', `${compareOutput}/CourseDetail-app.png`)

    await open(page, `/pages/course/trial?courseId=${FLY}`)
    await expect(page.getByTestId('course-trial-buy')).toHaveText('去学习')
    await page.getByTestId('course-trial-buy').click()
    await expect(page.getByTestId('course-learn-progress')).toContainText('已学 1 / 12 课时')

    // 已开通的课即使通过带 buy=1 的旧链接进入，也能直接继续学习。
    await open(page, `/pages/course/detail?courseId=${FLY}&buy=1`)
    await expect(page.getByTestId('course-detail-action')).toHaveText('继续学习')
    await expect(page.getByTestId('course-buy-sheet')).toHaveCount(0)
    await page.getByTestId('course-detail-action').click()
    await expect(progress).toContainText('已学 1 / 12 课时')

    // 还没开始学付费课时：申请退款，原路退回，课程关闭。
    await page.getByTestId('course-learn-refund').click()
    await expect(page.locator('.uni-modal')).toContainText('退款 ¥199 将原路退回')
    await page.locator('.uni-modal__btn_primary').click()
    await expect(page.getByTestId('course-learn-rules')).toContainText('退款处理中')
    await fakeWechatRefunds(request, latestRefundNo(orderId))
    await expect.poll(async () => (await readOrderByApi(request, buyer, orderId)).status).toBe('REFUNDED')
    await page.reload()
    await expect(page.getByTestId('course-learn-rules')).toContainText('已原路退回')
    await expect(page.getByTestId('course-learn-play')).toHaveCount(0)
  })

  test('开始学付费课时前先确认，确认后不能在线退款', async ({ page, request }) => {
    await signIn(page, buyer)
    await open(page, `/pages/course/detail?courseId=${FLY}&buy=1`)
    await page.getByTestId('course-buy-submit').click()
    await expect(page).toHaveURL(/\/pages\/trade\/cashier\?orderId=/)
    const orderId = hashParam(page, 'orderId')
    await page.getByTestId('cashier-pay').click()
    await expect.poll(() => openPaymentNo(orderId)).not.toBe('')
    await fakeWechatPays(request, openPaymentNo(orderId))
    await expect.poll(async () => (await enrollmentOf(request, buyer, FLY)).status).toBe('ACTIVE')
    const mine = await enrollmentOf(request, buyer, FLY)

    await open(page, `/pages/course/learn?enrollmentId=${mine.enrollmentId}`)
    // 第 1 章默认展开（接着学的是第 1 课），第 3 课是第一节付费课时。
    await page.getByTestId('course-learn-lesson-3').click()
    await page.getByTestId('course-learn-play').click()
    await expect(page.locator('.uni-modal')).toContainText('开始学习付费课时后，这门课就不能在线退款了')
    await page.locator('.uni-modal__btn_primary').click()
    await expect(page.getByTestId('course-learn-video').first()).toBeVisible()
    await expect(page.getByTestId('course-learn-rules')).toContainText('已开始学习付费课时，不能在线退款')
    await expect(page.getByTestId('course-learn-refund')).toHaveCount(0)
  })

  test('工作台按商家和规格设置赠课，不能赠送其他商家的课或线下班', async ({ page, request }) => {
    test.skip(!process.env.DEV_OPERATOR_PASSWORD, '需要独立测试栈的运营账号')
    test.setTimeout(150_000)
    await page.setViewportSize({ width: 1480, height: 1000 })
    await page.goto(`${testAdmin}/catalog/products/${ROBOT_KIT}`)
    await page.locator('input[autocomplete=username]').fill('dev-operator')
    await page.locator('input[autocomplete=current-password]').fill(process.env.DEV_OPERATOR_PASSWORD!)
    const auth = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login'))
    await page.locator('form').getByRole('button', { name: '登录' }).click()
    const { accessToken } = await (await auth).json()
    const headers = { Authorization: `Bearer ${accessToken}` }
    const endpoint = `${API}/api/v1/ops/catalog/products/${ROBOT_KIT}`
    const details = async () => {
      const result = await request.get(endpoint, { headers })
      expect(result.ok()).toBeTruthy()
      return (await result.json()).offers as Array<{
        offerId: string; merchantId: string; skuId: string; version: number; giftCourses: { courseId: string }[]
      }>
    }
    const offers = await details()
    const original = offers.find(o => o.offerId === ROBOT_KIT_OFFER)!
    const { offerId: id, skuId, giftCourses, merchantId, ...draft } = original
    expect(giftCourses.map(c => c.courseId)).toEqual([ROBOT])
    const url = `${endpoint}/offers/${id}`
    for (const course of [FLY, 'd7c00000-0000-4000-8000-000000000005']) {
      const rejected = await request.put(url, { headers, data: { ...draft, giftCourseIds: [course] } })
      expect(rejected.status()).toBe(400)
    }
    const read = async () => {
      const res = await request.get(`${API}/api/v1/ops/courses/${ROBOT}`, { headers })
      expect(res.ok()).toBeTruthy()
      return res.json()
    }
    expect((await read()).bundledProducts).toContainEqual({ productId: ROBOT_KIT, name: '编程机器人探索套装' })
    await page.getByRole('tab', { name: /在售供给/ }).click()
    const row = page.locator('tr.el-table__row').filter({ hasText: '标准套装' }).filter({ hasText: '示例机器人商家' })
    const dialog = page.locator('.el-dialog:visible')
    const toggle = dialog.getByTestId('offer-gifts').locator('.el-switch__core')
    async function save() {
      await dialog.getByRole('button', { name: '保存' }).click()
      const saved = page.waitForResponse(r => r.url().endsWith(`/offers/${id}`) && r.request().method() === 'PUT')
      await page.locator('.el-message-box').getByRole('button', { name: '保存' }).click()
      expect((await saved).ok()).toBeTruthy()
      await expect(dialog).toHaveCount(0)
    }
    const configured = async () => (await details()).find(o => o.offerId === id)!
    try {
      await expect(row).toContainText('编程机器人入门课')
      await row.getByText('编辑', { exact: true }).click()
      await toggle.click()
      await save()
      expect((await configured()).giftCourses).toHaveLength(0)
      expect((await details()).some(o => o.merchantId === merchantId && o.skuId !== skuId && o.giftCourses.length > 0)).toBe(true)
      await row.getByText('编辑', { exact: true }).click()
      await toggle.click()
      await dialog.getByTestId('gift-courses').locator('input').fill('编程机器人')
      const choice = page.locator('.el-select-dropdown__item:visible').filter({ hasText: '编程机器人入门课' })
      await expect(choice).toHaveCount(1)
      await choice.click()
      await dialog.locator('.el-dialog__header').click()
      await expect(dialog).toContainText('编程机器人入门课')
      await dialog.screenshot({ path: `${compareOutput}/GiftOfferAdmin.png` })
      await save()
      expect((await configured()).giftCourses.map(c => c.courseId)).toEqual([ROBOT])
      await expect(row).toContainText('编程机器人入门课')
      const changeStatus = async (action: 'DEACTIVATE' | 'ACTIVATE') => {
        const version = (await configured()).version
        const res = await request.post(`${url}/status`, { headers, data: { action, version } })
        expect(res.ok()).toBeTruthy()
      }
      await changeStatus('DEACTIVATE')
      try {
        expect((await configured()).giftCourses.map(c => c.courseId)).toEqual([ROBOT])
        const hidden = await request.get(`${API}/api/v1/mall/products/${ROBOT_KIT}?cityCode=370500`)
        expect(hidden.ok()).toBeTruthy()
        expect((await hidden.json()).offers.some((o: { offerId: string }) => o.offerId === id)).toBe(false)
      } finally {
        await changeStatus('ACTIVATE')
      }
      expect((await configured()).giftCourses.map(c => c.courseId)).toEqual([ROBOT])
    } finally {
      // 只还原这条隔离测试供给，避免失败影响后续订单测试。
      psql(`INSERT INTO course_bundle_offer (offer_id, course_id, sort_order)
        VALUES ('${id}', '${ROBOT}', 0) ON CONFLICT DO NOTHING`)
    }
  })

  test('同款商品切换在售商家时只展示所选供给的赠课，点课名可查看详情', async ({ page }) => {
    await open(page, `/pages/mall/product?productId=${ROBOT_KIT}&cityCode=370500`)
    const gift = page.getByTestId(`mall-offer-gift-${ROBOT}`)
    await expect(gift).toContainText('编程机器人入门课')
    await expect(page.getByTestId(`mall-offer-${ROBOT_KIT_OFFER}`)).toContainText('赠 1 门录播课')
    await expect(page.getByTestId(`mall-offer-${offerId('101', '2')}`)).not.toContainText('赠 1 门录播课')
    await expect(page.getByTestId('mall-offer-gifts')).toContainText('确认收货或完成自提')
    await noHorizontalOverflow(page)
    await page.screenshot({ path: `${compareOutput}/MallOfferGift.png` })
    await page.getByTestId(`mall-offer-${offerId('101', '2')}`).click()
    await expect(page.getByTestId('mall-offer-gifts')).toHaveCount(0)
    await page.getByTestId(`mall-offer-${ROBOT_KIT_OFFER}`).click()
    await gift.click()
    await expect(page).toHaveURL(new RegExp(`/pages/course/detail.*${ROBOT}`))
    await expect(page.getByTestId('course-detail-opening')).toBeVisible()
  })

  test('旧课程试听链接可播放，商城订单完成后附带课程出现在我的课程', async ({ page, request }) => {
    await open(page, `/pages/experience/course-trial?experienceId=${TRIAL_ENTRY}`)
    await expect(page.getByTestId('course-trial-header-back')).toBeVisible()
    await expect(page.getByTestId('course-trial-lesson-1')).toBeVisible()

    // 买“编程机器人探索套装”到店自提，付款后商家核销取货码，订单完成，附带的编程机器人入门课开通。
    const price = Number(psql(`SELECT price_amount_minor FROM mall_offer WHERE id = '${ROBOT_KIT_OFFER}'`))
    const order = await submitOrderByApi(request, buyer, { offer: ROBOT_KIT_OFFER, mode: 'PICKUP', payableMinor: price })
    const launched = await request.post(`${API}/api/v1/trade/orders/${order.orderId}/payments`, {
      headers: { ...buyer.headers, 'Idempotency-Key': randomUUID() },
      data: { channel: 'WECHAT_APP' },
    })
    expect(launched.ok()).toBe(true)
    await fakeWechatPays(request, openPaymentNo(order.orderId))
    await expect.poll(async () => (await readOrderByApi(request, buyer, order.orderId)).status).toBe('PAID')
    const paid = await readOrderByApi(request, buyer, order.orderId)
    const merchant = await apiLogin(request, MERCHANT) as Session
    // 已付款尚未核销，不提前赠课。即使供给取消赠课，旧订单仍按下单时的承诺开通。
    expect(psql(`SELECT count(*) FROM course_enrollment WHERE bundle_order_id = '${order.orderId}'`)).toBe('0')
    expect(psql(`SELECT course_id FROM course_bundle_order
      WHERE order_id = '${order.orderId}' AND offer_id = '${ROBOT_KIT_OFFER}'`)).toBe(ROBOT)
    const rank = Number(psql(`DELETE FROM course_bundle_offer
      WHERE offer_id = '${ROBOT_KIT_OFFER}' AND course_id = '${ROBOT}' RETURNING sort_order`))
    try {
      const pickup = await request.post(`${API}/api/v1/provider/trade/orders/${order.orderId}/pickup`, {
        headers: { ...merchant.headers, 'Idempotency-Key': randomUUID(), 'If-Match': `"${paid.version}"` },
        data: { pickupCode: paid.delivery.pickupCode },
      })
      expect(pickup.ok()).toBe(true)
    } finally {
      psql(`INSERT INTO course_bundle_offer(offer_id, course_id, sort_order)
        VALUES ('${ROBOT_KIT_OFFER}', '${ROBOT}', ${rank}) ON CONFLICT DO NOTHING`)
    }

    await signIn(page, buyer)
    await open(page, '/pages/mine/index')
    await page.getByTestId('mine-link-my_courses').click()
    await expect(page).toHaveURL(/\/pages\/mine\/courses/)
    const card = page.getByTestId(`my-course-${ROBOT}`)
    await expect(card).toContainText('商品赠课')
    await expect(card).toContainText('去学习')
    await expect(card).toContainText('编程机器人入门课')
    await expect(card).toContainText('来源：编程机器人探索套装')
    await expect(card).toContainText('已学 0 / 16 课时')
    await expect(page.getByTestId(`my-course-trial-${FLY}`)).toHaveCount(0)
    await expect(page.getByTestId('my-courses-offline')).toHaveCount(0)
    await noHorizontalOverflow(page)
    await page.screenshot({ path: `${compareOutput}/MyCourses-app.png` })

    await page.getByTestId('my-courses-bucket-finished').click()
    await expect(page.getByTestId('my-courses-empty')).toContainText('还没有学完的课程')
    await page.getByTestId('my-courses-bucket-all').click()
    await card.click()
    await expect(page.getByTestId('course-learn-order')).toContainText(paid.orderNo)
    await expect(page.getByTestId('course-learn-refund')).toHaveCount(0)
    await expect(page.getByTestId('course-learn-rules')).toContainText('商品订单完成后自动开通赠课')
    await open(page, `/pages/course/detail?courseId=${ROBOT}`)
    await expect(page.getByTestId('course-detail-opening')).toContainText('已获赠')
    await expect(page.getByTestId('course-detail-action')).toHaveText('去学习')
  })
})

test('我的课程触底加载，失败重试保留前一页，切换筛选从第一页开始', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('inspection.accessToken', 'course-list-test'))
  let attempts = 0
  await page.route('**/api/v1/course-enrollments?**', async (route) => {
    const query = new URL(route.request().url()).searchParams
    if (query.get('bucket') === 'FINISHED') {
      return route.fulfill({ json: { items: [], total: 0, hasMore: false } })
    }
    const pageNo = Number(query.get('page'))
    const size = Number(query.get('size'))
    if (pageNo === 2 && ++attempts === 1) return route.fulfill({ status: 503, json: {} })
    const items = Array.from({ length: pageNo === 1 ? size : 1 }, (_, i) => {
      const key = pageNo === 1 ? `item-${i}` : 'last'
      return {
        courseId: key, enrollmentId: key, title: `机器人编程 · ${key}`, status: 'ACTIVE', source: 'PURCHASE',
        lessonCount: 2, completedCount: 1, resume: { lessonId: 'second', no: 2, title: '弯道练习' },
      }
    })
    return route.fulfill({ json: { items, total: size + 1, hasMore: pageNo === 1 } })
  })
  await open(page, '/pages/mine/courses')
  const more = page.getByTestId('my-courses-more')
  await more.scrollIntoViewIfNeeded()
  await expect(more).toHaveText('加载失败，点击重试')
  await expect(page.getByTestId('my-course-item-0')).toHaveCount(1)
  await more.click()
  await expect(page.getByTestId('my-course-last')).toHaveCount(1)
  await expect(page.getByTestId('my-course-item-0')).toHaveCount(1)
  await expect(more).toHaveCount(0)
  await page.getByTestId('my-courses-bucket-finished').click()
  await expect(page.getByTestId('my-courses-empty')).toContainText('还没有学完的课程')
  await page.getByTestId('my-courses-bucket-all').click()
  await expect(page.getByTestId('my-course-item-0')).toBeVisible()
  await expect(page.getByTestId('my-course-last')).toHaveCount(0)
})
