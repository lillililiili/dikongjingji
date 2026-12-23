import { randomInt, randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

test.use({ serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' })

const onboarding = '/#/pages/onboarding/index'
const login = '/#/pages/service/inspection/login?returnUrl=%2Fpages%2Fmine%2Fsettings'
const documents = ['USER_AGREEMENT', 'PRIVACY_POLICY', 'CHILD_PRIVACY_RULES'] as const
const titles = ['用户协议', '隐私政策', '儿童个人信息保护规则']
type DocumentId = typeof documents[number]
type Availability = 'missing' | 'empty' | 'blank' | 'error' | 'ready'

// 仅加载本地 H5 静态资源。所有接口均在浏览器内拦截，绝不转发认证、短信或协议写入。
async function isolate(page: Page, baseURL?: string) {
  const origin = new URL(baseURL!)
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)) throw new Error('仅限本地前端')
  const state = {
    docs: { USER_AGREEMENT: 'ready', PRIVACY_POLICY: 'ready', CHILD_PRIVACY_RULES: 'ready' } as Record<DocumentId, Availability>,
    childVersion: 'C1', auth: 0, sms: 0, checks: 0, puts: [] as unknown[], unexpectedWrites: 0,
  }
  const versions = () => ({
    userAgreementVersion: 'U1', privacyPolicyVersion: 'P1',
    childPrivacyRulesVersion: state.docs.CHILD_PRIVACY_RULES === 'missing' ? null : state.childVersion,
  })
  await page.context().route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const method = request.method()
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS' }
    const reply = (json: object, status = 200) => route.fulfill({ status, headers, json })
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (method === 'GET' && path.startsWith('/api/v1/platform/agreements/')) {
      const doc = path.split('/').pop() as DocumentId
      if (!documents.includes(doc)) return route.abort()
      const available = state.docs[doc]
      if (available === 'missing') return reply({ code: 'COMMON_NOT_FOUND', message: '协议尚未发布' }, 404)
      if (available === 'error') return reply({}, 503)
      return reply({
        title: titles[documents.indexOf(doc)], version: ['U1', 'P1', state.childVersion][documents.indexOf(doc)], publishedOn: '2026-01-01',
        sections: available === 'empty' ? [] : [{ title: '隔离测试', body: available === 'blank' ? '   ' : '仅为本地测试替身，不构成协议。' }],
      })
    }
    if (method === 'POST' && path === '/api/v1/auth/sms-codes') {
      state.sms++
      return reply({ maskedPhone: '测试替身', resendAfterSeconds: 60, expiresInSeconds: 300 }, 202)
    }
    if (method === 'POST' && /^\/api\/v1\/auth\/(login|phone-login|phone-password-login)$/.test(path)) {
      state.auth++
      return reply({ accessToken: randomUUID(), refreshToken: randomUUID(), tokenType: 'Bearer', expiresInSeconds: 900, refreshExpiresInSeconds: 3600 })
    }
    if (path === '/api/v1/account/agreement-consent') {
      if (method === 'GET') {
        state.checks++
        return reply({ ...versions(), acceptedAt: null, childPrivacyAcceptedAt: null })
      }
      if (method === 'PUT') {
        state.puts.push(request.postDataJSON())
        const now = new Date().toISOString()
        return reply({ ...versions(), acceptedAt: now, childPrivacyAcceptedAt: versions().childPrivacyRulesVersion ? now : null })
      }
    }
    if (method !== 'GET') state.unexpectedWrites++
    if (method === 'GET' && url.origin === origin.origin && !path.startsWith('/api/')) return route.continue()
    return route.abort()
  })
  return state
}

async function noReceipt(page: Page) {
  await expect(page.getByTestId('onboarding-location')).toHaveCount(0)
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('account.privacyConsent')))).toEqual([])
}

async function prepareLogin(page: Page, sms: boolean) {
  await page.goto(login)
  const id = (name: string) => page.getByTestId(name)
  if (sms) {
    await id('login-phone').locator('input').fill('13' + '0'.repeat(9))
    await id('login-send-code').click()
    await expect(id('login-send-code')).toContainText('秒后重新获取')
    await id('login-code').locator('input').fill(String(randomInt(100000, 1000000)))
    return id('login-phone-submit')
  }
  await id('login-switch-mode').click()
  await id('login-password-name').locator('input').fill('local-test')
  await id('login-password-value').locator('input').fill(randomUUID())
  return id('login-password-submit')
}

