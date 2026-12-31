import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { mask, randomPhone } from './support/account-fixtures'
import { createPilotTestOrder, json, payInspectionNode } from './support/inspection-fulfillment'
import { API, apiLogin } from './support/trade-fixtures'
import { testOrigin } from './support/test-stack'

const pilot = testOrigin(process.env.E2E_PILOT_URL, 5198)
test.skip(!process.env.E2E_PILOT_URL, '需要单独启动飞手 H5，并指定 E2E_PILOT_URL')
test.use({ trace: 'off', screenshot: 'off' })
test.describe.configure({ timeout: 90_000 })

// uni-app H5 passes an input's value to v-model at most once per 100 ms, so a click straight after
// fill() can still read the previous value. Wait out that window before submitting.
async function inputSettled(page: Page) {
  await page.waitForTimeout(150)
}

async function fillLogin(page: Page, phone: string, password: string) {
  await page.locator('#phone input').fill(phone)
  await page.locator('#password input').fill(password)
  await inputSettled(page)
}

async function createPilot(request: APIRequestContext, licensed = false) {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const mobile = randomPhone()
  const displayName = '资料验收' + mobile.slice(-5)
  const license = licensed
    ? { licenseType: '资料验收执照', licenseNumber: randomUUID(), licenseValidUntil: '2035-03-20' }
    : {}
  const issued = await request.post(API + '/api/v1/provider/pilots', {
    headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
    data: { mobile, displayName, ...license },
  })
  expect(issued.status()).toBe(201)
  const { initialPassword, pilot: profile } = await issued.json()
  return { mobile, displayName, initialPassword: initialPassword as string, id: profile.id as string, version: profile.version as number, provider }
}

async function signIn(page: Page, account: Awaited<ReturnType<typeof createPilot>>) {
  await fillLogin(page, account.mobile, account.initialPassword)
  await page.getByRole('checkbox', { name: '我已阅读并同意' }).click()
  await page.getByRole('button', { name: '登录飞手端' }).click()
  await expect(page).toHaveURL(/pages\/hall/)
}

async function fillPasswords(page: Page, current: string, next: string, repeat = next) {
  await page.locator('#current input').fill(current)
  await page.locator('#next input').fill(next)
  await page.locator('#repeat input').fill(repeat)
  await inputSettled(page)
  await page.getByRole('button', { name: '保存新密码' }).click()
}

test('修改密码按字符及 UTF-8 字节校验，72 字节边界可以实际登录', async ({ page, request }) => {
  const account = await createPilot(request)
  await page.setViewportSize({ width: 320, height: 667 })
  await page.goto(pilot)
  await fillLogin(page, '　' + account.mobile + ' ', ' \u00a0　')
  await page.getByRole('checkbox', { name: '我已阅读并同意' }).click()
  await page.getByRole('button', { name: '登录飞手端' }).click()
  await expect(page.getByRole('alert')).toHaveText('请输入密码')
  await page.locator('#password input').fill('　' + account.initialPassword + ' ')
  await page.locator('#password input').press('Enter')
  await expect(page).toHaveURL(/pages\/hall/)
  await page.goto(pilot + '/#/pages/mine')
  await expect(page.getByText('暂无有效执照')).toBeVisible()
  await page.getByRole('button', { name: /修改密码/ }).click()
  await page.getByRole('button', { name: '保存新密码' }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toHaveText('请填写当前密码、新密码和确认密码')
  await fillPasswords(page, account.initialPassword, 'Fei1', 'Fei2')
  await expect(alert).toHaveText('两次输入的新密码不一致')
  await fillPasswords(page, account.initialPassword, 'short1')
  await expect(alert).toContainText('8–64')
  await fillPasswords(page, account.initialPassword, account.initialPassword)
  await expect(alert).toHaveText('新密码应与原密码不同')
  let requests = 0
  page.on('request', r => { if (r.url().endsWith('/pilot/me/password') && r.method() === 'PUT') requests++ })
  await fillPasswords(page, account.initialPassword, 'Aa1' + '汉'.repeat(24))
  await expect(alert).toContainText('72 字节')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(requests).toBe(0)
  const boundary = 'Aa1' + '汉'.repeat(23)
  await fillPasswords(page, account.initialPassword, boundary)
  await expect(page.getByRole('button', { name: '登录飞手端' })).toBeVisible()
  await signIn(page, { ...account, initialPassword: boundary })
})

for (const samePilot of [false, true]) {
  test('延迟的改密回执不会退出另一标签刚登录的' + (samePilot ? '同一飞手' : '其他飞手'), async ({ page, context, request }) => {
    const first = await createPilot(request)
    const newPassword = randomUUID() + 'A1'
    const second = samePilot ? { ...first, initialPassword: newPassword } : await createPilot(request)
    await page.goto(pilot)
    await signIn(page, first)
    const other = await context.newPage()
    await other.goto(pilot + '/#/pages/mine')
    await expect(other.getByText(first.displayName, { exact: true })).toBeVisible()
    await page.goto(pilot + '/#/pages/password')
    let processed!: () => void, release!: () => void
    const acknowledged = new Promise<void>(resolve => { processed = resolve })
    const pending = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/v1/pilot/me/password', async route => {
      const response = await route.fetch()
      expect(response.status()).toBe(204)
      processed()
      await pending
      await route.fulfill({ response })
    })
    await fillPasswords(page, first.initialPassword, newPassword)
    await acknowledged
    try {
      await other.getByRole('button', { name: '退出登录' }).click()
      await other.locator('.uni-modal__btn_primary').click()
      await signIn(other, second)
    } finally {
      release()
    }
    await expect(page.getByRole('alert')).toHaveText('登录账号已变更，请重新操作')
    await other.goto(pilot + '/#/pages/mine')
    await expect(other.getByText(second.displayName, { exact: true })).toBeVisible()
  })
}

