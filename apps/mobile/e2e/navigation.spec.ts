import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type Page, type Response } from '@playwright/test'


const visualOutput = resolve(
  __dirname,
  '../../../.planning/nav-plan-c/visual',
)
const SERVICES_PATH = '/api/v1/inspection/services'
// The home page and M01 read the entry configuration; the list endpoint is M02's.
const PORTAL_PATH = '/api/v1/inspection/portal'

function responseTo(
  pathname: string,
  params: Record<string, string>,
): (response: Response) => boolean {
  return (response) => {
    const url = new URL(response.url())

    return (
      url.pathname === pathname &&
      Object.entries(params).every(
        ([key, value]) => url.searchParams.get(key) === value,
      )
    )
  }
}

const servicesResponse = (params: Record<string, string>) =>
  responseTo(SERVICES_PATH, params)
const portalResponse = (params: Record<string, string>) =>
  responseTo(PORTAL_PATH, params)

async function openHome(page: Page): Promise<void> {
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-page')).toBeVisible()
  await expect(page.getByTestId('home-city')).toContainText('东营')
}

// The inspection entry page is about one screen long since it follows the prototype. The
// scroll-position cases need a page that scrolls well past 300px, so they use a short screen.
const SHORT_SCREEN = { width: 390, height: 480 }

async function enterServiceChannel(page: Page): Promise<void> {
  await openHome(page)
  await page.getByTestId('home-channel-service').click()
  await expect(page.getByTestId('inspection-portal')).toBeVisible()
  await expect(page.getByTestId('portal-category-power')).toBeVisible()
}

async function expectRootBar(page: Page, activeTab: string): Promise<void> {
  const tab = page.getByTestId(`root-tab-${activeTab}`)
  await expect(tab).toBeVisible()
  await expect(tab).toHaveClass(/root-tab-bar__item--active/)
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(
    dimensions.clientWidth + 1,
  )
}

test.describe('底栏', () => {
  test('NAV-001 五个 Tab 顺序固定，切换后选中项跟随', async ({ page }) => {
    await openHome(page)

    await expect(
      page.locator('.root-tab-bar .root-tab-bar__label'),
    ).toHaveText(['首页', '发现', '商城', '购物车', '我的'])
    await expectRootBar(page, 'home')

    await page.getByTestId('root-tab-shop').click()
    await expectRootBar(page, 'shop')
    await page.getByTestId('floating-messages').click()
    await expect(page.getByTestId('message-page')).toBeVisible()
    await expect(page.locator('.root-tab-bar')).toHaveCount(0)
    await page.getByTestId('message-back').click()
    await expectRootBar(page, 'shop')

    await page.getByTestId('root-tab-cart').click()
    await expect(page.getByTestId('cart-page')).toBeVisible()
    await expectRootBar(page, 'cart')

    await page.getByTestId('root-tab-discover').click()
    await expect(page.getByTestId('discover-page')).toBeVisible()
    await expectRootBar(page, 'discover')

    await page.getByTestId('root-tab-mine').click()
    await expect(page.getByTestId('mine-page')).toBeVisible()
    await expectRootBar(page, 'mine')

    await page.getByTestId('root-tab-home').click()
    await expectRootBar(page, 'home')
  })

  test('NAV-002 高 60px、五格等宽、选中色正确，原生栏不显示', async ({ page }) => {
    await openHome(page)

    const bar = await page.locator('.root-tab-bar').boundingBox()
    expect(bar?.height).toBe(60)

    const widths = await page
      .locator('.root-tab-bar__item')
      .evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect().width),
      )
    expect(widths).toHaveLength(5)
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1)
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(44)

    const itemHeight = await page
      .getByTestId('root-tab-home')
      .evaluate((item) => item.getBoundingClientRect().height)
    expect(itemHeight).toBeGreaterThanOrEqual(44)

    await expect(page.getByTestId('root-tab-home')).toHaveCSS(
      'color',
      'rgb(255, 106, 0)',
    )
    await expect(page.getByTestId('root-tab-mine')).toHaveCSS(
      'color',
      'rgb(115, 128, 150)',
    )
    await expect(page.locator('uni-tabbar .uni-tabbar')).toBeHidden()
  })

  test('NAV-003 在首页再点“首页”滚回顶部', async ({ page }) => {
    await page.setViewportSize(SHORT_SCREEN)
    await enterServiceChannel(page)
    await page.evaluate(() => window.scrollTo(0, 200))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(200)

    await page.getByTestId('root-tab-home').click()

    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  })

  test('NAV-004 二级页不显示底栏', async ({ page }) => {
    await enterServiceChannel(page)
    await page.getByTestId('portal-view-all').click()
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()

    await expect(page.locator('.root-tab-bar:visible')).toHaveCount(0)
    await expect(page.locator('uni-tabbar .uni-tabbar')).toBeHidden()

    await page
      .locator('[data-testid^="catalog-service-"]')
      .first()
      .click()
    await expect(page).toHaveURL(/pages\/service\/inspection\/detail/)
    await expect(page.locator('.root-tab-bar:visible')).toHaveCount(0)
  })
})

