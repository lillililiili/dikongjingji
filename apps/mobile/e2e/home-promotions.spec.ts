import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { API, BUYER, CITY, apiLogin, psql } from './support/trade-fixtures'
import { testAdmin } from './support/test-stack'
import { swipeCarouselTo } from './support/home-carousel'

const base = API + '/api/v1/ops/home/promotions'
const password = process.env.DEV_OPERATOR_PASSWORD
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jOZkAAAAASUVORK5CYII=', 'base64')
type Headers = { Authorization: string }
type Option = { id: string; name: string; imageUrl: string | null; detail: string }
type Feed = { items: { id: string; title: string; targetId: string; layout: string; pinned?: boolean }[]; nextChangeAt: string | null; serverTime: string }

test.use({ trace: 'off', reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } })
test.beforeEach(() => test.skip(process.env.E2E_CAROUSEL_TEST !== '1' || !password, '需启用独立轮播测试库及运营账号'))

async function operator(request: APIRequestContext): Promise<Headers> {
  const response = await request.post(API + '/api/v1/auth/login', { data: { loginName: 'dev-operator', password } })
  expect(response.status()).toBe(200)
  return { Authorization: 'Bearer ' + (await response.json()).accessToken }
}
async function signIn(page: Page, path: string) {
  await page.goto(testAdmin + path)
  await page.locator('input[autocomplete=username]').fill('dev-operator')
  await page.locator('input[autocomplete=current-password]').fill(password!)
  await page.locator('form').getByRole('button', { name: '登录' }).click()
}
async function catalogue(request: APIRequestContext, headers: Headers, type: string): Promise<Option[]> {
  const response = await request.get(base + '/targets', { headers, params: { cityCode: CITY, type } })
  expect(response.status()).toBe(200)
  return (await response.json()).items
}
async function feed(request: APIRequestContext, city = CITY): Promise<Feed> {
  const response = await request.get(API + '/api/v1/home/carousel', { params: { cityCode: city, format: 2 } })
  expect(response.status()).toBe(200)
  return response.json()
}
async function offline(request: APIRequestContext, headers: Headers, path: string) {
  const current = await request.get(path, { headers })
  expect(current.ok()).toBe(true)
  const { state, version } = await current.json()
  if (['LIVE', 'SCHEDULED', 'EXPIRED'].includes(state)) {
    expect((await request.post(path + '/offline', { headers, data: { version } })).status()).toBe(200)
  }
}
async function uploadedImage(request: APIRequestContext, headers: Headers): Promise<string> {
  const result = await request.post(API + '/api/v1/ops/media', {
    headers, multipart: { file: { name: 'home.png', mimeType: 'image/png', buffer: png } },
  })
  expect(result.status()).toBe(201)
  return (await result.json()).url
}
const card = (targetType: string, targetId: string, imageUrl: string) => ({
  layout: 'CARD', title: '城市推广', description: '', tag: '', actionLabel: '查看详情',
  imageAlt: '查看详情', imageUrl, tone: 'SKY', focusX: 50, focusY: 50, targetType, targetId,
  startsAt: null as string | null, endsAt: null as string | null,
})

