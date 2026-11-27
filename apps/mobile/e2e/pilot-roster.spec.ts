import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'
import { openSignedIn, randomPhone } from './support/account-fixtures'
import { createPilotTestOrder, json, payInspectionNode } from './support/inspection-fulfillment'
import { testAdmin, testMobile } from './support/test-stack'
import { API, apiLogin, devPassword } from './support/trade-fixtures'

test.use({ viewport: { width: 1440, height: 960 }, trace: 'off', screenshot: 'off' })
test.skip(process.env.E2E_OPS_CONTENT_TEST !== '1', '需要独立后台、App H5 和测试支付服务')
test.describe.configure({ timeout: 180_000 })

async function session(request: APIRequestContext, mobile: string, password: string) {
  const response = await request.post(API + '/api/v1/auth/login', { data: { loginName: mobile, password } })
  expect(response.status()).toBe(200)
  const { accessToken, refreshToken } = await response.json()
  return { headers: { Authorization: 'Bearer ' + accessToken }, refreshToken }
}

async function screenshot(page: Page, info: TestInfo, name: string) {
  const file = info.outputPath(name + '.png')
  await page.screenshot({ path: file, animations: 'disabled' })
  await info.attach(name, { path: file, contentType: 'image/png' })
}

test('工作台修改飞手执照同步到客户履约页，重置密码、停用与重新启用即时生效', async ({ page, browser, request }, info) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const order = await createPilotTestOrder(request, provider)
  await payInspectionNode(request, order.buyer, order.order.id, 1)
  await json(await request.put(order.visitPath + '/schedule', {
    headers: { ...provider.headers, 'If-Match': '"' + order.visit.version + '"', 'Idempotency-Key': randomUUID() },
    data: { plannedStartAt: order.date + 'T10:00:00+08:00' },
  }))
  const mobile = randomPhone()
  const name = '名册验收' + mobile.slice(-6)
  const changed = name + '乙'
  const license = 'QA-LIC-' + randomUUID().slice(0, 10)
  const { initialPassword, pilot } = await json(await request.post(API + '/api/v1/provider/pilots', {
    headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
    data: { mobile, displayName: name, licenseType: '验收执照', licenseNumber: license + '-old', licenseValidUntil: '2020-01-01' },
  }))
  const original = await session(request, mobile, initialPassword)
  const roster = testAdmin + '/workbench/pilots'
  const detail = testAdmin + '/workbench/inspection/' + order.reservationId
  await page.goto(detail)
  await page.locator('input[autocomplete=username]').fill('dev-provider')
  await page.locator('input[autocomplete=current-password]').fill(devPassword())
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  await page.getByRole('button', { name: '指定飞手' }).click()
  const assign = page.getByRole('dialog', { name: /指定飞手/ })
  await assign.getByRole('combobox').fill(name)
  await page.getByRole('option', { name: new RegExp(name) }).click()
  await screenshot(page, info, '01-provider-assignment')
  await assign.getByRole('button', { name: '确认指定' }).click()
  await expect(page.getByRole('button', { name: '收回' })).toBeVisible()
  const customer = await browser.newPage({ viewport: { width: 390, height: 844 }, baseURL: testMobile })
  await openSignedIn(customer, order.buyer.token, '/pages/service/inspection/fulfillment?serviceOrderId=' + order.order.id)
  const label = customer.locator('.visit-row__pilot').first()
  await expect(label).toHaveText('接单飞手：' + name)
  await page.goto(roster)
  const search = page.getByPlaceholder('姓名或手机号')
  await search.fill(mobile)
  const row = page.locator('.el-table__row').filter({ hasText: mobile })
  await expect(row).toContainText('未生效或已过期')
  await row.getByRole('button', { name: '编辑' }).click()
  const edit = page.getByRole('dialog', { name: '编辑飞手资料' })
  const field = (label: string) => edit.locator('.el-form-item').filter({ hasText: label }).locator('input')
  await expect(field('登录手机号')).toBeDisabled()
  await field('姓名').fill(changed)
  await field('执照类型').fill('更新后的执照')
  await field('执照编号').fill(license)
  await field('有效期').fill('2038-12-31')
  await field('有效期').press('Enter')
  await edit.getByRole('button', { name: '保存资料' }).click()
  await expect(row).toContainText('2038-12-31')
  await expect(row).toContainText(changed)
  await expect(row).not.toContainText('未生效或已过期')
  await screenshot(page, info, '02-roster-updated')
  await customer.reload()
  await expect(label).toHaveText('接单飞手：' + changed + '（持证）')
  await label.scrollIntoViewIfNeeded()
  await screenshot(customer, info, '03-customer-certified')
  const customerOrder = await json(await request.get(API + '/api/v1/inspection/service-orders/' + order.order.id, { headers: order.buyer.headers }))
  expect(customerOrder.visits[0].pilot.displayName).toBe(changed)
  expect(customerOrder.visits[0].pilot.certified).toBe(true)
  expect(JSON.stringify(customerOrder)).not.toContain(license)
  expect(JSON.stringify(customerOrder)).not.toContain(mobile)
  await row.getByRole('button', { name: '重置密码' }).click()
  const reset = page.locator('.el-message-box').getByRole('button', { name: '确认重置' })
  await expect(reset).toBeVisible()
  await screenshot(page, info, '04-reset-confirmation')
  await reset.click()
  const issued = page.getByRole('dialog', { name: '密码已重置' })
  const replacement = await issued.locator('p').filter({ hasText: /^新密码/ }).locator('code').innerText()
  await issued.getByRole('button', { name: '已保存登录信息' }).click()
  const me = API + '/api/v1/pilot/me'
  const authEndpoint = API + '/api/v1/auth/login'
  expect((await request.get(me, { headers: original.headers })).status()).toBe(401)
  expect((await request.post(API + '/api/v1/auth/refresh', { data: { refreshToken: original.refreshToken } })).status()).toBe(401)
  expect((await request.post(authEndpoint, { data: { loginName: mobile, password: initialPassword } })).status()).toBe(401)
  const renewed = await session(request, mobile, replacement)
  expect((await request.get(me, { headers: renewed.headers })).status()).toBe(200)
  const changeStatus = async (verb: '启用' | '停用') => {
    await row.getByRole('button', { name: verb, exact: true }).click()
    await page.locator('.el-message-box').getByRole('button', { name: verb, exact: true }).click()
    await expect(row).toContainText(verb === '停用' ? '已停用' : '在职')
    await page.reload()
    await search.fill(mobile)
    await expect(row).toContainText(verb === '停用' ? '已停用' : '在职')
  }
  await changeStatus('停用')
  expect((await request.get(me, { headers: renewed.headers })).status()).toBe(401)
  expect((await request.post(authEndpoint, { data: { loginName: mobile, password: replacement } })).status()).toBe(401)
  await screenshot(page, info, '05-roster-disabled')
  await page.goto(detail)
  await expect(page.getByText('待接单', { exact: true })).toBeVisible()
  await customer.reload()
  await expect(customer.getByTestId('visit-row-1')).toBeVisible()
  await expect(customer.getByText(changed, { exact: false })).toHaveCount(0)
  await page.goto(roster)
  await search.fill(mobile)
  await changeStatus('启用')
  await screenshot(page, info, '06-roster-enabled')
  expect((await request.get(me, { headers: renewed.headers })).status()).toBe(401)
  const active = await session(request, mobile, replacement)
  expect((await json(await request.get(me, { headers: active.headers }))).id).toBe(pilot.id)
  await changeStatus('停用')
  await customer.close()
})
