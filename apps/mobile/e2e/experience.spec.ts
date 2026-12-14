import { randomUUID } from 'node:crypto'

import { expect, test, type APIRequestContext, type Page, type Route } from '@playwright/test'

import { API, BUYER, CITY, apiLogin, devPassword, psql, type Session } from './support/trade-fixtures'
import { loginWithConsent } from './support/consent'
import { swipeCarouselTo } from './support/home-carousel'

// 活动、场馆、商品演示和历史体验记录共用独立测试库。
// 数据来自 dev 环境的示例场馆（backend/.../db/development/experience），场次按灌入当天起 7 天生成；
// 超过一周没重新灌数据时，按场次断言的用例会找不到可约场次，届时按种子文件开头的说明刷新日期。
const VENUE_ID = 'b2000000-0000-4000-8000-000000000001'
const OFFLINE_VENUE_ID = 'b2000000-0000-4000-8000-000000000003'
const ROBOT_PROJECT_ID = 'b4000000-0000-4000-8000-000000000101'
const CODING_PROJECT_ID = 'b4000000-0000-4000-8000-000000000103'
const SOFTWARE = 'b1000000-0000-4000-8000-000000000004'
const COURSE = 'b1000000-0000-4000-8000-000000000005'
const KIT = 'c2000000-0000-4000-8000-000000000101'

async function openHome(page: Page): Promise<void> {
  await page.goto('/#/pages/home/index')
  await expect(page.getByTestId('home-page')).toBeVisible()
  await expect(page.getByTestId('home-city')).toContainText('东营')
}

async function openVenues(page: Page): Promise<void> {
  await openHome(page)
  await page.getByTestId('home-channel-activity').click()
  await page.getByTestId('activity-section-venues').click()
  await expect(page.getByTestId('venue-channel')).toBeVisible()
}

async function openVenue(page: Page, venueId = VENUE_ID): Promise<void> {
  await page.goto(`/?venue=${venueId}#/pages/venue/detail?venueId=${venueId}&cityCode=370500`)
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
}

// Walks the day tabs until the sessions area satisfies the check; the seed guarantees one within a week.
async function selectDayWhere(
  page: Page,
  matches: () => Promise<boolean>,
  description: string,
): Promise<void> {
  const days = page.locator('.venue-detail__day')
  const count = await days.count()
  for (let index = 0; index < count; index += 1) {
    await days.nth(index).click()
    await expect(page.getByTestId('venue-sessions-loading')).toHaveCount(0)
    if (await matches()) return
  }
  throw new Error(`no day within the strip has ${description}`)
}