test('运营选真实询价商品发布，游客点击、保存草稿、版本恢复和目标下架', async ({ page, context, request }) => {
  test.setTimeout(120_000)
  const headers = await operator(request)
  const products = (await catalogue(request, headers, 'PRODUCT')).filter(x => x.detail === '可询价' && x.imageUrl)
  let product: Option | undefined
  for (const option of products) {
    const response = await request.get(API + '/api/v1/mall/products/' + option.id, { params: { cityCode: CITY } })
    expect(response.status()).toBe(200)
    if ((await response.json()).offers.some((o: {onlinePayment: boolean}) => o.onlinePayment)) {
      product = option
      break
    }
  }
  expect(product, '测试库需要一个有主图且有商家接受询价的商品').toBeDefined()
  const { id: productId, name } = product!
  expect(productId).toMatch(/^[a-f\d-]{36}$/)
  const listing = psql(`SELECT status FROM mall_product WHERE id='${productId}'`)
  expect(listing).toBe('PUBLISHED')
  await signIn(page, '/home-carousel/new?cityCode=' + CITY)
  const picker = page.getByRole('combobox', { name: '推广对象' })
  await picker.click()
  await picker.fill(name)
  await page.getByRole('option').filter({ hasText: name }).first().click()
  const title = page.getByLabel('推广标题')
  await expect(title).toHaveValue(name)
  await expect(page.getByLabel('按钮文字')).toHaveValue('查看商品')
  for (const width of [360, 390, 430]) {
    await page.getByRole('radiogroup', { name: '预览屏宽' }).getByText(String(width), { exact: true }).click()
    await expect.poll(() => page.locator('.preview-screen').evaluate(e => (e as HTMLElement).offsetWidth)).toBe(width)
    await expect(page.locator('.preview-screen .promotion-banner__title')).toHaveText(name)
  }
  const link = page.getByRole('link', { name: '查看跳转页面' })
  await expect(link).toHaveAttribute('href', new RegExp(productId))
  const written = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/ops/home/promotions/' + CITY && r.request().method() === 'POST')
  await page.getByRole('button', { name: '立即发布' }).click()
  const published = await written
  expect(published.status()).toBe(201)
  const { id, version } = await published.json()
  const path = base + '/' + CITY + '/' + id
  let hidden = false
  try {
    const app = await context.newPage()
    await app.setViewportSize({ width: 390, height: 844 })
    await app.goto('/#/pages/home/index')
    await swipeCarouselTo(app, id)
    await app.getByTestId('home-carousel-slide-' + id).click()
    await expect(app).toHaveURL(new RegExp('pages/mall/product.*productId=' + productId + '.*cityCode=' + CITY))
    await expect(app.getByText(name, { exact: true }).first()).toBeVisible()
    const inquire = app.getByTestId('mall-product-primary')
    await expect(inquire).toHaveAttribute('data-intent', 'INQUIRE')
    await inquire.click()
    await expect(app).toHaveURL(new RegExp('pages/mall/inquiry.*productId=' + productId))
    await app.goBack()
    await expect(inquire).toBeVisible()
    await app.goBack()
    await expect(app.getByTestId('home-carousel')).toBeVisible()
    await page.bringToFront()
    const draftTitle = name + ' · ' + randomUUID().slice(0, 5)
    await title.fill(draftTitle)
    const saved = page.waitForResponse(r => r.url().endsWith('/' + id) && r.request().method() === 'PUT')
    await page.getByRole('button', { name: '保存草稿', exact: true }).click()
    expect((await saved).ok()).toBe(true)
    await expect(page.getByText('草稿已保存', { exact: true })).toBeVisible()
    const reloaded = page.waitForResponse(r => r.url().endsWith('/' + id) && r.request().method() === 'GET')
    await page.reload()
    expect((await reloaded).status()).toBe(200)
    await expect(title).toHaveValue(draftTitle)
    expect((await feed(request)).items.find(x => x.id === id)?.title).toBe(name)
    const changed = page.waitForResponse(r => r.url().endsWith('/' + id) && r.request().method() === 'PUT')
    await page.getByRole('button', { name: '发布更新', exact: true }).click()
    const v2 = await (await changed).json()
    expect((await feed(request)).items.find(x => x.id === id)?.title).toBe(draftTitle)
    const history = await (await request.get(path + '/history', { headers })).json()
    expect(history.items.map((r: {content: {title: string}}) => r.content.title)).toEqual([draftTitle, name])
    const restored = await request.post(path + '/restore', { headers, data: { version: v2.version, revision: version } })
    expect(restored.status()).toBe(200)
    const restoredVersion = (await restored.json()).version
    expect((await feed(request)).items.find(x => x.id === id)?.title).toBe(name)
    expect((await request.post(path + '/offline', { headers, data: { version } })).status()).toBe(409)
    expect((await request.delete(path, { headers, params: { version: restoredVersion } })).status()).toBe(409)
    const others = (await feed(request)).items.filter(x => x.id !== id).map(x => x.id)
    psql(`UPDATE mall_product SET status='OFFLINE' WHERE id='${productId}'`)
    hidden = true
    expect((await feed(request)).items.map(x => x.id)).toEqual(others)
    expect((await (await request.get(path, { headers })).json()).issue).toContain('商品')
    expect((await request.post(path + '/restore', { headers, data: { version: restoredVersion, revision: version } })).status()).toBe(422)
    expect((await request.get(path)).status()).toBe(401)
    const customer = await apiLogin(request, BUYER)
    expect(customer).toBeTruthy()
    expect((await request.post(path + '/offline', { headers: customer!.headers, data: { version: restoredVersion } })).status()).toBe(403)
  } finally {
    if (hidden) psql(`UPDATE mall_product SET status='PUBLISHED' WHERE id='${productId}'`)
    await offline(request, headers, path)
  }
})

