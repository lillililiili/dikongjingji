import { expect, type Page } from '@playwright/test'
import { testApi, testMobile } from './test-stack'

// A release artifact may have its HTTPS API origin baked in. Serve its unmodified JS under that
// origin inside this browser context, forwarding every request to loopback before it leaves Chrome.
export async function routeLocalRelease(page: Page, forwarded: string[] = []) {
  const origin = new URL(process.env.E2E_PUBLIC_ARTIFACT_ORIGIN || testMobile).origin
  if (process.env.E2E_PUBLIC_ARTIFACT_ORIGIN && [testMobile, testApi].some(url =>
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))) {
    throw new Error('公开包回归只能转发到本机独立测试栈')
  }
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin && url.origin !== testApi && url.origin !== testMobile) {
      await route.abort('blockedbyclient')
      return
    }
    const api = url.pathname.startsWith('/api/')
    const target = new URL(api ? testApi : testMobile)
    target.pathname = url.pathname
    target.search = url.search
    const response = await route.fetch({ url: target.href, maxRedirects: 0,
      headers: { ...route.request().headers(), host: target.host, origin: target.origin },
    })
    if (url.pathname === '/api/v1/inspection/portal' || url.pathname === '/api/v1/pro-services') {
      forwarded.push(response.status() + ' ' + target.href)
    }
    await route.fulfill({ response })
  })
  return origin
}

export async function openLocalRelease(page: Page, forwarded: string[]) {
  const origin = await routeLocalRelease(page, forwarded)
  await page.goto(origin + '/#/pages/onboarding/index')
  await page.getByTestId('onboarding-agree').click()
  await page.getByTestId('onboarding-manual-city').click()
}

export async function selectOpenCity(page: Page, name: string) {
  const sheet = page.locator('.city-sheet__open')
  await sheet.locator('.city-sheet__city').filter({ hasText: name }).click()
  await expect(page.getByTestId('home-city')).toContainText(name.replace(/市$/, ''))
}