test.describe('赛事研学下的场馆预约', () => {
  test('EXP-001 活动报名和场馆预约各用自己的列表与搜索范围', async ({ page }) => {
    await openHome(page)
    await expect(page.getByTestId('home-channel-experience')).toHaveCount(0)
    await page.getByTestId('home-channel-activity').click()
    await expect(page.getByTestId('activity-channel')).toBeVisible()
    await expect(page.getByTestId('venue-channel')).toBeHidden()
    await page.getByTestId('activity-section-venues').click()
    await expect(page.getByTestId('venue-channel')).toBeVisible()
    await expect(page.getByTestId('activity-channel')).toBeHidden()
    await expect(page.getByTestId('home-search-input')).toContainText('场馆')
    await page.getByTestId('home-search-input').click()
    await expect(page).toHaveURL(/scope=VENUE/i)
    await page.goBack()
    await expect(page.getByTestId('venue-channel')).toBeVisible()
    await page.getByTestId('activity-section-enrollments').click()
    await expect(page.getByTestId('activity-channel')).toBeVisible()
  })

  test('EXP-002 旧轮播目标和旧体验频道链接均打开本市场馆', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openHome(page)
    await swipeCarouselTo(page, 'experience')
    await page.getByTestId('home-carousel-action-experience').click()
    await expect(page.getByTestId('venue-channel')).toBeVisible()
    await expect(page.getByTestId('root-tab-home')).toHaveClass(/root-tab-bar__item--active/)
    await page.goto('/#/pages/home/index?channel=experience')
    await page.reload()
    await expect(page.getByTestId('home-channel-activity')).toHaveClass(/home-header__channel--active/)
    await expect(page.getByTestId('venue-channel')).toBeVisible()
  })

  test('从站点根地址进入场馆，刷新后保留城市和场馆页签', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('home-channel-activity').click()
    await page.getByTestId('activity-section-venues').click()
    await expect(page.getByTestId('venue-channel')).toBeVisible()
    await page.reload()
    await expect(page.getByTestId('home-city')).toContainText('东营')
    await expect(page.getByTestId('venue-channel')).toBeVisible()
    await expect(page.getByTestId('activity-section-venues')).toHaveAttribute('aria-pressed', 'true')
  })

  test('EXP-004 只列出本城上线场馆，切换频道后仍可继续预约', async ({ page }) => {
    await openVenues(page)
    await expect(page.locator('.venue-card__name')).toHaveText([
      '东营智享智能机器人体验馆',
      '东营户外机器人与飞控实训营地',
    ])
    await expect(page.getByTestId(`venue-card-${VENUE_ID}`)).toContainText('09:30–18:00 · 周一闭馆')
    await expect(page.getByText('已下线的示例场馆')).toHaveCount(0)
    await page.getByTestId('home-channel-recommend').click()
    await page.getByTestId('home-channel-activity').click()
    await expect(page.getByTestId('venue-channel')).toBeVisible()
  })

  test('EXP-006 场馆列表断网后可重试', async ({ page }) => {
    let failing = true
    await page.route('**/api/v1/venues?**', (route: Route) =>
      failing ? route.abort('internetdisconnected') : route.continue())
    await openVenues(page)
    await expect(page.getByTestId('venue-list-error')).toBeVisible()
    failing = false
    await page.getByTestId('venue-list-retry').click()
    await expect(page.getByTestId(`venue-card-${VENUE_ID}`)).toBeVisible()
  })
})