test.describe('首页频道', () => {
  test('NAV-005 三个频道按序显示，冷启动停在推荐', async ({ page }) => {
    await openHome(page)

    await expect(page.locator('.home-header__channel')).toHaveText([
      '推荐',
      '专业服务',
      '赛事研学',
    ])
    await expect(page.getByTestId('home-channel-experience')).toHaveCount(0)
    await expect(page.getByTestId('home-channel-recommend')).toHaveClass(
      /home-header__channel--active/,
    )
  })

  test('NAV-006 切频道换占位词和内容，底栏停在首页', async ({ page }) => {
    await openHome(page)
    const placeholder = page.getByTestId('home-search-input')
    await expect(placeholder).toContainText('搜索无人机、机器人、配件')

    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await expect(placeholder).toContainText('搜索无人机巡检、航拍或服务场景')
    await expect(placeholder.locator('input')).toHaveCount(0)
    await expectRootBar(page, 'home')

    await page.getByTestId('home-channel-activity').click()
    await expect(page.getByTestId('activity-channel')).toBeVisible()
    await expect(page.getByTestId('inspection-portal')).toBeHidden()
    await expect(placeholder).toContainText('搜索赛事、活动或研学')
    await expectRootBar(page, 'home')

    await expect(placeholder.locator('input')).toHaveCount(0)
    await expect(page.getByTestId('home-channel-mall')).toHaveCount(0)
  })

  test('NAV-007 选中靠前的频道时频道行不跳动', async ({ page }) => {
    await openHome(page)

    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()

    await expect(page.getByTestId('home-channel-recommend')).toBeInViewport()
  })

  test('NAV-008 切到其他 Tab 再回来，频道保持不变', async ({ page }) => {
    await enterServiceChannel(page)

    await page.getByTestId('root-tab-mine').click()
    await expect(page.getByTestId('mine-page')).toBeVisible()
    await page.getByTestId('root-tab-home').click()

    await expect(page.getByTestId('home-channel-service')).toHaveClass(
      /home-header__channel--active/,
    )
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
  })

  test('NAV-009 预览构建里赛事研学的搜索进搜索页（活动范围），扫一扫进扫码页', async ({ page }) => {
    await openHome(page)
    await page.getByTestId('home-channel-activity').click()

    await page.getByTestId('home-search-submit').click()
    await expect(page).toHaveURL(/pages\/search\/index\?scope=ACTIVITY/)
    await page.getByTestId('search-pre-back').click()
    await expect(page.getByTestId('home-channel-activity')).toHaveClass(/home-header__channel--active/)

    await page.getByTestId('home-scan').click()
    await expect(page).toHaveURL(/pages\/scan\/index$/)
    await expect(page.getByTestId('scan-page')).toBeVisible()
  })

  test('NAV-010 从首页切换城市后两个频道都按新城市加载', async ({ page }) => {
    await enterServiceChannel(page)
    await page.getByTestId('home-city').click()
    await expect(page.locator('.city-sheet')).toBeVisible()

    const reloaded = page.waitForResponse(
      portalResponse({ cityCode: '370100' }),
    )
    await page.locator('.city-sheet__city', { hasText: '济南市' }).first().click()
    await reloaded

    await expect(page.locator('.city-sheet')).toHaveCount(0)
    await expect(page.getByTestId('home-city')).toContainText('济南')

    await page.getByTestId('root-tab-mine').click()
    await page.getByTestId('root-tab-home').click()
    await expect(page.getByTestId('home-city')).toContainText('济南')
  })
})

