import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { swipeCarouselOnce, swipeCarouselTo } from './support/home-carousel'

// Home revamp from the 2026-11-14 revised prototype: carousel, channel names and entry points.
const visualOutput = resolve(__dirname, '../../../.runtime/shopping-qa-visual')

type Slide = { id: string; targetType: string; targetId: string }

async function openCarousel(page: Page): Promise<Slide[]> {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/home/carousel' && r.ok())
  await openHome(page)
  const { items } = await (await response).json() as { items: Slide[] }
  expect(items.length).toBeGreaterThan(1)
  return items
}

async function expectSlideDestination(page: Page, slide: Slide): Promise<void> {
  if (slide.targetType === 'CATEGORY' || (slide.targetType === 'CHANNEL' && slide.targetId === 'MALL')) {
    await expect(page.getByTestId('mall-channel')).toBeVisible()
    return
  }
  if (slide.targetType === 'CHANNEL') {
    const channel = slide.targetId === 'EXPERIENCE' ? 'activity' : slide.targetId.toLowerCase()
    await expect(page.getByTestId('home-channel-' + channel)).toHaveClass(/home-header__channel--active/)
    if (slide.targetId === 'EXPERIENCE') await expect(page.getByTestId('venue-channel')).toBeVisible()
  } else {
    await expect(page).toHaveURL(url => url.hash.includes(slide.targetId) && url.hash.includes('cityCode=370500'))
  }
}

async function openHome(page: Page): Promise<void> {
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-page')).toBeVisible()
  await expect(page.getByTestId('home-carousel')).toBeVisible()
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
}

test.describe('首页改版', () => {
  test('HOME-001 首页显示三个频道，赛事研学默认进入活动报名', async ({ page }) => {
    await openHome(page)

    await expect(page.locator('.home-header__channel')).toHaveText([
      '推荐',
      '专业服务',
      '赛事研学',
    ])
    await expect(page.getByTestId('home-search-input')).toContainText(
      '搜索无人机、机器人、配件',
    )

    // Every channel has its own content now, so no placeholder is left.
    await page.getByTestId('home-channel-activity').click()
    await expect(page.getByTestId('activity-channel')).toBeVisible()
    await expect(page.getByTestId('activity-section-venues')).toHaveText('场馆预约')
    await expect(page.getByTestId('home-channel-placeholder')).toHaveCount(0)
    await expect(page.getByTestId('home-channel-mall')).toHaveCount(0)
  })

  test.describe('轮播只靠左右滑动', () => {
    test.use({ reducedMotion: 'reduce' })

    test('HOME-002 按后台发布顺序滑动所有轮播并回到第一张，下方不显示控制按钮', async ({ page }) => {
      const slides = await openCarousel(page)
      const carousel = page.getByTestId('home-carousel')

      await expect(carousel.locator('swiper-item, uni-swiper-item')).toHaveCount(slides.length)
      await expect(carousel.getByRole('button', { name: /上一张|下一张|暂停轮播|播放轮播|第 \d 张/ })).toHaveCount(0)
      await expect(carousel).not.toContainText('运营精选')

      await expect(carousel).toHaveAttribute('data-current-slide', slides[0].id)
      for (const slide of [...slides.slice(1), slides[0]]) {
        await swipeCarouselOnce(page)
        await expect(carousel).toHaveAttribute('data-current-slide', slide.id)
      }
    })

    test('HOME-004 轮播按钮各到各的去处', async ({ page }) => {
      const slides = await openCarousel(page)

      const activity = slides.find(slide => slide.targetType === 'CHANNEL' && slide.targetId === 'ACTIVITY')!
      const experience = slides.find(slide => slide.targetType === 'CHANNEL' && slide.targetId === 'EXPERIENCE')!
      await swipeCarouselTo(page, activity.id)
      await page.getByTestId('home-carousel-slide-' + activity.id).click()
      await expect(page.getByTestId('home-channel-activity')).toHaveClass(
        /home-header__channel--active/,
      )

      await page.getByTestId('home-channel-recommend').click()
      await swipeCarouselTo(page, experience.id)
      await page.getByTestId('home-carousel-slide-' + experience.id).click()
      await expect(page.getByTestId('home-channel-activity')).toHaveClass(
        /home-header__channel--active/,
      )
      await expect(page.getByTestId('venue-channel')).toBeVisible()
    })
  })

  test('HOME-003 轮播自己往后翻', async ({ page }) => {
    test.setTimeout(40_000)
    const slides = await openCarousel(page)
    const carousel = page.getByTestId('home-carousel')
    await expect(carousel).toHaveAttribute('data-current-slide', slides[0].id)

    // One interval is 5.5 s; the second slide has to arrive on its own.
    await expect(carousel).toHaveAttribute('data-current-slide', slides[1].id, {
      timeout: 9_000,
    })
  })

  test('HOME-007 读轮播时保持当前张，点画面进入对应频道', async ({ page }) => {
    const [slide] = await openCarousel(page)
    const carousel = page.getByTestId('home-carousel')
    const first = page.getByTestId('home-carousel-slide-' + slide.id)
    await carousel.hover()
    await page.waitForTimeout(6100)
    await expect(carousel).toHaveAttribute('data-current-slide', slide.id)
    await first.click({ position: { x: 300, y: 75 } })
    await expectSlideDestination(page, slide)
  })

  test('HOME-008 焦点留在轮播时保持当前张，键盘可以打开卡片', async ({ page }) => {
    const slides = await openCarousel(page)
    const last = slides[slides.length - 1]
    const slide = page.getByTestId('home-carousel-slide-' + slides[0].id)
    await slide.focus()
    await page.waitForTimeout(6100)
    await expect(page.getByTestId('home-carousel')).toHaveAttribute('data-current-slide', slides[0].id)
    await page.keyboard.press('ArrowLeft')
    await expect(page.getByTestId('home-carousel')).toHaveAttribute('data-current-slide', last.id)
    await expect(page.getByTestId('home-carousel-slide-' + last.id)).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(slide).toBeFocused()
    await page.keyboard.press('Enter')
    await expectSlideDestination(page, slides[0])
  })

  test('HOME-005 推荐页移除旧分类入口和两张服务卡，商品流切换类目', async ({ page }) => {
    await openHome(page)
    await expect(page.locator('.home-entries__king, .home-entries__card')).toHaveCount(0)
    await expect(page.getByTestId('shortcut-shield')).toHaveText('保险服务')
    await page.getByTestId('root-tab-shop').click()
    await page.getByTestId('home-feed-tab-DRONE').click()
    await expect(page.locator('[data-testid^="home-feed-product-"]').first()).toBeVisible()
  })

  test('HOME-006 从顶部仍可进入巡检和赛事研学下的场馆预约', async ({ page }) => {
    await openHome(page)
    await page.getByTestId('home-channel-service').click()
    await expect(page.getByTestId('inspection-portal')).toBeVisible()
    await page.getByTestId('home-channel-activity').click()
    await page.getByTestId('activity-section-venues').click()
    await expect(page.getByTestId('venue-channel')).toBeVisible()
    await page.getByTestId('home-channel-recommend').click()
    await expect(page.getByTestId('home-header').locator('[aria-label^="购物车"]')).toHaveCount(0)
    await page.getByTestId('root-tab-cart').click()
    await expect(page).toHaveURL(/pages\/cart\/index$/)
  })
})

