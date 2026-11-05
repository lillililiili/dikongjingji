import { expect, test, type Page } from '@playwright/test'

const SERVICE_ID = '33333333-3333-3333-3333-333333333333'
const BOOKING_URL = `/#/pages/service/inspection/booking?serviceId=${SERVICE_ID}&cityCode=370500`
const RESERVATIONS_PATH = '/api/v1/inspection/reservations'
const LONG_COPY = '服务暂时无法预约，当前城市的服务能力正在调整，请稍后重试或返回服务列表选择其他巡检服务，给您带来不便敬请谅解'

const SCREENS = [
  { name: '320', width: 320, height: 568 },
  { name: '375', width: 375, height: 812 },
  { name: '430', width: 430, height: 932 },
]

async function openBooking(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('inspection.accessToken', 'booking-submit-error')
  })
  await page.goto(BOOKING_URL)
  await expect(page.locator('.booking-row--time')).toBeVisible()
}

// In dev the script setup state is reachable; the map picker is not available in a browser.
async function fillDraft(page: Page, patch: Record<string, unknown> = {}): Promise<void> {
  await page.evaluate((values) => {
    type Instance = { setupState?: { draft?: Record<string, unknown> }; parent?: Instance | null }
    const root = document.querySelector('.inspection-booking') as unknown as { __vueParentComponent?: Instance }
    let instance = root.__vueParentComponent ?? null
    while (instance && !instance.setupState?.draft) instance = instance.parent ?? null
    if (!instance?.setupState?.draft) throw new Error('booking draft not reachable')
    Object.assign(instance.setupState.draft, values)
  }, {
    locationAddress: '山东省东营市东营区南一路 1 号',
    locationLongitude: 118.5,
    locationLatitude: 37.46,
    lineLengthKm: '12.5',
    preferredServiceTime: { serviceDate: '2026-11-30', slotCode: 'MORNING', startTime: '09:00', endTime: '12:00' },
    inspectionItemCodes: ['TOWER_INSPECTION'],
    contactName: '测试联系人',
    contactMobile: '13800000000',
    agreementAccepted: true,
    ...patch,
  })
}

// The outer .uni-scroll-view is a wrapper; only the inner one has a scroll position.
function scrollForm(page: Page, ratio: number): Promise<number> {
  return page.evaluate((value) => {
    const scroller = [...document.querySelectorAll<HTMLElement>('.inspection-booking__scroll .uni-scroll-view')]
      .find((node) => getComputedStyle(node).overflowY !== 'visible' && getComputedStyle(node).overflowY !== 'hidden')
    if (!scroller) throw new Error('form scroller not found')
    scroller.scrollTop = Math.round((scroller.scrollHeight - scroller.clientHeight) * value)
    return scroller.scrollTop
  }, ratio)
}

// click() and isVisible() both pass for text under the footer, so hit-test the text itself.
async function expectReadableAboveButton(page: Page, text: string): Promise<void> {
  const message = page.locator('.booking-submit-error')
  await expect(message).toHaveText(text)
  const seen = await message.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const button = document.querySelector('.inspection-booking__submit')?.getBoundingClientRect()
    const points = [0.1, 0.5, 0.9].flatMap((x) => [0.25, 0.75].map((y) => [box.left + box.width * x, box.top + box.height * y]))
    return {
      onScreen: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth,
      uncovered: points.every(([x, y]) => {
        const top = document.elementFromPoint(x, y)
        return Boolean(top && (top === node || node.contains(top)))
      }),
      aboveButton: Boolean(button && box.bottom <= button.top),
      buttonOnScreen: Boolean(button && button.bottom <= innerHeight),
    }
  })
  expect(seen).toEqual({ onScreen: true, uncovered: true, aboveButton: true, buttonOnScreen: true })
}

for (const screen of SCREENS) {
  test.describe(`M04 提交失败提示 ${screen.name}`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } })

    test(`BKS-101-${screen.name} 空表单在顶部点提交，提示就在按钮上方，表单不跳`, async ({ page }) => {
      await openBooking(page)
      expect(await scrollForm(page, 0)).toBe(0)

      await page.locator('.inspection-booking__submit').click()

      await expectReadableAboveButton(page, '请填写巡检地点')
      expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.inspection-booking__scroll .uni-scroll-view')].reduce((top, node) => Math.max(top, node.scrollTop), 0))).toBe(0)
    })

    test(`BKS-102-${screen.name} 滚到中段时服务端拒绝，提示看得见，已填内容还在`, async ({ page }) => {
      await page.route(`**${RESERVATIONS_PATH}`, (route) => route.request().method() === 'POST'
        ? route.fulfill({ status: 422, json: { code: 'COMMON_INVALID_ARGUMENT', message: '预约信息无效', traceId: 'e2e' } })
        : route.continue())
      await openBooking(page)
      await fillDraft(page)
      const scrollTop = await scrollForm(page, 0.5)
      expect(scrollTop).toBeGreaterThan(0)

      await page.locator('.inspection-booking__submit').click()

      await expectReadableAboveButton(page, '预约信息无效')
      await expect(page.locator('uni-input', { hasText: '请输入联系人姓名' }).locator('input')).toHaveValue('测试联系人')
      await expect(page).toHaveURL(/inspection\/booking\?/)
    })

    test(`BKS-103-${screen.name} 长文案折行，按钮不被挤出屏幕，末尾字段还能滚到`, async ({ page }) => {
      await page.route(`**${RESERVATIONS_PATH}`, (route) => route.request().method() === 'POST'
        ? route.fulfill({ status: 422, json: { code: 'COMMON_INVALID_ARGUMENT', message: LONG_COPY, traceId: 'e2e' } })
        : route.continue())
      await openBooking(page)
      await fillDraft(page)

      await page.locator('.inspection-booking__submit').click()

      await expectReadableAboveButton(page, LONG_COPY)
      await scrollForm(page, 1)
      const gap = await page.evaluate(() => {
        const rows = document.querySelectorAll('.booking-section--contact .booking-row')
        const last = rows[rows.length - 1].getBoundingClientRect()
        const footer = document.querySelector('.inspection-booking__footer')?.getBoundingClientRect()
        return (footer?.top ?? 0) - last.bottom
      })
      expect(gap).toBeGreaterThanOrEqual(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    })
  })
}

test.describe('M04 提示的去留', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('BKS-104 改好被点名的字段后提示立刻消失，下一条要再点一次', async ({ page }) => {
    await openBooking(page)
    await page.locator('.inspection-booking__submit').click()
    await expectReadableAboveButton(page, '请填写巡检地点')

    await fillDraft(page, { lineLengthKm: '' })

    await expect(page.locator('.booking-submit-error')).toHaveCount(0)
    await page.locator('.inspection-booking__submit').click()
    await expectReadableAboveButton(page, '请填写有效的线路长度')
  })

  test('BKS-105 服务端拒绝后，改别的字段提示还在', async ({ page }) => {
    await page.route(`**${RESERVATIONS_PATH}`, (route) => route.request().method() === 'POST'
      ? route.fulfill({ status: 422, json: { code: 'COMMON_INVALID_ARGUMENT', message: '预约信息无效', traceId: 'e2e' } })
      : route.continue())
    await openBooking(page)
    await fillDraft(page)
    await page.locator('.inspection-booking__submit').click()
    await expectReadableAboveButton(page, '预约信息无效')

    await page.locator('uni-input', { hasText: '请输入联系人姓名' }).locator('input').fill('另一位联系人')

    await expectReadableAboveButton(page, '预约信息无效')
  })
})