test('可报名、可预约、服务与分类目标都可发布，跨城复制重新校验', async ({ request }) => {
  test.setTimeout(60_000)
  const headers = await operator(request)
  const image = await uploadedImage(request, headers)
  for (const type of ['CATEGORY', 'ACTIVITY', 'VENUE', 'INSPECTION', 'PRO_SERVICE']) {
    const [target] = await catalogue(request, headers, type)
    expect(target, type).toBeDefined()
    const content = card(type, target.id, target.imageUrl || image)
    const result = await request.post(base + '/' + CITY, { headers, data: { action: 'PUBLISH', content } })
    expect(result.status(), type).toBe(201)
    const record = await result.json()
    const path = base + '/' + CITY + '/' + record.id
    try {
      expect((await feed(request)).items.find(x => x.id === record.id)?.targetId).toBe(target.id)
      if (type === 'VENUE') {
        const dest = '110000'
        const copy = await request.post(path + '/copy', { headers, data: { version: record.version, cityCode: dest } })
        expect(copy.status()).toBe(201)
        const row = await copy.json()
        expect(row).toMatchObject({ cityCode: dest, state: 'DRAFT', live: null, draft: { startsAt: null, endsAt: null } })
        expect(row.issue).toMatch(/预约|开通/)
        const copyPath = base + '/' + dest + '/' + row.id
        expect((await request.put(copyPath, { headers, data: { version: row.version, action: 'PUBLISH', content: row.draft } })).status()).toBe(422)
        expect((await feed(request, dest)).items.map(x => x.id)).not.toContain(row.id)
        expect((await request.delete(copyPath, { headers, params: { version: row.version } })).status()).toBe(204)
      }
    } finally { await offline(request, headers, path) }
  }
})

