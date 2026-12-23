import { expect, test, type Page } from '@playwright/test'
import { formatBigMoney, formatCount, type Dashboard } from '../../admin/src/features/dashboard/dashboard-api'
import { testAdmin } from './support/test-stack'
import { devPassword } from './support/trade-fixtures'

test.use({ trace: 'off', screenshot: 'off', viewport: { width: 1366, height: 900 } })

const dashboard = '/api/v1/ops/dashboard'
const todos = [
  ['qualificationReviews', '入驻及身份待审核', '/organization-applications'],
  ['merchantProfileReviews', '商家资料待审核', '/merchant-profiles'],
  ['providerProfileReviews', '服务商资料待审核', '/provider-profiles'],
  ['pendingFeedback', '举报与反馈待处理', null], // 只有平台客服处理反馈
  ['conversationsAwaitingReply', '客服会话待回复', '/support/conversations?scope=ALL&queue=AWAITING_REPLY'],
  ['refundFailedOrders', '退款异常的订单', '/lookup/orders?status=REFUND_FAILED'],
] as const

async function readPeriod(page: Page, days: number, action: () => Promise<unknown>) {
  const response = page.waitForResponse(res => {
    const url = new URL(res.url())
    return url.pathname === dashboard && url.searchParams.get('days') === String(days)
  })
  await action()
  const result = await response
  expect(result.status()).toBe(200)
  const data = await result.json() as Dashboard
  expect(data.days).toBe(days)
  expect(data.daily).toHaveLength(days)
  expect(data.daily[0].date).toBe(data.fromDate)
  expect(data.daily.at(-1)!.date).toBe(data.toDate)
  for (const [metric, total] of [
    ['newCustomers', data.customers.newInPeriod],
    ['newServiceProviders', data.organizations.newServiceProviders],
    ['newMerchants', data.organizations.newMerchants],
  ] as const) {
    expect(data.daily.reduce((sum, day) => sum + day[metric], 0), metric).toBe(total)
  }
  await expect(page.getByTestId('ops-dashboard')).toContainText(data.fromDate + ' 至 ' + data.toDate)
  for (const [key, count] of [
    ['customers', data.customers.total],
    ['service-providers', data.organizations.serviceProviders],
    ['mall-merchants', data.organizations.merchants],
    ['cities', data.supply.openCities],
    ['lifetime-orders', data.trade.lifetimePaidOrders],
  ] as const) {
    await expect(page.getByTestId('kpi-' + key).locator('strong')).toHaveText(formatCount(count))
  }
  return data
}

async function signInAndRead(page: Page, role: 'dev-operator' | 'dev-support') {
  const password = role === 'dev-operator' ? process.env.DEV_OPERATOR_PASSWORD : devPassword()
  test.skip(!password, '需要隔离栈测试账号 ' + role)
  await page.goto(testAdmin + '/login')
  await page.getByLabel('用户名').fill(role)
  await page.locator('input[autocomplete=current-password]').fill(password!)
  return readPeriod(page, 30, () => page.locator('form').getByRole('button', { name: '登录' }).click())
}

async function verifyScaleCities(page: Page, data: Dashboard) {
  const panel = page.getByTestId('scale-cities')
  for (const [name, cities, unit] of [
    ['用户', data.customersByCity, '人'],
    ['服务商', data.serviceProvidersByCity, '家'],
    ['商家', data.merchantsByCity, '家'],
  ] as const) {
    await panel.getByRole('button', { name, exact: true }).click()
    const rows = panel.getByRole('listitem')
    await expect(rows).toHaveCount(cities.length)
    if (!cities.length) {
      await expect(panel.getByText('暂无城市记录')).toBeVisible()
      continue
    }
    await expect(rows.locator('.bars__label')).toHaveText(cities.map(city => city.cityName))
    await expect(rows.locator('.bars__value')).toHaveText(cities.map(city =>
      new RegExp('^' + formatCount(city.count) + '\\s*' + unit)))
  }
}

test('平台客服可查看经营概览、用户和入驻机构的区域分布', async ({ page }) => {
  const data = await signInAndRead(page, 'dev-support')
  await verifyScaleCities(page, data)
})

