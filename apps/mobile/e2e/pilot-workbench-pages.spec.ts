import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { randomPhone } from './support/account-fixtures'
import { createPilot, createPilotTestOrder, json, payInspectionNode } from './support/inspection-fulfillment'
import { testAdmin } from './support/test-stack'
import { API, apiLogin, devPassword } from './support/trade-fixtures'

test.use({ viewport: { width: 1366, height: 900 }, trace: 'off', screenshot: 'off' })
test.skip(process.env.E2E_OPS_CONTENT_TEST !== '1', '需要独立的服务商工作台和接口')

test.beforeEach(async ({ page }) => {
  await page.goto(testAdmin + '/workbench/pilots')
  await page.locator('input[autocomplete=username]').fill('dev-provider')
  await page.locator('input[autocomplete=current-password]').fill(devPassword())
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  await expect(page.getByRole('button', { name: '开通飞手账号' })).toBeVisible()
})

test('工作台可直接改名未登记执照的飞手，刷新后仍显示正确', async ({ page, request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const mobile = randomPhone()
  await json(await request.post(API + '/api/v1/provider/pilots', {
    headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
    data: { mobile, displayName: '未登记执照测试' },
  }))
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  const search = page.getByPlaceholder('姓名或手机号')
  const row = page.locator('.el-table__row').filter({ hasText: mobile })
  await search.fill(mobile)
  await row.getByRole('button', { name: '编辑' }).click()
  const edit = page.getByRole('dialog', { name: '编辑飞手资料' })
  await edit.getByLabel('姓名').fill('未登记执照更名')
  await edit.getByRole('button', { name: '保存资料' }).click()
  await expect(edit).toBeHidden()
  await page.reload()
  await search.fill(mobile)
  await expect(row).toContainText('未登记执照更名')
  await expect(row).toContainText('未登记')
})

test('开通账号允许执照全部留空，拒绝不完整执照，取消停用保留登录能力', async ({ page, request }) => {
  const mobile = randomPhone()
  await page.getByRole('button', { name: '开通飞手账号' }).click()
  const editor = page.getByRole('dialog', { name: '开通飞手账号' })
  await editor.getByLabel('姓名').fill('后台开通测试')
  await editor.getByLabel('登录手机号').fill(mobile)
  await editor.getByLabel('执照类型').fill('测试执照')
  await editor.getByRole('button', { name: '确认开通' }).click()
  await expect(editor.getByRole('alert')).toContainText('执照')
  await editor.getByLabel('执照类型').fill('')
  await editor.getByRole('button', { name: '确认开通' }).click()
  const issued = page.getByRole('dialog', { name: '飞手账号已开通' })
  const password = await issued.locator('code').innerText()
  await issued.getByRole('button', { name: '已保存登录信息' }).click()
  await page.getByPlaceholder('姓名或手机号').fill(mobile)
  const row = page.locator('.el-table__row').filter({ hasText: mobile })
  await row.getByRole('button', { name: '停用' }).click()
  await page.locator('.el-message-box').getByRole('button', { name: '取消' }).click()
  await expect(row).toContainText('在职')
  expect((await request.post(API + '/api/v1/auth/login', { data: { loginName: mobile, password } })).status()).toBe(200)
})

test('派单弹窗遇到飞手先接单可更新，批准改期后工作台仍可收回任务', async ({ page, request }) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const ctx = await createPilotTestOrder(request, provider)
  const pilot = await createPilot(request, provider)
  const identity = await json(await request.get(API + '/api/v1/pilot/me', { headers: pilot.session.headers }))
  const revision = (version: number) => ({ 'If-Match': '"' + version + '"', 'Idempotency-Key': randomUUID() })
  await payInspectionNode(request, ctx.buyer, ctx.order.id, 1)
  const scheduled = await json(await request.put(ctx.visitPath + '/schedule', {
    headers: { ...provider.headers, ...revision(ctx.visit.version) }, data: { plannedStartAt: ctx.date + 'T09:00:00+08:00' },
  }))
  await page.goto(testAdmin + '/workbench/inspection/' + ctx.reservationId)
  await page.getByRole('button', { name: '指定飞手' }).click()
  const dialog = page.getByRole('dialog', { name: /指定飞手/ })
  await dialog.getByRole('combobox').fill(identity.displayName)
  await page.getByRole('option', { name: new RegExp(identity.displayName) }).click()
  const taskPath = API + '/api/v1/pilot/inspection/tasks/' + ctx.visit.id
  const claim = await request.post(taskPath + '/claim', { headers: { ...pilot.session.headers, ...revision(scheduled.version) } })
  expect(claim.status()).toBe(204)
  await dialog.getByRole('button', { name: '确认指定' }).click()
  await dialog.getByRole('button', { name: '查看最新安排' }).click()
  const recall = page.getByRole('button', { name: '收回', exact: true })
  await expect(recall).toBeVisible()
  const bound = await json(await request.get(taskPath, { headers: pilot.session.headers }))
  const next = new Date(ctx.date)
  next.setUTCDate(next.getUTCDate() + 2)
  const requestedDate = next.toISOString().slice(0, 10)
  const change = await json(await request.post(ctx.visitPath.replace('/v1/provider/', '/v1/') + '/reschedule-requests', {
    headers: { ...ctx.buyer.headers, ...revision(bound.version) }, data: { requestedDate, reason: '变更日程' },
  }))
  await json(await request.post(ctx.visitPath + '/reschedule-requests/' + change.id + '/decision', {
    headers: provider.headers, data: { decision: 'APPROVE' },
  }))
  await page.reload()
  await recall.click()
  await page.locator('.el-message-box').getByRole('button', { name: '确认收回' }).click()
  await expect(recall).toHaveCount(0)
  await expect(page.getByRole('button', { name: '指定飞手' })).toHaveCount(0)
  await expect.poll(async () => (await request.get(taskPath, { headers: pilot.session.headers })).status()).toBe(404)
})