test('同城排期以北京时间跨日，十二张并发上限、相接时段和排序冲突', async ({ request }) => {
  test.setTimeout(90_000)
  const headers = await operator(request)
  const city = psql(`SELECT city_code FROM platform_city c WHERE c.city_code NOT IN ('370500','370100')
    AND NOT EXISTS (SELECT 1 FROM content_home_slide s WHERE s.city_code=c.city_code AND s.status='PUBLISHED')
    ORDER BY c.city_code LIMIT 1`)
  expect(city).toMatch(/^\d{6}$/)
  const url = base + '/' + city
  const image = await uploadedImage(request, headers)
  const template = card('CHANNEL', 'MALL', image)
  const nextDay = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0,10)
  const startsAt = nextDay + 'T23:30:00+08:00'
  const boundary = new Date(Date.parse(startsAt) + 30 * 60_000).toISOString()
  const endsAt = new Date(Date.parse(boundary) + 60 * 60_000).toISOString()
  const publish = (start: string, end: string) => request.post(url, { headers, data: {
    action: 'PUBLISH', content: { ...template, startsAt: start, endsAt: end },
  } })
  const created: string[] = []
  try {
    expect((await publish(boundary, startsAt)).status()).toBe(422)
    const attempts = await Promise.all(Array.from({ length: 13 }, () => publish(startsAt, boundary)))
    for (const response of attempts) if (response.status() === 201) created.push((await response.json()).id)
    expect(created).toHaveLength(12)
    expect(attempts.filter(r => r.status() === 409)).toHaveLength(1)
    const adjacent = await publish(boundary, endsAt)
    expect(adjacent.status()).toBe(201)
    const last = await adjacent.json()
    created.push(last.id)
    expect(last.state).toBe('SCHEDULED')
    const before = await feed(request, city)
    expect(before.items.filter(x => created.includes(x.id))).toHaveLength(0)
    expect(Date.parse(before.nextChangeAt!)).toBe(Date.parse(startsAt))
    expect(Date.parse(before.serverTime)).toBeLessThan(Date.parse(startsAt))
    const orderPath = url + '/order'
    const order = (await (await request.get(orderPath, { headers })).json()).items as {id: string; version: number}[]
    const positions = order.map(({id, version}) => ({id, version})).reverse()
    expect((await request.put(orderPath, { headers, data: { items: positions } })).status()).toBe(204)
    const after = (await (await request.get(orderPath, { headers })).json()).items as {id: string}[]
    expect(after.map(x => x.id)).toEqual(positions.map(x => x.id))
    expect((await request.put(orderPath, { headers, data: {items: positions} })).status()).toBe(409)
  } finally {
    for (const id of created) await offline(request, headers, url + '/' + id)
  }
})

test('游客停留在首页，定时轮播自动出现并在到期时撤下', async ({ page, request }) => {
  test.setTimeout(75_000)
  const headers = await operator(request)
  const image = await uploadedImage(request, headers)
  const now = Date.parse((await feed(request)).serverTime)
  const start = new Date(now + 18_000).toISOString()
  const end = new Date(now + 30_000).toISOString()
  const body = { ...card('CHANNEL', 'MALL', image), layout: 'POSTER', imageAlt: '浏览商城本期海报', startsAt: start, endsAt: end }
  const saved = await request.post(base + '/' + CITY, { headers, data: { action: 'PUBLISH', content: body } })
  expect(saved.status()).toBe(201)
  const { id, state } = await saved.json()
  const path = base + '/' + CITY + '/' + id
  try {
    expect(state).toBe('SCHEDULED')
    const initial = page.waitForResponse(r => r.url().includes('/api/v1/home/carousel?cityCode=' + CITY))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/#/pages/home/index')
    const scheduled = await (await initial).json()
    expect(Date.parse(scheduled.nextChangeAt)).toBe(Date.parse(start))
    const slide = page.getByTestId('home-carousel-slide-' + id)
    await expect(slide).toHaveCount(0)
    await expect(slide).toHaveCount(1, { timeout: 25_000 })
    await expect(slide).toHaveAttribute('aria-label', body.imageAlt)
    await expect(slide.locator('.promotion-banner__copy')).toHaveCount(0)
    await expect(slide).toHaveCount(0, { timeout: 20_000 })
    expect((await (await request.get(path, { headers })).json()).state).toBe('EXPIRED')
  } finally { await offline(request, headers, path) }
})

test('筹备城市能推广全国商城，工作台对本地服务给出明确原因', async ({ request }) => {
  const city = psql("SELECT city_code FROM platform_city WHERE status='ACTIVE' AND service_status='PREPARING' ORDER BY city_code LIMIT 1")
  expect(city).toMatch(/^\d{6}$/)
  const headers = await operator(request)
  const search = async (type: string) => {
    const response = await request.get(base + '/targets', { headers, params: { cityCode: city, type } })
    expect(response.status()).toBe(200)
    return (await response.json()).items as Option[]
  }
  expect((await search('CHANNEL')).map(item => item.id).sort()).toEqual(['EXPERIENCE', 'MALL'])
  expect(await search('INSPECTION')).toEqual([])
  const content = card('CHANNEL', 'SERVICE', await uploadedImage(request, headers))
  const url = base + '/' + city
  const draft = await request.post(url, { headers, data: { action: 'DRAFT', content } })
  expect(draft.status()).toBe(201)
  const row = await draft.json()
  const path = url + '/' + row.id
  try {
    expect(row.issue).toContain('本市尚未开通本地服务')
    expect((await request.put(path, { headers, data: { action: 'PUBLISH', version: row.version, content } })).status()).toBe(422)
    const legacy = await request.get(API + '/api/v1/home/carousel', { params: { cityCode: city } })
    expect(legacy.status()).toBe(200)
    expect((await legacy.json()).items.every((item: {target: string}) => ['EXPERIENCE', 'MALL'].includes(item.target))).toBe(true)
  } finally {
    expect((await request.delete(path, { headers, params: { version: row.version } })).status()).toBe(204)
  }
})