test.describe('场馆详情', () => {
  test('VEN-101 场馆卡 → 详情 → 选项目和场次 → “预约到馆”进确认页（游客先去登录）', async ({ page }) => {
    await openVenues(page)
    await page.getByTestId(`venue-card-${VENUE_ID}`).click()

    await expect(page.getByTestId('venue-detail-name')).toHaveText('东营智享智能机器人体验馆')
    await expect(page).toHaveURL(new RegExp(`venueId=${VENUE_ID}.*cityCode=370500`))
    await expect(page.getByTestId('venue-detail')).toContainText('09:30–18:00 · 周一闭馆')
    await expect(page.locator('.venue-detail__project-name')).toHaveText([
      '机器人避障闯关',
      '无人机模拟飞行',
      '编程体验课',
    ])
    const robot = page.getByTestId(`venue-project-${ROBOT_PROJECT_ID}`)
    await expect(robot).toHaveAttribute('aria-pressed', 'true')
    // The selected project's duration, limit and price are in the card under the pills.
    const selected = page.getByTestId('venue-project-detail')
    await expect(selected).toContainText('机器人避障闯关')
    await expect(selected).toContainText('30 分钟 · 6 岁以上 · 每场 8 人')
    await expect(selected).toContainText('未满 8 岁需 1 名成人陪同')
    await expect(selected).toContainText('¥39')
    await expect(page.getByTestId('venue-detail')).toContainText('开场 10 分钟后停止入场')
    await expect(page.locator('.root-tab-bar')).toHaveCount(0)

    const book = page.getByTestId('venue-detail-book')
    // 画板：没选场次时按钮仍是橙色，点了提示先选场次。
    await expect(book).toHaveAttribute('data-ready', 'false')
    await expect(page.getByTestId('venue-detail-bar-line')).toHaveText('请选择场次')
    await book.click()
    await expect(page.locator('uni-toast')).toContainText('请先选择一个场次')

    // Tomorrow always has bookable sessions; today may already be over.
    await page.locator('.venue-detail__day').nth(1).click()
    const open = page.locator('.venue-detail__slot[data-status="OPEN"]').first()
    await expect(open).toBeVisible()
    await open.click()
    await expect(open).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('venue-detail-bar-line')).toContainText('明天')
    await expect(page.getByTestId('venue-detail-bar-line')).toContainText('· 1 人')
    await expect(book).toHaveAttribute('data-ready', 'true')

    // E10: no longer a "coming soon" prompt. A guest is sent to sign in first, with the confirm page
    // (venue, project, session and its day in the URL) as where to come back to.
    await book.click()
    await expect(page.locator('.inspection-login__form')).toBeVisible()
    const returnUrl = decodeURIComponent(new URL(page.url().replace('/#/', '/')).searchParams.get('returnUrl') ?? '')
    expect(returnUrl).toMatch(new RegExp(`^/pages/venue/book\\?venueId=${VENUE_ID}&cityCode=370500&projectId=${ROBOT_PROJECT_ID}&sessionId=[0-9a-f-]{36}&date=\\d{4}-\\d{2}-\\d{2}$`))

    await page.goBack()
    await expect(page.getByTestId('venue-detail-name')).toBeVisible()
    await page.getByTestId('venue-detail-back').click()
    await expect(page.getByTestId('venue-channel')).toBeVisible()
  })

  test('VEN-102 已满的场次选不了；换项目或日期后已选场次清空', async ({ page }) => {
    await openVenue(page)
    await expect(page.getByTestId('venue-detail-name')).toBeVisible()

    await selectDayWhere(
      page,
      async () => (await page.locator('.venue-detail__slot[data-status="FULL"]').count()) > 0,
      'a full session',
    )
    const full = page.locator('.venue-detail__slot[data-status="FULL"]').first()
    await expect(full).toContainText('已满')
    await full.click({ force: true })
    await expect(full).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId('venue-detail-book')).toHaveAttribute('data-ready', 'false')

    const open = page.locator('.venue-detail__slot[data-status="OPEN"]').first()
    await open.click()
    await expect(page.getByTestId('venue-detail-book')).toHaveAttribute('data-ready', 'true')

    await page.locator('.venue-detail__project').nth(1).click()
    await expect(page.getByTestId('venue-sessions-loading')).toHaveCount(0)
    await expect(page.getByTestId('venue-detail-bar-line')).toHaveText('请选择场次')
    await expect(page.getByTestId('venue-detail-book')).toHaveAttribute('data-ready', 'false')
  })

  test('VEN-103 某天没有场次时说明是哪一天、哪个项目没有', async ({ page }) => {
    await openVenue(page)
    await page.getByTestId(`venue-project-${CODING_PROJECT_ID}`).click()
    await expect(page.getByTestId('venue-sessions-loading')).toHaveCount(0)

    await selectDayWhere(
      page,
      async () => (await page.getByTestId('venue-sessions-empty').count()) > 0,
      'no session for the coding class',
    )
    await expect(page.getByTestId('venue-sessions-empty')).toContainText('没有这个项目的场次')
  })

  test('VEN-104 馆内设备可按分类看，标明能不能上手', async ({ page }) => {
    await openVenue(page)
    await page.getByTestId('venue-detail-devices').click()

    await expect(page.getByTestId('venue-devices')).toBeVisible()
    await expect(page.locator('.venue-devices__card')).toHaveCount(6)
    // 画板：页头副标题写场馆和件数，列表底部不写“没有更多”。
    await expect(page.getByTestId('venue-devices-head')).toContainText('东营智享智能机器人体验馆 · 6 件')
    await expect(page.locator('.venue-devices__more')).toHaveCount(0)

    await page.getByTestId('venue-devices-tab-robot').click()
    await expect(page.locator('.venue-devices__name')).toHaveText(['编程机器人探索套装', '巡检机器狗'])
    await expect(page.locator('.venue-devices__trial')).toHaveText([
      '工作人员陪同试用',
      '只展示，不试用',
    ])

    // S4-4（体验 1.5.0）：设备关联商品在东营的价格和在售家数（画板 VenueDevices），数字来自商城开发数据。
    // 四足智能巡检机器狗在东营有两家出租：示例设备租赁商（R__dev_mall_catalog）和示例机器人商家（R__dev_mall_rental_offers），
    // 和商城卡片的“租赁 · 2 家”一致。
    await expect(page.locator('.venue-devices__offer')).toHaveText([
      /¥1,299\s*起\s*3 家在售/,
      /¥380\s*\/天\s*租赁 · 2 家/,
    ])
    await page.getByTestId('venue-devices-tab-all').click()
    await expect(page.locator('.venue-devices__card')).toHaveCount(6)
    await expect(page.locator('.venue-devices__offer')).toHaveText([
      /¥1,299\s*起\s*3 家在售/,
      /¥4,999\s*起\s*2 家在售/,
      /¥380\s*\/天\s*租赁 · 2 家/,
      /¥386\s*1 家在售/,
      /¥460\s*1 家在售/,
      /询价\s*按项目报价/,
    ])
    await expect(page.locator('.venue-devices__notice')).toHaveText('到馆可看真机，想买或想租到商品页选商家')
    // 点设备进商品页选商家，返回回到设备列表。
    await page.locator('.venue-devices__card').first().click()
    await expect(page.getByTestId('mall-product-name')).toHaveText('编程机器人探索套装')
    await page.getByTestId('mall-product-back').click()
    await expect(page.getByTestId('venue-devices')).toBeVisible()
    await page.getByTestId('venue-devices-tab-robot').click()

    // The button at the bottom leads back to the venue, where a visit is booked.
    await page.getByTestId('venue-devices-book').click()
    await expect(page.getByTestId('venue-detail-name')).toBeVisible()
    await page.getByTestId('venue-detail-devices').click()
    await expect(page.locator('.venue-devices__card').first()).toBeVisible()

    await page.getByTestId('venue-devices-back').click()
    await expect(page.getByTestId('venue-detail-name')).toBeVisible()
  })

  test('VEN-105 已下线、别的城市、缺参数的链接都落到“场馆不存在”，并能回频道', async ({
    page,
  }) => {
    for (const query of [
      `venueId=${OFFLINE_VENUE_ID}&cityCode=370500`,
      `venueId=${VENUE_ID}&cityCode=370100`,
      'cityCode=370500',
      'venueId=not-a-uuid&cityCode=370500',
    ]) {
      await page.goto(`/?case=${encodeURIComponent(query)}#/pages/venue/detail?${query}`)
      await expect(page.getByTestId('venue-detail-missing')).toContainText('场馆不存在或已下线')
      await expect(page.getByTestId('venue-detail-book')).toHaveCount(0)
    }

    await page.getByTestId('venue-detail-to-channel').click()
    await expect(page.getByTestId('venue-channel')).toBeVisible()
  })

  test('VEN-106 场馆和场次加载失败都可重试', async ({ page }) => {
    let failingVenue = true
    let failingSessions = true
    await page.route(`**/api/v1/venues/${VENUE_ID}?**`, (route: Route) =>
      failingVenue ? route.abort('internetdisconnected') : route.continue())
    await page.route(`**/api/v1/venues/${VENUE_ID}/sessions?**`, (route: Route) =>
      failingSessions ? route.abort('internetdisconnected') : route.continue())

    await openVenue(page)
    await expect(page.getByTestId('venue-detail-error')).toContainText('场馆加载失败')

    failingVenue = false
    await page.getByTestId('venue-detail-retry').click()
    await expect(page.getByTestId('venue-detail-name')).toBeVisible()
    await expect(page.getByTestId('venue-sessions-error')).toContainText('场次加载失败')

    failingSessions = false
    await page.getByTestId('venue-sessions-retry').click()
    await expect(page.getByTestId('venue-sessions-error')).toHaveCount(0)
    await expect(page.locator('.venue-detail__slot').first()).toBeVisible()
  })
})

