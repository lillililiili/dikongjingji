import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { testApi, testDatabase, testMobile } from './support/test-stack'
import { routeLocalRelease } from './support/public-home'
import { psql } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off', video: 'off', serviceWorkers: 'block',
  baseURL: process.env.E2E_PUBLIC_ARTIFACT_ORIGIN || testMobile })
test.skip(process.env.E2E_PUBLIC_BUILD !== '1' || process.env.E2E_OPS_CONTENT_TEST !== '1'
  || !process.env.DEV_OPERATOR_PASSWORD, '需要巡检公开包与独立运营测试环境')

async function operatorHeaders(request: APIRequestContext) {
  const login = await request.post(testApi + '/api/v1/auth/login', {
    data: { loginName: 'dev-operator', password: process.env.DEV_OPERATOR_PASSWORD },
  })
  expect(login.status()).toBe(200)
  return { Authorization: 'Bearer ' + (await login.json()).accessToken }
}

async function fillInspectionBooking(page: Page, request: APIRequestContext) {
  const headers = await operatorHeaders(request)
  const suffix = randomUUID().slice(0, 8)
  const orgs = testApi + '/api/v1/ops/organizations'
  const org = await request.post(orgs, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { type: 'CUSTOMER', name: '巡检验收客户' + suffix, cityCode: '370500', creditCode: '9137050000' + suffix.toUpperCase() },
  })
  expect(org.ok()).toBe(true)
  const id = (await org.json()).organization.organizationId
  const loginName = 'rc-customer-' + suffix
  const created = await request.post(orgs + '/' + id + '/accounts', {
    headers, data: { loginName, displayName: '巡检验收员', roles: ['CUSTOMER'] },
  })
  expect(created.ok()).toBe(true)
  const { initialPassword, account } = await created.json()

  await routeLocalRelease(page)
  await page.goto('/#/pages/mine/index')
  await page.getByTestId('mine-login').click()
  await expect(page.getByTestId('login-switch-mode')).toBeVisible()
  if (await page.getByTestId('login-phone-form').isVisible()) await page.getByTestId('login-switch-mode').click()
  await page.getByTestId('login-password-name').locator('input').fill(loginName)
  await page.getByTestId('login-password-value').locator('input').fill(initialPassword)
  const tick = page.getByTestId('login-agreement')
  for (const [label, doc] of [['用户协议', 'USER_AGREEMENT'], ['隐私政策', 'PRIVACY_POLICY']]) {
    await page.getByText('《' + label + '》', { exact: true }).click()
    await expect(page.getByTestId('agreement-page')).toHaveAttribute('data-doc', doc)
    await page.getByTestId('agreement-back').click()
    await expect(tick).toHaveAttribute('aria-checked', 'false')
  }
  await tick.click()
  await expect(tick).toHaveAttribute('aria-checked', 'true')
  const accepted = page.waitForResponse(r => r.url().endsWith('/api/v1/account/agreement-consent') && r.request().method() === 'PUT')
  await page.getByTestId('login-password-submit').click()
  const receipt = await (await accepted).json()
  expect(Date.parse(receipt.acceptedAt)).toBeGreaterThan(0)
  await expect(page.getByTestId('mine-profile')).toBeVisible()
  await page.goto('/#/pages/service/inspection/detail?serviceId=33333333-3333-3333-3333-333333333333&cityCode=370500')
  await page.locator('[data-testid="service-detail-primary"]:not([disabled])').click()
  await expect(page.getByTestId('booking-location')).toBeVisible()
  const listed = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/platform/map-places')
  await page.getByTestId('booking-location').click()
  const response = await listed
  expect(response.status()).toBe(200)
  const [place] = await response.json()
  expect(place).toBeDefined()
  await page.getByTestId('map-pick-place-' + place.placeId.split(':').pop()).click()
  await page.getByTestId('map-pick-confirm').click()
  await expect(page.getByTestId('booking-location')).toContainText(place.address)
  await page.locator('.booking-row').filter({ hasText: '线路长度' }).locator('input').fill('2')
  await page.locator('.booking-row--time').click()
  await page.locator('.inspection-time-sheet__date').nth(3).click()
  await page.locator('.inspection-time-sheet__slot:not(.inspection-time-sheet__slot--full)').first().click()
  await page.locator('.inspection-time-sheet__confirm').click()
  if (await page.locator('.booking-item--selected').count() === 0) await page.locator('.booking-items .booking-item').first().click()
  await page.locator('.booking-row').filter({ has: page.getByText('联系人', { exact: true }) }).locator('input').fill('巡检验收员')
  await page.locator('.booking-row').filter({ has: page.getByText('手机号', { exact: true }) }).locator('input').fill('13800000000')
  return { place, receipt, accountId: String(account.accountId) }
}