// 按手机画布坐标核对，忽略桌面弹窗的位置和字体抗锯齿差异。
function phoneLayout(root: Element) {
  const origin = root.getBoundingClientRect()
  return ['.home-header__city-name', '.home-header__channel', '.home-header__search', '.home-header__scan',
    '.promotion-banner--first', '.promotion-banner--first .promotion-banner__title',
    '.promotion-banner--first .promotion-banner__action'].map(selector => {
    const rect = root.querySelector(selector)!.getBoundingClientRect()
    return [rect.x - origin.x, rect.y - origin.y, rect.width, rect.height].map(Math.round)
  })
}

test('轮播排期从旧入口打开，置顶、预览、取消置顶与下线分别生效', async ({ page, context, request }) => {
  test.setTimeout(120_000)
  const headers = await operator(request)
  const initial = (await feed(request)).items
  expect(initial.some(item => item.pinned)).toBe(false)
  const other = (await feed(request, '370100')).items
  const product = (await catalogue(request, headers, 'PRODUCT')).find(item => item.imageUrl)!
  const title = '轮播顺序核对 ' + randomUUID().slice(0, 6)
  const content = { ...card('PRODUCT', product.id, product.imageUrl!), title, endsAt: new Date(Date.now() + 3600000).toISOString() }
  const result = await request.post(base + '/' + CITY, { headers, data: { action: 'PUBLISH', content } })
  expect(result.status()).toBe(201)
  const { id } = await result.json()
  const path = base + '/' + CITY + '/' + id
  try {
    await signIn(page, '/content/features?cityCode=' + CITY + '&state=LIVE')
    await expect(page).toHaveURL(new RegExp('/home-carousel[?]cityCode=' + CITY + '&state=LIVE'))
    const row = page.locator('.el-table__row').filter({ hasText: title })
    const action = (name: string) => row.getByRole('button', { name, exact: true })
    const confirm = (name: string) => page.locator('.el-message-box').getByRole('button', { name, exact: true })
    const original = (await feed(request)).items
    await action('置顶').click()
    await expect(page.locator('.el-message-box')).toContainText('取消置顶后也不会自动恢复')
    await confirm('取消').click()
    expect((await feed(request)).items).toEqual(original)
    await action('置顶').click()
    await confirm('清除排期并置顶').click()
    await expect(row.getByText('已置顶')).toBeVisible()
    expect((await feed(request)).items[0]).toMatchObject({ id, pinned: true })
    expect((await feed(request, '370100')).items).toEqual(other)

    await page.getByRole('button', { name: '预览首页轮播' }).click()
    const preview = page.locator('.preview-screen')
    await expect(preview.locator('.promotion-banner__title')).toHaveText(title)
    await expect(preview.locator('.home-header__channel')).toHaveText(['推荐', '专业服务', '赛事研学'])
    await expect(preview.locator('.home-header__scan')).toBeVisible()
    await expect(page.locator('.preview-controls')).toContainText('第 1 张')
    for (const width of [360, 390, 430]) {
      await page.getByRole('radiogroup', { name: '预览屏宽' }).getByText(String(width), { exact: true }).click()
      // 等预览缩放完成，每档按客户首次打开首页时的第一张对照。
      await expect.poll(() => preview.evaluate(el => el.getBoundingClientRect().width)).toBe(width)
      const app = await context.newPage()
      await app.setViewportSize({ width, height: 844 })
      await app.goto('/#/pages/home/index?cityCode=' + CITY)
      await expect(app.getByTestId('home-carousel')).toHaveAttribute('data-current-slide', id)
      const banner = app.getByTestId('home-carousel-slide-' + id)
      await expect(banner.locator('.promotion-banner__title')).toHaveText(title)
      await expect.poll(() => app.locator('.home-page').evaluate(phoneLayout)).toEqual(await preview.evaluate(phoneLayout))
      await app.close()
    }
    await page.keyboard.press('Escape')

    await action('取消置顶').click()
    await confirm('确认取消置顶').click()
    await expect(action('置顶')).toBeVisible()
    expect((await feed(request)).items.map(item => item.id)).toEqual(original.map(item => item.id))
    const current = await (await request.get(path, { headers })).json()
    const draft = await request.put(path, { headers, data: {
      action: 'DRAFT', version: current.version, content: { ...current.live, title: '未发布的标题' },
    } })
    expect(draft.ok()).toBe(true)
    await page.reload()
    await expect(row).toContainText('有未发布的修改')
    await expect(action('置顶')).toHaveCount(0)
    await action('预览').click()
    await expect(preview.locator('.promotion-banner__title')).toHaveText(title)
    await page.keyboard.press('Escape')
    await action('下线').click()
    await confirm('确认下线').click()
    await expect(row).toHaveCount(0)
  } finally {
    await offline(request, headers, path)
    const stopped = await (await request.get(path, { headers })).json()
    if (stopped.state === 'OFFLINE' && stopped.deletable) {
      expect((await request.delete(path, { headers, params: { version: stopped.version } })).status()).toBe(204)
    }
  }
  expect((await feed(request)).items).toEqual(initial)
})

