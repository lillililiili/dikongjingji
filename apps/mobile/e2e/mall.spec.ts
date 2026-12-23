import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type Page, type Route } from '@playwright/test'

// 商城频道与商品详情（只读）：类目、价格排序、分页、在售商家。
// 数据来自 dev 环境的示例商品（backend/.../db/development/mall）：东营有 12 件，另有 1 件只在济南、1 件已下架。
const visualOutput = resolve(__dirname, '../../../.planning/mall/visual')
const KIT_ID = 'c2000000-0000-4000-8000-000000000101'
const DOG_ID = 'c2000000-0000-4000-8000-000000000401'
const SURVEY_ID = 'c2000000-0000-4000-8000-000000000203'
const JINAN_ONLY_ID = 'c2000000-0000-4000-8000-000000000901'
const OFFLINE_ID = 'c2000000-0000-4000-8000-000000000902'

async function openHome(page: Page): Promise<void> {
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-page')).toBeVisible()
  await expect(page.getByTestId('home-city')).toContainText('东营')
}

async function openMallChannel(page: Page): Promise<void> {
  await page.goto('/#/pages/mall/index')
  await expect(page.getByTestId('mall-channel')).toBeVisible()
  await expect(page.locator('.mall-card').first()).toBeVisible()
}

async function openProduct(page: Page, productId: string, cityCode = '370500'): Promise<void> {
  await page.goto(
    `/?product=${productId}-${cityCode}#/pages/mall/product?productId=${productId}&cityCode=${cityCode}`,
  )
}

async function scrollToBottom(page: Page): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
}

// uni-app H5 does not look at scroll events for 350ms after it reports the bottom. This test changes
// the sort inside that window, so the framework never sees the page leave the bottom and would not
// report it a second time. A person cannot be that fast; the test waits the lock out and moves the
// page by one pixel so one "not at the bottom" event is seen.
async function leaveBottomThenScrollToBottom(page: Page): Promise<void> {
  await page.waitForTimeout(400)
  await page.evaluate(() => window.scrollTo(0, 1))
  await page.waitForTimeout(100)
  await scrollToBottom(page)
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
}

