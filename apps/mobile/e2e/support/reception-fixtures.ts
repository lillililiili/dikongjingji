import { expect, type APIRequestContext, type Page } from '@playwright/test'
import { testApi } from './test-stack'

export async function startDeskReception(desk: Page) {
  const toggle = desk.getByTestId('reception-toggle')
  await expect(toggle).toBeEnabled()
  if (await toggle.getAttribute('aria-pressed') !== 'true') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
}

export async function setTestReception(request: APIRequestContext, headers: Record<string, string>, accepting: boolean) {
  const response = await request.put(testApi + '/api/v1/platform/support/reception', { headers, data: { accepting } })
  expect(response.status()).toBe(200)
  expect((await response.json()).accepting).toBe(accepting)
}