test('VIS-HOME 首页在 320/375/430 无横向溢出并留存截图', async ({ page }) => {
  mkdirSync(visualOutput, { recursive: true })
  // No auto-play, so every screenshot shows the first slide.
  await page.emulateMedia({ reducedMotion: 'reduce' })

  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await openHome(page)
    await expect(page.locator('[data-testid^="home-feed-product-"]').first()).toBeVisible()
    await assertNoHorizontalOverflow(page)
    const cards = page.locator('[data-testid^="home-feed-product-"]')
    const first = await cards.nth(0).boundingBox()
    const second = await cards.nth(1).boundingBox()
    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    expect(Math.abs(first!.y - second!.y)).toBeLessThan(2)
    expect(second!.x).toBeGreaterThan(first!.x + first!.width - 1)
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(page.getByTestId('home-search-input')).toBeInViewport()
    await page.screenshot({ path: resolve(visualOutput, `home-${width}.png`) })
    if (width === 375) {
      await swipeCarouselTo(page, 'study-tour')
      const slide = page.getByTestId('home-carousel-slide-study-tour')
      await expect.poll(() => slide.evaluate(el => Math.abs(el.getBoundingClientRect().left - el.closest('uni-swiper')!.getBoundingClientRect().left))).toBeLessThan(1)
      await page.screenshot({ path: resolve(visualOutput, 'study-tour-375.png') })
    }
    await cards.first().evaluate(card => card.scrollIntoView({ block: 'start' }))
    await page.screenshot({ path: resolve(visualOutput, `feed-${width}.png`) })
  }
})

// 验收清单已知问题 2：定位一直没有回应（系统弹窗没人点、定位服务卡住）时，首页不能一直停在“选择城市”。
test('HOME-901 定位一直不回应，几秒后退回默认城市并显示内容', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: () => undefined,
        watchPosition: () => 0,
        clearWatch: () => undefined,
      },
    })
  })
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-city')).toContainText('东营', { timeout: 12_000 })
  await expect(page.getByTestId('home-page')).toBeVisible()
})

// 验收清单已知问题 3：App 里状态栏盖在页面上面，首页往上滑时卡片不能从时间和灵动岛下面露出来。
// 浏览器里状态栏高度是 0，这里把它设成 44px 模拟 App。
test('HOME-902 往上滑时状态栏那一条有底色，内容不从下面露出来', async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = ':root, body, uni-page-body { --status-bar-height: 44px !important; }'
      document.head.appendChild(style)
    })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-city')).toContainText('东营')
  await page.mouse.wheel(0, 600)
  await page.waitForTimeout(500)
  const topClasses = await page.evaluate(() => {
    const element = document.elementFromPoint(200, 20)
    return element ? element.closest('[class]')?.className ?? '' : ''
  })
  expect(String(topClasses)).toContain('home-page__status-bar')
})
