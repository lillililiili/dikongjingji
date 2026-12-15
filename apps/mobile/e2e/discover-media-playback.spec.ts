import { expect, test, type Page } from '@playwright/test'

const videoId = 'f3200000-0000-4000-8000-000000000001'
const city = '370500'

async function expectPlaying(page: Page): Promise<void> {
  const player = page.locator('video')
  await expect(player).toHaveJSProperty('paused', false)
  const currentTime = () => player.evaluate((element) => (element as HTMLVideoElement).currentTime)
  const initial = await currentTime()
  await expect.poll(currentTime).not.toBe(initial)
}

for (const view of ['video-feed', 'video'] as const) {
  test(`${view} 播放失败时可在原地重试，随后实际播放`, async ({ page }) => {
    const path = '**/dev-media/videos/preview/robot-coding.mp4'
    let failRequest!: () => void
    const started = new Promise<void>((resolve) => { failRequest = resolve })
    await page.route(path, async (route) => {
      await started
      await route.fulfill({ status: 503, body: '' })
    })
    await page.goto(`/#/pages/content/${view}?videoId=${videoId}&cityCode=${city}`, { waitUntil: 'domcontentloaded' })
    const toggle = page.getByTestId(view === 'video' ? 'content-video-play' : 'video-feed-toggle')
    // 预加载快慢都要覆盖详情页上用户主动按下播放的路径。
    if (view === 'video') await toggle.click()
    failRequest()
    const retry = page.getByRole('button', { name: '视频播放失败，重试播放' })
    await expect(retry).toBeVisible()
    await expect(toggle).toHaveCount(0)
    await page.unroute(path)
    await retry.click()
    await expectPlaying(page)
    await toggle.click()
    await expect(page.locator('video')).toHaveJSProperty('paused', true)
  })
}
