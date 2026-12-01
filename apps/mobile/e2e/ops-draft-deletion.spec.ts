import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { API, BUYER, CITY, apiLogin, psql } from './support/trade-fixtures'
import { testAdmin } from './support/test-stack'

test.use({ trace: 'off', viewport: { width: 1366, height: 900 } })

async function operator(request: APIRequestContext) {
  const response = await request.post(API + '/api/v1/auth/login', {
    data: { loginName: 'dev-operator', password: process.env.DEV_OPERATOR_PASSWORD },
  })
  expect(response.status()).toBe(200)
  return { Authorization: 'Bearer ' + (await response.json()).accessToken }
}

const signature = { authorKind: 'PLATFORM', authorName: '测试运营', sample: false, refs: [] }

const resources = [
  { page: '/activities', api: '/activities', id: 'activityId', body: (title: string, org: string) =>
    ({ title, type: 'TRAINING', organizerId: org, cityCode: CITY, venueName: '测试场馆', venueAddress: '测试路', priceMode: 'FREE' }) },
  { page: '/catalog/products', api: '/catalog/products', id: 'productId', body: (name: string) =>
    ({ name, category: 'ROBOT', saleMode: 'BUY' }) },
  { page: '/courses', api: '/courses', id: 'courseId', body: (title: string, org: string) =>
    ({ title, topic: 'DRONE', mode: 'ONLINE', organizationId: org }) },
  { page: '/venues', api: '/venues', id: 'venueId', body: (name: string, org: string) =>
    ({ name, operatorId: org, cityCode: CITY, address: '测试路', sortOrder: 0 }) },
  { page: '/venues/online-experiences', api: '/experience-items', id: 'id', body: (title: string) =>
    ({ title, type: 'RECORDED_DEMO', status: 'DRAFT', sortOrder: 0, loginRequired: false }) },
  { page: '/content?tab=articles', api: '/content/articles', id: 'articleId', body: (title: string) =>
    ({ ...signature, title, kind: 'KNOWLEDGE', blocks: [] }) },
  { page: '/content?tab=videos', api: '/content/videos', id: 'videoId', body: (title: string) =>
    ({ ...signature, title, cityCode: CITY, durationSeconds: 30, orientation: 'PORTRAIT', tags: [], rank: 0 }) },
  { page: '/content?tab=topics', api: '/content/topics', id: 'topicId', body: (title: string) =>
    ({ title, publisherKind: 'PLATFORM', publisherName: '测试运营', cityCode: CITY, startsOn: '2026-12-01', endsOn: '2026-12-30' }) },
  { page: '/content/agreements', api: '/agreements', id: 'id', body: (title: string) =>
    ({ title, doc: 'USER_AGREEMENT', version: randomUUID(), sections: [] }) },
  { page: '/content?tab=games', api: '/experience/play-games', id: 'id', body: (title: string) =>
    ({ title, subtitle: '测试介绍', skillLabel: '寻路', tone: 'SKY', avatar: 'DRONE', board: '.SG' + '.'.repeat(22), sortOrder: 0 }) },
]

test('首页轮播保留发布历史，草稿删除留痕，旧版本无法覆盖', async ({ page, request }) => {
  test.skip(!process.env.DEV_OPERATOR_PASSWORD, '需独立测试库运营账号')
  const headers = await operator(request)
  const media = await request.post(API + '/api/v1/ops/media', {
    headers, multipart: { file: { name: 'draft.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jOZkAAAAASUVORK5CYII=', 'base64') } },
  })
  expect(media.status()).toBe(201)
  const base = API + '/api/v1/ops/home/carousel/' + CITY
  const title = '验收' + randomUUID().slice(0, 8)
  const data = { titleFirst: title, titleSecond: '轮播', descriptionFirst: '测试说明', descriptionSecond: '测试说明',
    tag: '活动', actionLabel: '查看活动', imageUrl: (await media.json()).url, imageAlt: '测试图片',
    tone: 'SKY', target: 'ACTIVITY', status: 'DRAFT', sortOrder: 0 }
  const created = await request.post(base, { headers, data })
  expect(created.status()).toBe(201)
  const url = base + '/' + (await created.json()).id
  expect((await request.put(url, { headers, data: { ...data, version: 0, status: 'PUBLISHED' } })).ok()).toBe(true)
  expect((await request.put(url, { headers, data: { ...data, version: 1 } })).ok()).toBe(true)
  expect((await request.delete(url, { headers, params: { version: 2 } })).status()).toBe(409)
  const label = '草稿' + randomUUID().slice(0, 8)
  const draft = await request.post(base, { headers, data: { ...data, titleFirst: label } })
  expect(draft.status()).toBe(201)
  const draftUrl = base + '/' + (await draft.json()).id
  await page.goto(testAdmin + '/home-carousel')
  await page.locator('input[autocomplete=username]').fill('dev-operator')
  await page.locator('input[autocomplete=current-password]').fill(process.env.DEV_OPERATOR_PASSWORD!)
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: title }).getByRole('button', {name: '删除草稿'})).toHaveCount(0)
  const row = page.getByRole('row').filter({ hasText: label })
  await row.getByRole('button', { name: '删除草稿' }).click()
  const response = page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname === new URL(draftUrl).pathname)
  await page.locator('.el-message-box').getByRole('button', { name: '删除', exact: true }).click()
  expect((await response).status()).toBe(204)
  await expect(row).toHaveCount(0)
  const history = await request.get(draftUrl + '/changes', { headers })
  expect((await history.json())[0]).toMatchObject({ version: 1, status: 'DELETED' })
  expect((await request.put(draftUrl, { headers, data: { ...data, version: 1 } })).status()).toBe(404)
})

