import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { swipeCarouselOnce, swipeCarouselTo, swipeKingEntries } from './support/home-carousel'

// Home revamp from the 2026-11-14 revised prototype: carousel, channel names and entry points.
const visualOutput = resolve(__dirname, '../../../.planning/home-revamp/visual')

type Slide = { id: string; target: 'ACTIVITY' | 'EXPERIENCE' }

async function openCarousel(page: Page): Promise<Slide[]> {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/home/carousel' && r.ok())
  await openHome(page)
  const { items } = await (await response).json() as { items: Slide[] }
  expect(items.length).toBeGreaterThan(1)
  return items
}

async function expectSlideDestination(page: Page, slide: Slide): Promise<void> {
  await expect(page.getByTestId('home-channel-' + slide.target.toLowerCase())).toHaveClass(/home-header__channel--active/)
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
  test('HOME-001 频道行为五个，“活动”改名“赛事研学”', async ({ page }) => {
    await openHome(page)

    await expect(page.locator('.home-header__channel')).toHaveText([
      '推荐',
      '商城',
      '专业服务',
      '赛事研学',
      '体验',
    ])
    await expect(page.getByTestId('home-search-input')).toContainText(
      '搜索智能机器人、巡检服务或研学',
    )

    // Every channel has its own content now, so no placeholder is left.
    await page.getByTestId('home-channel-activity').click()
    await expect(page.getByTestId('activity-channel')).toBeVisible()
    await expect(page.getByTestId('home-channel-placeholder')).toHaveCount(0)
    await page.getByTestId('home-channel-mall').click()
    await expect(page.getByTestId('mall-channel')).toBeVisible()
    await expect(page.getByTestId('home-channel-placeholder')).toHaveCount(0)
    await expect(page.getByTestId('home-search-input')).toContainText(
      '搜索机器人、配件或课程',
    )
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

      const activity = slides.find(slide => slide.target === 'ACTIVITY')!
      const experience = slides.find(slide => slide.target === 'EXPERIENCE')!
      await swipeCarouselTo(page, activity.id)
      await page.getByTestId('home-carousel-action-' + activity.id).click()
      await expect(page.getByTestId('home-channel-activity')).toHaveClass(
        /home-header__channel--active/,
      )

      await page.getByTestId('home-channel-recommend').click()
      await swipeCarouselTo(page, experience.id)
      await page.getByTestId('home-carousel-action-' + experience.id).click()
      await expect(page.getByTestId('home-channel-experience')).toHaveClass(
        /home-header__channel--active/,
      )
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

  test('HOME-005 金刚位按顺序显示，商品入口进商城频道', async ({
    page,
  }) => {
    await page.goto('/#/pages/home/index')

    await expect(page.locator('.home-entries__king-label')).toHaveText([
      '机器人',
      '设备租赁',
      '培训课程',
      '赛事报名',
      '研学体验',
      '线下场馆',
      '无人机',
    ])
    await expect(page.getByTestId('home-king-service')).toHaveCount(0)

    await swipeKingEntries(page)
    await expect(page.getByTestId('home-king-drone')).toBeInViewport()
    await page.getByTestId('home-king-drone').click()
    await expect(page.getByTestId('home-channel-mall')).toHaveClass(
      /home-header__channel--active/,
    )
    await expect(page.getByTestId('mall-category-drone')).toHaveAttribute('aria-pressed', 'true')
  })

  test('HOME-006 大卡“找专业服务”仍进专业服务频道', async ({ page }) => {
    await openHome(page)

    await page.getByTestId('home-card-service').click()
    await expect(page.getByTestId('home-channel-service')).toHaveClass(
      /home-header__channel--active/,
    )
  })
})

test('VIS-HOME 首页在 320/375/430 无横向溢出并留存截图', async ({ page }) => {
  mkdirSync(visualOutput, { recursive: true })
  // No auto-play, so every screenshot shows the first slide.
  await page.emulateMedia({ reducedMotion: 'reduce' })

  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await openHome(page)
    await swipeCarouselTo(page, 'contest')
    await assertNoHorizontalOverflow(page)
    await page.screenshot({ path: resolve(visualOutput, `home-${width}.png`) })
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
