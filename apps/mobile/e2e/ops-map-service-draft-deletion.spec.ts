import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { API, BUYER, CITY, apiLogin, psql } from './support/trade-fixtures'
import { testAdmin } from './support/test-stack'

test.use({ trace: 'off', viewport: { width: 1366, height: 900 } })
test.describe.configure({ timeout: 60_000 })

test.beforeEach(() => {
  test.skip(!process.env.DEV_OPERATOR_PASSWORD, '需要独立测试栈的运营账号')
})

async function openList(page: Page, path: string) {
  await page.goto(testAdmin + path)
  await page.locator('input[autocomplete="username"]').fill('dev-operator')
  await page.locator('input[autocomplete="current-password"]').fill(process.env.DEV_OPERATOR_PASSWORD!)
  const signedIn = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/login')
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  const response = await signedIn
  expect(response.status()).toBe(200)
  await page.waitForURL(url => url.pathname === path)
  return { Authorization: 'Bearer ' + (await response.json()).accessToken }
}

async function search(page: Page, placeholder: string, text: string, apiPath: string) {
  await page.getByPlaceholder(placeholder).fill(text)
  const result = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === apiPath && url.searchParams.get('keyword') === text
  })
  await page.getByRole('button', { name: '查询', exact: true }).click()
  expect((await result).status()).toBe(200)
}

async function confirmDeletion(page: Page, url: string) {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === new URL(url).pathname &&
    r.request().method() === 'DELETE')
  await page.locator('.el-message-box').getByRole('button', { name: '删除', exact: true }).click()
  return response
}

test('地图地点只可删除从未启用的自建记录，取消和版本冲突均保留记录', async ({ page, request }) => {
  const headers = await openList(page, '/cities/map-places')
  const prefix = '地图清理' + randomUUID().slice(0, 8)
  const path = '/api/v1/ops/map-places'
  const url = API + path + '/' + randomUUID()
  const previous = API + path + '/' + randomUUID()
  const input = { cityCode: CITY, name: prefix + '草稿', address: '回归验收路', latitude: 37.46,
    longitude: 118.67, sortOrder: 0, published: false, version: null }
  const draft = await request.put(url, { headers, data: input })
  expect(draft.status(), await draft.text()).toBe(200)
  expect(await draft.json()).toMatchObject({ deletable: true, version: 0 })
  const enabled = { ...input, name: prefix + '曾启用', published: true }
  expect((await request.put(previous, { headers, data: enabled })).status()).toBe(200)
  const disabled = await request.put(previous, { headers, data: { ...enabled, published: false, version: 0 } })
  expect(disabled.status()).toBe(200)
  expect(await disabled.json()).toMatchObject({ deletable: false, version: 1 })
  const protectedRecord = await request.delete(previous, { headers, params: { version: 1 } })
  expect(protectedRecord.status()).toBe(409)
  expect(await protectedRecord.json()).toMatchObject({ code: 'OPS_MAP_PLACE_NOT_DELETABLE' })
  const customer = await apiLogin(request, BUYER)
  expect(customer).toBeTruthy()
  expect((await request.delete(url, { headers: customer!.headers, params: { version: 0 } })).status()).toBe(403)

  await search(page, '名称或地址', prefix, path)
  const retained = page.getByRole('row').filter({ hasText: enabled.name })
  await expect(retained).toBeVisible()
  await expect(retained.getByRole('button', { name: '删除', exact: true })).toHaveCount(0)
  const row = page.getByRole('row').filter({ hasText: input.name })
  const remove = row.getByRole('button', { name: '删除', exact: true })
  await remove.click()
  await page.locator('.el-message-box').getByRole('button', { name: '取消' }).click()
  await expect(row).toBeVisible()
  await remove.click()
  expect((await request.put(url, { headers, data: { ...input, address: '更新后的验收路', version: 0 } })).status()).toBe(200)
  expect((await confirmDeletion(page, url)).status()).toBe(409)
  await expect(row).toContainText('更新后的验收路')
  await remove.click()
  expect((await confirmDeletion(page, url)).status()).toBe(204)
  await expect(row).toHaveCount(0)
  await expect(retained).toBeVisible()
  const history = await request.get(url + '/changes', { headers })
  expect(history.status()).toBe(200)
  expect((await history.json())[0]).toMatchObject({ version: 2, previous: { name: input.name }, current: null })
  expect((await request.put(url, { headers, data: input })).status()).toBe(404)
})

test('巡检服务草稿确认时出现内容引用会被保留，移除引用后可删除', async ({ page, request }) => {
  const headers = await openList(page, '/inspection-services')
  const title = '巡检清理' + randomUUID().slice(0, 8)
  const path = '/api/v1/ops/inspection/services'
  const providerId = psql("SELECT id FROM identity_organization WHERE organization_type = 'PROVIDER' AND status = 'ACTIVE' ORDER BY id LIMIT 1")
  const created = await request.post(API + path, { headers, data: { providerId, title, cityCodes: [CITY] } })
  expect(created.status(), await created.text()).toBe(201)
  const { serviceId, version } = await created.json()
  expect(serviceId).toMatch(/^[0-9a-f-]{36}$/)
  const url = API + path + '/' + serviceId
  const customer = await apiLogin(request, BUYER)
  expect(customer).toBeTruthy()
  expect((await request.delete(url, { headers: customer!.headers, params: { version } })).status()).toBe(403)
  expect((await request.delete(url, { headers, params: { version: version + 1 } })).status()).toBe(409)
  await search(page, '标题或服务编号', title, path)
  const row = page.getByRole('row').filter({ hasText: title })
  const remove = row.getByRole('button', { name: '删除草稿' })
  await remove.click()
  await page.locator('.el-message-box').getByRole('button', { name: '取消' }).click()
  await expect(row).toBeVisible()
  await remove.click()
  const articles = API + '/api/v1/ops/content/articles'
  const article = await request.post(articles, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { title, kind: 'KNOWLEDGE', authorKind: 'PLATFORM', authorName: '测试运营', sample: false, blocks: [],
      refs: [{ type: 'INSPECTION_SERVICE', refId: serviceId, title }] },
  })
  expect(article.status(), await article.text()).toBe(201)
  const body = await article.json()
  const blocked = await confirmDeletion(page, url)
  expect(blocked.status()).toBe(409)
  expect(await blocked.json()).toMatchObject({ code: 'OPS_INSPECTION_SERVICE_NOT_DELETABLE' })
  await expect(row).toBeVisible()
  await expect(remove).toHaveCount(0)
  const removedArticle = await request.delete(articles + '/' + body.articleId, { headers, params: { version: body.version } })
  expect(removedArticle.status()).toBe(200)
  await search(page, '标题或服务编号', title, path)
  await remove.click()
  expect((await confirmDeletion(page, url)).status()).toBe(204)
  await expect(row).toHaveCount(0)
  await page.reload()
  await search(page, '标题或服务编号', title, path)
  await expect(row).toHaveCount(0)
  expect((await request.get(url, { headers })).status()).toBe(404)
  expect(psql("SELECT count(*) FROM inspection_catalog_change WHERE subject_type = 'SERVICE' AND action = 'DELETE' AND subject_id = '" + serviceId + "'")).toBe('1')
})