test('VIS-EXP 活动报名、场馆预约、场馆详情、馆内设备在 320/375/430 无横向溢出并留存截图', async ({ page }, testInfo) => {
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await openHome(page)
    await page.getByTestId('home-channel-activity').click()
    await page.getByTestId('activity-section-enrollments').click()
    await expect(page.getByTestId('activity-channel')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await page.screenshot({ path: testInfo.outputPath(`activity-enrollment-${width}.png`) })
    await page.getByTestId('activity-section-venues').click()
    await expect(page.locator('.venue-card').first()).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await page.screenshot({ path: testInfo.outputPath(`venue-list-${width}.png`) })

    await page.getByTestId(`venue-card-${VENUE_ID}`).click()
    await expect(page.getByTestId('venue-detail-name')).toBeVisible()
    await selectDayWhere(page, async () => await page.locator('.venue-detail__slot').count() > 0, 'a scheduled session')
    await assertNoHorizontalOverflow(page)
    await page.screenshot({ path: testInfo.outputPath(`venue-detail-${width}.png`), fullPage: true })

    await page.getByTestId('venue-detail-devices').click()
    await expect(page.locator('.venue-devices__card').first()).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await page.screenshot({ path: testInfo.outputPath(`venue-devices-${width}.png`) })

    await page.getByTestId('venue-devices-back').click()
    await page.getByTestId('venue-detail-back').click()
    await expect(page.getByTestId('venue-channel')).toBeVisible()
  }
})

