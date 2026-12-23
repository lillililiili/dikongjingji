import { expect, test, type Page } from '@playwright/test'

// All SMS responses are local fixtures. No login, SMS gateway or test database is needed.
test.use({ serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' })

const login = '/#/pages/service/inspection/login'
const phone = '13' + '0'.repeat(9)
const maskedPhone = '测试号码'
const accepted = '验证码请求已提交'

async function mockAccount(page: Page, endpoint: string, options: { unbound?: boolean; fail?: boolean } = {}) {
  let calls = 0
  await page.route('**/*', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (request.method() === 'POST' && path === endpoint) {
      calls++
      if (options.fail) return route.fulfill({ status: 503, headers, json: { message: '短信服务暂不可用' } })
      return route.fulfill({ status: 202, headers, json: { maskedPhone, resendAfterSeconds: 60, expiresInSeconds: 300 } })
    }
    if (request.method() !== 'GET') return route.abort()
    if (!path.startsWith('/api/')) return route.continue()
    if (path === '/api/v1/auth/me') return route.fulfill({ headers, json: { maskedPhone: options.unbound ? null : maskedPhone } })
    if (path === '/api/v1/account/password') {
      return route.fulfill({ headers, json: { eligible: true, hasPassword: false, canSetWithoutCode: false } })
    }
    if (path === '/api/v1/account/data-exports') {
      return route.fulfill({ headers, json: { maskedPhone, sections: [], exports: [] } })
    }
    return route.abort()
  })
  return () => calls
}

const cases = [
  { name: '登录', path: login, endpoint: '/api/v1/auth/sms-codes', field: 'login-phone', send: 'login-send-code' },
  { name: '找回密码', path: login, endpoint: '/api/v1/auth/password-reset-codes', field: 'password-reset-phone', send: 'password-send' },
  { name: '首次设密', path: '/#/pages/mine/password', endpoint: '/api/v1/account/password/setup-codes', send: 'password-send' },
  { name: '验证原手机号', path: '/#/pages/mine/phone', endpoint: '/api/v1/account/sms-codes', send: 'set-phone-old-send' },
  { name: '绑定新手机号', path: '/#/pages/mine/phone', endpoint: '/api/v1/account/sms-codes', field: 'set-phone-new', send: 'set-phone-new-send' },
  { name: '导出资料', path: '/#/pages/mine/data', endpoint: '/api/v1/account/sms-codes', send: 'data-export-send' },
]

for (const entry of cases) {
  test(entry.name + '只确认验证码请求，不承诺送达或回显号码', async ({ page }) => {
    const calls = await mockAccount(page, entry.endpoint, { unbound: entry.field === 'set-phone-new' })
    if (entry.path !== login) {
      await page.addInitScript(() => localStorage.setItem('inspection.accessToken', 'local-ui-fixture'))
    }
    await page.goto(entry.path)
    if (entry.field === 'password-reset-phone') {
      await page.getByTestId('login-switch-mode').click()
      await page.getByTestId('login-forgot').click()
    }
    if (entry.send === 'data-export-send') await page.getByTestId('data-apply').click()
    if (entry.send === 'set-phone-old-send') await expect(page.getByTestId('set-phone-page')).toContainText('当前绑定手机号')
    if (entry.field) await page.getByTestId(entry.field).locator('input').fill(phone)
    const send = page.getByTestId(entry.send)
    await send.click()
    await expect(page.locator('uni-toast')).toHaveText(accepted)
    await expect(send).toContainText('秒后重新获取')
    // H5 renders a custom uni-button, not a native HTML button.
    await expect(send).toHaveAttribute('disabled', 'true')
    await send.dispatchEvent('click')
    expect(calls()).toBe(1)
  })
}

test('请求被拒绝时保留失败提示，不显示成功提示或启动倒计时', async ({ page }) => {
  const calls = await mockAccount(page, '/api/v1/auth/sms-codes', { fail: true })
  await page.goto(login)
  await page.getByTestId('login-phone').locator('input').fill(phone)
  const send = page.getByTestId('login-send-code')
  await send.click()
  await expect(page.getByTestId('login-phone-form')).toContainText('短信服务暂不可用')
  await expect(page.getByText(accepted)).toHaveCount(0)
  await expect(send).not.toHaveAttribute('disabled', 'true')
  await expect(send).toHaveText('获取验证码')
  expect(calls()).toBe(1)
})