test('PUB-BOOK 运营开通企业客户，公开包登录后预约巡检并从订单找回', async ({ page, request }) => {
  const { place, receipt } = await fillInspectionBooking(page, request)
  const agreedVersion = receipt.userAgreementVersion
  await expect(page.getByTestId('booking-agreement')).toHaveCount(0)
  const saved = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/inspection/reservations' && r.request().method() === 'POST')
  await page.locator('.inspection-booking__submit').click()
  const submitted = await saved
  expect(submitted.status()).toBe(201)
  expect(submitted.request().postDataJSON()).toMatchObject({
    location: { longitude: place.longitude, latitude: place.latitude },
  })
  const reservation = await submitted.json()
  expect(reservation.id).toMatch(/^[0-9a-f-]{36}$/i)
  expect(psql("SELECT agreement_version FROM inspection_reservation WHERE id='" + reservation.id + "'")).toBe(agreedVersion)
  await expect(page.getByTestId('booking-submitted-status')).toBeVisible()
  await expect(page.locator('.booking-submitted__number-value')).toHaveText(reservation.reservationNo)
  await page.locator('.booking-submitted__primary').filter({ hasText: '返回订单' }).click()
  const order = page.getByTestId('inspection-order-' + reservation.id)
  await expect(order).toBeVisible()
  await page.reload()
  await expect(order).toBeVisible()
})

test('PUB-AGREEMENT-LIVE 运营更新已勾选的协议，服务端拒绝旧版本，客户重新同意后预约成功', async ({ page, request }, testInfo) => {
  test.skip(process.env.E2E_PUBLIC_LIVE_AGREEMENT_CHANGE !== '1', '需要独立的协议改版测试库和强制协议校验的后端')
  const headers = await operatorHeaders(request)
  const publicDoc = testApi + '/api/v1/platform/agreements/'
  const ops = testApi + '/api/v1/ops/agreements'
  async function publish(doc: string, effectiveOn: string) {
    const version = 'QA-' + randomUUID() + 'X'
    const draft = await request.post(ops, {
      headers, data: { doc, version, title: '独立验收协议 ' + doc, effectiveOn,
        sections: [{ title: '测试用途', body: '本协议仅用于本机独立库的客户预约测试。' }] },
    })
    expect(draft.status()).toBe(201)
    const { document } = await draft.json()
    const published = await request.post(ops + '/' + document.id + '/publish', { headers, data: { revision: document.revision } })
    expect(published.status()).toBe(200)
    expect((await (await request.get(publicDoc + doc)).json()).version).toBe(version)
    return version
  }
  for (const doc of ['USER_AGREEMENT', 'PRIVACY_POLICY']) {
    const current = await request.get(publicDoc + doc)
    if (current.status() === 404) await publish(doc, '2010-01-01')
    else {
      expect(current.status()).toBe(200)
      expect((await current.json()).version, '协议改版测试只允许接着修改已标识的验收协议').toMatch(/^QA-/)
    }
  }

  const { accountId } = await fillInspectionBooking(page, request)
  expect(accountId).toMatch(/^[0-9a-f-]{36}$/i)
  const count = () => psql("SELECT count(*) FROM inspection_reservation WHERE customer_id='" + accountId + "'")
  const current = await (await request.get(publicDoc + 'USER_AGREEMENT')).json()
  const submit = page.locator('.inspection-booking__submit')
  const nextDate = new Date(current.publishedOn + 'T12:00:00Z')
  nextDate.setUTCDate(nextDate.getUTCDate() + 1)
  expect(nextDate.getTime()).toBeLessThan(Date.now())
  const newVersion = await publish('USER_AGREEMENT', nextDate.toISOString().slice(0, 10))
  const save = () => page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/inspection/reservations' && r.request().method() === 'POST')
  const staleRequest = save()
  await submit.click()
  const rejected = await staleRequest
  expect(rejected.request().postDataJSON()).not.toHaveProperty('agreementVersion')
  expect(rejected.status()).toBe(409)
  expect(await rejected.json()).toMatchObject({ code: 'ACCOUNT_AGREEMENTS_REQUIRED' })
  expect(count()).toBe('0')
  const updatedTerms = page.getByTestId('account-consent').getByText('《用户协议》')
  await expect(updatedTerms).toContainText(newVersion)
  await updatedTerms.click()
  await expect(page.getByTestId('agreement-page')).toContainText(newVersion)
  await page.getByTestId('agreement-back').click()
  const freshRequest = save()
  await page.getByTestId('account-consent-accept').click()
  const accepted = await freshRequest
  expect(accepted.request().postDataJSON()).not.toHaveProperty('agreementAccepted')
  expect(accepted.status()).toBe(201)
  const { id } = await accepted.json()
  expect(id).toMatch(/^[0-9a-f-]{36}$/i)
  await expect(page.getByTestId('booking-submitted-status')).toBeVisible()
  expect(count()).toBe('1')
  expect(psql("SELECT agreement_version FROM inspection_reservation WHERE id='" + id + "'")).toBe(newVersion)
  await testInfo.attach('运营改版与预约留痕', { contentType: 'application/json', body: JSON.stringify({
    previousVersion: current.version, acceptedVersion: newVersion, staleResponse: rejected.status(),
    acceptedResponse: accepted.status(), reservationId: id, reservationCount: 1,
  }) })
})