test('两位运营同时修改和删除同一版协议草稿，只有一个操作生效', async ({ request }) => {
  test.skip(!process.env.DEV_OPERATOR_PASSWORD, '需独立测试库运营账号')
  const headers = await operator(request)
  const base = API + '/api/v1/ops/agreements'
  const data = { doc: 'USER_AGREEMENT', version: randomUUID(), title: '并发核对', sections: [] }
  const created = await request.post(base, { headers, data })
  expect(created.ok()).toBe(true)
  const url = base + '/' + (await created.json()).document.id
  const [edit, remove] = await Promise.all([
    request.put(url, { headers, data: { ...data, title: '修订已保存', revision: 0 } }),
    request.delete(url, { headers, params: { revision: 0 } }),
  ])
  if (edit.ok()) {
    expect(remove.status()).toBe(409)
    const saved = await request.get(url, { headers })
    expect((await saved.json()).document).toMatchObject({ title: '修订已保存', revision: 1 })
    expect((await request.delete(url, { headers, params: { revision: 1 } })).status()).toBe(204)
  } else {
    expect(remove.status()).toBe(204)
    expect(edit.status()).toBe(404)
  }
  expect((await request.get(url, { headers })).status()).toBe(404)
})

for (const resource of resources) {
  test('从后台列表取消、确认删除并刷新 ' + resource.api, async ({ page, request }) => {
    test.skip(!process.env.DEV_OPERATOR_PASSWORD, '需独立测试库运营账号')
    const headers = await operator(request)
    const title = '清理验收-' + randomUUID().slice(0, 8)
    const org = psql("SELECT id FROM identity_organization WHERE organization_type='PROVIDER' AND status='ACTIVE' ORDER BY id LIMIT 1")
    const base = API + '/api/v1/ops' + resource.api
    const data = resource.body(title, org)
    const isExperience = resource.api === '/experience-items'
    const created = isExperience ? await request.put(base + '/' + randomUUID(), { headers, data })
      : await request.post(base, { headers: { ...headers, 'Idempotency-Key': randomUUID() }, data })
    expect(created.ok(), await created.text()).toBe(true)
    const body = await created.json()
    const record = body.product ?? body.document ?? body
    const id = record[resource.id]
    expect(id).toBeTruthy()
    const revision = resource.api === '/agreements' ? 'revision' : 'version'
    const url = base + '/' + id
    const buyer = await apiLogin(request, BUYER)
    expect((await request.delete(url, { headers: buyer!.headers, params: { [revision]: 0 } })).status()).toBe(403)
    expect((await request.delete(url, { headers, params: { [revision]: 999 } })).status()).toBe(409)

    await page.goto(testAdmin + resource.page)
    await page.locator('input[autocomplete=username]').fill('dev-operator')
    await page.locator('input[autocomplete=current-password]').fill(process.env.DEV_OPERATOR_PASSWORD!)
    await page.locator('form').getByRole('button', { name: '登录' }).click()
    const row = page.getByRole('row').filter({ hasText: title })
    const remove = row.getByRole('button', { name: /^删除/ })
    await remove.click()
    const dialog = page.locator('.el-message-box')
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(row).toBeVisible()
    await remove.click()
    const deleting = page.waitForResponse(r => new URL(r.url()).pathname === new URL(url).pathname && r.request().method() === 'DELETE')
    await dialog.getByRole('button', { name: /^删除|确认删除/ }).click()
    expect((await deleting).ok()).toBe(true)
    await expect(row).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('table').first()).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: title })).toHaveCount(0)
    expect((await request.delete(url, { headers, params: { [revision]: 0 } })).status()).toBe(404)
  })
}
