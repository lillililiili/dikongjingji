import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

import { loginWithConsent } from './support/consent'
import { API, apiLogin, BUYER, CITY, devPassword, MERCHANT } from './support/trade-fixtures'

test.use({ launchOptions: { args: ['--disable-accelerated-video-decode'] } })

async function openComposer(page: Page) {
  await page.goto('/#/pages/discover/index')
  await page.getByTestId('discover-publish').click()
  await page.getByTestId('publish-video').click()
  await expect(page).toHaveURL(/pages\/service\/inspection\/login/)
  const account = page.getByTestId('login-password-name')
  if (!await account.isVisible()) await page.getByTestId('login-switch-mode').click()
  await account.locator('input').fill(BUYER)
  await page.getByTestId('login-password-value').locator('input').fill(devPassword())
  await loginWithConsent(page, page.getByTestId('login-password-submit'))

  const id = (key: string) => page.getByTestId('video-publish-' + key)
  const choose = async (key: string, path: string) => {
    const chooser = page.waitForEvent('filechooser')
    await id(key).click()
    await (await chooser).setFiles(path)
  }
  return { id, choose }
}

test('本机无法解码时生成私有预览、封面，发布复用同一段视频，审核后可播放', async ({ page, request }, info) => {
  test.setTimeout(150_000)
  const password = process.env.DEV_OPERATOR_PASSWORD
  test.skip(!password || !['127.0.0.1', 'localhost'].includes(new URL(API).hostname), '只在本机独立验收环境运行')
  const video = info.outputPath('portrait.mp4')
  execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=240x426:rate=24:duration=14',
    '-f', 'lavfi', '-i', 'sine=duration=14', '-c:v', 'libx265', '-pix_fmt', 'yuv420p',
    '-x265-params', 'pools=1:frame-threads=1:log-level=error', '-tag:v', 'hvc1', '-c:a', 'aac', video,
  ], { windowsHide: true })

  const { id, choose } = await openComposer(page)
  const uploads = '/api/v1/content/video-uploads'
  const submissions = '/api/v1/content/video-submissions'
  let uploadCount = 0
  page.on('request', req => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === uploads) uploadCount++
  })
  const receipt = page.waitForResponse(r => r.url().endsWith(uploads + '?prepare=true') && r.request().method() === 'POST')
  await choose('pick', video)
  const { jobId } = await (await receipt).json()
  const cover = id('cover').locator('.preview img')
  const poster = id('poster').locator('img')
  await expect(poster).toHaveAttribute('src', /^blob:/, { timeout: 45_000 })
  const frame = (await poster.getAttribute('src'))!
  await expect(cover).toHaveAttribute('src', frame)
  await expect.poll(() => poster.evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
  const user = await apiLogin(request, BUYER)
  const other = await apiLogin(request, MERCHANT)
  if (!user || !other) throw new Error('请先启动独立验收环境')
  const preview = API + uploads + '/' + jobId + '/preview.mp4'
  expect((await request.get(preview)).status()).toBe(401)
  expect((await request.get(preview, { headers: other.headers })).status()).toBe(404)
  const partial = await request.get(preview, { headers: { ...user.headers, Range: 'bytes=0-15' } })
  expect(partial.status()).toBe(206)
  expect((await partial.body()).length).toBe(16)
  await choose('cover', resolve(__dirname, '../src/static/images/inspection/detail-report-cover.png'))
  await expect(cover).not.toHaveAttribute('src', frame)
  await id('remove-cover').click()
  await expect(cover).toHaveAttribute('src', frame)
  await id('play').click()
  await expect.poll(() => id('player').locator('video').evaluate(el => el.currentTime)).toBeGreaterThan(0)
  await id('close').click()
  await id('title').locator('input').fill('机器人的工作原理' + Date.now().toString(36))
  let first = true
  await page.route('**' + submissions, route => {
    if (!first || route.request().method() !== 'POST') return route.continue()
    first = false
    return route.fulfill({ status: 503, json: { code: 'VIDEO_UNAVAILABLE', message: '稍后再试' } })
  })
  await id('submit').click()
  await expect(id('error')).toBeVisible()
  const created = page.waitForResponse(r => r.url().endsWith(submissions) && r.request().method() === 'POST')
  await id('submit').click()
  const response = await created
  expect(response.status()).toBe(201)
  const pending = await response.json()
  expect(pending).toMatchObject({ status: 'PENDING', durationSeconds: 14, orientation: 'PORTRAIT', videoId: null })
  expect(uploadCount).toBe(1)
  try {
    const login = await request.post(API + '/api/v1/auth/login', { data: { loginName: 'dev-operator', password } })
    expect(login.status()).toBe(200)
    const approved = await request.post(API + '/api/v1/ops/content/video-submissions/' + pending.submissionId + '/approve', {
      headers: { Authorization: 'Bearer ' + (await login.json()).accessToken },
    })
    expect(approved.status()).toBe(200)
    const result = await approved.json()
    expect(result.videoUrl).toMatch(/\.mp4$/)
    expect(result.coverUrl).toMatch(/\.jpg$/)
    await page.goto('/#/pages/content/video?videoId=' + result.videoId + '&cityCode=' + CITY)
    const player = page.getByTestId('content-video-player').locator('video')
    await expect(player).toHaveAttribute('src', /\.mp4$/)
    await expect.poll(() => player.evaluate(el => el.readyState)).toBeGreaterThan(1)
  } finally {
    await request.delete(API + submissions + '/' + pending.submissionId, { headers: user.headers })
  }
})

test('损坏视频可更换，普通 MP4 先本地预览并保留自选封面', async ({ page, request }) => {
  test.setTimeout(90_000)
  test.skip(!process.env.DEV_OPERATOR_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(API).hostname),
    '只在本机独立验收环境运行')
  const { id, choose } = await openComposer(page)
  const chooser = page.waitForEvent('filechooser')
  await id('pick').click()
  await (await chooser).setFiles({ name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('0000ftypisom') })
  await expect(id('retry-preview')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('alert').first()).toContainText('更换视频')
  const files: string[] = []
  page.on('request', req => {
    if (req.method() === 'POST' && new URL(req.url()).pathname.endsWith('/video-uploads')) files.push(req.url())
  })
  await choose('pick', resolve(__dirname, '../src/static/videos/preview/robot-coding.mp4'))
  await expect(id('poster').locator('img')).toHaveAttribute('src', /^data:image\/jpeg/)
  await choose('cover', resolve(__dirname, '../src/static/images/inspection/detail-report-cover.png'))
  await expect(id('cover').locator('.preview img')).toHaveAttribute('src', /^blob:/)
  expect(files).toHaveLength(0)
  await id('title').locator('input').fill('编程入门' + Date.now().toString(36))
  const submissions = '/api/v1/content/video-submissions'
  const created = page.waitForResponse(r => r.url().endsWith(submissions) && r.request().method() === 'POST')
  await id('submit').click()
  const response = await created
  expect(response.status()).toBe(201)
  const pending = await response.json()
  const user = await apiLogin(request, BUYER)
  if (!user) throw new Error('请先启动独立验收环境')
  try {
    expect(files).toHaveLength(2)
    expect(files[0]).toContain('?prepare=true')
    expect(response.request().postDataJSON().coverUrl).toMatch(/\.png$/)
    expect(pending.status).toBe('PENDING')
  } finally {
    await request.delete(API + submissions + '/' + pending.submissionId, { headers: user.headers })
  }
})