test('运营经营概览按统计期核对实付、退款、趋势和待办，切期失败可恢复', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  await signInAndRead(page, 'dev-operator')

  const ranges = page.getByTestId('dashboard-days')
  const board = page.getByTestId('ops-dashboard')
  await readPeriod(page, 7, () => ranges.getByText('近 7 天').click())
  await page.route('**/api/v1/ops/dashboard?days=90', route => route.abort('connectionfailed'), { times: 1 })
  await ranges.getByText('近 90 天').click()
  await expect(board.getByRole('alert')).toBeVisible()
  await expect(page.getByTestId('dashboard-hero')).toHaveCount(0)
  await readPeriod(page, 90, () => board.getByRole('button', { name: '重新加载' }).click())
  await expect(board.getByRole('alert')).toHaveCount(0)
  const data = await readPeriod(page, 90, () => board.getByRole('button', { name: '刷新', exact: true }).click())

  const { trade } = data
  expect(trade.netPaidMinor).toBe(trade.paidMinor - trade.refundedMinor)
  expect(trade.averageOrderMinor).toBe(trade.paidOrders ? Math.trunc(trade.netPaidMinor / trade.paidOrders) : 0)
  const values = [
    ['net', formatBigMoney(trade.netPaidMinor)], ['average', formatBigMoney(trade.averageOrderMinor)],
    ['orders', formatCount(trade.paidOrders)], ['buyers', formatCount(trade.payingCustomers)],
    ['new', formatCount(data.customers.newInPeriod)],
    ['active', formatCount(data.customers.activeInPeriod)], ['providers', formatCount(data.organizations.providers)],
    ['merchants', formatCount(data.organizations.collectingMerchants)],
  ]
  for (const [key, value] of values) {
    await expect(page.getByTestId('kpi-' + key).locator('strong')).toHaveText(value)
  }
  await expect(page.getByTestId('dashboard-hero').locator('strong')).toHaveText([
    formatBigMoney(trade.lifetimeNetPaidMinor), formatBigMoney(trade.paidMinor),
    formatBigMoney(trade.refundedMinor),
  ])

  const latest = data.daily.at(-1)!
  const metrics = ['新增用户', '新增服务商', '新增商家', '净成交额', '付款订单']
  const controls = page.getByTestId('trend-metric')
  await expect(controls.locator('label')).toHaveText(metrics)
  await expect(page.getByRole('img', { name: '每日新增用户', exact: true })).toBeVisible()
  for (const metric of metrics) {
    await controls.getByText(metric, { exact: true }).click()
    const chart = page.getByRole('img', { name: '每日' + metric, exact: true })
    await chart.scrollIntoViewIfNeeded()
    const ticks = await chart.locator('.trend__grid text').allTextContents()
    expect(ticks.length).toBeGreaterThan(1)
    expect(new Set(ticks).size).toBe(ticks.length)
    if (metric !== '净成交额') {
      for (const tick of ticks) expect(tick).toMatch(/^[\d,]+$/)
    }
    const bounds = await chart.boundingBox()
    expect(bounds).toBeTruthy()
    await chart.hover({ position: { x: Math.floor(bounds!.width) - 2, y: 80 } })
    const tip = page.getByTestId('trend-tooltip')
    await expect(tip.locator('strong')).toHaveText(latest.date)
    await expect(tip.locator('span')).toHaveText([
      '新增用户 ' + formatCount(latest.newCustomers),
      '新增服务商 ' + formatCount(latest.newServiceProviders),
      '新增商家 ' + formatCount(latest.newMerchants),
      '净成交额 ' + formatBigMoney(latest.netPaidMinor),
      '付款订单 ' + formatCount(latest.paidOrders),
    ])
  }
  await verifyScaleCities(page, data)

  let current = data
  const destinations: string[] = []
  for (const [key, label, href] of todos) {
    const item = page.getByTestId('dashboard-todo').getByRole('listitem').filter({ hasText: label })
    await expect(item.locator('strong')).toHaveText(formatCount(current.todo[key]))
    const link = item.getByRole('link', { name: label, exact: true })
    if (!href || current.todo[key] === 0) {
      await expect(link).toHaveCount(0)
      continue
    }
    await expect(link).toHaveAttribute('href', href)
    await link.click()
    await expect(page).toHaveURL(testAdmin + href)
    await expect(page.locator('.layout__main h1').first()).toBeVisible()
    await expect(page.locator('.layout__main .el-alert--error')).toHaveCount(0)
    destinations.push(href)
    current = await readPeriod(page, 30, () => page.locator('.layout__brand').click())
  }
  await testInfo.attach('待办跳转实测', { body: JSON.stringify({ counts: data.todo, destinations }), contentType: 'application/json' })
})
