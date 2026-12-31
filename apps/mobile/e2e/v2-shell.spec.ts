import { expect, test } from '@playwright/test'

test.describe('V2 首页与公共导航', () => {
  test('保险服务只嵌入指定人保页面，保留首页状态且不向第三方发送登录信息', async ({ page }) => {
    const target = 'https://mproperty.picc.com.cn/wetoc/#/homepage?plateForm=MST&linkId=32493bbb5eec4a08a51fd3d1faa8696c&riskCode=ATP&productCode=ATP&flag=null'
    await page.route('https://mproperty.picc.com.cn/**', route => route.fulfill({ contentType: 'text/html', body: '<main>保险服务</main>' }))
    await page.goto('/#/pages/home/index')
    const shortcuts = page.locator('[data-testid^="shortcut-"]')
    await expect(shortcuts).toHaveText(['选无人机', '租设备', '发布需求', '保险服务', '机器人', '配件耗材', '在线课程', '会员服务'])
    await shortcuts.nth(3).click()
    const frame = page.locator('iframe[title="保险服务"]')
    await expect(frame).toHaveAttribute('src', target)
    await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
    await page.locator('uni-page-head .uni-page-head-btn').first().click()
    await expect(page.getByTestId('home-city')).toContainText('东营')
  })

  test('悬浮按钮拖动后吸边，切页保留位置，打开消息和返回不丢失商城', async ({ page }) => {
    await page.goto('/#/pages/home/index')
    const bubble = page.getByTestId('floating-messages')
    await expect(bubble).toBeVisible()
    const start = (await bubble.boundingBox())!
    await page.mouse.move(start.x + 17, start.y + 18)
    await page.mouse.down()
    await page.mouse.move(38, 270, { steps: 8 })
    await page.mouse.up()
    await expect.poll(async () => (await bubble.boundingBox())?.x).toBeLessThan(15)
    await page.getByTestId('root-tab-shop').click()
    await expect(page.getByTestId('shop-page')).toBeVisible()
    await expect.poll(async () => (await bubble.boundingBox())?.x).toBeLessThan(15)
    await bubble.click()
    await expect(page.getByTestId('message-page')).toBeVisible()
    await page.getByTestId('message-back').click()
    await expect(page.getByTestId('shop-page')).toBeVisible()
    await page.getByTestId('root-tab-mine').click()
    await page.getByTestId('mine-messages').click()
    await expect(page.getByTestId('message-page')).toBeVisible()
    await page.getByTestId('message-back').click()
    await expect(page.getByTestId('mine-profile')).toBeVisible()
  })

  test('视频与更多资讯打开对应频道，返回后用户可继续切换', async ({ page }) => {
    await page.goto('/#/pages/home/index')
    await page.getByTestId('root-tab-discover').click()
    await page.getByTestId('discover-channel-video').click()
    await page.getByTestId('video-feed-back').click()
    await expect(page.getByTestId('content-discover')).toHaveAttribute('data-channel', 'VIDEO')
    await page.getByTestId('root-tab-home').click()
    await page.getByTestId('home-news-more').click()
    await expect(page.getByTestId('content-discover')).toHaveAttribute('data-channel', 'KNOWLEDGE')
  })

  test('商城搜索与本地好物使用当前城市，切换到筹备城市后清除旧商品', async ({ page }) => {
    await page.goto('/#/pages/shop/index')
    await expect(page.getByTestId('home-local-goods')).toBeVisible()
    await page.getByTestId('home-local-more').click()
    await expect(page.getByTestId('mall-local-title')).toHaveText('东营本地好物')
    await page.getByTestId('mall-catalog-back').click()
    await page.getByTestId('shop-search').click()
    await expect(page.getByTestId('search-scope-product')).toHaveAttribute('aria-selected', 'true')
    await page.goBack()
    await page.getByTestId('shop-city').click()
    const nationwide = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/api/v1/mall/products' && url.searchParams.get('cityCode') === '370100'
        && url.searchParams.get('shelf') === 'NATIONWIDE' && response.ok()
    })
    await page.locator('.city-sheet__city', { hasText: '济南市' }).first().click()
    await nationwide
    await expect(page.getByTestId('shop-city')).toContainText('济南')
    await expect(page.getByTestId('home-local-goods')).toHaveCount(0)
    await page.getByTestId('root-tab-home').click()
    await expect(page.getByTestId('home-city')).toContainText('济南')
    await expect(page.getByTestId('shortcut-calendar')).toHaveCount(0)
  })
})
