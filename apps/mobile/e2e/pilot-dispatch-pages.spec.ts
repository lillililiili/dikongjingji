import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { randomPhone } from './support/account-fixtures'
import { createPilotTestOrder, json, payInspectionNode } from './support/inspection-fulfillment'
import { testOrigin } from './support/test-stack'
import { API, apiLogin, type Session } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off', hasTouch: true, viewport: { width: 390, height: 844 } })
test.describe.configure({ timeout: 120_000 })
test.skip(!process.env.E2E_PILOT_URL, '需要独立飞手 H5')
test.beforeEach(({ page }) => { page.setDefaultTimeout(12_000) })
const web = testOrigin(process.env.E2E_PILOT_URL, 5198)
const mineTab = (page: Page) => page.locator('uni-tabbar').getByText('我的任务', { exact: true })
const hallTab = (page: Page) => page.locator('uni-tabbar').getByText('任务大厅', { exact: true })
const current = (page: Page) => page.locator('uni-page:visible')
const modal = (page: Page, confirm: boolean) => page.locator(confirm ? '.uni-modal__btn_primary' : '.uni-modal__btn_default').click()

function deferred() {
  let release!: () => void
  const promise = new Promise<void>(resolve => { release = resolve })
  return { promise, release }
}

async function signIn(page: Page, request: APIRequestContext, provider: Session) {
  const mobile = randomPhone()
  const { initialPassword } = await json(await request.post(API + '/api/v1/provider/pilots', {
    headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
    data: { mobile, displayName: '测试飞手' + mobile.slice(-6) },
  }))
  await page.goto(web)
  await page.locator('#phone input').fill(mobile)
  await page.locator('#password input').fill(initialPassword)
  await page.getByText('我已阅读并同意', { exact: true }).click()
  await page.getByText('登录飞手端', { exact: true }).click()
  await expect(page).toHaveURL(/pages\/hall/)
}

async function setup(page: Page, request: APIRequestContext, usePlanDate = false) {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const fixture = await createPilotTestOrder(request, provider)
  await payInspectionNode(request, fixture.buyer, fixture.order.id, 1)
  await json(await request.put(fixture.visitPath + '/schedule', {
    headers: { ...provider.headers, 'If-Match': '"' + fixture.visit.version + '"', 'Idempotency-Key': randomUUID() },
    data: { plannedStartAt: usePlanDate ? fixture.date + 'T09:00:00+08:00' : new Date(Date.now() + 4 * 3600000).toISOString() },
  }))
  await signIn(page, request, provider)
  return { ...fixture, provider }
}

async function ownHallCard(page: Page, id: string) {
  // The database may contain the reviewer's tasks. Only act on this fixture's visit.
  const content = current(page)
  const card = content.locator('[data-visit-id="' + id + '"]')
  await expect(content.locator('.ticket').first()).toBeVisible()
  while (!await card.count()) {
    const more = content.getByRole('button', { name: '加载更多' })
    await expect(more, '测试任务应在大厅').toBeVisible()
    const count = await content.locator('.ticket').count()
    // Keyboard activation avoids a pointer click racing onReachBottom after a programmatic scroll.
    await more.press('Enter')
    await expect.poll(() => content.locator('.ticket').count()).toBeGreaterThan(count)
  }
  return card
}

async function pullToRefresh(page: Page, visitId: string) {
  const response = page.waitForResponse(r => r.request().method() === 'GET' && r.url().endsWith('/' + visitId))
  // Real touch events travel through the same uni-app H5 pull-down hook as a handheld browser.
  await page.evaluate(() => window.scrollTo(0, 0))
  // uni-app H5 ignores a pull that starts while the previous refresh is still closing (about 350 ms
  // after the page stops it), so wait until the refresher is idle again.
  await expect(page.locator('[class*="uni-page-refresh--"]')).toHaveCount(0)
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 160, y: 100 }] })
    for (const y of [120, 160, 220, 300, 390]) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 160, y }] })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await response
  } finally {
    await session.detach()
  }
}

test('大厅接单回包延迟时留在用户已切换的页面，后台已接任务可正常查看', async ({ page, request }) => {
  const { visit, address } = await setup(page, request)
  const pending = deferred(), deliver = deferred()
  await page.route('**/' + visit.id + '/claim', async route => {
    const response = await route.fetch()
    expect(response.ok()).toBe(true)
    pending.release()
    await deliver.promise
    await route.fulfill({ response })
  })
  try {
    await (await ownHallCard(page, visit.id)).getByRole('button', { name: '抢单' }).click()
    await pending.promise
    await mineTab(page).click()
    await expect(current(page).getByText('待开工', { exact: true }).first()).toBeVisible()
  } finally {
    deliver.release()
  }
  await expect(current(page).locator('.ticket')).toHaveCount(1)
  await current(page).getByRole('button', { name: '查看详情' }).click()
  await expect(current(page).getByText(address, { exact: true })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/pages\/tasks$/)
})

