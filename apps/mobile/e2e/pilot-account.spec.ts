import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { randomPhone } from './support/account-fixtures'
import { API, apiLogin } from './support/trade-fixtures'
import { testOrigin } from './support/test-stack'

const pilot = testOrigin(process.env.E2E_PILOT_URL, 5198)
test.skip(!process.env.E2E_PILOT_URL, '需要单独启动飞手 H5，并指定 E2E_PILOT_URL')
test.use({ trace: 'off', screenshot: 'off' })
test.describe.configure({ timeout: 90_000 })

async function fillLogin(page: Page, phone: string, password: string) {
  await page.locator('#phone input').fill(phone)
  await page.locator('#password input').fill(password)
}

test('登录需主动同意，资料与提醒来自后台，改口令注销旧会话，退出后私有深链回登录', async ({
  page,
  request,
}) => {
  const provider = (await apiLogin(request, 'dev-provider'))!
  const mobile = randomPhone(),
    displayName = '资料验收' + mobile.slice(-5)
  const issued = await request.post(API + '/api/v1/provider/pilots', {
    headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
    data: { mobile, displayName },
  })
  expect(issued.status()).toBe(201)
  const { initialPassword } = await issued.json()
  const next = randomUUID() + 'A3'
  await page.goto(pilot)
  await fillLogin(page, mobile, initialPassword)
  await page.getByText('登录飞手端', { exact: true }).click()
  await expect(page.getByText('请先阅读并勾选用户协议与隐私政策')).toBeVisible()
  await page.getByText('我已阅读并同意', { exact: true }).click()
  await page.getByText('登录飞手端', { exact: true }).click()
  await expect(page).toHaveURL(/pages\/hall/)
  const refresh = page.getByRole('button', { name: '刷新', exact: true })
  const organization = page.locator('.work > .between > .small')
  await expect(organization).toHaveText(/\S/)
  const listRequests = '**/api/v1/pilot/inspection/tasks?**'
  await page.route(listRequests, (route) => route.abort('failed'))
  await Promise.all([
    page.waitForEvent('requestfailed', (r) => r.url().includes('/api/v1/pilot/inspection/tasks?')),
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
  await page.locator('#current input').fill(initialPassword)
  await page.locator('#next input').fill(next)
  await page.locator('#repeat input').fill(next)
  await page.getByText('保存新口令', { exact: true }).click()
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