test('EXP-007 商品有多个关联场馆时可选择，馆内设备的预约按钮也能进入该馆', async ({ page }) => {
  await page.goto(`/#/pages/mall/product?productId=${KIT}&cityCode=${CITY}`)
  await page.getByTestId('product-try-first-VENUE').click()
  await expect(page.getByTestId('experience-pick')).toContainText('选择预约场馆')
  await page.getByTestId('experience-pick-' + VENUE_ID).click()
  await expect(page.getByTestId('venue-detail-name')).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('product-try-first-VENUE')).toBeVisible()
  await page.getByTestId('product-try-first-devices').click()
  await page.getByTestId('venue-devices-book').click()
  await expect(page.getByTestId('venue-detail-name')).toBeVisible()
  await expect(page).toHaveURL(new RegExp('venueId=' + VENUE_ID))
})

test('EXP-008 游客从我的进入体验记录时登录后返回原页，直接打开旧记录入口可去登录', async ({ page }) => {
  await page.goto('/#/pages/mine/experience-records')
  await expect(page.getByTestId('experience-records-guest')).toBeVisible()
  await page.goto('/#/pages/mine/index')
  await page.getByTestId('mine-link-experience_records').click()
  await expect(page.locator('.inspection-login__form')).toBeVisible()
  await page.getByTestId('login-switch-mode').click()
  await page.locator('.inspection-login__input input').nth(0).fill(BUYER)
  await page.locator('.inspection-login__input input').nth(1).fill(devPassword())
  await loginWithConsent(page, page.locator('.inspection-login__submit'))
  await expect(page).toHaveURL(/\/pages\/mine\/experience-records/)
  await expect(page.getByTestId('experience-records')).toBeVisible()
  await expect(page.getByTestId('experience-records-guest')).toHaveCount(0)
})

async function signIn(page: Page, session: Session): Promise<void> {
  await page.addInitScript((token) => {
    localStorage.setItem('inspection.accessToken', token)
  }, session.token)
}

async function records(request: APIRequestContext, session: Session, experienceId: string) {
  const query = '?experienceId=' + experienceId
  const response = await request.get(`${API}/api/v1/experience/records${query}`, { headers: session.headers })
  expect(response.ok()).toBe(true)
  return (await response.json()) as {
    total: number
    items: Array<{ recordId: string; status: string }>
  }
}

