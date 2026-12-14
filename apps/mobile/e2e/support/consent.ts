import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { testApi } from './test-stack'

const path = '/api/v1/account/agreement-consent'

export async function loginWithConsent(page: Page, button: Locator): Promise<void> {
  const checked = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'GET')
  await button.click()
  const status = await checked
  expect(status.status()).toBe(200)
  if (!(await status.json()).acceptedAt) await page.getByTestId('account-consent-accept').click()
}

export async function acceptFixtureAgreements(request: APIRequestContext, headers: { Authorization: string }) {
  const current = await request.get(testApi + path, { headers })
  expect(current.status()).toBe(200)
  const { userAgreementVersion, privacyPolicyVersion } = await current.json()
  const saved = await request.put(testApi + path, { headers, data: { userAgreementVersion, privacyPolicyVersion } })
  expect(saved.status()).toBe(200)
  return saved.json()
}