test.describe('巡检入口', () => {
  test('GOLD-001 首页频道“专业服务” → 巡检 → 场景 → 目录 → 返回', async ({
    page,
  }) => {
    await openHome(page)

    const portalLoaded = page.waitForResponse(
      portalResponse({ cityCode: '370500' }),
    )
    await page.getByTestId('home-channel-service').click()
    expect((await portalLoaded).status()).toBe(200)

    await expect(page.getByTestId('service-type-inspection')).toHaveClass(
      /service-channel__type--active/,
    )
    await expect(page.getByTestId('inspection-portal')).toBeVisible()

    const catalogLoaded = page.waitForResponse(
      servicesResponse({ cityCode: '370500', categoryCode: 'POWER' }),
    )
    await page.getByTestId('portal-category-power').click()
    expect((await catalogLoaded).status()).toBe(200)

    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
    await expect(page.getByTestId('catalog-category-power')).toHaveAttribute('aria-pressed', 'true')
    await expect(
      page.locator('[data-testid^="catalog-service-"]').first(),
    ).toBeVisible()

    await page.getByTestId('catalog-back').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await expect(page.getByTestId('home-channel-service')).toHaveClass(
      /home-header__channel--active/,
    )
    await expectRootBar(page, 'home')
  })

  test('GOLD-002 首页专业服务页签 → 查看全部巡检服务 → 目录内搜索', async ({
    page,
  }) => {
    await openHome(page)
    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await expect(page.getByTestId('home-channel-service')).toHaveClass(
      /home-header__channel--active/,
    )

    await page.getByTestId('portal-view-all').click()
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
    await expect(page).toHaveURL(/cityCode=370500/)
    const input = page.getByTestId('catalog-search-input').locator('input')
    await input.fill(' 电力 ')
    const searched = page.waitForResponse(servicesResponse({ cityCode: '370500', keyword: '电力' }))
    await input.press('Enter')
    expect((await searched).status()).toBe(200)
    await expect(input).toHaveValue('电力')
  })

  test('GOLD-003 首页专业服务页签直达频道', async ({ page }) => {
    await openHome(page)
    await page.getByTestId('home-channel-service').click()

    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await expect(page.getByTestId('home-channel-service')).toHaveClass(
      /home-header__channel--active/,
    )
  })

  test('NAV-011 从目录返回后保留频道内滚动位置', async ({ page }) => {
    await page.setViewportSize(SHORT_SCREEN)
    await enterServiceChannel(page)
    await expect(page.getByTestId('portal-view-all')).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 300))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300)

    await page.getByTestId('portal-view-all').click()
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
    await page.getByTestId('catalog-back').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()

    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300)
  })

  test('NAV-012 切频道不串滚动位置', async ({ page }) => {
    await page.setViewportSize(SHORT_SCREEN)
    await enterServiceChannel(page)
    // The header scrolls with the page. Tap the part that is still on screen without
    // Playwright scrolling an offscreen tab into view and changing the position being tested.
    await page.evaluate(() => window.scrollTo(0, 12))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(12)

    // Every channel has content now; a channel opened for the first time starts at the top.
    const next = await page.getByTestId('home-channel-activity').boundingBox()
    if (!next) throw new Error('赛事研学入口不可见')
    const bottom = next.y + next.height
    expect(bottom).toBeGreaterThan(0)
    await page.mouse.click(next.x + next.width / 2, (Math.max(0, next.y) + bottom) / 2)
    await expect(page.getByTestId('activity-channel')).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)

    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(12)
  })

  test('NAV-SCROLL 滚动后同一帧切换频道，返回保留实际浏览位置', async ({ page }) => {
    await page.setViewportSize(SHORT_SCREEN)
    await enterServiceChannel(page)
    await expect(page.getByTestId('portal-view-all')).toBeVisible()
    await page.getByTestId('home-channel-activity').evaluate((button: HTMLElement) => {
      window.scrollTo(0, 300)
      if (window.scrollY !== 300) throw new Error('巡检内容尚不足一屏')
      button.click()
    })
    await expect(page.getByTestId('activity-channel')).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await page.getByTestId('home-channel-service').click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300)
  })

  test('NAV-013 频道来回切换不重复请求 M01 数据', async ({ page }) => {
    await enterServiceChannel(page)
    let reloads = 0
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === PORTAL_PATH) reloads += 1
    })

    await page.getByTestId('home-channel-activity').click()
    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await page.waitForTimeout(300)

    expect(reloads).toBe(0)
  })

  test('NAV-014 M01 首次加载失败后可重试', async ({ page }) => {
    await openHome(page)
    let offline = true
    await page.route(`**${PORTAL_PATH}?**`, async (route) => {
      if (offline) {
        await route.abort('internetdisconnected')
        return
      }
      await route.continue()
    })

    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('portal-retry')).toBeVisible()

    offline = false
    await page.getByTestId('portal-retry').click()
    await expect(page.getByTestId('portal-category-power')).toBeVisible()
  })
})

