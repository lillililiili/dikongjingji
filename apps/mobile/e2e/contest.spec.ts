import { expect, test } from '@playwright/test'

const activityId = 'c1879472-c9e8-458a-988f-7d661227a0fe'
const sessionId = '62608dee-deb9-4f1e-8d7d-505ea7bec780'
const event = {
  id: activityId, title: '无人机飞行测试赛', size: 2, review: true, groups: ['公开组'], regions: [],
  notice: '请核实赛场与时间', text: '竞赛规则说明', version: 3, activityVersion: 5, native: false,
  certEnabled: true, fields: ['姓名', '学校'], awards: ['优秀奖'], background: '', issuerName: '测试学会',
  layout: {}, accepting: true, ended: false, date: '2027-01-01', pictures: [], reports: [], rules: '', pages: [],
  sessions: [{ id: sessionId, start: '2027-01-01T10:00:00+08:00', label: '上午', open: true, left: 2 }],
}

test('证书试填不上传信息，不显示正式编号，清空后删除预览', async ({ page }) => {
  const writes: string[] = []
  await page.setViewportSize({ width: 320, height: 700 })
  await page.route('**/api/v1/contests/**', route => {
    if (route.request().method() !== 'GET') writes.push(route.request().url())
    return route.fulfill({ json: { event } })
  })
  await page.goto('/#/pages/activity/cup?view=sample&activityId=' + activityId)
  await page.getByTestId('trial-name').locator('input').fill('测试选手')
  await page.getByTestId('trial-school').locator('input').fill('测试学校')
  await expect(page.locator('.award-sheet .caption')).toContainText('试填样张')
  await expect(page.getByText(/证书编号/)).toHaveCount(0)
  await page.getByText('清空', { exact: true }).click()
  await expect(page.locator('.award-sheet')).toHaveCount(0)
  expect(writes).toEqual([])
})

test('专用报名必须填完整队伍，监护确认和参赛须知单独核对，重试复用请求编号', async ({ page }) => {
  const writes: Record<string, unknown>[] = []
  await page.addInitScript(() => localStorage.setItem('inspection.accessToken', 'e2e-token'))
  await page.route('**/api/v1/contests/**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { event } })
    writes.push(route.request().postDataJSON())
    return route.fulfill({ status: 409, json: { code: 'CONTEST_CLOSED', message: '名额不足' } })
  })
  await page.goto('/#/pages/activity/cup?view=apply&activityId=' + activityId + '&sessionId=' + sessionId)
  const submit = page.locator('.dock .primary')
  await page.getByTestId('cup-team').locator('input').fill('测试队')
  await page.getByTestId('player-0-name').locator('input').fill('甲')
  await page.getByTestId('player-0-school').locator('input').fill('测试学校')
  await submit.click()
  await expect(page.getByText(/请填写参赛者 2/).first()).toBeVisible()
  await page.getByTestId('player-1-name').locator('input').fill('乙')
  await page.getByText('沿用首位队员学校或老师').click()
  await expect(page.getByTestId('player-1-school').locator('input')).toHaveValue('测试学校')
  await page.locator('uni-button.consent').first().click()
  await page.locator('uni-button.consent').filter({hasText:'已阅读'}).click()
  await submit.click()
  await expect(page.getByText('请确认监护人授权').first()).toBeVisible()
  expect(writes).toHaveLength(0)
  await page.locator('uni-button.consent').filter({hasText:'监护人或已取得'}).click()
  for (let i = 0; i < 2; i++) {
    const response = page.waitForResponse(r => r.url().endsWith('/contests/signup'))
    await submit.click()
    await response
  }
  expect(writes).toHaveLength(2)
  expect(writes[0]).toMatchObject({ activityId, sessionId, revision: 3, noticeVersion: 5, guardianConfirmed: true, consent: true })
  expect(writes[1].requestId).toEqual(writes[0].requestId)
})

test('赛事规则逐页阅读，单页失败独立重试，保留原件和正文', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 730 })
  const rules = '/api/v1/contest-files/' + sessionId
  const pages = [1, 2].map(number => ({ number, src: rules + '?page=' + number }))
  const assetRequests: string[] = []
  let blocked = true
  await page.route('**/api/v1/contests/event?*', route => {
    const includePages = new URL(route.request().url()).searchParams.get('rulePages') === 'true'
    return route.fulfill({ json: { event: { ...event, rules, pages: includePages ? pages : [] } } })
  })
  await page.route('**/api/v1/contest-files/**', route => {
    const number = new URL(route.request().url()).searchParams.get('page')!
    assetRequests.push(number)
    if (blocked && number === '2') {
      blocked = false
      return route.fulfill({ status: 503, body: '' })
    }
    return route.fulfill({ contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="260"><text x="30" y="55">Page ${number}</text></svg>` })
  })
  await page.goto('/#/pages/activity/cup?view=rules&activityId=' + activityId)
  await expect(page.getByText('竞赛规则说明')).toBeVisible()
  await expect(page.getByText('原件', { exact: true })).toBeVisible()
  const second = page.getByTestId('rule-page-2')
  await second.scrollIntoViewIfNeeded({ timeout: 5000 })
  await second.getByRole('button', { name: '重新加载第 2 页' }).click()
  await expect(second.getByRole('button', { name: '放大第 2 页' })).toBeVisible()
  await expect(page.getByTestId('rule-page-1')).toContainText('第 1 页')
  expect(assetRequests.filter(item => item === '1')).toHaveLength(1)
  expect(assetRequests.filter(item => item === '2')).toHaveLength(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