test('改密接口对不合规密码返回具体原因，拒绝后旧密码仍有效', async ({ request }) => {
  const account = await createPilot(request)
  const credentials = { loginName: account.mobile, password: account.initialPassword }
  const login = await json(await request.post(API + '/api/v1/auth/login', { data: credentials }))
  const headers = { Authorization: 'Bearer ' + login.accessToken }
  for (const [currentPassword, newPassword, expected] of [
    ['', 'Passcode123', '当前密码'],
    [account.initialPassword, 'onlyletters', '包含字母和数字'],
    [account.initialPassword, '安全Ab1' + String.fromCharCode(127) + '有效', '控制字符'],
    [account.initialPassword, 'Aa1' + '汉'.repeat(24), '72 字节'],
    [account.initialPassword, account.initialPassword, '与原密码不同'],
  ]) {
    const result = await request.put(API + '/api/v1/pilot/me/password', {
      headers, data: { currentPassword, newPassword },
    })
    expect(result.status()).toBe(400)
    expect(await result.json()).toMatchObject({ code: 'COMMON_INVALID_ARGUMENT', message: expect.stringContaining(expected) })
  }
  expect((await request.get(API + '/api/v1/pilot/me', { headers })).ok()).toBe(true)
  expect((await request.post(API + '/api/v1/auth/login', { data: credentials })).ok()).toBe(true)
})

