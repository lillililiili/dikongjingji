import { loginWithConsent } from './support/consent'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

import { PLANNING, boardUrl } from './support/board-compare'
import { API, BUYER, MERCHANT, apiLogin, databaseAvailable, devPassword, psql, type Session } from './support/trade-fixtures'

// The login page carries the target as an encoded returnUrl inside the hash (see experience.spec).
function loginReturnUrl(page: Page): string {
  const hash = page.url().split('#')[1] ?? ''
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : ''
  return decodeURIComponent(new URLSearchParams(query).get('returnUrl') ?? '')
}

// 发现页视频（contracts/openapi-content.yaml 1.2.0，计划 docs/redesign/07-视频与直播实现计划.md §2、§4）：
// 推荐瀑布流里的视频卡（时长角标），“视频”频道，点卡片进竖屏视频流并从这一条开始，上下切换，点赞、关注要登录，
// 评论（发出、关键词拦截、作者回复标“作者”、举报、受权隐藏），关注流，视频详情（内容中提到进商品页）。
// 真实后端和开发种子；开发环境没有视频存储，预览构建播放 App 内由画板图片合成的示例视频。
// 测试写下的赞、关注、评论、举报（和它记进客服反馈的那一条）在前后都清掉。
const CITY = '370500'
const ROBOT = 'f3200000-0000-4000-8000-000000000001'
const DOG = 'f3200000-0000-4000-8000-000000000002'
const AERIAL = 'f3200000-0000-4000-8000-000000000003'
const CONTEST = 'f3200000-0000-4000-8000-000000000004'
const SURVEY = 'f3200000-0000-4000-8000-000000000005'
const CAMP = 'f3200000-0000-4000-8000-000000000006'
const VIDEOS = [ROBOT, DOG, AERIAL, CONTEST, SURVEY, CAMP]
const EAGLE_PROVIDER = 'f2000000-0000-4000-8000-000000000001'
const ROBOT_MERCHANT = 'c1000000-0000-4000-8000-000000000001'
const ROBOT_KIT = 'c2000000-0000-4000-8000-000000000101'
const compareOutput = resolve(PLANNING, 'style-compare/content-video')
const visualOutput = resolve(PLANNING, 'content/visual')

const discover = (page: Page) => page.getByTestId('content-discover')
const feed = (page: Page) => page.getByTestId('content-video-feed')
const videoCard = (page: Page, id: string) => page.getByTestId(`discover-video-${id}`)

async function signIn(page: Page, session: Session): Promise<void> {
  await page.addInitScript((token) => {
    localStorage.setItem('inspection.accessToken', token)
  }, session.token)
}

async function openDiscover(page: Page): Promise<void> {
  await page.goto(`/?n=${Date.now()}#/pages/home/index`)
  await page.getByTestId('root-tab-discover').click()
  await expect(discover(page)).toHaveAttribute('data-state', 'ready')
}

async function openFeed(page: Page, start: string | null = ROBOT, extra = ''): Promise<void> {
  const route = `/pages/content/video-feed?cityCode=${CITY}${start ? `&videoId=${start}` : ''}${extra}`
  await page.goto(`/?n=${Date.now()}#${route}`)
  await expect(feed(page)).toHaveAttribute('data-state', /ready|empty|login|missing|error/)
}

async function swipeVideo(page: Page, direction: 'up' | 'down'): Promise<void> {
  const area = await feed(page).boundingBox()
  if (!area) throw new Error('视频流未显示')
  const x = area.x + area.width / 2
  const y = area.y + area.height * 0.4
  const delta = direction === 'up' ? -1 : 1
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (const distance of [20, 60, 100, 140]) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + delta * distance }] })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await session.detach()
  }
}

async function recommendedVideoIds(request: APIRequestContext, start: string): Promise<string[]> {
  const result = await request.get(`${API}/api/v1/content/videos?cityCode=${CITY}&feed=RECOMMEND&size=10&startVideoId=${start}`)
  expect(result.ok()).toBe(true)
  return (await result.json()).items.map((item: { videoId: string }) => item.videoId)
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
}

/** 清掉开发账号在示例视频上的赞、关注、评论和举报（举报记进客服反馈的那一条也清）。 */
function purgeVideoActivity(): void {
  if (!databaseAvailable()) return
  const ids = VIDEOS.map((id) => `'${id}'`).join(', ')
  psql(`
    DELETE FROM support_feedback
      WHERE feedback_type = 'CONTENT' AND body LIKE '举报视频评论%'
        AND account_id IN (SELECT id FROM identity_user WHERE login_name IN ('${BUYER}', '${MERCHANT}'));
    DELETE FROM content_video_comment
      WHERE video_id IN (${ids})
        AND account_id IN (SELECT id FROM identity_user WHERE login_name IN ('${BUYER}', '${MERCHANT}'));
    DELETE FROM content_video_like
      WHERE video_id IN (${ids})
        AND account_id IN (SELECT id FROM identity_user WHERE login_name IN ('${BUYER}', '${MERCHANT}'));
    DELETE FROM content_follow
      WHERE account_id IN (SELECT id FROM identity_user WHERE login_name IN ('${BUYER}', '${MERCHANT}'));
  `)
}

