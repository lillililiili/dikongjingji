import { expect, test, type Page } from '@playwright/test'

const videoId = 'f3200000-0000-4000-8000-000000000001'
const roomId = 'f4000000-0000-4000-8000-000000000001'
const city = '370500'
const roomPath = `/#/pages/live/room?roomId=${roomId}&cityCode=${city}`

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

test('直播在静音下自动播放，用户可开关声音', async ({ page }) => {
  await page.goto(roomPath)
  await expectPlaying(page)
  const player = page.locator('video')
  await expect(player).toHaveJSProperty('muted', true)
  await page.getByRole('button', { name: '打开声音' }).click()
  await expect(player).toHaveJSProperty('muted', false)
  await page.getByRole('button', { name: '静音' }).click()
  await expect(player).toHaveJSProperty('muted', true)
})

test('直播媒体出错后可重新取得地址并恢复画面', async ({ page }) => {
  const path = '**/dev-media/videos/preview/live-night-patrol.mp4'
  await page.route(path, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto(roomPath)
  await expect(page.getByText('直播画面加载失败')).toBeVisible()
  await page.unroute(path)
  const refreshed = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1/live/rooms/${roomId}` && r.ok())
  await page.getByRole('button', { name: '重试播放' }).click()
  await refreshed
  await expectPlaying(page)
})

test('直播中缺少播放地址时说明原因，地址恢复后可播放', async ({ page }) => {
  const path = `**/api/v1/live/rooms/${roomId}?*`
  await page.route(path, async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), playUrl: null } })
  })
  await page.goto(roomPath)
  await expect(page.getByText('暂时没有直播播放地址')).toBeVisible()
  await page.unroute(path)
  await page.getByRole('button', { name: '重试播放' }).click()
  await expectPlaying(page)
})