test('大厅详情隐藏联系方式，放弃支持取消和确认，回到大厅后收起现场资料', async ({ page, request }) => {
  const { visit, address } = await setup(page, request)
  await (await ownHallCard(page, visit.id)).getByRole('button', { name: '查看详情' }).click()
  await expect(current(page).getByText('作业区域', { exact: true })).toBeVisible()
  await expect(current(page).getByText(address)).toHaveCount(0)
  await current(page).getByRole('button', { name: '抢单' }).click()
  await expect(current(page).getByText(address)).toBeVisible()
  await current(page).getByRole('button', { name: '查看电话' }).click()
  await modal(page, false)
  await expect(current(page).getByText('13800000000')).toHaveCount(0)
  await current(page).getByRole('button', { name: '查看电话' }).click()
  await modal(page, true)
  await expect(current(page).getByText('13800000000')).toBeVisible()
  await current(page).getByRole('button', { name: '放弃任务' }).click()
  await modal(page, false)
  await expect(current(page).getByText(address)).toBeVisible()
  await current(page).getByRole('button', { name: '放弃任务' }).click()
  await modal(page, true)
  await expect(page).toHaveURL(/pages\/hall$/)
  await (await ownHallCard(page, visit.id)).locator('.job-name').click()
  await expect(current(page).getByText('作业区域', { exact: true })).toBeVisible()
  await expect(current(page).getByText(address)).toHaveCount(0)
  await expect(current(page).getByRole('button', { name: '查看电话' })).toHaveCount(0)
  await expect(current(page).getByText('13800000000')).toHaveCount(0)
  await page.goBack()
  await mineTab(page).click()
  await current(page).getByRole('button', { name: '去任务大厅' }).click()
  await expect(page).toHaveURL(/pages\/hall$/)
})

test('开工提交期间返回并重新打开同一任务，后到的成功回执会更新当前详情', async ({ page, request }) => {
  const { visit } = await setup(page, request)
  const content = current(page)
  await (await ownHallCard(page, visit.id)).getByRole('button', { name: '抢单' }).click()
  await expect(content.getByRole('button', { name: '开工', exact: true })).toBeVisible()
  await page.goBack()
  await mineTab(page).click()
  await content.getByRole('button', { name: '查看详情' }).click()
  await content.getByRole('button', { name: '开工', exact: true }).click()
  await content.locator('#equipment input').fill('检查设备')
  await content.getByText('我已到达作业现场并核对设备').click()
  const held = deferred(), release = deferred()
  await page.route('**/' + visit.id + '/progress-events', async route => {
    held.release()
    await release.promise
    await route.continue()
  })
  try {
    await content.getByRole('button', { name: '确认开工' }).click()
    await held.promise
    await page.goBack()
    await content.getByRole('button', { name: '查看详情' }).click()
    await expect(content.getByRole('button', { name: '开工', exact: true })).toBeVisible()
  } finally {
    release.release()
  }
  await expect(content.getByRole('button', { name: '记录进度', exact: true })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(visit.id + '$'))
})

test('大厅抢单冲突可刷新，抢单回执丢失会核对归属，详情接口异常可重试', async ({ page, request }) => {
  const { visit, address } = await setup(page, request)
  const content = current(page)
  const endpoint = '**/' + visit.id + '/claim'
  let conflict = true
  await page.route(endpoint, async route => {
    if (conflict) return route.fulfill({ status: 409, json: { code: 'TASK_CHANGED', message: '任务状态已变更' } })
    const reply = await route.fetch()
    expect(reply.status()).toBe(204)
    return route.abort('failed')
  })
  await (await ownHallCard(page, visit.id)).getByRole('button', { name: '抢单' }).click()
  await expect(content.locator('.notice[role=alert]')).toBeVisible()
  await content.getByRole('button', { name: '刷新' }).click()
  await expect(content.locator('.notice[role=alert]')).toHaveCount(0)
  conflict = false
  await (await ownHallCard(page, visit.id)).getByRole('button', { name: '抢单' }).click()
  await expect(page).toHaveURL(new RegExp('pages/detail.*' + visit.id + '$'))
  await expect(content.getByText(address)).toBeVisible()
  let outage = true
  await page.route('**/' + visit.id, route => outage ? route.abort() : route.continue())
  await page.reload()
  await expect(content.getByRole('button', { name: '重新加载' })).toBeVisible()
  await expect(content.getByText(address)).toHaveCount(0)
  outage = false
  await content.getByRole('button', { name: '重新加载' }).click()
  await expect(content.getByText(address)).toBeVisible()
})