async function commentByApi(request: APIRequestContext, session: Session, videoId: string, text: string): Promise<string> {
  const response = await request.post(`${API}/api/v1/content/videos/${videoId}/comments`, {
    headers: { ...session.headers, 'Idempotency-Key': randomUUID() },
    data: { text },
  })
  expect(response.status()).toBe(201)
  return (await response.json()).commentId as string
}

test('CVD-010 用户视频的头像和昵称进入同城作者主页，区分同名用户，作品下线后不再展示', async ({ page, request }) => {
  test.skip(!databaseAvailable(), '需要隔离测试库')
  const ids = Array.from({ length: 5 }, () => randomUUID())
  const [source, other] = ids
  const values = ids.map((id, i) => `('${id}'::uuid, '${i === 2 ? MERCHANT : BUYER}',
    '${i === 3 ? '370100' : CITY}', '${i === 4 ? 'OFFLINE' : 'PUBLISHED'}', ${i})`)
  psql(`INSERT INTO content_article (id, kind, title, author_kind, author_account_id, author_name, city_code,
      status, published_at, video_duration_seconds, video_orientation, video_caption)
    SELECT v.id, 'VIDEO', '课堂作品' || v.n, 'USER', u.id, '夏**', v.city, v.status,
      now() - v.n * interval '1 minute', 30, 'PORTRAIT', '课堂作品介绍'
    FROM (VALUES ${values.join(',')}) v(id, login, city, status, n)
    JOIN identity_user u ON u.login_name = v.login`)
  try {
    const endpoint = `${API}/api/v1/content/videos/${source}/author-videos`
    const response = await request.get(endpoint + '?cityCode=' + CITY)
    expect(response.status()).toBe(200)
    const body = await response.json()
    expect(body.items.map((item: { articleId: string }) => item.articleId)).toEqual([source, other])
    expect(JSON.stringify(body)).not.toContain('accountId')
    expect((await request.get(endpoint + '?cityCode=370100')).status()).toBe(404)
    await page.goto(`/#/pages/content/video-feed?cityCode=${CITY}&videoId=${source}`)
    for (const entry of ['video-feed-author', 'video-feed-author-name']) {
      await page.getByTestId(entry).click()
      await expect(page.getByTestId('video-author-name')).toHaveText('夏**')
      await expect(page.locator('[data-testid^="video-author-work-"]')).toHaveCount(2)
      await page.getByTestId('discover-video-' + other).click()
      await expect(page.getByTestId('content-video-title')).toHaveText('课堂作品1')
      await page.getByTestId('content-video-back').click()
      await page.getByTestId('video-author-back').click()
      await expect(page.getByTestId('video-feed-author-name')).toContainText('夏**')
    }
    psql(`UPDATE content_article SET status = 'OFFLINE' WHERE id = '${source}'`)
    await page.getByTestId('video-feed-author').click()
    await expect(page.getByTestId('video-author-missing')).toBeVisible()
  } finally {
    psql(`DELETE FROM content_article WHERE id IN ('${ids.join("','")}')`)
  }
})

test('CVD-011 横版按原比例播放，切换视频时右栏固定，全屏退出后保留进度', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await openFeed(page, ROBOT)
  const video = page.getByTestId('video-feed-player').locator('video')
  const expand = page.getByTestId('video-feed-fullscreen')
  const side = feed(page).locator('.feed__side')
  await expect(expand).toBeVisible()
  await expect(page.getByTestId('video-feed-entry')).toBeVisible()
  await expect(video).toHaveCSS('object-fit', 'contain')
  const frame = await video.boundingBox()
  const button = await expand.boundingBox()
  const info = await feed(page).locator('.feed__info').boundingBox()
  if (!frame || !button || !info) throw new Error('横屏画面或观看入口不可见')
  expect(frame.y + frame.height).toBeLessThanOrEqual(button.y)
  expect(button.y + button.height).toBeLessThanOrEqual(info.y)
  const initial = await side.boundingBox()
  await swipeVideo(page, 'up')
  await expect(feed(page)).toHaveAttribute('data-video', DOG)
  await expect(expand).toHaveCount(0)
  expect(await side.boundingBox()).toEqual(initial)
  await swipeVideo(page, 'down')
  await expect(feed(page)).toHaveAttribute('data-video', ROBOT)
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(1)
  await video.evaluate((v: HTMLVideoElement) => { v.pause(); v.currentTime = 2 })
  await expand.click()
  await expect(video).toHaveJSProperty('controls', true)
  await page.getByTestId('video-feed-exit-fullscreen').click()
  await expect(expand).toBeVisible()
  await expect(video).toHaveJSProperty('controls', false)
  await expect(video).toHaveJSProperty('paused', true)
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(2, 1)
  expect(await side.boundingBox()).toEqual(initial)
})