test.describe('商城频道', () => {
  test('MALL-000 商城旧链接打开独立商品列表', async ({ page }) => {
    await page.goto('/#/pages/mall/index')
    await expect(page.getByTestId('mall-channel')).toBeVisible()
    await expect(page.locator('.mall-card').first()).toBeVisible()
  })

  test('MALL-007 商品对比收到损坏的分享参数时仍能回到商城', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/#/pages/mall/compare?ids=%25&cityCode=370500')
    await expect(page.getByTestId('mall-compare-too-few')).toContainText('可对比的商品不足 2 件')
    await page.getByTestId('mall-compare-too-few').getByText('返回').click()
    await expect(page.getByTestId('mall-channel')).toBeVisible()
    expect(errors).toEqual([])
  })

  test('MALL-001 商品目录列出本城在售商品，滚到底加载下一页', async ({ page }) => {
    await openMallChannel(page)

    await expect(page.getByTestId('home-channel-placeholder')).toHaveCount(0)
    await expect(page.getByTestId('mall-category-all')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.mall-channel__category')).toHaveText([
      '全部',
      '机器人',
      '配件',
      '租赁',
      '课程',
      '无人机',
    ])
    await expect(page.locator('.mall-card')).toHaveCount(10)
    await expect(page.getByTestId('mall-catalog-search')).toBeVisible()

    await scrollToBottom(page)
    await expect(page.locator('.mall-card')).toHaveCount(12)
    await expect(page.getByTestId('mall-list-more')).toContainText('没有更多商品了')
    await expect(page.getByText('仅济南在售的示例机器人')).toHaveCount(0)
    await expect(page.getByText('已下架的示例无人机')).toHaveCount(0)
  })

  test('MALL-002 卡片按交易方式显示价格、商家数和主按钮', async ({ page }) => {
    await openMallChannel(page)

    const kit = page.getByTestId(`mall-product-${KIT_ID}`)
    await expect(kit.locator('.mall-card__amount')).toHaveText('¥1,299')
    await expect(kit.locator('.mall-card__unit')).toHaveText(['起'])
    await expect(kit.locator('.mall-card__sellers')).toHaveText('3 家在售')
    await expect(kit.locator('.mall-card__badge')).toHaveText('可线上体验')
    await expect(kit.locator('.mall-card__action')).toHaveText('立即购买')

    const dog = page.getByTestId(`mall-product-${DOG_ID}`)
    await expect(dog).toHaveAttribute('data-sale-mode', 'RENT')
    await expect(dog.locator('.mall-card__amount')).toHaveText('¥380')
    await expect(dog.locator('.mall-card__unit')).toHaveText(['/天', '起'])
    await expect(dog.locator('.mall-card__sellers')).toHaveText('租赁 · 2 家')
    await expect(dog.locator('.mall-card__rent')).toHaveText('租赁')
    await expect(dog.locator('.mall-card__action')).toHaveText('查看租赁')

    const survey = page.getByTestId(`mall-product-${SURVEY_ID}`)
    await expect(survey.locator('.mall-card__amount')).toHaveText('询价')
    await expect(survey.locator('.mall-card__unit')).toHaveCount(0)
    await expect(survey.locator('.mall-card__sellers')).toHaveText('3 家可询价')
  })

  test('MALL-003 类目页签筛选；课程类目为空时能回到全部', async ({ page }) => {
    await openMallChannel(page)

    await page.getByTestId('mall-category-robot').click()
    await expect(page.locator('.mall-card__name')).toHaveText([
      '编程机器人探索套装',
      '桌面六轴机械臂 教学版',
    ])

    await page.getByTestId('mall-category-rental').click()
    await expect(page.locator('.mall-card')).toHaveCount(4)
    await expect(page.locator('.mall-card__rent')).toHaveCount(4)

    // S5-5: the 课程 tab now lists the recorded courses (course-channel.spec covers it); go back with 全部.
    await page.getByTestId('mall-category-course').click()
    await expect(page.getByTestId('course-list')).toBeVisible()
    await page.getByTestId('mall-category-all').click()
    await expect(page.getByTestId('mall-category-all')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.mall-card')).toHaveCount(10)
  })

  test('MALL-004 价格可升序、降序，询价商品始终排最后', async ({ page }) => {
    await openMallChannel(page)

    await page.getByTestId('mall-sort-price').click()
    await expect(page.getByTestId('mall-sort-price')).toHaveAttribute('data-sort', 'PRICE_ASC')
    await expect(page.locator('.mall-card__name').first()).toHaveText('4K 航拍无人机 含飞手')
    await scrollToBottom(page)
    await expect(page.locator('.mall-card')).toHaveCount(12)
    await expect(page.locator('.mall-card__name').last()).toHaveText('行业测绘无人机')

    await page.getByTestId('mall-sort-price').click()
    await expect(page.getByTestId('mall-sort-price')).toHaveAttribute('data-sort', 'PRICE_DESC')
    await expect(page.locator('.mall-card__name').first()).toHaveText('桌面六轴机械臂 教学版')
    await leaveBottomThenScrollToBottom(page)
    await expect(page.locator('.mall-card')).toHaveCount(12)
    await expect(page.locator('.mall-card__name').last()).toHaveText('行业测绘无人机')

    await page.getByTestId('mall-sort-default').click()
    await expect(page.locator('.mall-card__name').first()).toHaveText('编程机器人探索套装')
  })

  test('MALL-005 类目链接打开原商城对应类目，列表允许继续切换', async ({ page }) => {
    await page.goto('/#/pages/mall/index?category=ROBOT')
    await expect(page.getByTestId('mall-category-robot')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.mall-card')).toHaveCount(2)
    await page.getByTestId('mall-category-course').click()
    await expect(page.getByTestId('course-list')).toBeVisible()
  })

  test('MALL-006 列表加载失败可重试', async ({ page }) => {
    let failing = true
    await page.route('**/api/v1/mall/products?**', (route: Route) =>
      failing ? route.abort('internetdisconnected') : route.continue())

    await page.goto('/#/pages/mall/index')
    await expect(page.getByTestId('mall-list-error')).toContainText('商品加载失败')

    failing = false
    await page.getByTestId('mall-list-retry').click()
    await expect(page.locator('.mall-card')).toHaveCount(10)
  })
})

