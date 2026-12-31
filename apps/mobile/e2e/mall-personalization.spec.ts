import { expect, test } from '@playwright/test'
import { openSignedIn } from './support/account-fixtures'
import { testApi } from './support/test-stack'
import { apiLogin, BUYER } from './support/trade-fixtures'

const products = testApi + '/api/v1/mall/products?cityCode=370500'
const personal = testApi + '/api/v1/mall/recommendations'
const query = { cityCode: '370500', shelf: 'CITY', page: 1, size: 10, viewed: [], searched: [] }
type Item = { productId: string; category: string; name: string }

test('HOME-P01 游客推荐首屏避开本地四件，分页顺序稳定，账号接口需要登录', async ({ request }) => {
  const catalog = await (await request.get(products + '&shelf=CITY&size=50')).json()
  const local = await (await request.get(products + '&shelf=LOCAL&size=4')).json()
  const feed = products + '&shelf=CITY&sort=RECOMMENDED'
  const response = await request.get(feed + '&size=50')
  expect(response.status()).toBe(200)
  const ranked = await response.json()
  const ids = (items: Item[]) => items.map(item => item.productId)
  expect(ranked.total).toBe(catalog.total)
  expect(new Set(ids(ranked.items))).toEqual(new Set(ids(catalog.items)))
  const shown = new Set(ids(local.items))
  expect(ids(ranked.items.slice(0, 4)).every(id => !shown.has(id))).toBe(true)
  const first = await (await request.get(feed + '&page=1&size=4')).json()
  const second = await (await request.get(feed + '&page=2&size=4')).json()
  expect(ids([...first.items, ...second.items])).toEqual(ids(ranked.items.slice(0, 8)))
  expect((await request.get(products + '&shelf=LOCAL&sort=RECOMMENDED')).status()).toBe(400)
  expect((await request.post(personal, { data: query })).status()).toBe(401)
})

test('HOME-P02 登录用户的浏览和搜索影响全量排序，访客排序不受影响', async ({ request }) => {
  const session = await apiLogin(request, BUYER)
  if (!session) throw new Error('测试账号不能登录')
  const cold = products + '&shelf=CITY&sort=RECOMMENDED&size=50'
  const before = await (await request.get(cold)).json()
  const local = await (await request.get(products + '&shelf=LOCAL&size=4')).json()
  const candidate = [...before.items].reverse().find((item: Item) =>
    !local.items.some((row: Item) => row.productId === item.productId))
  expect(candidate).toBeDefined()
  const response = await request.post(personal, {
    headers: session.headers, data: { ...query, viewed: [candidate.productId], searched: [candidate.productId] },
  })
  expect(response.status()).toBe(200)
  expect(response.headers()['cache-control']).toContain('no-store')
  const ranked = await response.json()
  expect(ranked.items[0].productId).toBe(candidate.productId)
  expect(ranked.total).toBe(before.total)
  const shown = local.items[0].productId
  const repeat = await request.post(personal, {
    headers: session.headers, data: { ...query, viewed: [shown], searched: [shown] },
  })
  const repeated = (await repeat.json()).items.map((item: Item) => item.productId)
  expect(repeated.indexOf(shown)).toBeGreaterThanOrEqual(4)
  expect(repeated.filter((id: string) => id === shown)).toHaveLength(1)
  expect(await (await request.get(cold)).json()).toEqual(before)
  expect((await request.post(personal, { headers: session.headers, data: { ...query, viewed: Array(21).fill(candidate.productId) } })).status()).toBe(400)
  const engagedRes = await request.post(personal, {
    headers: session.headers, data: { ...query, engaged: [candidate.productId] },
  })
  expect(engagedRes.status()).toBe(200)
  expect((await engagedRes.json()).items[0].productId).toBe(candidate.productId)
})