test('PUB-IMPORT 巡检资料 CSV 预检不写入，导入幂等，拒绝错误批次', async ({ request }) => {
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(new URL(testApi).hostname)
  expect(testDatabase).toMatch(/^inspection_e2e(?:_|$)/)
  const headers = await operatorHeaders(request)
  const providers = await request.get(testApi + '/api/v1/ops/organizations', {
    headers, params: { type: 'PROVIDER', qualificationStatus: 'APPROVED', page: 1, size: 1 },
  })
  expect(providers.status()).toBe(200)
  const code = (await providers.json()).items[0].organizationCode
  const file = '06-inspection-provider-profiles.csv'
  const header = readFileSync(resolve(__dirname, '../../../infra/import-templates', file), 'utf8').trim()
  async function check(providerCode: string) {
    const csv = header + '\r\n' + providerCode + ',,,巡检资料预检' + randomUUID().slice(0, 8) + '\r\n'
    const result = await request.post(testApi + '/api/v1/ops/imports/SERVICES/checks', {
      headers, multipart: { files: { name: file, mimeType: 'text/csv', buffer: Buffer.from(csv) } },
    })
    expect(result.status()).toBe(201)
    return result.json()
  }
  const valid = await check(code)
  expect(valid).toMatchObject({ kind: 'SERVICES', status: 'CHECKED', rowCount: 1, issueCount: 0 })
  const run = (batchId: string) => request.post(testApi + '/api/v1/ops/imports/batches/' + batchId + '/run', { headers })
  function changes(batchId: string) {
    expect(batchId).toMatch(/^[0-9a-f-]{36}$/i)
    return psql("SELECT ref_kind FROM ops_import_change WHERE batch_id='" + batchId + "'")
  }
  expect(changes(valid.batchId)).toBe('')
  for (let attempt = 0; attempt < 2; attempt++) {
    const imported = await run(valid.batchId)
    expect(imported.status()).toBe(200)
    expect(await imported.json()).toMatchObject({ batchId: valid.batchId, status: 'IMPORTED' })
    expect(changes(valid.batchId)).toBe('PROVIDER_PROFILE')
  }
  const invalid = await check('QA-MISSING-' + randomUUID().slice(0, 8).toUpperCase())
  expect(invalid.status).toBe('REJECTED')
  expect(invalid.issues).toEqual(expect.arrayContaining([expect.objectContaining({ column: 'provider_organization_code', line: 2 })]))
  const rejected = await run(invalid.batchId)
  expect(rejected.status()).toBe(409)
  expect(await rejected.json()).toMatchObject({ code: 'OPS_IMPORT_HAS_ISSUES' })
  expect(changes(invalid.batchId)).toBe('')
})
