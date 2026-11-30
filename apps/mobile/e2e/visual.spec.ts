import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

const visualOutput = resolve(
  __dirname,
  '../../../.planning/i1-full-run/t12-visual',
)

async function enterPortal(page: Page): Promise<void> {
  await page.goto('/#/pages/home/index')
  await page.locator('uni-tabbar .uni-tabbar__item').nth(1).click()
  await page.getByTestId('inspection-entry').click()
  await expect(page.getByTestId('inspection-portal')).toBeVisible()
}

async function assertNoPageOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(
    dimensions.clientWidth + 1,
  )
}

test('320/360/375/390/430 视口无页面级横向溢出并留存截图', async ({
  page,
}) => {
  mkdirSync(visualOutput, { recursive: true })

  for (const width of [320, 360, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await enterPortal(page)
    await assertNoPageOverflow(page)
    await page.screenshot({
      path: resolve(visualOutput, `portal-${width}.png`),
      fullPage: true,
    })

    await page.getByTestId('portal-view-all').click()
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
    await assertNoPageOverflow(page)
    await page.screenshot({
      path: resolve(visualOutput, `catalog-${width}.png`),
      fullPage: true,
    })
  }
})