test('HOME-P03 看详情和搜商品会更新推荐，关闭开关后不再发送偏好', async ({ page, request }, testInfo) => {
  const session = await apiLogin(request, BUYER)
  if (!session) throw new Error('测试账号不能登录')
  const sent: { viewed: string[]; searched: string[] }[] = []
  page.on('request', req => {
    if (req.url() === personal && req.method() === 'POST') sent.push(req.postDataJSON())
  })
  await openSignedIn(page, session.token, '/pages/home/index')
  const cards = page.locator('[data-testid^="home-feed-product-"]')
  await expect(cards.first()).toBeVisible()
  expect(sent.at(-1)).toMatchObject({ viewed: [], searched: [] })
  const viewed = (await cards.first().getAttribute('data-testid'))!.slice('home-feed-product-'.length)
  // 误触秒退（<3秒且无交互）不记入有效浏览
  await cards.first().click()
  await expect(page.getByTestId('mall-product-name')).toBeVisible()
  await page.getByTestId('mall-product-back').click()
  await expect(cards.first()).toBeVisible()
  expect(sent.at(-1)?.viewed).toEqual([])
  // 停留满3秒记入有效浏览
  await cards.first().click()
  await expect(page.getByTestId('mall-product-name')).toBeVisible()
  await page.waitForTimeout(3100)
  await page.getByTestId('mall-product-back').click()
  await expect.poll(() => sent.at(-1)?.viewed).toContain(viewed)
  await page.getByTestId('home-search-input').click()
  await page.getByTestId('search-pre-input').locator('input').fill('无人机')
  await page.getByTestId('search-pre-submit').click()
  await expect(page.locator('.mall-card').first()).toBeVisible()
  await page.getByTestId('mall-catalog-back').click()
  const searchedFeed = page.waitForResponse(res => res.url() === personal && res.request().method() === 'POST'
    && res.request().postDataJSON().searched.length > 0 && res.ok())
  await page.getByTestId('search-pre-back').click()
  const updated = await (await searchedFeed).json()
  expect(Object.keys(sent.at(-1)!).sort()).toEqual(Object.keys(query).sort())
  await expect.poll(() => cards.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-testid'))))
    .toEqual(updated.items.map((item: Item) => 'home-feed-product-' + item.productId))
  const capture = async (id: string, file: string) => {
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 812 })
      await page.getByTestId(id).evaluate(el => el.scrollIntoView({ block: 'center' }))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
      await page.screenshot({ path: testInfo.outputPath(file + '-' + width + '.png') })
    }
  }
  await capture('home-product-feed', 'home')
  const beforeFilter = sent.length
  const robots = page.waitForResponse(res => res.url().includes('/api/v1/mall/products?')
    && new URL(res.url()).searchParams.get('category') === 'ROBOT' && res.ok())
  await page.getByTestId('shortcut-robot').click()
  expect(new URL((await robots).url()).searchParams.has('sort')).toBe(false)
  expect(sent).toHaveLength(beforeFilter)
  await page.goto('/?prefs=1#/pages/mine/settings')
  const toggle = page.getByTestId('settings-switch-recommendations')
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await capture('settings-switch-recommendations', 'privacy')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  const count = sent.length
  const publicFeed = page.waitForResponse(res => res.url().includes('/api/v1/mall/products?')
    && new URL(res.url()).searchParams.get('sort') === 'RECOMMENDED' && res.ok())
  await page.goto('/?cold=1#/pages/home/index')
  await publicFeed
  await expect(cards.first()).toBeVisible()
  expect(sent).toHaveLength(count)
  await page.goto('/?prefs=2#/pages/mine/settings')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await page.goto('/?resume=1#/pages/home/index')
  await expect(cards.first()).toBeVisible()
  expect(sent.length).toBeGreaterThan(count)
  expect(sent.at(-1)).toMatchObject({ viewed: [], searched: [] })
})

test('HOME-P04 首页分类按无人机优先排列，连续露面4次未点击自动发送疲劳降权换新', async ({ page, request }) => {
  const session = await apiLogin(request, BUYER)
  if (!session) throw new Error('测试账号不能登录')
  const sent: { skipped?: string[] }[] = []
  page.on('request', req => {
    if (req.url() === personal && req.method() === 'POST') sent.push(req.postDataJSON())
  })
  await openSignedIn(page, session.token, '/pages/home/index')
  await expect(page.locator('[data-testid^="shortcut-"]')).toHaveText([
    '选无人机', '租设备', '发布需求', '保险服务', '机器人', '配件耗材', '在线课程', '会员服务',
  ])
  const cards = page.locator('[data-testid^="home-feed-product-"]')
  await expect(cards.first()).toBeVisible()
  const topFirst = (await cards.first().getAttribute('data-testid'))!.slice('home-feed-product-'.length)
  for (let round = 2; round <= 4; round++) {
    const res = page.waitForResponse(r => r.url() === personal && r.request().method() === 'POST' && r.ok())
    await page.goto(`/?round=${round}#/pages/home/index`)
    await res
    await expect(cards.first()).toBeVisible()
  }
  expect(sent.at(-1)?.skipped).toBeUndefined()
  const fifth = page.waitForResponse(r => r.url() === personal && r.request().method() === 'POST' && r.ok())
  await page.goto('/?round=5#/pages/home/index')
  await fifth
  await expect(cards.first()).toBeVisible()
  expect(sent.at(-1)?.skipped).toContain(topFirst)
})

test('HOME-P05 商品页点体验场馆与发现页深读关联文章均同步至猜你喜欢排序', async ({ page, request }) => {
  const session = await apiLogin(request, BUYER)
  if (!session) throw new Error('测试账号不能登录')
  const kit = 'c2000000-0000-4000-8000-000000000101'
  const robotDog = 'c2000000-0000-4000-8000-000000000401'
  const caseDogArticle = 'f3000000-0000-4000-8000-000000000001'
  const sent: { viewed: string[]; engaged?: string[] }[] = []
  page.on('request', req => {
    if (req.url() === personal && req.method() === 'POST') sent.push(req.postDataJSON())
  })
  // 1. 商品详情点击“商品体验（看演示/预约到馆）”立即记录 engaged 高意向（即使未满3秒跳走也不丢）
  await openSignedIn(page, session.token, `/pages/mall/product?productId=${kit}&cityCode=370500`)
  await expect(page.getByTestId('product-try-first-VENUE')).toBeVisible()
  await page.getByTestId('product-try-first-VENUE').click()
  const afterTry = page.waitForResponse(r => r.url() === personal && r.request().method() === 'POST' && r.ok())
  await page.goto('/?afterTry=1#/pages/home/index')
  await afterTry
  expect(sent.at(-1)?.engaged).toContain(kit)

  // 2. 发现页打开关联了机器狗的图文停留满3秒，关联商品自动进入 viewed 并带动机器人前移
  await page.goto(`/?article=1#/pages/content/article?articleId=${caseDogArticle}&cityCode=370500`)
  await expect(page.getByTestId('content-article-title')).toBeVisible()
  await page.waitForTimeout(3100)
  const afterArticle = page.waitForResponse(r => r.url() === personal && r.request().method() === 'POST' && r.ok())
  await page.goto('/?afterArticle=1#/pages/home/index')
  await afterArticle
  expect(sent.at(-1)?.viewed).toContain(robotDog)
})
