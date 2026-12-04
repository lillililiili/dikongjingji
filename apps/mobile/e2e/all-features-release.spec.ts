import { expect, test } from '@playwright/test'

test.skip(process.env.E2E_PUBLIC_BUILD !== '1' || process.env.E2E_ALL_FEATURES_RELEASE !== '1',
  '此用例用于全部业务开关开启的公开 H5')

test('公开包可从购物车进入个人登录，切换验证码和密码并查看找回入口', async ({ page }) => {
  const writes: string[] = []
  await page.route('**/api/**', route => {
    if (route.request().method() !== 'GET') writes.push(route.request().method())
    return route.fulfill({ status: 503, json: {} })
  })
  await page.goto('/#/pages/cart/index')
  await expect(page.getByTestId('cart-guest')).toBeVisible()
  await page.getByTestId('cart-login').click()
  await expect(page.getByTestId('login-send-code')).toBeVisible()
  await page.getByTestId('login-switch-mode').click()
  await expect(page.getByTestId('login-password-submit')).toBeVisible()
  await expect(page.getByTestId('login-forgot')).toBeVisible()
  await page.getByTestId('login-register').click()
  await expect(page.getByTestId('login-phone-submit')).toBeVisible()
  expect(writes).toEqual([])
})