// 从推荐页提交搜索后，在原商城列表操作关键词、筛选及排序。
test.describe('商城搜索与筛选', () => {
  const names = (page: Page) => page.locator('.mall-card__name')

  async function searchFromHome(page: Page, keyword: string): Promise<void> {
    await page.getByTestId('home-search-input').click()
    await expect(page.getByTestId('search-scope-product')).toHaveAttribute('aria-selected', 'true')
    const input = page.getByTestId('search-pre-input').locator('input')
    await input.fill(keyword)
    await input.press('Enter')
    await expect(page.getByTestId('mall-channel')).toBeVisible()
  }

  test('MALL-201 推荐页搜索直达商城按名称和简介搜，标签可单独移除', async ({ page }) => {
    await openHome(page)
    const requests: URL[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.pathname === '/api/v1/mall/products') requests.push(url)
    })

    await searchFromHome(page, '  无人机  ')
    await expect(page.getByTestId('mall-chip-keyword')).toContainText('“无人机”')
    await expect(names(page)).toHaveCount(7)
    expect(requests.at(-1)?.searchParams.get('keyword')).toBe('无人机')

    // 类目和搜索同时生效。
    await page.getByTestId('mall-category-rental').click()
    await expect(names(page)).toHaveText(['4K 航拍无人机 含飞手', '行业测绘无人机 RTK 版'])

    // 移除标签：搜索结束，搜索框回到占位词，类目保留。
    await page.getByTestId('mall-chip-keyword').click()
    await expect(page.getByTestId('mall-chips')).toHaveCount(0)
    await expect(names(page)).toHaveCount(4)
  })

  test('MALL-202 百分号按字面搜索，在商品结果页显示空状态', async ({ page }) => {
    await openHome(page)
    await searchFromHome(page, '%')
    await expect(page.getByTestId('mall-search-empty')).toBeVisible()
    await expect(page.getByTestId('mall-chip-keyword')).toContainText('%')
  })

  test('MALL-203 筛选面板：多选、按钮上的件数、应用后出标签和计数', async ({ page }) => {
    await openMallChannel(page)

    await page.getByTestId('mall-filter-open').click()
    await expect(page.getByTestId('mall-filter-sheet')).toBeVisible()
    await page.getByTestId('mall-filter-rent').click()
    await expect(page.getByTestId('mall-filter-rent')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('mall-filter-apply')).toHaveText('查看 4 件')
    await page.getByTestId('mall-filter-venue_display').click()
    await expect(page.getByTestId('mall-filter-apply')).toHaveText('查看 1 件')

    // 关闭不生效。
    await page.getByTestId('mall-filter-close').click()
    await expect(page.getByTestId('mall-chips')).toHaveCount(0)
    await expect(names(page)).toHaveCount(10)

    await page.getByTestId('mall-filter-open').click()
    await page.getByTestId('mall-filter-rent').click()
    await page.getByTestId('mall-filter-venue_display').click()
    await page.getByTestId('mall-filter-apply').click()
    await expect(page.getByTestId('mall-filter-sheet')).toHaveCount(0)
    await expect(names(page)).toHaveText(['四足智能巡检机器狗'])
    await expect(page.getByTestId('mall-filter-open')).toContainText('筛选 2')

    await page.getByTestId('mall-chip-experiencebadges-venue_display').click()
    await expect(names(page)).toHaveCount(4)
    await expect(page.getByTestId('mall-filter-open')).toContainText('筛选 1')

    // 再打开时面板里是当前已选的；重置清空。
    await page.getByTestId('mall-filter-open').click()
    await expect(page.getByTestId('mall-filter-rent')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('mall-filter-reset').click()
    await expect(page.getByTestId('mall-filter-rent')).toHaveAttribute('aria-pressed', 'false')
    await page.getByTestId('mall-filter-apply').click()
    await expect(names(page)).toHaveCount(10)
  })

  test('MALL-204 价格区间按最低标价筛，询价商品不出现；最低价高于最高价不能应用', async ({ page }) => {
    await openMallChannel(page)
    await page.getByTestId('mall-filter-open').click()
    const min = page.getByTestId('mall-filter-min-price').locator('input')
    const max = page.getByTestId('mall-filter-max-price').locator('input')

    await min.fill('500')
    await max.fill('100')
    await max.blur()
    await expect(page.getByTestId('mall-filter-range-error')).toBeVisible()
    await page.getByTestId('mall-filter-apply').click()
    await expect(page.getByTestId('mall-filter-sheet')).toBeVisible()

    await min.fill('4000')
    await max.fill('10000')
    await max.blur()
    await expect(page.getByTestId('mall-filter-apply')).toHaveText('查看 2 件')
    await page.getByTestId('mall-filter-apply').click()

    await expect(names(page)).toHaveText(['桌面六轴机械臂 教学版', '4K 航拍无人机 标准版'])
    await expect(page.getByTestId('mall-chip-price')).toContainText('¥4000–10000')
    await page.getByTestId('mall-chip-price').click()
    await expect(names(page)).toHaveCount(10)
  })

  test('MALL-205 搜索后筛选租赁商品，详情返回保留关键词与筛选', async ({ page }) => {
    await openHome(page)
    await searchFromHome(page, '无人机')
    await page.getByTestId('mall-filter-open').click()
    await page.getByTestId('mall-filter-rent').click()
    await page.getByTestId('mall-filter-apply').click()
    await expect(names(page)).toHaveCount(2)
    await page.locator('.mall-card').first().click()
    await expect(page.getByTestId('mall-product-name')).toBeVisible()
    await page.getByTestId('mall-product-back').click()
    await expect(page.getByTestId('mall-chip-keyword')).toContainText('无人机')
    await expect(page.getByTestId('mall-chip-salemodes-rent')).toBeVisible()
    await expect(names(page)).toHaveCount(2)
  })

  test('MALL-206 筛选面板在 320 宽不溢出，选项不折成竖排', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await openMallChannel(page)
    await page.getByTestId('mall-filter-open').click()
    await expect(page.getByTestId('mall-filter-sheet')).toBeVisible()

    await assertNoHorizontalOverflow(page)
    for (const code of ['online_experience', 'authorized_dealer', 'local_store']) {
      const box = await page.getByTestId(`mall-filter-${code}`).boundingBox()
      expect(box?.height ?? 99).toBeLessThanOrEqual(40)
    }
    await expect(page.getByTestId('mall-filter-apply')).toBeInViewport()
    mkdirSync(visualOutput, { recursive: true })
    await page.screenshot({ path: resolve(visualOutput, 'mall-filter-sheet-320.png') })
  })
})

