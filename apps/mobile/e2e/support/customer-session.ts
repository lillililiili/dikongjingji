import { expect, type APIRequestContext, type Page } from '@playwright/test'

import { apiLogin } from './trade-fixtures'

/**
 * Signs the page in as the development customer before it loads.
 *
 * The detail page sends a guest who taps “立即预约” to the login page first (F15, 2026-11-30), so a
 * test that is about the booking form itself has to start signed in.
 */
export async function signInAsCustomer(page: Page, request: APIRequestContext): Promise<void> {
  const session = await apiLogin(request, 'dev-customer')
  expect(session, 'dev-customer 登录').not.toBeNull()
  await page.addInitScript((token) => {
    localStorage.setItem('inspection.accessToken', token)
  }, session!.token)
}