test.describe('试用、试听与体验记录', () => {
  let session: Session

  test.beforeEach(async ({ request }) => {
    const signedIn = await apiLogin(request, BUYER)
    expect(signedIn).toBeTruthy()
    session = signedIn!
    const active = (await records(request, session, COURSE)).items.find(item => item.status === 'ACTIVE')
    if (active) {
      const ended = await request.post(`${API}/api/v1/experience/records/${active.recordId}/end`, { headers: session.headers })
      expect(ended.ok()).toBe(true)
    }
  })

  test('TRIAL-001 旧的软件直达链接提示下线，浏览器和接口均不能启动计时', async ({ page, request }) => {
    await signIn(page, session)
    const previous = await records(request, session, SOFTWARE)
    const starts: string[] = []
    page.on('request', req => {
      if (req.method() === 'POST' && req.url().endsWith('/api/v1/experience/trials')) starts.push(req.url())
    })
    await page.goto(`/#/pages/experience/software-trial?experienceId=${SOFTWARE}`)
    await expect(page.getByTestId('trial-retired')).toBeVisible()
    await expect(page.getByTestId('trial-remaining')).toHaveCount(0)
    const response = await request.post(API + '/api/v1/experience/trials', {
      headers: session.headers, data: { experienceId: SOFTWARE },
    })
    expect(response.status()).toBe(409)
    expect((await records(request, session, SOFTWARE)).total).toBe(previous.total)
    expect(starts).toEqual([])
  })

  test('TRIAL-002 旧课程试听链接进入播放器，打开链接本身不会计时', async ({ page, request }) => {
    await signIn(page, session)
    const previous = await records(request, session, COURSE)
    await page.goto(`/#/pages/experience/course-trial?experienceId=${COURSE}`)
    await expect(page.getByTestId('course-trial-play')).toBeVisible()
    await expect(page).toHaveURL(/pages\/course\/trial\?experienceItemId=/)
    expect((await records(request, session, COURSE)).total).toBe(previous.total)
  })

  test('TRIAL-004 试听、继续播放和再次试听与账号历史记录一致', async ({ page, request }) => {
    await signIn(page, session)
    await page.goto(`/#/pages/experience/course-trial?experienceId=${COURSE}`)

    const playAndRead = async () => {
      const created = page.waitForResponse(response => response.url().endsWith('/api/v1/experience/trials') &&
        response.request().method() === 'POST' && response.ok())
      await page.getByTestId('course-trial-play').click()
      const record = await (await created).json()
      await expect.poll(() => page.locator('video').evaluate(video => (video as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2)
      return record.recordId as string
    }
    const first = await playAndRead()
    const list = '/#/pages/mine/experience-records?tab=ONLINE'
    await page.goto(list)
    const row = page.getByTestId(`experience-record-${first}`)
    await row.getByText('继续试听').click()
    await expect(page).toHaveURL(new RegExp('/pages/course/trial\\?experienceItemId=' + COURSE))
    await expect(page.getByTestId('course-trial-buy')).toContainText('立即报名')
    expect(await playAndRead()).toBe(first)

    await page.goto(list)
    await row.getByText('查看记录', { exact: true }).click()
    await expect(page.getByTestId('trial-course-running')).toBeVisible()
    await page.getByTestId('trial-end').click()
    await page.getByTestId('trial-end-confirm').click()
    await expect(page.getByTestId('trial-over-title')).toHaveText('试听已结束')
    await page.goto(list)
    await row.getByText('再次试听').click()
    const next = await playAndRead()
    expect(next).not.toBe(first)
    expect((await records(request, session, COURSE)).items[0]).toMatchObject({ recordId: next, status: 'ACTIVE' })
  })

  test('TRIAL-003 我的仍可查看历史软件记录和到馆预约', async ({ page }) => {
    const experienceId = randomUUID()
    const recordId = randomUUID()
    // 模拟旧版本留下的已结束记录。测试专用记录只写入 test-stack 校验的隔离库。
    psql(`BEGIN;
      INSERT INTO experience_item (id,type,title,login_required,sort_order,status,trial_minutes)
      VALUES ('${experienceId}','SOFTWARE_TRIAL','历史软件试用',true,0,'OFFLINE',25);
      INSERT INTO experience_record(id,account_id,experience_id,kind,started_at,expires_at,ended_at)
      SELECT '${recordId}',id,'${experienceId}','TRIAL',now()-interval '1 hour',now()-interval '35 minutes',now()-interval '50 minutes'
      FROM identity_user WHERE login_name='${BUYER}';
      COMMIT;`)
    try {
      await signIn(page, session)
      await page.route('**/api/v1/venue-bookings?**', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
      await page.goto('/#/pages/mine/index')
      await page.getByTestId('mine-link-experience_records').click()
      const row = page.getByTestId(`experience-record-${recordId}`)
      await expect(row).toContainText('历史软件试用')
      await expect(row.getByText('再次试用')).toHaveCount(0)
      await page.getByTestId('experience-records-tab-venue').click()
      await page.getByTestId('experience-records-venue-retry').click()
      await expect(page.getByTestId('experience-records-all-bookings')).toBeVisible()
      await page.getByTestId('experience-records-tab-online').click()
      await row.getByText('查看记录', { exact: true }).click()
      await expect(page.getByTestId('trial-over-title')).toContainText('已结束')
      await assertNoHorizontalOverflow(page)
    } finally {
      psql(`BEGIN; DELETE FROM experience_record WHERE id='${recordId}';
        DELETE FROM experience_item WHERE id='${experienceId}'; COMMIT;`)
    }
  })
})
