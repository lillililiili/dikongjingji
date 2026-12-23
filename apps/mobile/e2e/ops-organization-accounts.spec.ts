import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { testAdmin, testApi } from './support/test-stack'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

async function login(page: Page, name: string, password: string) {
  await page.locator('input[autocomplete="username"]').fill(name)
  await page.locator('input[autocomplete="current-password"]').fill(password)
  const authenticated = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/auth/login')
  await page.locator('form').getByRole('button', { name: '登录', exact: true }).click()
  expect((await authenticated).status()).toBe(200)
}

test('运营新建机构账号并收回角色，同一账号重新登录后进不了工作台（直播主办已随直播删除）', async ({ browser, request }) => {
  test.setTimeout(120_000)
  const operatorPassword = process.env.DEV_OPERATOR_PASSWORD
  test.skip(!operatorPassword || process.env.E2E_OPS_CONTENT_TEST !== '1', '需要隔离运营测试栈')
  const auth = await request.post(testApi + '/api/v1/auth/login', {
    data: { loginName: 'dev-operator', password: operatorPassword },
  })
  expect(auth.ok()).toBe(true)
  const headers = { Authorization: 'Bearer ' + (await auth.json()).accessToken }
  const suffix = randomUUID().slice(0, 8)
  const base = testApi + '/api/v1/ops/organizations'
  const organization = await request.post(base, { headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { type: 'PROVIDER', name: '机构账号验收' + suffix, cityCode: '370500', creditCode: '9137050000' + suffix.toUpperCase() } })
  expect(organization.ok()).toBe(true)
  const orgId = (await organization.json()).organization.organizationId
  const loginName = 'opsroles-' + suffix
  const admin = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const employee = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  let accountId: string | undefined
  try {
    const ops = await admin.newPage()
    await ops.goto(testAdmin + '/organizations/' + orgId)
    await login(ops, 'dev-operator', operatorPassword!)
    await ops.getByRole('tab', { name: /经营账号/ }).click()
    await ops.getByRole('button', { name: '新建账号' }).click()
    const create = ops.getByRole('dialog', { name: '新建账号', exact: true })
    await create.getByRole('textbox', { name: '用户名' }).fill(loginName)
    await create.getByRole('textbox', { name: '显示名' }).fill('机构测试操作员')
    await expect(create.getByRole('checkbox', { name: /^机构操作员/ })).toBeChecked()
    await expect(create.getByRole('checkbox', { name: /^直播主办/ })).toHaveCount(0)
    await create.getByRole('button', { name: '新建', exact: true }).click()
    const posted = ops.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/ops/organizations/' + orgId + '/accounts'
      && r.request().method() === 'POST')
    await ops.locator('.el-message-box').getByRole('button', { name: '新建', exact: true }).click()
    const result = await posted
    expect(result.ok()).toBe(true)
    accountId = (await result.json()).account.accountId
    const provided = ops.getByRole('dialog', { name: '账号已建好', exact: true })
    const password = (await provided.locator('.created__password').innerText()).trim()
    await provided.getByRole('button', { name: '已转告，关闭' }).click()
    const row = ops.getByRole('row').filter({ hasText: loginName })
    await expect(row).toContainText('机构操作员')
    const staff = await employee.newPage()
    await staff.goto(testAdmin + '/')
    await login(staff, loginName, password)
    await expect(staff.locator('.home .card[href="/workbench/organization"]')).toBeVisible()
    await expect(staff.locator('.home .card[href="/workbench/mall-orders"]')).toHaveCount(0)
    await expect(staff.locator('.home .card[href="/workbench/pilots"]')).toHaveCount(0)
    await expect(staff.locator('.home .card[href="/workbench/live-rooms"]')).toHaveCount(0)
    await row.getByRole('button', { name: '改角色' }).click()
    const roles = ops.getByRole('dialog', { name: '修改角色：' + loginName, exact: true })
    await expect(roles.locator('label.el-checkbox').filter({ hasText: '直播主办' })).toHaveCount(0)
    await roles.locator('label.el-checkbox').filter({ hasText: '机构操作员' }).click()
    await roles.getByRole('button', { name: '保存', exact: true }).click()
    await ops.locator('.el-message-box').getByRole('button', { name: '保存', exact: true }).click()
    await expect(row).not.toContainText('机构操作员')
    await staff.getByRole('button', { name: '退出', exact: true }).click()
    await staff.locator('.el-message-box').getByRole('button', { name: '退出', exact: true }).click()
    await staff.waitForURL(url => url.pathname === '/login')
    await staff.locator('input[autocomplete="username"]').fill(loginName)
    await staff.locator('input[autocomplete="current-password"]').fill(password)
    await staff.locator('form').getByRole('button', { name: '登录', exact: true }).click()
    await expect(staff.locator('body')).toContainText('没有运营端权限')
    await expect(staff).toHaveURL(/\/login/)
  } finally {
    try {
      if (accountId) {
        const removed = await request.put(base + '/' + orgId + '/accounts/' + accountId + '/roles', { headers, data: { roles: [] } })
        expect(removed.ok()).toBe(true)
      }
    } finally {
      await employee.close()
      await admin.close()
    }
  }
})