test('协议两个入口保留登录表单，支持未发布、异常重试以及已发布章节阅读', async ({ page }) => {
  await page.goto(pilot)
  const mobile = randomPhone()
  await page.locator('#phone input').fill(mobile)
  for (const [title, doc] of [['用户协议', 'USER_AGREEMENT'], ['隐私政策', 'PRIVACY_POLICY']]) {
    const endpoint = '**/api/v1/platform/agreements/' + doc
    await page.route(endpoint, r => r.abort('failed'))
    await page.getByRole('button', { name: title, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(doc + '$'))
    await expect(page.getByText('网络连接失败，请稍后重试')).toBeVisible()
    await page.unroute(endpoint)
    const loaded = page.waitForResponse(r => r.url().endsWith('/platform/agreements/' + doc))
    await page.getByRole('button', { name: '重新加载' }).click()
    const response = await loaded
    if (response.status() === 404) {
      await expect(page.getByText('协议尚未发布，请稍后查看。')).toBeVisible()
    } else {
      expect(response.ok()).toBe(true)
      await expect(page.getByText('版本 ' + (await response.json()).version)).toBeVisible()
    }
    await page.goBack()
    await expect(page.locator('#phone input')).toHaveValue(mobile)
    await page.route(endpoint, r => r.fulfill({ json: {
      title, version: 'QA.2', publishedOn: '2026-11-27', sections: [{ title: '验收章节', body: '飞手端阅读测试正文。' }],
    }}))
    await page.getByRole('button', { name: title, exact: true }).click()
    await expect(page.getByText('版本 QA.2')).toBeVisible()
    await expect(page.getByText('发布于 2026-11-27')).toBeVisible()
    await expect(page.getByText('飞手端阅读测试正文。')).toBeVisible()
    await page.unroute(endpoint)
    await page.goBack()
    await expect(page.locator('#phone input')).toHaveValue(mobile)
  }
})

test('恢复登录的网络故障可重试、切号，权限失效后显示重新登录原因', async ({ page, request }) => {
  const account = await createPilot(request)
  await page.goto(pilot)
  await signIn(page, account)
  const profile = '**/api/v1/pilot/me'
  await page.route(profile, r => r.abort('failed'))
  await page.goto(pilot + '/#/pages/login')
  await expect(page.getByText('恢复登录', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('检查网络')
  await page.unroute(profile)
  await page.getByRole('button', { name: '重新验证' }).click()
  await expect(page).toHaveURL(/pages\/hall/)
  await page.route(profile, r => r.abort('failed'))
  await page.goto(pilot + '/#/pages/login')
  await expect(page.getByRole('alert')).toContainText('检查网络')
  await page.getByRole('button', { name: '切换账号' }).click()
  await expect(page.getByText('账号登录', { exact: true })).toBeVisible()
  await page.unroute(profile)
  await signIn(page, account)
  await page.route(profile, r => r.abort('failed'))
  await page.goto(pilot + '/#/pages/login')
  await expect(page.getByRole('alert')).toContainText('检查网络')
  await page.unroute(profile)
  await page.route(profile, r => r.fulfill({ status: 403, json: { message: '无有效飞手权限' } }))
  await page.getByRole('button', { name: '重新验证' }).click()
  await expect(page.getByText('账号登录', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('服务商')
  await page.unroute(profile)
  await signIn(page, account)
  const reset = await json(await request.post(API + '/api/v1/provider/pilots/' + account.id + '/reset-password', {
    headers: { ...account.provider.headers, 'If-Match': '"' + account.version + '"', 'Idempotency-Key': randomUUID() },
  }))
  await page.goto(pilot + '/#/pages/login')
  await expect(page.getByRole('alert')).toHaveText('登录已过期，请重新登录')
  await signIn(page, { ...account, initialPassword: reset.initialPassword })
})

test('浏览器可用键盘操作密码、协议勾选与账号帮助', async ({ page }) => {
  await page.goto(pilot)
  await expect(page.getByText('密码', { exact: true })).toBeVisible()
  await expect(page.getByText('请输入密码', { exact: true })).toBeVisible()
  await page.locator('#password input').focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '显示密码' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#password input')).toHaveAttribute('type', 'text')
  await page.keyboard.press('Tab')
  const consent = page.getByRole('checkbox', { name: '我已阅读并同意' })
  await expect(consent).toBeFocused()
  await page.keyboard.press('Space')
  await expect(consent).toBeChecked()
  await page.keyboard.press('Space')
  await expect(consent).not.toBeChecked()
  for (const name of ['用户协议', '隐私政策', '登录飞手端', '如何领取账号或重置密码？']) {
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name, exact: true })).toBeFocused()
  }
  await page.keyboard.press('Enter')
  await expect(page.getByText(/领取账号和初始密码。忘记密码时，请联系本机构操作员重置/)).toBeVisible()
})

test('资料、提醒重试，服务商指定与收回真实任务后详情入口随之变化', async ({ page, request }) => {
  const account = await createPilot(request, true)
  await page.goto(pilot)
  await signIn(page, account)
  const profile = '**/api/v1/pilot/me'
  await page.route(profile, r => r.abort('failed'))
  await page.goto(pilot + '/#/pages/mine')
  await expect(page.getByRole('alert')).toHaveText('网络连接失败，请稍后重试')
  await page.unroute(profile)
  await page.getByRole('button', { name: '重新加载' }).click()
  await expect(page.getByText(account.displayName, { exact: true })).toBeVisible()
  await expect(page.getByText(mask(account.mobile), { exact: true })).toBeVisible()
  await expect(page.getByText('持证有效', { exact: true })).toBeVisible()
  await expect(page.getByText('资料验收执照', { exact: true })).toBeVisible()
  await expect(page.getByText('2035-03-20', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '退出登录' }).click()
  await page.locator('.uni-modal__btn_default').click()
  await expect(page.getByText(account.displayName, { exact: true })).toBeVisible()
  const reminders = '**/api/v1/pilot/reminders'
  await page.route(reminders, r => r.abort('failed'))
  await page.getByRole('button', { name: /任务提醒/ }).click()
  await expect(page.getByRole('alert')).toHaveText('网络连接失败，请稍后重试')
  await page.unroute(reminders)
  await page.getByRole('button', { name: '重新加载' }).click()
  await expect(page.getByText('暂无任务提醒', { exact: true })).toBeVisible()

  const ctx = await createPilotTestOrder(request, account.provider)
  await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  const command = (version: number) => ({ ...account.provider.headers, 'If-Match': '"' + version + '"', 'Idempotency-Key': randomUUID() })
  const scheduled = await json(await request.put(ctx.visitPath + '/schedule', {
    headers: command(ctx.visit.version), data: { plannedStartAt: ctx.date + 'T09:00:00+08:00' },
  }))
  const assigned = await json(await request.put(ctx.visitPath + '/pilot', {
    headers: command(scheduled.version), data: { pilotId: account.id },
  }))
  await page.getByRole('button', { name: '刷新' }).click()
  const link = page.getByRole('button', { name: /查看任务/ })
  await expect(link).toHaveCount(1)
  await link.click()
  await expect(page).toHaveURL(new RegExp('/pages/detail\\?id=' + ctx.visit.id))
  await expect(page.getByText(ctx.address, { exact: true })).toBeVisible()
  await json(await request.delete(ctx.visitPath + '/pilot', { headers: command(assigned.version) }))
  await page.goBack()
  await expect(page).toHaveURL(/pages\/reminders/)
  await expect(page.locator('.event')).toHaveCount(2)
  await expect(link).toHaveCount(0)
})

test('登录需主动同意，资料与提醒来自后台，改密码注销旧会话，退出后私有深链回登录', async ({
  page,
  request,
}) => {
  const { mobile, displayName, initialPassword } = await createPilot(request)
  const next = randomUUID() + 'A3'
  await page.goto(pilot)
  const login = page.getByRole('button', { name: '登录飞手端' })
  await login.click()
  await expect(page.getByRole('alert')).toHaveText('请输入服务商登记的 11 位手机号')
  await page.locator('#phone input').fill(mobile)
  await login.click()
  await expect(page.getByRole('alert')).toHaveText('请输入密码')
  await fillLogin(page, mobile, initialPassword)
  await page.getByText('登录飞手端', { exact: true }).click()
  await expect(page.getByText('请先阅读并勾选用户协议与隐私政策')).toBeVisible()
  await page.getByText('我已阅读并同意', { exact: true }).click()
  await page.locator('#password input').fill(randomUUID())
  await inputSettled(page)
  const rejected = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login'))
  await login.click()
  expect((await rejected).ok()).toBe(false)
  await expect(page.getByRole('alert')).toHaveText(/\S/)
  await page.locator('#password input').fill(initialPassword)
  await inputSettled(page)
  await page.getByText('登录飞手端', { exact: true }).click()
  await expect(page).toHaveURL(/pages\/hall/)
  const refresh = page.getByRole('button', { name: '刷新', exact: true })
  const organization = page.locator('.ops-header .operator')
  await expect(organization).toHaveText(/\S/)
  const listRequests = '**/api/v1/pilot/tasks?**'
  await page.route(listRequests, (route) => route.abort('failed'))
  await Promise.all([
    page.waitForEvent('requestfailed', (r) => r.url().includes('/api/v1/pilot/tasks?')),
    refresh.click(),
  ])
  await expect(page.getByText('网络连接失败，请稍后重试')).toBeVisible()
  await page.unroute(listRequests)
  await page.getByRole('button', { name: '重新加载' }).click()
  await expect(page.getByText('网络连接失败，请稍后重试')).toHaveCount(0)
  await expect(organization).toHaveText(/\S/)
  await page.goto(pilot + '/#/pages/mine')
  await expect(page.getByText(displayName, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /任务提醒/ }).click()
  await expect(page.getByText('暂无任务提醒')).toBeVisible()
  await page.goto(pilot + '/#/pages/password')
  await page.locator('#current input').fill('wrong-' + randomUUID())
  await page.locator('#next input').fill(next)
  await page.locator('#repeat input').fill(next)
  await inputSettled(page)
  await page.getByText('保存新密码', { exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('当前密码不正确')
  await page.locator('#current input').fill(initialPassword)
  await inputSettled(page)
  await page.getByText('保存新密码', { exact: true }).click()
  await expect(page.getByText('登录飞手端', { exact: true })).toBeVisible()
  expect(
    (
      await request.post(API + '/api/v1/auth/login', {
        data: { loginName: mobile, password: initialPassword },
      })
    ).ok(),
  ).toBeFalsy()
  await fillLogin(page, mobile, next)
  await page.getByText('我已阅读并同意', { exact: true }).click()
  await page.getByText('登录飞手端', { exact: true }).click()
  await expect(page).toHaveURL(/pages\/hall/)
  await page.goto(pilot + '/#/pages/mine')
  await page.getByText('退出登录', { exact: true }).click()
  await page.locator('.uni-modal__btn_primary').click()
  await page.goto(pilot + '/#/pages/tasks')
  await expect(page.getByText('登录飞手端', { exact: true })).toBeVisible()
})

test('任务提醒按飞手跨设备同步，重试全部已读不会吞掉后到的收回提醒', async ({ page, request }, info) => {
  const account = await createPilot(request)
  const other = await createPilot(request)
  const logIn = async (user: typeof account) => {
    const auth = await json(await request.post(API + '/api/v1/auth/login', {
      data: { loginName: user.mobile, password: user.initialPassword },
    }))
    return { Authorization: 'Bearer ' + auth.accessToken }
  }
  const device = await logIn(account)
  const stranger = await logIn(other)
  const ctx = await createPilotTestOrder(request, account.provider)
  await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  const command = (version: number) =>
    ({ ...account.provider.headers, 'If-Match': '"' + version + '"', 'Idempotency-Key': randomUUID() })
  const scheduled = await json(await request.put(ctx.visitPath + '/schedule', {
    headers: command(ctx.visit.version), data: { plannedStartAt: ctx.date + 'T09:00:00+08:00' },
  }))
  const assigned = await json(await request.put(ctx.visitPath + '/pilot', {
    headers: command(scheduled.version), data: { pilotId: account.id },
  }))
  const inbox = API + '/api/v1/pilot/reminders'
  const unread = async () => (await json(await request.get(inbox + '/unread-count', { headers: device }))).unreadCount
  const original = await request.get(inbox, { headers: device })
  expect(original.headers()['cache-control']).toContain('no-store')
  const messages = await json(original)
  expect(messages).toMatchObject({ total: 1, pageSize: 100, unreadCount: 1 })
  const row = messages.items[0]
  expect(row).toMatchObject({ read: false, kind: 'ASSIGNED', visitId: ctx.visit.id })
  const path = inbox + '/' + row.id + '/read'
  const receipt = { ...device, 'Idempotency-Key': randomUUID() }
  expect((await request.put(path, { headers: { ...stranger, 'Idempotency-Key': randomUUID() } })).status()).toBe(404)
  expect((await request.get(inbox, { headers: account.provider.headers })).status()).toBe(403)
  expect((await request.get(inbox, { headers: device, params: { pageSize: 101 } })).status()).toBe(400)
  await page.goto(pilot)
  await signIn(page, account)
  await expect(page.locator('.reminders .pilot-unread')).toHaveText('1')
  await page.getByRole('button', { name: '任务提醒' }).click()
  const scope = page.locator('uni-page:visible')
  await scope.getByRole('button', { name: '未读 1', exact: true }).click()
  await expect(scope.locator('.event.unread')).toHaveCount(1)
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 812 })
    await expect(scope.getByText('任务指派', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: info.outputPath('pilot-reminders-' + width + '.png') })
  }
  expect((await request.put(inbox + '/read-all', { headers: receipt })).status()).toBe(204)
  expect((await request.put(path, { headers: receipt })).status()).toBe(409)
  expect(await unread()).toBe(0)
  await scope.getByRole('button', { name: '刷新' }).click()
  await expect(scope.getByText('提醒已全部读完')).toBeVisible()
  await json(await request.delete(ctx.visitPath + '/pilot', { headers: command(assigned.version) }))
  expect((await request.put(inbox + '/read-all', { headers: receipt })).status()).toBe(204)
  expect(await unread()).toBe(1)
  const first = await json(await request.get(inbox, { headers: device, params: { pageSize: 1 } }))
  const second = await json(await request.get(inbox, { headers: device, params: { pageSize: 1, page: 2 } }))
  expect(first).toMatchObject({ total: 2, items: [{ kind: 'RECALLED', read: false }] })
  expect(second.items).toMatchObject([{ id: row.id, read: true }])
  expect(first.items[0].visitId ?? null).toBeNull()
  expect(second.items[0].visitId ?? null).toBeNull()
  await scope.getByRole('button', { name: '刷新' }).click()
  await expect(scope.getByText('任务收回')).toBeVisible()
  await scope.getByRole('button', { name: '全部已读' }).click()
  await expect(scope.getByText('提醒已全部读完')).toBeVisible()
  expect(await unread()).toBe(0)
  await scope.getByRole('button', { name: '查看全部提醒' }).click()
  await expect(scope.locator('.event')).toHaveCount(2)
  await expect(scope.getByText('查看任务')).toHaveCount(0)
})