test.describe('推荐频道', () => {
  // NAV-018 (Banner 按钮不带走未提交的搜索词) moved to public-build.spec.ts as PUB-006:
  // preview builds show the carousel in the banner's place, public builds still show the banner.

  test('NAV-020 从巡检返回推荐后可切换商品类目并进入详情', async ({ page }) => {
    await page.goto('/#/pages/service/index')
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await page.getByTestId('home-channel-recommend').click()
    await page.getByTestId('root-tab-shop').click()
    await page.getByTestId('home-feed-tab-ROBOT').click()
    await page.locator('[data-testid^="home-feed-product-"]').first().click()
    await expect(page.getByTestId('mall-product-name')).toBeVisible()
  })

  test('NAV-019 商品接口异常时仍可从顶部进入赛事研学', async ({ page }) => {
    await page.route('**/api/v1/mall/products?**', route => route.abort('internetdisconnected'))
    await page.goto('/#/pages/home/index')
    await expect(page.getByTestId('home-feed-retry')).toBeVisible()
    await page.getByTestId('home-channel-activity').click()
    await expect(page.getByTestId('activity-channel')).toBeVisible()
  })
})

test.describe('旧路由', () => {
  for (const route of [
    '/pages/service/index',
    '/pages/service/inspection/index',
  ]) {
    test(`NAV-015 ${route} 重定向到首页“专业服务”频道`, async ({ page }) => {
      await page.goto(`/#${route}`)

      await expect(page.getByTestId('home-page')).toBeVisible()
      await expect(page.getByTestId('home-channel-service')).toHaveClass(
        /home-header__channel--active/,
      )
      await expect(page.getByTestId('inspection-portal')).toBeVisible()
      await expectRootBar(page, 'home')
    })
  }

  test('NAV-016 深链进入目录后返回落到首页频道', async ({ page }) => {
    await page.goto(
      '/#/pages/service/inspection/catalog?cityCode=370500&categoryCode=POWER',
    )
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()

    await page.getByTestId('catalog-back').click()

    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await expect(page.getByTestId('home-channel-service')).toHaveClass(
      /home-header__channel--active/,
    )
  })

  test('NAV-021 定位期间可以进入服务搜索，返回后巡检入口按已确定的城市加载', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        value: {
          getCurrentPosition: (
            _success: unknown,
            failure: (error: { code: number; message: string }) => void,
          ) => {
            setTimeout(() => failure({ code: 1, message: 'denied' }), 2000)
          },
        },
      })
    })
    await page.goto('/#/pages/service/index')

    await expect(page.getByTestId('home-city-pending')).toBeVisible()
    await expect(page.getByTestId('portal-retry')).toHaveCount(0)
    await page.getByTestId('home-search-submit').click()
    await expect(page).toHaveURL(/pages\/search\/index\?scope=SERVICE$/)
    await page.getByTestId('search-pre-back').click()

    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await expect(page.getByTestId('portal-category-power')).toBeVisible()
    await expect(page.getByTestId('home-city')).toContainText('东营')
  })
})