test('首启缺失、空白或异常时只可重试；恢复后能逐份阅读，明确同意后才进入定位', async ({ page, baseURL }) => {
  const state = await isolate(page, baseURL)
  const id = (name: string) => page.getByTestId(name)
  for (const doc of documents) state.docs[doc] = 'missing'
  await page.goto(onboarding)
  const blocked = async () => {
    await expect(id('onboarding-hint')).toContainText('暂不可用')
    await expect(id('onboarding-agree')).toHaveCount(0)
    await expect(id('onboarding-retry')).toBeVisible()
    await noReceipt(page)
  }
  await blocked()
  for (const title of titles) {
    await id('onboarding-privacy').getByText('《' + title + '》', { exact: true }).click()
    await expect(id('agreement-unpublished')).toBeVisible()
    await id('agreement-back').click()
    await blocked()
  }
  state.docs.USER_AGREEMENT = state.docs.PRIVACY_POLICY = 'ready'
  for (const status of ['missing', 'empty', 'blank', 'error'] as const) {
    state.docs.CHILD_PRIVACY_RULES = status
    await id('onboarding-retry').click()
    await blocked()
  }
  await id('onboarding-decline').click()
  await id('onboarding-reread').click()
  await blocked()
  state.docs.CHILD_PRIVACY_RULES = 'ready'
  await id('onboarding-retry').click()
  for (const title of titles) {
    await expect(id('onboarding-agree')).toBeVisible()
    await id('onboarding-privacy').getByText('《' + title + '》', { exact: true }).click()
    await expect(id('agreement-page')).toContainText('仅为本地测试替身')
    await id('agreement-back').click()
  }
  await expect(id('onboarding-agree')).toBeVisible()
  await noReceipt(page)
  state.docs.PRIVACY_POLICY = 'empty'
  await id('onboarding-agree').click()
  await blocked()
  state.docs.PRIVACY_POLICY = 'ready'
  await id('onboarding-retry').click()
  await expect(id('onboarding-agree')).toBeVisible()
  state.childVersion = 'C2'
  await id('onboarding-agree').click()
  await expect(id('onboarding-hint')).toContainText('协议已更新')
  await noReceipt(page)
  await id('onboarding-agree').click()
  await expect(id('onboarding-location')).toBeVisible()
  const receipt = await page.evaluate(() => localStorage.getItem('account.privacyConsent.v2'))
  for (const version of ['U1', 'P1', 'C2']) expect(receipt).toContain(version)
  expect(state).toMatchObject({ auth: 0, sms: 0, checks: 0, puts: [], unexpectedWrites: 0 })
})