test('开工和进度表单刷新后保留草稿，回包丢失重提仅写一条，完工同步我的任务', async ({ page, request }) => {
  const { visit } = await setup(page, request)
  const content = current(page)
  await page.goto(web + '/#/pages/detail?id=' + visit.id)
  await content.getByRole('button', { name: '抢单' }).click()
  await content.getByRole('button', { name: '开工', exact: true }).click()
  const start = content.getByRole('button', { name: '确认开工' })
  await expect(start).toHaveAttribute('disabled', /.*/)
  await content.locator('#equipment input').fill('验收飞行器')
  await expect(start).toHaveAttribute('disabled', /.*/)
  await content.getByText('我已到达作业现场并核对设备').click()
  await pullToRefresh(page, visit.id)
  await expect(content.locator('#equipment input')).toHaveValue('验收飞行器')
  await start.click()
  await content.getByRole('button', { name: '记录进度' }).click()
  await content.locator('textarea').fill('本次现场检查草稿')
  await pullToRefresh(page, visit.id)
  await expect(content.locator('textarea')).toHaveValue('本次现场检查草稿')
  const endpoint = '**/' + visit.id + '/progress-events'
  let dropReplies = true
  await page.route(endpoint, async route => {
    if (!dropReplies) return route.continue()
    const response = await route.fetch()
    expect(response.status()).toBe(204)
    // The gateway times out after persistence. A retry must reuse this write's key.
    await route.fulfill({ status: 504, json: { code: 'GATEWAY_TIMEOUT', message: '进度提交回执超时' } })
  })
  await content.getByRole('button', { name: '提交进度' }).click()
  await expect(content.locator('.form-sheet [role=alert]')).toBeVisible()
  await expect(content.locator('textarea')).toHaveValue('本次现场检查草稿')
  dropReplies = false
  await content.getByRole('button', { name: '提交进度' }).click()
  await expect(content.locator('.event-message').filter({ hasText: '本次现场检查草稿' })).toHaveCount(1)
  await content.getByRole('button', { name: '现场完成' }).click()
  await modal(page, false)
  await expect(content.getByRole('button', { name: '记录进度' })).toBeVisible()
  await content.getByRole('button', { name: '现场完成' }).click()
  await modal(page, true)
  await expect(content.locator('.outcome')).toBeVisible()
  await page.goto(web + '/#/pages/tasks')
  await expect(content.getByText('暂无此状态的任务')).toBeVisible()
  await content.getByRole('button', { name: '进行中' }).click()
  await expect(content.getByText('暂无此状态的任务')).toBeVisible()
  await content.getByRole('button', { name: '现场已完成' }).click()
  await expect(content.locator('.ticket')).toHaveCount(1)
  await content.getByRole('button', { name: '查看详情' }).click()
  await expect(page).toHaveURL(new RegExp(visit.id + '$'))
  await expect(content.locator('.job-dock')).toHaveCount(0)
})

test('服务商批准改期后自动收起失效的开工草稿，任务列表和详情显示新的计划日期', async ({ page, request }) => {
  const { visit, visitPath, buyer, order, provider, date } = await setup(page, request, true)
  const content = current(page)
  await page.goto(web + '/#/pages/detail?id=' + visit.id)
  await content.getByRole('button', { name: '抢单' }).click()
  await content.getByRole('button', { name: '开工', exact: true }).click()
  await content.locator('#equipment input').fill('待核对设备')
  const orderPath = API + '/api/v1/inspection/service-orders/' + order.id
  const assigned = await json(await request.get(orderPath, { headers: buyer.headers }))
  const requestedDate = new Date(Date.parse(date) + 2 * 86400000).toISOString().slice(0, 10)
  const change = await json(await request.post(orderPath + '/visits/' + visit.id + '/reschedule-requests', {
    headers: { ...buyer.headers, 'If-Match': '"' + assigned.visits[0].version + '"', 'Idempotency-Key': randomUUID() },
    data: { requestedDate, reason: '现场改期验收' },
  }))
  await json(await request.post(visitPath + '/reschedule-requests/' + change.id + '/decision', {
    headers: provider.headers, data: { decision: 'APPROVE' },
  }))
  await pullToRefresh(page, visit.id)
  await expect(content.locator('#equipment')).toHaveCount(0)
  await expect(content.getByText(requestedDate, { exact: true })).toBeVisible()
  await expect(content.getByText('时段待定', { exact: true })).toBeVisible()
  await expect(content.getByRole('button', { name: '开工', exact: true })).toHaveAttribute('disabled', /.*/)
  await page.goto(web + '/#/pages/tasks')
  const card = content.locator('[data-visit-id="' + visit.id + '"]')
  await expect(card.getByText(requestedDate, { exact: true })).toBeVisible()
  await expect(card.getByText('时段待定', { exact: true })).toBeVisible()
  await card.getByRole('button', { name: '查看详情' }).click()
  await content.getByRole('button', { name: '放弃任务' }).click()
  await expect(page.locator('.uni-modal__bd')).toContainText('待确认具体开工时间后重新开放接单')
  await modal(page, true)
  await expect(page).toHaveURL(/pages\/hall$/)
  await mineTab(page).click()
  await expect(content.getByText('暂无此状态的任务')).toBeVisible()
})