test.describe('专业服务子类型', () => {
  test('NAV-022 航拍页签从统一搜索返回后仍在航拍，离开专业服务频道再进入回到巡检', async ({ page }) => {
    await enterServiceChannel(page)
    const placeholder = page.getByTestId('home-search-input')

    await page.getByTestId('service-type-aerial').click()
    await expect(page.getByTestId('service-entry-aerial')).toBeVisible()
    // 发布需求 opens the demand form with the type picked (F1, preview builds); a guest signs in
    // first and comes back to it. demand.spec.ts follows the form itself.
    await page.getByTestId('service-entry-publish').click()
    await expect(page).toHaveURL(/login\?returnUrl=.*demand.*publish.*AERIAL/)
    await page.goBack()
    await expect(page.getByTestId('service-type-aerial')).toHaveClass(/service-channel__type--active/)
    await page.getByTestId('home-search-submit').click()
    await expect(page).toHaveURL(/pages\/search\/index\?scope=SERVICE$/)
    await expect(page.getByTestId('search-scope-service')).toHaveAttribute('aria-selected', 'true')
    await page.getByTestId('search-pre-back').click()
    await expect(page.getByTestId('service-type-aerial')).toHaveClass(/service-channel__type--active/)
    await expect(page.getByTestId('service-entry-aerial')).toBeVisible()

    await page.getByTestId('service-type-survey').click()
    await expect(page.getByTestId('service-entry-survey')).toBeVisible()

    await page.getByTestId('home-channel-recommend').click()
    await expect(placeholder).toContainText('搜索无人机、机器人、配件')

    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('service-type-inspection')).toHaveClass(
      /service-channel__type--active/,
    )
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
  })
})

test.describe('M02 回归', () => {
  test('REG-001 目录的筛选与城市面板不受底栏移除影响', async ({ page }) => {
    await enterServiceChannel(page)
    await page.getByTestId('portal-category-power').click()
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()

    await page.getByTestId('catalog-filter-open').click()
    await expect(page.getByTestId('catalog-filter-close')).toBeVisible()
    await page.getByTestId('catalog-filter-close').click()

    await page.getByTestId('catalog-city-select').click()
    await expect(page.locator('.city-sheet')).toBeVisible()
  })

  test('REG-002 目录最后一张卡片不被遮挡', async ({ page }) => {
    await enterServiceChannel(page)
    await page.getByTestId('portal-category-power').click()
    const lastCard = page.locator('[data-testid^="catalog-service-"]').last()
    await expect(lastCard).toBeVisible()
    await lastCard.scrollIntoViewIfNeeded()

    await expect(lastCard).toBeInViewport({ ratio: 1 })
  })
})

test('VIS-001 320/375/430 视口无横向溢出并留存截图', async ({ page }) => {
  mkdirSync(visualOutput, { recursive: true })

  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await openHome(page)
    await page.getByTestId('home-channel-recommend').click()
    await expect(page.getByTestId('home-product-feed')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await page.screenshot({
      path: resolve(visualOutput, `home-recommend-${width}.png`),
    })

    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('portal-category-power')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await page.screenshot({
      path: resolve(visualOutput, `home-service-${width}.png`),
    })

    await page.getByTestId('portal-category-power').click()
    await expect(page.getByTestId('inspection-catalog')).toBeVisible()
    await expect(
      page.locator('[data-testid^="catalog-service-"]').first(),
    ).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await page.screenshot({
      path: resolve(visualOutput, `catalog-${width}.png`),
    })
  }
})