for (const sms of [false, true]) {
  const mode = sms ? '验证码' : '账号密码'
  test(mode + '登录必需协议缺失或儿童正文异常时，勾选和弹窗均不能确认', async ({ page, baseURL }) => {
    const state = await isolate(page, baseURL)
    const submit = await prepareLogin(page, sms)
    const id = (name: string) => page.getByTestId(name)
    for (const [doc, status] of [
      ['USER_AGREEMENT', 'missing'], ['PRIVACY_POLICY', 'missing'], ['PRIVACY_POLICY', 'empty'],
      ['CHILD_PRIVACY_RULES', 'empty'], ['CHILD_PRIVACY_RULES', 'blank'], ['CHILD_PRIVACY_RULES', 'error'],
    ] as const) {
      state.docs[doc] = status
      await id('login-agreement').click()
      await expect(id('login-agreement-hint')).toContainText('暂不可用')
      await expect(id('login-agreement')).toHaveAttribute('aria-checked', 'false')
      await submit.click()
      await expect(id('login-agreement-retry')).toBeVisible()
      await expect(id('login-agreement-continue')).toHaveCount(0)
      await id('login-agreement-close').click()
      state.docs[doc] = 'ready'
    }
    expect(state).toMatchObject({ sms: Number(sms), auth: 0, checks: 0, puts: [], unexpectedWrites: 0 })
  })

  for (const child of ['ready', 'missing'] as const) {
    test(mode + '登录声明、弹窗和回执范围一致，儿童规则' + (child === 'ready' ? '可读' : '未发布'), async ({ page, baseURL }) => {
      const state = await isolate(page, baseURL)
      state.docs.CHILD_PRIVACY_RULES = child
      const submit = await prepareLogin(page, sms)
      const id = (name: string) => page.getByTestId(name)
      const tick = id('login-agreement')
      const link = '《儿童个人信息保护规则》'
      await id('login-agreement-copy').getByText(link, { exact: true }).click()
      if (child === 'ready') await expect(id('agreement-page')).toContainText('仅为本地测试替身')
      else await expect(id('agreement-unpublished')).toBeVisible()
      await id('agreement-back').click()
      await expect(tick).toHaveAttribute('aria-checked', 'false')
      await tick.click()
      await expect(tick).toHaveAttribute('aria-checked', 'true')
      await expect(id('login-agreement-copy')).toHaveText('我已阅读并同意《用户协议》《隐私政策》' + (child === 'ready' ? link : ''))
      await expect(page.getByText('儿童规则尚未发布，本次仅确认以上两份协议。')).toHaveCount(child === 'ready' ? 0 : 1)
      await tick.click()
      await submit.click()
      await expect(id('login-agreement-continue')).toBeVisible()
      await expect(id('login-agreement-sheet').getByText(link, { exact: true })).toHaveCount(child === 'ready' ? 1 : 0)
      expect(state).toMatchObject({ auth: 0, checks: 0, puts: [] })
      if (sms) {
        await id('login-agreement-continue').click()
      } else {
        await id('login-agreement-close').click()
        await tick.click()
        await expect(tick).toHaveAttribute('aria-checked', 'true')
        await submit.click()
      }
      await expect.poll(() => state.puts.length).toBe(1)
      expect(state.puts).toEqual([{ userAgreementVersion: 'U1', privacyPolicyVersion: 'P1', ...(child === 'ready' ? { childPrivacyRulesVersion: 'C1' } : {}) }])
      expect(state).toMatchObject({ sms: Number(sms), auth: 1, checks: 1, unexpectedWrites: 0 })
    })
  }
}

test('勾选后儿童正文失效或新发布，提交时不得沿用之前的同意', async ({ page, baseURL }) => {
  const state = await isolate(page, baseURL)
  const submit = await prepareLogin(page, true)
  const tick = page.getByTestId('login-agreement')
  await tick.click()
  await expect(tick).toHaveAttribute('aria-checked', 'true')
  state.docs.CHILD_PRIVACY_RULES = 'blank'
  await submit.click()
  await expect(page.getByTestId('login-agreement-hint')).toContainText('暂不可用')
  await expect(tick).toHaveAttribute('aria-checked', 'false')
  state.docs.CHILD_PRIVACY_RULES = 'missing'
  await tick.click()
  await expect(tick).toHaveAttribute('aria-checked', 'true')
  state.docs.CHILD_PRIVACY_RULES = 'ready'
  await submit.click()
  await expect(page.getByTestId('login-agreement-sheet')).toContainText('协议已更新')
  await expect(page.getByTestId('login-agreement-continue')).toBeVisible()
  await expect(tick).toHaveAttribute('aria-checked', 'false')
  state.docs.CHILD_PRIVACY_RULES = 'empty'
  await page.getByTestId('login-agreement-continue').click()
  await expect(page.getByTestId('login-agreement-hint')).toContainText('暂不可用')
  await expect(tick).toHaveAttribute('aria-checked', 'false')
  expect(state).toMatchObject({ sms: 1, auth: 0, checks: 0, puts: [], unexpectedWrites: 0 })
})

test('空正文不展示为已发布，正文页重试成功返回后仍须主动勾选', async ({ page, baseURL }) => {
  const state = await isolate(page, baseURL)
  state.docs.CHILD_PRIVACY_RULES = 'empty'
  await page.goto(login)
  await page.getByText('《儿童个人信息保护规则》', { exact: true }).click()
  await expect(page.getByTestId('agreement-retry')).toBeVisible()
  await expect(page.getByTestId('agreement-unpublished')).toHaveCount(0)
  state.docs.CHILD_PRIVACY_RULES = 'ready'
  await page.getByTestId('agreement-retry').click()
  await expect(page.getByTestId('agreement-page')).toContainText('仅为本地测试替身')
  await page.getByTestId('agreement-back').click()
  await expect(page.getByTestId('login-agreement')).toHaveAttribute('aria-checked', 'false')
  expect(state).toMatchObject({ auth: 0, checks: 0, puts: [], unexpectedWrites: 0 })
})
