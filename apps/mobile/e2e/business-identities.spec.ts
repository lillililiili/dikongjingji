import { expect, test, type Page } from '@playwright/test'
import { adminSignIn } from './support/admin-session'
import { testAdmin, testApi } from './support/test-stack'

test.use({ viewport: { width: 1536, height: 960 }, trace: 'off', screenshot: 'off' })

async function capture(page: Page, file: string) {
  await page.locator('.el-loading-mask:visible').first().waitFor({ state: 'hidden' })
  await page.screenshot({ path: test.info().outputPath(file + '.png'), fullPage: true, animations: 'disabled' })
}

for (const [login, merchant, service, events, name] of [
  ['dev-merchant-2', true, false, false, 'merchant-only'],
  ['dev-provider', false, true, false, 'service'],
  ['dev-merchant', true, true, false, 'dual'],
  ['dev-organizer', false, false, true, 'organizer'],
] as const) {
  test(login + ' 的菜单、深链接及业务接口使用同一份授权', async ({ page, request }) => {
    test.setTimeout(90_000)
    const received = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST')
    await adminSignIn(page, login, '/workbench/organization')
    const headers = { Authorization: 'Bearer ' + (await (await received).json()).accessToken }
    await page.goto(testAdmin + '/')
    const menu = page.locator('.layout__menu')
    await expect(menu).toContainText('机构与账户')
    for (const [label, endpoint, allowed] of [
      ['商家业务', '/catalog/products', merchant],
      ['服务商业务', '/demands', service],
      ['活动与场馆', '/activities', events],
    ] as const) {
      if (allowed) await expect(menu).toContainText(label)
      else await expect(menu).not.toContainText(label)
      const response = await request.get(testApi + '/api/v1/provider' + endpoint, { headers })
      expect(response.status(), endpoint).toBe(allowed ? 200 : 403)
    }
    await capture(page, name)
    const path = service ? '/workbench/products' : '/workbench/pilots'
    await page.goto(testAdmin + path)
    await expect(page).toHaveURL(url => url.pathname === (merchant && service ? path : '/forbidden'))
  })
}

test('机构列表展示兼营身份并能按已开通的身份查询', async ({ page }) => {
  const password = process.env.DEV_OPERATOR_PASSWORD
  test.skip(!password, '需运营测试账号')
  await page.goto(testAdmin + '/organizations')
  await page.locator('input[autocomplete="username"]').fill('dev-operator')
  await page.locator('input[autocomplete="current-password"]').fill(password!)
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  const tags = page.getByTestId('business-identities')
  await expect(tags.filter({ hasText: '商家' }).filter({ hasText: '服务商' }).first()).toBeVisible()
  await capture(page, 'organizations')
  for (const label of ['商家', '服务商']) {
    await page.locator('.el-form-item').filter({ hasText: '业务身份' }).locator('.el-select').click()
    const reload = page.waitForResponse(r => r.url().includes('/ops/organizations?') && r.url().includes('type='))
    await page.locator('.el-select-dropdown__item:visible').filter({ hasText: label + '（已开通）' }).click()
    expect((await reload).status()).toBe(200)
    await expect(tags.first()).toBeVisible()
    await expect(tags.filter({ hasNotText: label })).toHaveCount(0)
  }
})

test('企业入驻的经营身份在窄屏可多选', async ({ page }) => {
  await page.goto(testAdmin + '/signup')
  for (const width of [320, 375, 430, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const merchant = page.getByTestId('choose-MERCHANT')
    const service = page.getByTestId('choose-SERVICE_PROVIDER')
    if (width === 320) {
      await merchant.click()
      await service.click()
    }
    await expect(merchant.getByRole('checkbox')).toBeChecked()
    await expect(service.getByRole('checkbox')).toBeChecked()
    if (width <= 430) {
      for (const step of await page.locator('.signup-steps-bar .el-step__title').all()) {
        expect.soft(await step.evaluate(el => el.clientHeight), '入驻步骤应完整显示在一行').toBeLessThanOrEqual(24)
      }
    }
    await capture(page, 'signup-' + width)
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), String(width)).toBeLessThanOrEqual(width)
  }
})
