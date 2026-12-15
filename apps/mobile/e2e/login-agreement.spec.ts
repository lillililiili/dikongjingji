import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { field, latestCode, mask, randomPhone, signUpByApi } from './support/account-fixtures'
import { API, databaseAvailable } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off' })
test.skip(!databaseAvailable(), '需要独立测试库和开发短信发件箱')

const login = '/#/pages/service/inspection/login?returnUrl=%2Fpages%2Fmine%2Findex'
const consent = '/api/v1/account/agreement-consent'

async function operatorHeaders(request: APIRequestContext) {
  const operator = await request.post(API + '/api/v1/auth/login', {
    data: { loginName: 'dev-operator', password: process.env.DEV_OPERATOR_PASSWORD },
  })
  expect(operator.ok()).toBe(true)
  return { Authorization: 'Bearer ' + (await operator.json()).accessToken }
}

test('短信首登漏勾先弹出底部协议，阅读和取消均不消费验证码，同意后直接登录', async ({ page, request }) => {
  const rules = await request.get(API + '/api/v1/platform/agreements/CHILD_PRIVACY_RULES')
  expect([200, 404]).toContain(rules.status())
  const version = rules.ok() ? (await rules.json()).version : null
  const phone = randomPhone()
  const writes: string[] = []
  page.on('request', req => {
    if (req.url().endsWith('/auth/phone-login') || (req.url().endsWith(consent) && req.method() === 'PUT')) {
      writes.push(req.method())
    }
  })
  await page.goto(login)
  await field(page, 'login-phone').fill(phone)
  await page.getByTestId('login-send-code').click()
  await expect(page.getByTestId('login-send-code')).toContainText('秒后重新获取')
  await field(page, 'login-code').fill(latestCode(phone))
  const submit = page.getByTestId('login-phone-submit')
  const sheet = page.getByTestId('login-agreement-sheet')
  const tick = page.getByTestId('login-agreement')
  await submit.click()
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText('请阅读并同意以下条款')
  await expect(page.getByTestId('account-consent')).toHaveCount(0)
  expect(writes).toEqual([])
  await sheet.getByText('《用户协议》', { exact: true }).click()
  await expect(page.getByTestId('agreement-page')).toHaveAttribute('data-doc', 'USER_AGREEMENT')
  await page.getByTestId('agreement-back').click()
  await expect(sheet).toBeVisible()
  await expect(tick).toHaveAttribute('aria-checked', 'false')
  await page.getByTestId('login-agreement-close').click()
  await expect(sheet).toBeHidden()
  await expect(field(page, 'login-code')).toHaveValue(latestCode(phone))
  await expect(tick).toHaveAttribute('aria-checked', 'false')
  await submit.click()
  await expect(sheet).toBeVisible()
  await expect(page.getByTestId('login-agreement-continue')).toHaveText('同意并继续')
  expect(writes).toEqual([])
  const receipt = page.waitForResponse(r => r.url().endsWith(consent) && r.request().method() === 'PUT')
  await page.getByTestId('login-agreement-continue').click()
  const confirmed = await (await receipt).json()
  expect(confirmed.childPrivacyRulesVersion ?? null).toBe(version)
  expect(!!confirmed.childPrivacyAcceptedAt).toBe(!!version)
  await expect(page.getByTestId('login-setup-skip')).toBeVisible()
  expect(writes).toEqual(['POST', 'PUT'])
  await page.getByTestId('login-setup-skip').click()
  await expect(page.getByTestId('mine-phone-line')).toContainText(mask(phone))
})

