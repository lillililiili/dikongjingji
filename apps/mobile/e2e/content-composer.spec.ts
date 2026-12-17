import { resolve } from 'node:path'
import { test, expect } from '@playwright/test'

import { openSignedIn } from './support/account-fixtures'
import { apiLogin, BUYER } from './support/trade-fixtures'

test('视频发布用本地画面预览，播放和更换分开，选封面不触发上传', async ({ page, request }) => {
  const user = await apiLogin(request, BUYER)
  if (!user) throw new Error('请先启动独立验收环境')
  const uploads: string[] = []
  page.on('request', req => {
    if (new URL(req.url()).pathname.endsWith('/content/video-uploads')) uploads.push(req.method())
  })
  await openSignedIn(page, user.token, '/pages/content/publish')
  const id = (key: string) => page.getByTestId('video-publish-' + key)
  const choose = async (key: string, path: string) => {
    const chooser = page.waitForEvent('filechooser')
    await id(key).click()
    await (await chooser).setFiles(resolve(__dirname, '../src/static', path))
  }
  await choose('pick', 'videos/preview/robot-coding.mp4')
  const poster = id('poster').locator('img')
  const cover = id('cover').locator('.preview img')
  const player = id('player').locator('video')
  await expect(poster).toHaveAttribute('src', /^data:image\/jpeg/)
  const frame = (await poster.getAttribute('src'))!
  await expect(cover).toHaveAttribute('src', frame)
  await id('play').click()
  await expect.poll(() => player.evaluate(el => el.currentTime)).toBeGreaterThan(0)
  await id('close').press('Enter')
  await choose('cover', 'images/inspection/detail-report-cover.png')
  await expect(cover).toHaveAttribute('src', /^blob:/)
  await expect(poster).toHaveAttribute('src', frame)
  await id('remove-cover').click()
  await expect(cover).toHaveAttribute('src', frame)
  await choose('pick', 'videos/preview/dog-patrol.mp4')
  await expect(cover).toHaveAttribute('src', /^data:image\/jpeg/)
  await expect(cover).not.toHaveAttribute('src', frame)
  await id('play').press('Space')
  await expect(player).toBeVisible()
  await id('mine').click()
  await page.getByTestId('my-videos-back').last().click()
  await expect(player).toHaveCount(0)
  await expect(id('play')).toBeVisible()
  expect(uploads).toEqual([])
})

test('我的发布按当前分类打开编辑页，缺少必填项时在原页提示，返回后保留输入', async ({ page, request }) => {
  const user = await apiLogin(request, BUYER)
  if (!user) throw new Error('请先启动独立验收环境')
  const id = (key: string) => page.getByTestId(key)
  await openSignedIn(page, user.token, '/pages/content/my-videos')
  await id('mine-create').click()
  await id('video-publish-submit').click()
  await expect(id('video-publish-error')).toHaveText('先选一个视频')
  const title = id('video-publish-title').locator('input')
  await title.fill('园区机器人巡检实拍')
  await id('video-publish-mine').click()
  await id('my-videos-back').last().click()
  await expect(title).toHaveValue('园区机器人巡检实拍')
  await id('video-publish-back').click()
  await id('mine-knowledge').click()
  await id('mine-create').click()
  await id('knowledge-submit').click()
  await expect(id('knowledge-error')).toContainText('标题')
  await id('knowledge-title').locator('input').fill('机器人选购经验')
  await expect(id('knowledge-error')).toContainText('封面')
  await id('knowledge-mine').click()
  await expect(id('mine-knowledge').last()).toHaveAttribute('aria-pressed', 'true')
})