test('我的任务的加载失败、分页重试、分页去重和切换时过期回包', async ({ page, request }) => {
  await signIn(page, request, (await apiLogin(request, 'dev-provider'))!)
  const blocked = deferred(), deliver = deferred()
  let first = true, second = true
  const row = (n: number) => ({
    visitId: 'pagination-' + n, visitNo: n, serviceName: '分页场景 ' + n, plannedStartAt: null,
    inspectionItems: [], status: 'PENDING', version: 1,
  })
  await page.route('**/api/v1/pilot/tasks?*', async route => {
    const params = new URL(route.request().url()).searchParams
    if (params.get('scope') !== 'MINE') return route.continue()
    const status = params.get('status'), p = Number(params.get('page'))
    if (status === 'IN_PROGRESS') {
      blocked.release()
      await deliver.promise
    }
    if (status === 'PENDING' && (p === 1 ? first : second)) return route.abort('failed')
    const items = status === 'PENDING'
      ? (p === 1 ? Array.from({ length: 20 }, (_, i) => row(i + 1)) : [row(20), row(21)])
      : []
    return route.fulfill({ json: { items, pageSize: 20, page: p, total: status === 'PENDING' ? 22 : 0 } })
  })
  const content = current(page)
  await mineTab(page).click()
  await expect(content.getByRole('button', { name: '重新加载' })).toBeVisible()
  first = false
  await content.getByRole('button', { name: '重新加载' }).click()
  await expect(content.locator('.ticket')).toHaveCount(20)
  await content.getByRole('button', { name: '加载更多' }).press('Enter')
  await expect(content.getByRole('button', { name: '重新加载' })).toBeVisible()
  await expect(content.locator('.ticket')).toHaveCount(20)
  second = false
  await content.getByRole('button', { name: '重新加载' }).click()
  await expect(content.locator('.ticket')).toHaveCount(21)
  await expect(content.getByRole('button', { name: '加载更多' })).toHaveCount(0)
  await content.getByRole('button', { name: '进行中' }).click()
  try {
    await blocked.promise
    await content.getByRole('button', { name: '待开工' }).click()
    await expect(content.locator('.ticket')).toHaveCount(20)
  } finally {
    deliver.release()
  }
  await expect(content.getByRole('button', { name: '待开工' })).toHaveAttribute('aria-pressed', 'true')
  await hallTab(page).click()
  await expect(page).toHaveURL(/pages\/hall$/)
})