test('儿童规则单独发布后，已确认过两份协议的老账号须手动同意，原确认时间保持不变', async ({ page, request }) => {
  test.skip(process.env.E2E_OPS_AGREEMENTS_TEST !== '1' || !process.env.DEV_OPERATOR_PASSWORD, '仅在独立协议验收库发布版本')
  const phone = randomPhone()
  const account = await signUpByApi(request, phone)
  const password = 'Login5-' + randomUUID()
  const setup = await request.post(API + '/api/v1/account/password/setup', {
    headers: account.headers, data: { newPassword: password },
  })
  expect(setup.status()).toBe(204)
  const headers = await operatorHeaders(request)
  const published = await request.get(API + '/api/v1/platform/agreements/CHILD_PRIVACY_RULES')
  expect([200, 404]).toContain(published.status())
  const current = published.ok() ? await published.json() : null
  if (current) expect(current.version).toMatch(/^QA-/)
  const initial = await (await request.get(API + consent, { headers: account.headers })).json()
  expect(initial.userAgreementVersion).toMatch(/^QA-/)
  const before = await (await request.put(API + consent, { headers: account.headers, data: {
    userAgreementVersion: initial.userAgreementVersion, privacyPolicyVersion: initial.privacyPolicyVersion,
  } })).json()
  expect(before.acceptedAt).toBeTruthy()
  expect(before.childPrivacyAcceptedAt).toBeFalsy()
  const version = 'QA-' + randomUUID()
  const next = new Date((current?.publishedOn ?? '2009-12-31') + 'T00:00:00Z')
  next.setUTCDate(next.getUTCDate() + 1)
  expect(next.getTime()).toBeLessThan(Date.now())
  const ops = API + '/api/v1/ops/agreements'
  const draft = await request.post(ops, { headers, data: {
    doc: 'CHILD_PRIVACY_RULES', version, title: '独立验收儿童规则', effectiveOn: next.toISOString().slice(0, 10),
    sections: [{ title: '验收', body: '仅用于本机独立库的登录测试。' }],
  } })
  expect(draft.status()).toBe(201)
  const { document } = await draft.json()
  const saved = await request.post(ops + '/' + document.id + '/publish', { headers, data: { revision: document.revision } })
  expect((await saved.json()).document.status).toBe('EFFECTIVE')
  await page.goto(login)
  await page.getByTestId('login-switch-mode').click()
  await field(page, 'login-password-name').fill(phone)
  await field(page, 'login-password-value').fill(password)
  await page.getByTestId('login-password-submit').click()
  const sheet = page.getByTestId('login-agreement-sheet')
  await sheet.getByText('《儿童个人信息保护规则》', { exact: true }).click()
  await expect(page.getByTestId('agreement-page')).toContainText(version)
  await page.getByTestId('agreement-back').click()
  await expect(sheet).toBeVisible()
  expect((await (await request.get(API + consent, { headers: account.headers })).json()).childPrivacyAcceptedAt).toBeFalsy()
  const result = page.waitForResponse(r => r.url().endsWith(consent) && r.request().method() === 'PUT')
  await page.getByTestId('login-agreement-continue').click()
  const after = await (await result).json()
  expect(after.acceptedAt).toEqual(before.acceptedAt)
  expect(after.childPrivacyRulesVersion).toBe(version)
  expect(Date.parse(after.childPrivacyAcceptedAt)).toBeGreaterThan(0)
  await expect(page.getByTestId('mine-phone-line')).toContainText(mask(phone))
})

test('登录前勾选的版本被替换时在弹窗再次确认，才写入新版本', async ({ page, request }) => {
  test.skip(process.env.E2E_OPS_AGREEMENTS_TEST !== '1' || !process.env.DEV_OPERATOR_PASSWORD, '仅在独立协议验收库发布版本')
  const phone = randomPhone()
  const account = await signUpByApi(request, phone)
  const password = 'Login5-' + randomUUID()
  const setup = await request.post(API + '/api/v1/account/password/setup', {
    headers: account.headers, data: { newPassword: password },
  })
  expect(setup.status()).toBe(204)
  const headers = await operatorHeaders(request)
  const current = await (await request.get(API + '/api/v1/platform/agreements/PRIVACY_POLICY')).json()
  expect(current.version).toMatch(/^QA-/)
  const next = new Date(current.publishedOn + 'T00:00:00Z')
  next.setUTCDate(next.getUTCDate() + 1)
  expect(next.getTime()).toBeLessThan(Date.now())
  const version = 'QA-' + randomUUID()
  const ops = API + '/api/v1/ops/agreements'
  const draft = await request.post(ops, { headers, data: {
    doc: 'PRIVACY_POLICY', version, title: '独立验收隐私政策', effectiveOn: next.toISOString().slice(0, 10),
    sections: [{ title: '验收', body: '新版本只用于独立测试库。' }],
  } })
  expect(draft.status()).toBe(201)
  const { document } = await draft.json()
  await page.goto(login)
  await page.getByTestId('login-switch-mode').click()
  await field(page, 'login-password-name').fill(phone)
  await field(page, 'login-password-value').fill(password)
  const tick = page.getByTestId('login-agreement')
  const submit = page.getByTestId('login-password-submit')
  await tick.click()
  await expect(tick).toHaveAttribute('aria-checked', 'true')
  const published = await request.post(ops + '/' + document.id + '/publish', { headers, data: { revision: document.revision } })
  expect((await published.json()).document.status).toBe('EFFECTIVE')
  await submit.click()
  await expect(page.getByTestId('login-agreement-sheet')).toContainText('协议已更新')
  await expect(tick).toHaveAttribute('aria-checked', 'false')
  expect((await (await request.get(API + consent, { headers: account.headers })).json()).acceptedAt).toBeNull()
  await expect(page.getByTestId('login-agreement-continue')).toHaveText('同意并继续')
  const accepted = page.waitForResponse(r => r.url().endsWith(consent) && r.request().method() === 'PUT')
  await page.getByTestId('login-agreement-continue').click()
  const receipt = await (await accepted).json()
  expect(receipt.privacyPolicyVersion).toBe(version)
  expect(Date.parse(receipt.acceptedAt)).toBeGreaterThan(0)
  await expect(page.getByTestId('mine-phone-line')).toContainText(mask(phone))
})
