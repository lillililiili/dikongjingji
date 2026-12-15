import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { testApi } from './test-stack'

const path = '/api/v1/account/agreement-consent'

export async function loginWithConsent(page: Page, submit: Locator | (() => Promise<void>)): Promise<void> {
  if (typeof submit === 'function') await submit()
  else await submit.click()
  const proceed = page.getByTestId('login-agreement-continue')
  await expect(proceed).toHaveText('同意并继续')
  const confirmed = page.waitForResponse(async r => {
    if (new URL(r.url()).pathname !== path || r.request().method() === 'OPTIONS') return false
    if (!r.ok() || r.request().method() === 'PUT') return true
    const receipt = await r.json()
    return !!receipt.acceptedAt && (!receipt.childPrivacyRulesVersion || !!receipt.childPrivacyAcceptedAt)
  })
  await proceed.click()
  const status = await confirmed
  expect(status.status()).toBe(200)
  expect((await status.json()).acceptedAt).toBeTruthy()
}

export async function acceptFixtureAgreements(request: APIRequestContext, headers: { Authorization: string }) {
  const current = await request.get(testApi + path, { headers })
  expect(current.status()).toBe(200)
  const { userAgreementVersion, privacyPolicyVersion } = await current.json()
  const saved = await request.put(testApi + path, { headers, data: { userAgreementVersion, privacyPolicyVersion } })
  expect(saved.status()).toBe(200)
  return saved.json()
}