test.describe('发现页视频', () => {
  test.describe.configure({ mode: 'serial' })

  let buyer: Session | null = null

  test.beforeAll(async ({ request }) => {
    buyer = await apiLogin(request, BUYER)
    purgeVideoActivity()
  })

  test.afterAll(() => {
    purgeVideoActivity()
  })

  test('CVD-001 推荐瀑布流里混着视频卡：封面、视频标识、时长、示例和广告；图文卡片不变', async ({ page }) => {
    await openDiscover(page)
    await expect(page.getByRole('tab')).toHaveText(['推荐', '视频', '资讯'])
    const grid = page.getByTestId('discover-grid')
    // 推荐按后台发布时间混排，后续视频会随分页出现。
    await expect(grid.locator('[data-testid^="discover-article-"]')).toHaveCount(6)
    await expect(grid.locator('[data-testid^="discover-video-f32"]')).toHaveCount(4)
    for (const id of [ROBOT, CONTEST, DOG]) await expect(videoCard(page, id)).toBeVisible()
    await expect(videoCard(page, ROBOT)).toContainText('3 分钟看懂编程机器人')
    await expect(videoCard(page, ROBOT)).toHaveAttribute('aria-label', /^视频：/)
    await expect(videoCard(page, ROBOT).getByTestId('discover-video-duration')).toHaveText('3:12')
    await expect(videoCard(page, ROBOT).getByTestId('content-sample')).toHaveText('示例')
    // 商家发的是广告；服务商、平台发的不是。
    await expect(videoCard(page, ROBOT).getByTestId('content-sponsored')).toHaveText('广告')
    await expect(videoCard(page, DOG).getByTestId('content-sponsored')).toHaveCount(0)
    await expect(videoCard(page, CONTEST).getByTestId('content-sponsored')).toHaveCount(0)
    // 预览构建用示例视频的第一帧作封面。
    await expect(videoCard(page, ROBOT).locator('uni-image.video-card__image')).toHaveCount(1)
    // Video cards carry no view counts; only the live bar above the grid does (live.spec.ts).
    await expect(page.getByTestId('discover-grid')).not.toContainText('观看')
    await assertNoHorizontalOverflow(page)

    await page.mouse.move(195, 400)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect(videoCard(page, AERIAL).getByTestId('discover-video-duration')).toHaveText('0:58')
    await expect(videoCard(page, SURVEY)).toBeVisible()
    await expect(videoCard(page, CAMP)).toBeVisible()
    await expect(page.getByTestId('discover-no-more')).toHaveText('没有更多内容了')

    // 从推荐卡片直接进入所点的视频，全屏有声播放，无需再点播放。
    await videoCard(page, DOG).click()
    await expect(feed(page)).toHaveAttribute('data-video', DOG)
    await expect.poll(() => feed(page).evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.width === innerWidth && rect.height === innerHeight
    })).toBe(true)
    const player = feed(page).locator('video')
    await expect(player).toHaveJSProperty('muted', false)
    await expect(player).toHaveJSProperty('paused', false)
    await expect.poll(() => player.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0)
  })

  test('CVD-002 “视频”频道只有视频，按运营排序；点卡片进竖屏流，从这一条开始，上下切换', async ({ page }) => {
    await openDiscover(page)
    await page.getByTestId('discover-channel-video').click()
    await expect(feed(page)).toHaveAttribute('data-video', ROBOT)
    await expect(page.getByTestId('video-feed-mute')).toHaveAttribute('aria-pressed', 'false')
    await page.getByTestId('video-feed-back').click()
    await expect(feed(page)).toHaveCount(0)
    await expect(discover(page)).toHaveAttribute('data-channel', 'VIDEO')
    await expect(discover(page)).toHaveAttribute('data-state', 'ready')
    await expect(page.getByTestId('discover-note')).toHaveCount(0)
    const cards = page.locator('[data-testid^="discover-video-f32"]')
    await expect(cards).toHaveCount(6)
    await expect(page.locator('[data-testid^="discover-article-"]')).toHaveCount(0)
    // 两列轮流放：左列 编程机器人、航拍、航测，右列 机器狗、挑战赛、研学营。
    const columns = page.locator('.discover__column')
    await expect(columns.nth(0).locator('[data-testid^="discover-video-f32"]')).toHaveCount(3)
    await expect(columns.nth(0).locator('[data-testid^="discover-video-f32"]').first()).toHaveAttribute('data-testid', `discover-video-${ROBOT}`)
    await expect(columns.nth(1).locator('[data-testid^="discover-video-f32"]').first()).toHaveAttribute('data-testid', `discover-video-${DOG}`)

    await videoCard(page, DOG).click()
    await expect(page).toHaveURL(new RegExp(`#/pages/content/video-feed\\?cityCode=${CITY}&videoId=${DOG}`))
    await expect(feed(page)).toHaveAttribute('data-state', 'ready')
    await expect(feed(page)).toHaveAttribute('data-video', DOG)
    await expect(page.getByTestId('video-feed-author-name')).toContainText('@鹰眼智能巡检')
    await expect(page.getByTestId('video-feed-author-name')).toContainText('服务商')
    await expect(page.getByTestId('video-feed-caption')).toContainText('机器狗沿着预设路线巡逻')
    await expect(page.getByTestId('video-feed-caption')).toContainText('#园区巡检')
    // 从第 2 条下滑回到首条，继续下滑停在首条。横版和竖版视频都不显示切换按钮。
    await expect(page.getByTestId('video-feed-prev')).toHaveCount(0)
    await expect(page.getByTestId('video-feed-next')).toHaveCount(0)
    await swipeVideo(page, 'down')
    await expect(feed(page)).toHaveAttribute('data-video', ROBOT)
    await expect(page.getByTestId('video-feed-prev')).toHaveCount(0)
    await expect(page.getByTestId('video-feed-next')).toHaveCount(0)
    await swipeVideo(page, 'down')
    await expect(feed(page)).toHaveAttribute('data-video', ROBOT)
    await swipeVideo(page, 'up')
    await expect(feed(page)).toHaveAttribute('data-video', DOG)
    // 关联服务的名称由巡检模块维护。
    const service = await page.request.get(`${API}/api/v1/inspection/services/77777777-7777-7777-7777-777777777777?cityCode=${CITY}`)
    expect(service.ok()).toBe(true)
    await expect(page.getByTestId('video-feed-entry')).toContainText('关联服务')
    await expect(page.getByTestId('video-feed-entry')).toContainText((await service.json()).name)
    // 上下滑切换后仍默认有声。
    await expect(page.getByTestId('video-feed-player').locator('video')).toHaveAttribute('src', /dog-patrol\.mp4/)
    await expect(feed(page).locator('video')).toHaveJSProperty('muted', false)
    await expect(page.getByTestId('video-feed-mute')).toHaveAttribute('aria-pressed', 'false')

    const ordered = await recommendedVideoIds(page.request, DOG)
    expect(ordered).toEqual(expect.arrayContaining([AERIAL, CONTEST]))
    for (const id of ordered.slice(1)) {
      await swipeVideo(page, 'up')
      await expect(feed(page)).toHaveAttribute('data-video', id)
      if (id === AERIAL) {
        await expect(page.getByTestId('video-feed-entry')).toContainText('4K 航拍无人机 标准版')
        await expect(page.getByTestId('video-feed-entry')).toContainText('¥')
      }
      if (id === CONTEST) {
        await expect(page.getByTestId('video-feed-author-name')).toContainText('官方')
        await expect(page.getByTestId('video-feed-follow')).toHaveCount(0)
      }
    }
    await swipeVideo(page, 'down')
    await expect(feed(page)).toHaveAttribute('data-video', ordered[ordered.length - 2])

    // 点暂停、点静音、点进度条跳转播放进度。
    await expect(page.getByTestId('video-feed-toggle')).toHaveAttribute('aria-label', '暂停')
    const frame = await page.getByTestId('video-feed-player').locator('video').boundingBox()
    if (!frame) throw new Error('视频不可见')
    await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height / 2)
    await expect(page.getByTestId('video-feed-paused')).toBeVisible()
    const feedBar = await page.getByTestId('video-feed-progress').boundingBox()
    expect(feedBar).not.toBeNull()
    if (feedBar) {
      await page.mouse.click(feedBar.x + feedBar.width * 0.6, feedBar.y + feedBar.height / 2)
      await expect.poll(async () => page.getByTestId('video-feed-player').locator('video').evaluate(
        (el: HTMLVideoElement) => el.currentTime,
      )).toBeGreaterThan(0.5)
    }
    await page.getByTestId('video-feed-mute').click()
    await expect(page.getByTestId('video-feed-mute')).toHaveAttribute('aria-pressed', 'true')
    await expect(feed(page).locator('video')).toHaveJSProperty('muted', true)

    await page.getByTestId('video-feed-back').click()
    await expect(discover(page)).toHaveAttribute('data-channel', 'VIDEO')
  })

  test('CVD-003 没登录点赞、关注、发评论：去登录，登录后回到同一条视频', async ({ page }) => {
    test.skip(!buyer, '本地后端没有开发账号（不是 dev 配置）')
    await openFeed(page, DOG)
    await expect(feed(page)).toHaveAttribute('data-video', DOG)

    await page.getByTestId('video-feed-like').click()
    await expect(page).toHaveURL(/#\/pages\/service\/inspection\/login\?returnUrl=/)
    expect(loginReturnUrl(page)).toContain(`/pages/content/video-feed?cityCode=${CITY}&videoId=${DOG}`)

    // 评论列表不登录也能看，发评论要登录；登录回跳后自动重新展开评论面板并回填刚敲好的草稿。
    const draftText = '机器狗夜间巡检续航多久？想了解具体参数'
    await openFeed(page, DOG)
    await page.getByTestId('video-feed-comments').click()
    await expect(page.getByTestId('video-comments')).toHaveAttribute('data-state', 'ready')
    await page.getByTestId('video-comment-input').locator('textarea').fill(draftText)
    // uni H5 passes input events on every 100 ms: wait until 发送 is enabled before the click.
    await expect(page.getByTestId('video-comment-send')).not.toHaveAttribute('disabled', 'true')
    await page.getByTestId('video-comment-send').click()
    await expect(page).toHaveURL(/#\/pages\/service\/inspection\/login\?returnUrl=/)
    await page.getByTestId('login-switch-mode').click()
    await page.getByTestId('login-password-name').locator('input').fill(BUYER)
    await page.getByTestId('login-password-value').locator('input').fill(devPassword())
    await loginWithConsent(page, page.getByTestId('login-password-submit'))
    await expect(page).toHaveURL(new RegExp(`#/pages/content/video-feed\\?cityCode=${CITY}&videoId=${DOG}`))
    await expect(feed(page)).toHaveAttribute('data-video', DOG)
    await expect(page.getByTestId('video-comments')).toHaveAttribute('data-state', 'ready')
    await expect(page.getByTestId('video-comment-input').locator('textarea')).toHaveValue(draftText)
    await expect(page.getByTestId('video-comment-send')).not.toHaveAttribute('disabled', 'true')
    await page.evaluate(() => localStorage.clear())

    // 关注流要登录：从推荐视频切到“关注”再去登录，回跳不带原推荐视频 ID，未关注任何人时直接显示“还没有关注的作者”。
    await openFeed(page, DOG)
    await page.getByTestId('video-feed-tab-following').click()
    await expect(feed(page)).toHaveAttribute('data-state', 'login')
    await expect(page.getByTestId('video-feed-state')).toContainText('登录后看关注的作者')
    await page.getByTestId('video-feed-login').click()
    await expect(page).toHaveURL(/#\/pages\/service\/inspection\/login\?returnUrl=/)
    expect(loginReturnUrl(page)).toBe(`/pages/content/video-feed?cityCode=${CITY}&feed=FOLLOWING`)

    await page.getByTestId('login-switch-mode').click()
    await page.getByTestId('login-password-name').locator('input').fill(BUYER)
    await page.getByTestId('login-password-value').locator('input').fill(devPassword())
    await loginWithConsent(page, page.getByTestId('login-password-submit'))

    await expect(page).toHaveURL(new RegExp(`#/pages/content/video-feed\\?cityCode=${CITY}&feed=FOLLOWING`))
    await expect(feed(page)).toHaveAttribute('data-feed', 'FOLLOWING')
    await expect(feed(page)).toHaveAttribute('data-state', 'empty')
    await expect(page.getByTestId('video-feed-state')).toContainText('还没有关注的作者')
    await expect(page.getByTestId('video-feed-state')).not.toContainText('这条视频已下线')
  })

  test('CVD-004 登录后点赞和关注：马上变，刷新后还在；关注流只有关注的机构；取消后回到原样', async ({ page }) => {
    test.skip(!buyer, '本地后端没有开发账号（不是 dev 配置）')
    await signIn(page, buyer as Session)
    await openFeed(page, DOG)
    const count = page.getByTestId('video-feed-like-count')
    const before = Number(await count.textContent())

    await page.getByTestId('video-feed-like').click()
    await expect(page.getByTestId('video-feed-like')).toHaveAttribute('aria-pressed', 'true')
    await expect(count).toHaveText(String(before + 1))
    await page.getByTestId('video-feed-follow').click()
    await expect(page.getByTestId('video-feed-follow')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('uni-toast')).toContainText('已关注')

    await openFeed(page, DOG)
    await expect(page.getByTestId('video-feed-like')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('video-feed-follow')).toHaveAttribute('aria-pressed', 'true')

    // 关注流：只有鹰眼智能巡检的视频（机器狗）。
    await page.getByTestId('video-feed-tab-following').click()
    await expect(feed(page)).toHaveAttribute('data-feed', 'FOLLOWING')
    await expect(feed(page)).toHaveAttribute('data-video', DOG)
    await expect(page.getByTestId('video-feed-position')).toHaveCount(0)
    await expect(page.getByTestId('video-feed-next')).toHaveCount(0)

    await page.getByTestId('video-feed-like').click()
    await expect(page.getByTestId('video-feed-like')).toHaveAttribute('aria-pressed', 'false')
    await expect(count).toHaveText(String(before))
    await page.getByTestId('video-feed-follow').click()
    await expect(page.getByTestId('video-feed-follow')).toHaveAttribute('aria-pressed', 'false')

    // 从竖屏流进详情页点赞再返回竖屏流：点赞态与计数自动同步，且视频恢复播放不停在暂停态。
    await page.getByTestId('video-feed-caption').click()
    await expect(page).toHaveURL(new RegExp(`#/pages/content/video\\?videoId=${DOG}&cityCode=${CITY}`))
    await expect(page.getByTestId('content-video')).toHaveAttribute('data-state', 'ready')
    await page.getByTestId('content-video-like').click()
    await expect(page.getByTestId('content-video-like')).toHaveAttribute('aria-pressed', 'true')
    await page.goBack()
    await expect(feed(page)).toHaveAttribute('data-video', DOG)
    await expect(page.getByTestId('video-feed-like')).toHaveAttribute('aria-pressed', 'true')
    await expect(count).toHaveText(String(before + 1))
    await expect(page.getByTestId('video-feed-paused')).toHaveCount(0)
    await page.getByTestId('video-feed-like').click()
    await expect(page.getByTestId('video-feed-like')).toHaveAttribute('aria-pressed', 'false')
    await expect(count).toHaveText(String(before))
    await openFeed(page, null, '&feed=FOLLOWING')
    await expect(feed(page)).toHaveAttribute('data-state', 'empty')
    await expect(page.getByTestId('video-feed-state')).toContainText('还没有关注的作者')
    await page.getByTestId('video-feed-to-recommend').click()
    await expect(feed(page)).toHaveAttribute('data-feed', 'RECOMMEND')
    await expect(feed(page)).toHaveAttribute('data-state', 'ready')
  })

  test('CVD-005 评论：发出去在最上面、计数加一；带联系方式被拦下；商家回复标“作者”；举报记下；受权隐藏后看不到', async ({ page, request }) => {
    test.skip(!buyer, '本地后端没有开发账号（不是 dev 配置）')
    const merchant = await apiLogin(request, MERCHANT)
    test.skip(!merchant, '没有开发商家操作员')
    const reply = await commentByApi(request, merchant as Session, ROBOT, '有的，点视频下方的入口可以直接看详情')

    await signIn(page, buyer as Session)
    await openFeed(page, ROBOT)
    await expect(feed(page)).toHaveAttribute('data-video', ROBOT)
    const sideCount = page.getByTestId('video-feed-comment-count')
    const before = Number(await sideCount.textContent())
    await page.getByTestId('video-feed-comments').click()
    const sheet = page.getByTestId('video-comments')
    await expect(sheet).toHaveAttribute('data-state', 'ready')
    // 商家操作员的评论显示机构名并标“作者”。
    const authorReply = page.getByTestId(`video-comment-${reply}`)
    await expect(authorReply).toContainText('示例机器人商家')
    await expect(authorReply.getByTestId('video-comment-author')).toHaveText('作者')

    const suffix = String(Date.now() % 10000)
    const text = `看完就想带孩子去试试 ${suffix}`
    const commentInput = page.getByTestId('video-comment-input').locator('textarea')
    await commentInput.click()
    await commentInput.pressSequentially('看完就想带孩子去试试')
    await commentInput.press('Enter')
    await commentInput.pressSequentially(suffix)
    await expect(commentInput).toHaveValue(`看完就想带孩子去试试\n${suffix}`)
    // The H5 textarea mirrors its own lines in the page, so leave the input out when looking for a sent comment.
    const sent = sheet.locator('[data-testid^="video-comment-"]:not([data-testid="video-comment-input"])')
    await expect(sent.filter({ hasText: suffix })).toHaveCount(0)
    // uni H5 passes input events on every 100 ms: wait until 发送 is enabled before the click.
    await expect(page.getByTestId('video-comment-send')).not.toHaveAttribute('disabled', 'true')
    await page.getByTestId('video-comment-send').click()
    await expect(commentInput).toHaveValue('')
    const mine = sent.filter({ hasText: text })
    await expect(mine).toHaveCount(1)
    await expect(mine).toContainText('我')
    await expect(mine).toContainText('刚刚')
    await expect(page.getByTestId('video-comments-count')).toHaveText(`${before + 1} 条评论`)

    // 关键词过滤：写了手机号，不发，说明原因。
    await page.getByTestId('video-comment-input').locator('textarea').fill('详聊加微信 13800001234')
    // uni H5 passes input events on every 100 ms: wait until 发送 is enabled before the click.
    await expect(page.getByTestId('video-comment-send')).not.toHaveAttribute('disabled', 'true')
    await page.getByTestId('video-comment-send').click()
    await expect(page.getByTestId('video-comment-error')).toContainText('不允许发布')
    await expect(sent.filter({ hasText: '13800001234' })).toHaveCount(0)

    // 举报商家那条：选原因，记进客服反馈。
    await page.getByTestId(`video-comment-report-${reply}`).click()
    await page.getByText('广告引流').click()
    await expect(page.locator('uni-toast')).toContainText('已收到举报')
    if (databaseAvailable()) {
      expect(psql(`SELECT count(*) FROM content_comment_report WHERE comment_id = '${reply}';`)).toBe('1')
      expect(psql(`SELECT count(*) FROM support_feedback WHERE source = 'VIDEO_COMMENT_REPORT' AND target_id = '${reply}';`)).toBe('1')
    }

    // 商家隐藏这条（受权接口，没有页面）；重新打开就看不到了。
    const hidden = await request.post(`${API}/api/v1/content/comments/${reply}/hide`, { headers: (merchant as Session).headers })
    expect(hidden.status()).toBe(200)
    await page.getByTestId('video-comments-close').click()
    await page.getByTestId('video-feed-comments').click()
    await expect(sheet).toHaveAttribute('data-state', 'ready')
    await expect(page.getByTestId(`video-comment-${reply}`)).toHaveCount(0)
    await expect(sent.filter({ hasText: text })).toHaveCount(1)
    // 客户不能隐藏。
    const refused = await request.post(`${API}/api/v1/content/comments/${reply}/hide`, { headers: (buyer as Session).headers })
    expect(refused.status()).toBe(403)
  })

  test('CVD-006 视频详情：标题、作者“进店”、说明、内容中提到；看商品进商品页；没登录点赞去登录', async ({ page }) => {
    await openFeed(page, ROBOT)
    await page.getByTestId('video-feed-caption').click()
    await expect(page).toHaveURL(new RegExp(`#/pages/content/video\\?videoId=${ROBOT}&cityCode=${CITY}`))
    const detail = page.getByTestId('content-video')
    await expect(detail).toHaveAttribute('data-state', 'ready')
    await expect(page.getByTestId('content-video-title')).toHaveText('3 分钟看懂编程机器人')
    await expect(page.getByTestId('content-video-author')).toContainText('示例机器人商家')
    await expect(page.getByTestId('content-video-author').getByTestId('content-sponsored')).toHaveText('广告')
    // The second half is the current city once one is chosen (this test opens the page directly).
    await expect(page.getByTestId('content-video-author')).toContainText(/发布 · (东营|视频)/)
    await expect(page.getByTestId('content-video-home')).toHaveText('进店')
    await expect(page.getByTestId('content-video-caption')).toContainText('超声波加循线传感器')
    const refs = page.getByTestId('content-video-refs')
    await expect(refs.locator('[data-testid^="content-ref-"]')).toHaveCount(2)
    await expect(page.getByTestId(`content-ref-${ROBOT_KIT}`)).toContainText('编程机器人探索套装')
    await expect(refs).toContainText('内容由商家发布，价格和在售情况以商品页为准。')
    await expect(page.getByTestId('content-video-player').locator('video')).toHaveAttribute('src', /robot-coding\.mp4/)
    const detailBar = await page.getByTestId('content-video-progress').boundingBox()
    expect(detailBar).not.toBeNull()
    if (detailBar) {
      await page.mouse.click(detailBar.x + detailBar.width * 0.5, detailBar.y + detailBar.height / 2)
      await expect.poll(async () => page.getByTestId('content-video-player').locator('video').evaluate(
        (el: HTMLVideoElement) => el.currentTime,
      )).toBeGreaterThan(0.5)
    }
    await expect(page.getByTestId('content-video-primary')).toHaveText('看商品')
    await expect(page.getByTestId('content-video-secondary')).toHaveText('看场馆')
    await assertNoHorizontalOverflow(page)

    // 商家进店：跳到这家商家的商家主页，返回回到视频详情。
    await page.getByTestId('content-video-home').click()
    await expect(page).toHaveURL(new RegExp(`#/pages/mall/merchant\\?merchantId=${ROBOT_MERCHANT}&cityCode=${CITY}`))
    await expect(page.getByTestId('mall-merchant')).toHaveAttribute('data-state', 'ready')
    await page.goBack()
    await expect(detail).toHaveAttribute('data-state', 'ready')

    await page.getByTestId('content-video-primary').click()
    await expect(page).toHaveURL(new RegExp(`#/pages/mall/product\\?productId=${ROBOT_KIT}&cityCode=${CITY}`))
    await page.goBack()
    await expect(detail).toHaveAttribute('data-state', 'ready')
    await page.getByTestId('content-video-like').click()
    await expect(page).toHaveURL(/#\/pages\/service\/inspection\/login\?returnUrl=/)
    expect(loginReturnUrl(page)).toContain(`/pages/content/video?videoId=${ROBOT}&cityCode=${CITY}`)
  })

  test('CVD-007 服务商的视频进服务商主页；下线或别的城市的视频说清楚，可以从头看', async ({ page }) => {
    await page.goto(`/?n=${Date.now()}#/pages/content/video?videoId=${DOG}&cityCode=${CITY}`)
    await expect(page.getByTestId('content-video')).toHaveAttribute('data-state', 'ready')
    await expect(page.getByTestId('content-video-home')).toHaveText('主页')
    await page.getByTestId('content-video-home').click()
    await expect(page).toHaveURL(new RegExp(`#/pages/provider/detail\\?providerId=${EAGLE_PROVIDER}`))

    await page.goto(`/?n=${Date.now()}#/pages/content/video?videoId=${DOG}&cityCode=370100`)
    await expect(page.getByTestId('content-video-unavailable')).toContainText('不在当前城市展示')
    // 图文详情不收视频的 ID。
    await page.goto(`/?n=${Date.now()}#/pages/content/article?articleId=${DOG}&cityCode=${CITY}`)
    await expect(page.getByTestId('content-article-unavailable')).toBeVisible()

    await openFeed(page, '00000000-0000-4000-8000-000000000999')
    await expect(feed(page)).toHaveAttribute('data-state', 'missing')
    await page.getByTestId('video-feed-from-top').click()
    await expect(feed(page)).toHaveAttribute('data-state', 'ready')
    // 从头：运营排序第一的编程机器人。
    await expect(feed(page)).toHaveAttribute('data-video', ROBOT)
  })

  test('CVD-008 视频流连续上滑分段读完，末条继续上滑停在当前视频', async ({ page }) => {
    await openFeed(page, ROBOT)
    const swipeHint = page.getByTestId('video-feed-position')
    await expect(swipeHint).toHaveText('上滑看下一条')
    const ordered = await recommendedVideoIds(page.request, ROBOT)
    expect([...ordered].sort()).toEqual([...VIDEOS].sort())
    for (const id of ordered.slice(1)) {
      await swipeVideo(page, 'up')
      await expect(feed(page)).toHaveAttribute('data-video', id)
    }
    await expect(swipeHint).toHaveCount(0)
    await swipeVideo(page, 'up')
    await expect(feed(page)).toHaveAttribute('data-video', ordered[ordered.length - 1])
    await swipeVideo(page, 'down')
    await expect(feed(page)).toHaveAttribute('data-video', ordered[ordered.length - 2])
    await expect(swipeHint).toHaveText('上滑看下一条')
    await expect(page.getByTestId('video-feed-progress')).toBeVisible()
    // 旧客户端默认仍只收图文，商品页显式选择后才返回视频。
    const related = await page.request.get(`${API}/api/v1/content/related?refType=PRODUCT&refId=${ROBOT_KIT}&cityCode=${CITY}`)
    const items = (await related.json()).items as Array<{ articleId: string; kind: string }>
    expect(items.every((item) => item.kind !== 'VIDEO')).toBe(true)
    expect(items.map((item) => item.articleId)).not.toContain(ROBOT)
    const media = await page.request.get(related.url() + '&includeVideos=true')
    expect((await media.json()).items).toContainEqual(expect.objectContaining({ articleId: ROBOT, kind: 'VIDEO' }))
  })

  test('CVD-009 390 宽和画板并排：发现·视频频道、竖屏视频流、视频详情；320 / 430 不溢出', async ({ page }) => {
    mkdirSync(compareOutput, { recursive: true })
    mkdirSync(visualOutput, { recursive: true })
    for (const width of [320, 430, 390]) {
      await page.setViewportSize({ width, height: 844 })
      const shot = (name: string) => width === 390
        ? resolve(compareOutput, `${name}-app.png`)
        : resolve(visualOutput, `${name}-${width}.png`)

      await page.goto(`/?w=${width}&n=${Date.now()}#/pages/discover/index`)
      await expect(discover(page)).toHaveAttribute('data-state', 'ready')
      await page.getByTestId('discover-channel-video').click()
      await expect(feed(page)).toHaveAttribute('data-video', ROBOT)
      await page.getByTestId('video-feed-back').click()
      await expect(feed(page)).toHaveCount(0)
      await expect(discover(page)).toHaveAttribute('data-channel', 'VIDEO')
      await expect(page.locator('[data-testid^="discover-video-f32"]')).toHaveCount(6)
      await assertNoHorizontalOverflow(page)
      await page.screenshot({ path: shot('Discover-video'), fullPage: true })

      await openFeed(page, ROBOT)
      await expect(page.getByTestId('video-feed-entry')).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await page.screenshot({ path: shot('VideoFeed') })
      await page.getByTestId('video-feed-comments').click()
      await expect(page.getByTestId('video-comments')).toHaveAttribute('data-state', 'ready')
      await page.screenshot({ path: shot('VideoFeed-comments') })

      await page.goto(`/?w=${width}&n=${Date.now()}#/pages/content/video?videoId=${ROBOT}&cityCode=${CITY}`)
      await expect(page.getByTestId('content-video-refs')).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await page.screenshot({ path: shot('ContentVideo'), fullPage: true })
    }

    for (const [board, app] of [['Discover', 'Discover-video'], ['VideoFeed', 'VideoFeed'], ['ContentVideo', 'ContentVideo']]) {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(boardUrl(board))
      const frame = page.locator('#root > div').first()
      await expect(frame).toBeVisible()
      if (board === 'Discover') await page.getByRole('tab', { name: '视频' }).click()
      await page.waitForTimeout(300)
      await frame.screenshot({ path: resolve(compareOutput, `${board}-board.png`) })

      const image = (name: string) => `data:image/png;base64,${readFileSync(resolve(compareOutput, name)).toString('base64')}`
      await page.setViewportSize({ width: 820, height: 900 })
      await page.setContent(`
        <body style="margin:0;background:#dfe5ee;font:13px sans-serif">
          <div style="display:flex;gap:20px;padding:10px;align-items:flex-start">
            <figure style="margin:0;width:390px"><figcaption>画板 ${board}</figcaption>
              <img style="width:390px;display:block" src="${image(`${board}-board.png`)}"></figure>
            <figure style="margin:0;width:390px"><figcaption>App</figcaption>
              <img style="width:390px;display:block" src="${image(`${app}-app.png`)}"></figure>
          </div>
        </body>`)
      await page.screenshot({ path: resolve(compareOutput, `${board}-compare.png`), fullPage: true })
    }
  })
})
