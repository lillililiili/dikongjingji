import { test, expect } from '@playwright/test'

const id = '2043d1e2-429d-4698-a18e-b9b47a0d1d34'
const member = { id: '13e1c813-5c99-474d-93e2-ffe3fcabc293', kind: 'PERSON', name: '测试成员',
  org: '测试研究院', role: '', intro: '', logo: '' }
const item = { id, name: '目录测试学会', province: '山东省', city: '东营市', cityCode: '370500',
  intro: '测试简介', contact: '', logo: '', members: [] }
const cities = [{ code: item.cityCode, name: item.city, province: item.province }]

test('会员服务按省市搜索，撤销后旧链接、返回列表及数量重新读取', async ({ page }) => {
  let visible = true
  let error = true
  await page.route('**/api/v1/societies**', route => {
    const url = new URL(route.request().url())
    if (error) {
      error = false
      return route.fulfill({ status: 500, json: { code: 'TEMPORARY' } })
    }
    if (url.pathname.endsWith('/' + id)) {
      return route.fulfill({ json: { ...item, members: visible ? [member] : [] } })
    }
    const query = url.searchParams
    const match = visible && query.get('q') === member.name && query.get('city') === item.cityCode
    const items = !query.get('q') ? [item] : match ? [{ ...item, hit: member }] : []
    return route.fulfill({ json: { items, cities, total: items.length, size: 20, page: 1 } })
  })
  await page.goto('/#/pages/home/index')
  await page.getByTestId('shortcut-society').click()
  await page.locator('.notice uni-button').filter({hasText: '重新加载'}).click()
  await page.getByTestId('soc-area').click()
  await page.locator('.cities uni-button').filter({hasText: item.city}).click()
  await page.getByTestId('soc-query').locator('input').fill(member.name)
  await expect(page.locator('.record .match')).toContainText(member.name)
  await page.locator('.record').click()
  await expect(page.locator('.member.match')).toContainText(member.org)
  const deepLink = page.url()
  visible = false
  await page.getByTestId('society-back').click()
  await expect(page.getByTestId('soc-area')).toContainText(item.city)
  await expect(page.getByTestId('soc-query').locator('input')).toHaveValue(member.name)
  await expect(page.locator('.directory .total')).toHaveText('0')
  await expect(page.locator('.record')).toHaveCount(0)
  await page.goto(deepLink)
  await expect(page.locator('.detail .notice')).toContainText('暂无公示名单')
  await expect(page.locator('.member')).toHaveCount(0)
})