test('V2 固定首图同城互斥，草稿、版本恢复、跨城和下线互不污染', async ({ request }) => {
  const headers = await operator(request)
  const url = base + '/' + CITY
  const initial = await feed(request)
  const other = await feed(request, '370100')
  expect(initial.items.some(item => item.pinned)).toBe(false)
  const product = (await catalogue(request, headers, 'PRODUCT')).find(item => item.imageUrl)!
  const content = { ...card('PRODUCT', product.id, product.imageUrl!), pinned: true }
  const publish = () => request.post(url, { headers, data: { action: 'PUBLISH', content } })
  const results = await Promise.all([publish(), publish()])
  const created = await Promise.all(results.filter(r => r.status() === 201).map(r => r.json()))
  try {
    expect(results.map(r => r.status()).sort()).toEqual([201, 409])
    expect((await results.find(r => r.status() === 409)!.json()).code).toBe('OPS_PROMOTION_PINNED')
    const { id, version } = created[0]
    const path = url + '/' + id
    const live = (await feed(request)).items
    expect(live[0]).toMatchObject({ id, pinned: true, targetId: product.id })
    const edit = { ...content, title: '更新后的首图' }
    const draft = await request.put(path, { headers, data: { action: 'DRAFT', content: edit, version } })
    expect(draft.ok()).toBe(true)
    expect((await feed(request)).items).toEqual(live)
    const update = (version: number) => request.put(path, { headers, data: { action: 'PUBLISH', content: edit, version } })
    expect((await update(version)).status()).toBe(409)
    const next = await update((await draft.json()).version)
    expect(next.ok()).toBe(true)
    expect((await feed(request)).items[0].title).toBe(edit.title)
    const restore = await request.post(path + '/restore', {
      headers, data: { version: (await next.json()).version, revision: version },
    })
    expect(restore.ok()).toBe(true)
    expect((await feed(request)).items).toEqual(live)
    expect((await feed(request, '370100')).items).toEqual(other.items)
  } finally {
    for (const item of created) await offline(request, headers, url + '/' + item.id)
  }
  expect((await feed(request)).items).toEqual(initial.items)
})
