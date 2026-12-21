import { acceptFixtureAgreements } from './support/consent'
import { randomInt, randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { field, openSignedIn } from './support/account-fixtures'
import { testAdmin } from './support/test-stack'
import { API, CITY, offerId } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off', video: 'off', actionTimeout: 15_000 })

async function login(request: APIRequestContext, loginName: string, password: string) {
  const response = await request.post(API + '/api/v1/auth/login', { data: { loginName, password } })
  expect(response.status()).toBe(200)
  return (await response.json()).accessToken as string
}

async function confirm(page: Page, caption: string) {
  await page.locator('.el-message-box:visible').getByRole('button', { name: caption, exact: true }).click()
}

test('机构原档授权采购，App 企业订单记录经办人，经营与采购权限独立', async ({ page, browser, request }) => {
  test.skip(process.env.E2E_OPS_CONTENT_TEST !== '1' || !process.env.DEV_OPERATOR_PASSWORD, '使用隔离运营栈')
  test.setTimeout(150_000)
  const suffix = randomUUID().slice(0, 8)
  const creditCode = '91370100' + Array.from({ length: 10 }, () => randomInt(10)).join('')
  const orgName = '采购验收企业' + suffix
  const firstAdmin = 'buyer-a-' + suffix
  const member = 'buyer-m-' + suffix
  const ops = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const second = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const desk = await ops.newPage()
    await desk.goto(testAdmin + '/organizations')
    await desk.locator('input[autocomplete=username]').fill('dev-operator')
    await desk.locator('input[autocomplete=current-password]').fill(process.env.DEV_OPERATOR_PASSWORD!)
    const signedIn = desk.waitForResponse(r => r.url().endsWith('/api/v1/auth/login'))
    await desk.locator('form').getByRole('button', { name: '登录' }).click()
    const auth = { Authorization: 'Bearer ' + (await (await signedIn).json()).accessToken }
    await desk.getByRole('button', { name: '新建机构' }).click()
    const editor = desk.getByRole('dialog', { name: '新建机构' })
    await editor.locator('label.el-radio').filter({ hasText: '企业客户' }).click()
    await editor.getByLabel('机构名称').fill(orgName)
    await editor.getByLabel('统一社会信用代码').fill(creditCode)
    await editor.getByPlaceholder('请选择省份 / 城市').click()
    await desk.getByRole('menuitem', { name: '山东省' }).click()
    await desk.getByRole('menuitem', { name: '东营市' }).click()
    await editor.getByRole('button', { name: '新建', exact: true }).click()
    const creation = desk.waitForResponse(r => r.url().endsWith('/api/v1/ops/organizations')
      && r.request().method() === 'POST')
    await confirm(desk, '新建')
    const created = await creation
    expect(created.status()).toBe(201)
    const orgId = (await created.json()).organization.organizationId
    const base = API + '/api/v1/ops/organizations/' + orgId

    // Reproduce an existing account on a legacy customer file without adding any procurement membership.
    const legacy = await request.post(base + '/accounts', {
      headers: auth, data: { loginName: firstAdmin, displayName: '企业采购管理员', roles: ['CUSTOMER'] },
    })
    expect(legacy.status()).toBe(201)
    const originalPassword = (await legacy.json()).initialPassword
    const token = await login(request, firstAdmin, originalPassword)
    await openSignedIn(page, token, '/pages/mine/index')
    await expect(page.getByTestId('mine-page')).toBeVisible()
    const mine = await request.get(API + '/api/v1/account/enterprises', { headers: { Authorization: 'Bearer ' + token } })
    expect((await mine.json()).items).toHaveLength(0)
    await expect(page.getByTestId('mine-switch-identity')).toHaveCount(0)
    await page.goto('/#/pages/mine/org')
    await page.getByTestId('org-create-open').click()
    await field(page, 'org-create-name').fill(orgName)
    await field(page, 'org-create-code').fill(creditCode)
    await page.getByTestId('org-create-submit').click()
    await expect(page.getByTestId('org-create-error')).toContainText('请让采购管理员邀请你')

    await desk.reload()
    await desk.getByRole('button', { name: '开通企业采购' }).click()
    const grant = desk.getByRole('dialog', { name: '开通企业采购' })
    await expect(grant).toContainText('首位采购管理员')
    await expect(grant.getByLabel('统一社会信用代码')).toHaveValue(creditCode)
    await grant.getByPlaceholder('选已有机构账号，或输入完整用户名').fill(firstAdmin)
    await grant.getByRole('button', { name: '开通企业采购' }).click()
    await confirm(desk, '开通企业采购')
    await expect(desk.getByRole('row').filter({ hasText: firstAdmin })).toContainText('采购管理员')
    await page.goto('/#/pages/mine/index')
    await page.getByTestId('mine-switch-identity').click()
    await expect(page.getByTestId('mine-enterprise-identity')).toContainText(orgName)
    await login(request, firstAdmin, originalPassword)

    await desk.getByRole('button', { name: '添加采购成员' }).click()
    const add = desk.getByRole('dialog', { name: '添加采购成员' })
    await add.locator('label.el-radio').filter({ hasText: '新建账号' }).click()
    await add.getByLabel('新用户名').fill(member)
    await add.getByLabel('显示名').fill('采购经办员工')
    await expect(add.getByRole('radio', { name: '普通成员' })).toBeChecked()
    await add.getByRole('button', { name: '添加采购成员' }).click()
    await confirm(desk, '添加采购成员')
    const credential = desk.getByRole('dialog', { name: '采购账号已建好' })
    const buyerPassword = await credential.locator('code').innerText()
    const buyerToken = await login(request, member, buyerPassword)
    await acceptFixtureAgreements(request, { Authorization: 'Bearer ' + buyerToken })
    await credential.getByRole('button', { name: '已转告，关闭' }).click()
    const buyer = await second.newPage()
    await openSignedIn(buyer, buyerToken, '/pages/mine/index')
    await buyer.getByTestId('mine-switch-identity').click()
    await expect(buyer.getByTestId('mine-enterprise-identity')).toContainText(orgName)
    const checkout = '/#/pages/cart/checkout?offerId=' + offerId('101', '3') + '&quantity=1&cityCode=' + CITY
    await buyer.goto(checkout)
    await expect(buyer.getByTestId('order-owner')).toContainText(orgName)
    await buyer.getByTestId('checkout-mode-pickup').click()
    await expect(buyer.getByTestId('checkout-agree')).toHaveCount(0)
    const submission = buyer.waitForResponse(r => r.url().endsWith('/api/v1/trade/orders') && r.request().method() === 'POST')
    await buyer.getByTestId('checkout-submit').click()
    const submitted = await submission
    expect(submitted.status()).toBe(201)
    const order = await submitted.json()
    expect(order.payer).toEqual({ type: 'ENTERPRISE', name: orgName })
    await expect(buyer.getByTestId('cashier-payer')).toContainText(orgName)
    await buyer.goto('/#/pages/mine/index')
    await buyer.getByTestId('mine-switch-identity').click()
    await expect(buyer.getByTestId('mine-enterprise-identity')).toHaveCount(0)
    await buyer.goto(checkout)
    await expect(buyer.getByTestId('order-owner')).toContainText('个人')
    await page.goto('/#/pages/mine/org')
    await expect(page.getByTestId('org-orders')).toContainText('采购经办员工')
    await expect(page.getByTestId('org-stats')).toContainText('待付款')

    await desk.getByRole('button', { name: '申请开通经营' }).click()
    await confirm(desk, '申请开通经营')
    await expect(desk.getByRole('tab', { name: /经营账号/ })).toBeVisible()
    await expect(desk).toHaveURL(new RegExp('/organizations/' + orgId + '$'))
    await desk.getByRole('tab', { name: '采购成员' }).click()
    await expect(desk.getByRole('row').filter({ hasText: member })).toContainText('普通成员')
    const buyerAuth = { Authorization: 'Bearer ' + await login(request, member, buyerPassword) }
    const operating = await request.get(API + '/api/v1/provider/organization', { headers: buyerAuth })
    expect(operating.status()).toBe(403)

    await desk.getByRole('row').filter({ hasText: member }).getByRole('button', { name: '移除' }).click()
    await confirm(desk, '确认')
    await expect(desk.getByRole('row').filter({ hasText: member })).toHaveCount(0)
    await page.reload()
    await page.getByTestId('org-leave').click()
    const leave = page.waitForResponse(r => r.url().endsWith('/membership') && r.request().method() === 'DELETE')
    await page.getByTestId('org-leave-confirm-confirm').click()
    expect((await leave).ok()).toBe(true)
    await desk.reload()
    await expect(desk.getByRole('tab', { name: /经营账号/ })).toBeVisible()
    await desk.getByRole('tab', { name: '采购成员' }).click()
    await expect(desk.getByRole('button', { name: '开通企业采购' })).toBeEnabled()
    const afterExit = await request.get(base, { headers: auth })
    expect((await afterExit.json()).organization).toMatchObject({ organizationId: orgId, type: 'PROVIDER', status: 'ACTIVE' })
    const historical = await request.get(API + '/api/v1/trade/orders/' + order.orderId, { headers: buyerAuth })
    expect(historical.status()).toBe(200)
    expect((await historical.json()).payer).toEqual(order.payer)
  } finally {
    await second.close()
    await ops.close()
  }
})