test.describe('商品详情', () => {
  test('MALL-105 从商家主页返回时，商品已经下架则不能继续购买', async ({ page }) => {
    await openProduct(page, KIT_ID)
    await page.getByTestId('mall-product-merchant').click()
    await expect(page.getByTestId('mall-merchant-name')).toBeVisible()
    await page.route(`**/api/v1/mall/products/${KIT_ID}?**`, (route) =>
      route.fulfill({ status: 404, json: { code: 'MALL_PRODUCT_NOT_FOUND', message: '商品已下架' } }))
    await page.getByTestId('mall-merchant-back').click()
    await expect(page.getByTestId('mall-product-missing')).toBeVisible()
    await expect(page.getByTestId('mall-product-cart')).toHaveCount(0)
    await expect(page.getByTestId('mall-product-primary')).toHaveCount(0)
  })

  test('MALL-101 列表 → 详情 → 换商家 → 价格和销售方跟着变；购买入口打开规格与数量', async ({ page }) => {
    await openMallChannel(page)
    await page.getByTestId('mall-category-robot').click()
    await page.getByTestId(`mall-product-${KIT_ID}`).click()

    await expect(page.getByTestId('mall-product-name')).toHaveText('编程机器人探索套装')
    await expect(page).toHaveURL(new RegExp(`productId=${KIT_ID}.*cityCode=370500`))
    await expect(page.getByTestId('mall-product-price')).toHaveText('¥1,299')
    await expect(page.getByTestId('mall-product-shipping')).toHaveText('东营可买 · 包邮 · 48 小时内发货')
    await expect(page.getByTestId('mall-product-seller')).toContainText('示例机器人商家（厂家直营）')
    await expect(page.locator('.root-tab-bar')).toHaveCount(0)

    const offers = page.locator('.mall-product__offer')
    await expect(offers).toHaveCount(3)
    await expect(offers.nth(0)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.mall-product__offer-price')).toHaveText(['¥1,299', '¥1,350', '¥1,380'])

    await offers.nth(1).click()
    // The price card keeps the lowest price of all the merchants; the chosen one's price is on its card.
    await expect(page.getByTestId('mall-product-price')).toHaveText('¥1,299')
    await expect(page.getByTestId('mall-product-price-unit')).toHaveText('起')
    await expect(offers.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('mall-product-seller')).toContainText('示例教育装备代理（授权经销）')
    await expect(page.getByTestId('mall-product-shipping')).toHaveText('东营可买 · 包邮 · 交期 7 天')

    await expect(page.getByTestId('mall-product-specs')).toContainText('6 项')
    await expect(page.getByTestId('mall-product-specs')).toContainText('图形化 / Python')
    await expect(page.getByTestId('mall-product-pack')).toContainText('4 件')

    // 加入购物车和立即购买都先打开“规格与数量”（D 步起是真的，见 mall-cart.spec.ts）。
    const url = page.url()
    await page.getByTestId('mall-product-cart').click()
    await expect(page.getByTestId('mall-buy-sheet')).toBeVisible()
    await expect(page.getByTestId('mall-buy-sheet')).toContainText('示例教育装备代理（授权经销）')
    await page.getByTestId('mall-buy-close').click()
    await expect(page.getByTestId('mall-buy-sheet')).toHaveCount(0)
    await page.getByTestId('mall-product-chosen').click()
    await expect(page.getByTestId('mall-buy-add')).toBeVisible()
    await expect(page.getByTestId('mall-buy-now')).toBeVisible()
    await page.getByTestId('mall-buy-close').click()
    await expect(page.getByTestId('mall-product-primary')).toHaveText('立即购买')
    expect(page.url()).toBe(url)

    await page.getByTestId('mall-product-back').click()
    await expect(page.getByTestId('mall-channel')).toBeVisible()
    await expect(page.getByTestId('mall-category-robot')).toHaveAttribute('aria-pressed', 'true')
  })

  test('MALL-106 押金按选中的商家和规格展示，免押和未约定分开，日租金不变', async ({ page }) => {
    await page.route(`**/api/v1/mall/products/${DOG_ID}?**`, async route => {
      const response = await route.fetch()
      const product = await response.json()
      const base = product.offers.find((offer: { onlinePayment: boolean }) => offer.onlinePayment)
      const offers = [50050, 0, null].map((rentalDepositMinor, i) => ({
        ...base, offerId: 'offer-' + i, skuId: 'sku-' + i, skuName: '规格' + i, amountMinor: 18000,
        rentalDepositMinor, rentalMode: i === 1 ? 'DIRECT' : 'INQUIRY',
        merchant: i === 2 ? { ...base.merchant, organizationId: 'other', name: '另一家租赁商' } : base.merchant,
      }))
      await route.fulfill({ response, json: { ...product, offers } })
    })
    await openProduct(page, DOG_ID)
    const terms = page.getByTestId('mall-product-rental-terms')
    for (const [i, label] of [[0, '¥500.50/台'], [1, '免押'], [2, '未约定'], [0, '¥500.50/台']] as const) {
      await page.getByTestId('mall-offer-offer-' + i).click()
      await expect(terms.locator('.mall-product__term-tag')).toHaveText(label)
      await expect(page.getByTestId('mall-product-price')).toHaveText('¥180')
      await expect(page.getByTestId('mall-product-primary')).toHaveText(i === 1 ? '立即租赁' : '租赁询价')
    }
  })

  test('MALL-102 租赁询价和购买询价分开显示，不能加购物车，游客先登录再进询价单', async ({ page }) => {
    await openProduct(page, DOG_ID)
    await expect(page.getByTestId('mall-product-name')).toHaveText('四足智能巡检机器狗')
    await expect(page.getByTestId('mall-product-price')).toHaveText('¥380')
    await expect(page.getByTestId('mall-product-price-unit')).toHaveText('/天 起')
    await expect(page.getByTestId('mall-product')).toContainText('可租商家')
    await expect(page.getByTestId('mall-product-cart')).toHaveCount(0)
    await expect(page.getByTestId('mall-product-primary')).toHaveText('租赁询价')

    // Since F3 a rental product's 租赁询价 opens the rental inquiry form, which asks a guest to sign
    // in first and comes back to itself (e2e/rental.spec.ts covers the form).
    await page.getByTestId('mall-product-primary').click()
    await expect(page).toHaveURL(/pages\/service\/inspection\/login\?returnUrl=.*rental.*inquiry/)

    await openProduct(page, SURVEY_ID)
    await expect(page.getByTestId('mall-product-name')).toHaveText('行业测绘无人机')
    await expect(page.getByTestId('mall-product-price')).toHaveText('询价')
    await expect(page.locator('.mall-product__offer')).toHaveCount(3)
    await expect(page.getByTestId('mall-product-cart')).toHaveCount(0)
    await expect(page.getByTestId('mall-product-primary')).toHaveText('购买询价')
    // Since F4 an inquiry product first explains how its price is reached, and 购买询价 opens the
    // goods inquiry form, which asks a guest to sign in first and comes back to itself
    // (e2e/mall-inquiry.spec.ts covers the form).
    await expect(page.getByTestId('mall-product-inquiry-steps')).toContainText('询价怎么走')
    await expect(page.getByTestId('mall-product')).toContainText('可报价商家')
    await page.getByTestId('mall-product-primary').click()
    await expect(page).toHaveURL(/pages\/service\/inspection\/login\?returnUrl=.*mall.*inquiry/)
  })

  test('MALL-103 本城不卖、已下架、缺参数的链接都落到“商品不存在”，并能回商城', async ({ page }) => {
    for (const [productId, cityCode] of [
      [JINAN_ONLY_ID, '370500'],
      [OFFLINE_ID, '370500'],
      ['not-a-uuid', '370500'],
    ]) {
      await openProduct(page, productId, cityCode)
      await expect(page.getByTestId('mall-product-missing')).toContainText('商品不存在或本城暂不销售')
      await expect(page.getByTestId('mall-product-primary')).toHaveCount(0)
    }

    // The same product opens in the city that does sell it.
    await openProduct(page, JINAN_ONLY_ID, '370100')
    await expect(page.getByTestId('mall-product-name')).toHaveText('仅济南在售的示例机器人')

    await openProduct(page, OFFLINE_ID)
    await page.getByTestId('mall-product-to-channel').click()
    await expect(page.getByTestId('mall-channel')).toBeVisible()
  })

  test('MALL-104 详情加载失败可重试', async ({ page }) => {
    let failing = true
    await page.route(`**/api/v1/mall/products/${KIT_ID}?**`, (route: Route) =>
      failing ? route.abort('internetdisconnected') : route.continue())

    await openProduct(page, KIT_ID)
    await expect(page.getByTestId('mall-product-error')).toContainText('商品加载失败')

    failing = false
    await page.getByTestId('mall-product-retry').click()
    await expect(page.getByTestId('mall-product-name')).toHaveText('编程机器人探索套装')
  })
})

test('VIS-MALL 商城频道与商品详情在 320/375/430 无横向溢出并留存截图', async ({ page }) => {
  mkdirSync(visualOutput, { recursive: true })

  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await openMallChannel(page)
    await page.getByTestId('mall-category-all').click()
    await expect(page.locator('.mall-card').first()).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await page.screenshot({ path: resolve(visualOutput, `mall-channel-${width}.png`) })

    await page.getByTestId(`mall-product-${KIT_ID}`).click()
    await expect(page.getByTestId('mall-product-name')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await page.screenshot({ path: resolve(visualOutput, `mall-product-${width}.png`), fullPage: true })
    await page.getByTestId('mall-product-back').click()
    await expect(page.getByTestId('mall-channel')).toBeVisible()
  }
})