test('已登录手机视口的长名称、任务筛选、底部操作栏和账号入口', async ({ page, request }, info) => {
  const { visit } = await setup(page, request)
  const content = current(page)
  const longName = '跨区输电线路红外巡检 EHV110KVZLGP400506WAYPOINTUNITFLIGHTSECTION0012026'
  // Stress just the new visit's title. Shared catalog records keep their existing names.
  await page.route('**/' + visit.id, async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), serviceName: longName } })
  })
  await page.route('**/api/v1/pilot/tasks?*', async route => {
    const response = await route.fetch()
    const body = await response.json()
    body.items = body.items.map((item: { visitId: string }) => item.visitId === visit.id ? { ...item, serviceName: longName } : item)
    await route.fulfill({ response, json: body })
  })
  await page.goto(web + '/#/pages/detail?id=' + visit.id)
  await content.getByRole('button', { name: '抢单' }).click()
  await expect(content.getByRole('button', { name: '开工', exact: true })).toBeVisible()
  await expect(page.getByText('已接单', { exact: true })).toBeHidden()
  const assertWidth = async (width: number) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth), '页面不能横向滚动').toBeLessThanOrEqual(width)
  }
  const textFits = (selector: string) => content.locator(selector).evaluate(el => {
    const bounds = el.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(el)
    return Array.from(range.getClientRects()).every(r => r.left >= bounds.left - 1 && r.right <= bounds.right + 1)
  })
  for (const [width, height] of [[320, 568], [375, 667], [430, 932]]) {
    await page.setViewportSize({ width, height })
    await page.goto(web + '/#/pages/tasks')
    await content.getByRole('button', { name: '进行中' }).click()
    await expect(content.getByText('暂无此状态的任务')).toBeVisible()
    await content.getByRole('button', { name: '待开工' }).click()
    await expect(content.getByRole('button', { name: longName })).toBeVisible()
    await page.screenshot({ path: info.outputPath(width + '-tasks.png') })
    await assertWidth(width)
    expect(await textFits('.job-name'), '任务卡片的完整名称应能换行').toBe(true)
    await content.getByRole('button', { name: '查看详情' }).click()
    await expect(content.getByText(longName, { exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath(width + '-detail.png') })
    await assertWidth(width)
    expect(await textFits('.service'), '详情页不能裁切连续英文或型号').toBe(true)
    const dock = await content.locator('.job-dock [role=button]').evaluateAll(buttons => buttons.map(b => {
      const r = b.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return r.height >= 44 && r.width >= 44 && r.bottom <= window.innerHeight && !!hit && b.contains(hit)
    }))
    expect(dock).toEqual([true, true])
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect.poll(() => content.evaluate(el => {
      const last = [...el.querySelectorAll('.sheet')].at(-1)
      const bar = el.querySelector('.job-dock')
      return !!last && !!bar && last.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top + 1
    }), '详情底部内容应可滚动至操作栏上方').toBe(true)
    await content.getByRole('button', { name: '开工', exact: true }).click()
    await expect(content.locator('#equipment input')).toBeVisible()
    await content.getByRole('button', { name: '返回详情' }).click()
    await content.getByRole('button', { name: '放弃任务' }).click()
    await modal(page, false)
    await page.goBack()
    await page.locator('uni-tabbar').getByText('我的', { exact: true }).click()
    await expect(content.getByText('飞手档案')).toBeVisible()
    await page.screenshot({ path: info.outputPath(width + '-account.png') })
    await assertWidth(width)
    await content.getByRole('button', { name: '任务提醒' }).click()
    await expect(page).toHaveURL(/pages\/reminders$/)
    await page.goBack()
    await expect(content.getByRole('button', { name: '修改密码' })).toBeVisible()
  }
})

test('我的任务可直达开工和进度表单，旧快捷链接按实时状态降级', async ({ page, request }, info) => {
  const { visit, address } = await setup(page, request)
  const content = current(page)
  await page.setViewportSize({ width: 320, height: 720 })
  await expect(content.locator('.ticket').first()).toBeVisible()
  await page.screenshot({ path: info.outputPath('pilot-hall-320.png') })
  const card = await ownHallCard(page, visit.id)
  await card.getByRole('button', { name: '抢单' }).click()
  await expect(content.getByRole('button', { name: '开工', exact: true })).toBeVisible()
  await page.goBack()
  await mineTab(page).click()
  await content.getByRole('button', { name: '开工确认' }).click()
  await expect(content.getByText(address, { exact: true })).toBeVisible()
  await expect(content.locator('.step.active')).toHaveText('待开工')
  await expect(content.getByRole('button', { name: '确认开工' })).toHaveAttribute('disabled', /.*/)
  await content.locator('#equipment input').fill('验收专用无人机')
  await content.getByText('我已到达作业现场并核对设备').click()
  await content.getByRole('button', { name: '确认开工' }).click()
  await expect(content.locator('.step.active')).toHaveText('进行中')
  await page.goBack()
  await content.getByRole('button', { name: '进行中', exact: true }).click()
  await expect(content.getByRole('button', { name: '查看作业进度' })).toBeVisible()
  await content.getByRole('button', { name: '记录进度' }).click()
  await expect(content.locator('textarea')).toBeVisible()
  await page.goto(web + '/#/pages/detail?id=' + visit.id + '&form=start')
  await expect(content.getByText('任务安排已更新，请核对当前状态。')).toBeVisible()
  await expect(content.locator('#equipment input')).toHaveCount(0)
  await expect(content.getByRole('button', { name: '记录进度' })).toBeVisible()
})
