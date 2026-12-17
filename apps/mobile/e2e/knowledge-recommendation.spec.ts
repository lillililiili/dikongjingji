import { randomUUID } from 'node:crypto'

import { expect, test as base, type APIRequestContext, type Page } from '@playwright/test'

import { openSignedIn } from './support/account-fixtures'
import { API, apiLogin, BUYER, CITY, MERCHANT, psql, type Session } from './support/trade-fixtures'

const cover = '/api/v1/dev-media/images/preview/robot-rover.jpg'
const content = API + '/api/v1/content'
const otherCity = '370100'
const articlePath = (id: string) => '/api/v1/content/articles/' + id
const action = (id: string, kind: 'engagement' | 'read' | 'like', city = CITY) =>
  API + articlePath(id) + '/' + kind + '?cityCode=' + city

function articles() {
  return {
    latest: randomUUID(), lead: randomUUID(), older: randomUUID(),
    draft: randomUUID(), elsewhere: randomUUID(), video: randomUUID(),
  }
}

const test = base.extend<{ stories: ReturnType<typeof articles> & { keyword: string } }>({
  stories: async ({}, use) => {
    const ids = articles()
    const keyword = '选型' + randomUUID().slice(0, 8)
    const owned = Object.values(ids).map(id => `'${id}'`).join(',')
    // 只在 test-stack 的独立库准备文章。两篇完整文章仅相差一秒，另有更晚的短文。
    psql(`
      BEGIN;
      INSERT INTO content_article (id, kind, title, author_kind, author_name, city_code, cover_url,
        status, published_at, video_duration_seconds, video_orientation)
      SELECT id::uuid, kind, '${keyword}' || title, 'PLATFORM', '技术编辑', city, '${cover}', status,
        now() - seconds * interval '1 second', CASE WHEN kind='VIDEO' THEN 30 END,
        CASE WHEN kind='VIDEO' THEN 'PORTRAIT' END
      FROM (VALUES
        ('${ids.latest}',    'KNOWLEDGE', '简讯', '${CITY}', 'PUBLISHED', 1),
        ('${ids.lead}',      'KNOWLEDGE', '指南', '${CITY}', 'PUBLISHED', 2),
        ('${ids.older}',     'KNOWLEDGE', '实测', '${CITY}', 'PUBLISHED', 3),
        ('${ids.draft}',     'KNOWLEDGE', '初稿', '${CITY}', 'DRAFT', 0),
        ('${ids.elsewhere}', 'KNOWLEDGE', '异地', '${otherCity}', 'PUBLISHED', 0),
        ('${ids.video}',     'VIDEO',     '视频', '${CITY}', 'PUBLISHED', 0)
      ) AS sample(id, kind, title, city, status, seconds);
      INSERT INTO content_article_block (article_id, sort_order, block_type, text)
        VALUES ('${ids.latest}', 1, 'PARAGRAPH', '机器人选型速览。');
      INSERT INTO content_article_block (article_id, sort_order, block_type, text, image_url, image_alt)
      SELECT a.id, b.* FROM content_article a CROSS JOIN (VALUES
        (1, 'PARAGRAPH', '挑选巡检机器人时，先沿作业路线走上一圈。记录最窄通道的宽度、转弯处的空间、台阶和坡道的位置。再用卷尺测量门槛高度，拍下地面接缝和排水沟。把这些情况标在路线图上，就能判断轮式底盘能否连续通过，哪些位置需要绕行，哪里适合设置充电点。', NULL, NULL),
        (2, 'IMAGE', NULL, '${cover}', '机器人底盘'),
        (3, 'PARAGRAPH', '试机时带上实际工作需要的相机和传感器，按计划速度跑完整条路线。观察转弯过程中画面是否稳定，在相同点位对比读数清晰度。记录满电出发和返回后的电量，预留返航余量。如果路线跨越室内外，再检查进出门口时定位是否可靠。整理好记录，让服务团队结合场地给出机型和维护建议。', NULL, NULL),
        (4, 'TIP', '在相同时间、相同光线和相同载荷下复测，保留路线图和测试记录，便于比较不同机型。', NULL, NULL)
      ) AS b(sort_order, block_type, text, image_url, image_alt)
      WHERE a.id IN ('${ids.lead}', '${ids.older}', '${ids.draft}', '${ids.elsewhere}');
      COMMIT;
    `)
    try {
      await use({ ...ids, keyword })
    } finally {
      // 正文、阅读和点赞由文章外键级联删除。不要清理账号下其他测试的互动。
      psql(`BEGIN;
        DELETE FROM content_ops_change WHERE subject_type='ARTICLE' AND subject_id IN (${owned});
        DELETE FROM content_article WHERE id IN (${owned});
        COMMIT;`)
    }
  },
})

test.use({ trace: 'off' })

async function engagement(request: APIRequestContext, id: string, session?: Session) {
  const response = await request.get(action(id, 'engagement'), { headers: session?.headers })
  expect(response.status()).toBe(200)
  return response.json()
}

async function feed(request: APIRequestContext, params: Record<string, string | number> = {}): Promise<string[]> {
  const response = await request.get(content + '/feed', {
    params: { cityCode: CITY, channel: 'KNOWLEDGE', page: 1, size: 10, ...params },
  })
  expect(response.status()).toBe(200)
  return (await response.json()).items.map((item: { articleId: string }) => item.articleId)
}

async function checkLead(page: Page, id: string) {
  const cards = page.locator('[data-testid^="discover-article-"]')
  await expect(cards.first()).toHaveAttribute('data-testid', 'discover-article-' + id)
  await expect(cards.first()).toHaveClass(/discover__row--lead/)
  await expect(cards.first()).toContainText('精选知识')
  await expect(page.locator('.discover__row--lead')).toHaveCount(1)
  const keys = await cards.evaluateAll(rows => rows.map(row => row.getAttribute('data-testid')))
  expect(new Set(keys).size).toBe(keys.length)
}

test('知识首篇优先完整正文，短暂打开不计阅读，停留和点赞改变推荐，后台下线后移除', async ({ page, request, stories }, info) => {
  test.setTimeout(90_000)
  const password = process.env.DEV_OPERATOR_PASSWORD
  const user = await apiLogin(request, BUYER)
  if (!password || !user) throw new Error('需要独立测试栈提供的运营和客户账号')
  const { lead, older, keyword } = stories
  const tab = page.getByTestId('discover-channel-knowledge')
  const card = (id: string) => page.getByTestId('discover-article-' + id)
  const back = page.getByTestId('content-article-back')
  const readers = page.getByTestId('knowledge-readers')
  const like = page.getByTestId('knowledge-like')
  const mutation = (name: 'read' | 'like', method = 'PUT') => page.waitForResponse(response =>
    response.request().method() === method && new URL(response.url()).pathname === articlePath(older) + '/' + name)

  await openSignedIn(page, user.token, '/pages/discover/index')
  await tab.click()
  await checkLead(page, lead)
  await card(lead).click()
  await expect(page.getByTestId('content-article-title')).toHaveText(keyword + '指南')
  await expect(readers).toContainText('0')
  await back.click()
  await checkLead(page, lead)

  const read = mutation('read')
  const opened = Date.now()
  await card(older).click()
  await expect(page.getByTestId('content-article-title')).toHaveText(keyword + '实测')
  await expect(readers).toContainText('0')
  const counted = await read
  expect(Date.now() - opened).toBeGreaterThanOrEqual(7900)
  expect(counted.status()).toBe(200)
  await expect(readers).toContainText('1')
  expect(await engagement(request, older)).toMatchObject({ readerCount: 1, likeCount: 0 })
  expect(await engagement(request, lead)).toMatchObject({ readerCount: 0 })
  expect((await feed(request))[0]).toBe(older)

  for (const liked of [true, false, true]) {
    const changed = mutation('like', liked ? 'PUT' : 'DELETE')
    await like.click()
    expect((await changed).status()).toBe(200)
    await expect(like).toHaveAttribute('aria-label', liked ? '取消点赞' : '点赞')
    expect(await engagement(request, older, user)).toMatchObject({ liked, likeCount: Number(liked), readerCount: 1 })
  }
  await back.click()
  await tab.click()
  await checkLead(page, older)
  await page.screenshot({ path: info.outputPath('knowledge-lead.png') })

  const operator = await request.post(API + '/api/v1/auth/login', { data: { loginName: 'dev-operator', password } })
  expect(operator.status()).toBe(200)
  const offline = await request.post(API + '/api/v1/ops/content/articles/' + older + '/offline', {
    headers: { Authorization: 'Bearer ' + (await operator.json()).accessToken }, data: { version: 0 },
  })
  expect(offline.status()).toBe(200)
  await tab.click()
  await checkLead(page, lead)
  await expect(card(older)).toHaveCount(0)
  expect((await request.put(action(older, 'read'), { headers: user.headers })).status()).toBe(404)
})

test('知识互动按账号去重并校验可见范围，点赞重排不改变搜索和已开始的翻页', async ({ page, request, stories }) => {
  test.setTimeout(60_000)
  const user = await apiLogin(request, BUYER)
  const other = await apiLogin(request, MERCHANT)
  if (!user || !other) throw new Error('需要独立测试栈提供的客户和商家账号')
  const { latest, lead, older, draft, elsewhere, video, keyword } = stories
  const headers = user.headers
  await page.goto('/#/pages/content/article?articleId=' + older + '&cityCode=' + CITY)
  await expect(page.getByTestId('content-article-title')).toHaveText(keyword + '实测')
  await expect(page.getByTestId('knowledge-readers')).toContainText('0')
  await page.getByTestId('knowledge-like').click()
  await expect(page).toHaveURL(/pages\/service\/inspection\/login/)
  expect(await engagement(request, older)).toMatchObject({ articleId: older, readerCount: 0, likeCount: 0, liked: false })
  for (const kind of ['read', 'like'] as const) {
    expect((await request.put(action(older, kind))).status()).toBe(401)
    for (const id of [draft, elsewhere, video]) {
      expect((await request.put(action(id, kind), { headers })).status()).toBe(404)
    }
  }
  expect((await request.get(action(elsewhere, 'engagement', otherCity))).status()).toBe(200)
  expect((await request.get(action(elsewhere, 'engagement'))).status()).toBe(404)
  expect(await feed(request, { keyword: randomUUID() })).toEqual([])
  const first = await feed(request, { size: 2 })
  expect(first).toEqual([lead, latest])

  const put = (kind: 'read' | 'like') => request.put(action(older, kind), { headers })
  const likes = await Promise.all([put('like'), put('like'), put('like')])
  for (const response of likes) expect(response.status()).toBe(200)
  expect(await engagement(request, older, user)).toMatchObject({ readerCount: 0, likeCount: 1, liked: true })
  expect(await engagement(request, older, other)).toMatchObject({ likeCount: 1, liked: false })
  expect(await engagement(request, older)).toMatchObject({ likeCount: 1, liked: false })
  expect((await feed(request)).slice(0, 3)).toEqual([older, latest, lead])
  expect(await feed(request, { keyword })).toEqual([latest, lead, older])
  const next = await feed(request, { page: 2, size: 2, leadArticleId: first[0] })
  expect(next[0]).toBe(older)
  expect(new Set([...first, ...next]).size).toBe(first.length + next.length)

  const unlikes = await Promise.all([1, 2].map(() => request.delete(action(older, 'like'), { headers })))
  for (const response of unlikes) expect(response.status()).toBe(200)
  expect(await engagement(request, older, user)).toMatchObject({ likeCount: 0, liked: false })
  expect((await feed(request))[0]).toBe(lead)
  const reads = await Promise.all([put('read'), put('read'), put('read')])
  for (const response of reads) expect(response.status()).toBe(200)
  expect(await engagement(request, older)).toMatchObject({ readerCount: 1 })
  expect((await request.put(action(older, 'read'), { headers: other.headers })).status()).toBe(200)
  expect(await engagement(request, older)).toMatchObject({ readerCount: 2 })
})

test('知识作者和发布机构的互动不提权，旧赞保留显示，过期阅读退出统计', async ({ request, stories }) => {
  const user = await apiLogin(request, BUYER)
  const merchant = await apiLogin(request, MERCHANT)
  if (!user || !merchant) throw new Error('需要独立测试栈提供的客户和商家账号')
  const { older, lead, latest } = stories
  psql(`
    UPDATE content_article SET author_kind='USER',
      author_account_id=(SELECT id FROM identity_user WHERE login_name='${BUYER}') WHERE id='${older}';
    UPDATE content_article SET author_kind='MERCHANT', sponsored=true,
      author_org_id=(SELECT m.organization_id FROM identity_user u
                     JOIN identity_organization_member m ON u.id=m.user_id
                     WHERE u.login_name='${MERCHANT}' AND m.member_status='ACTIVE' LIMIT 1) WHERE id='${latest}';
  `)
  for (const [id, editor] of [[older, user], [latest, merchant]] as const) {
    for (const kind of ['read', 'like'] as const) {
      expect((await request.put(action(id, kind), { headers: editor.headers })).status()).toBe(200)
    }
    expect(await engagement(request, id, editor)).toMatchObject({ readerCount: 1, likeCount: 1, liked: true })
  }
  expect((await feed(request))[0]).toBe(lead)
  for (const kind of ['read', 'like'] as const) {
    expect((await request.put(action(older, kind), { headers: merchant.headers })).status()).toBe(200)
  }
  expect((await feed(request))[0]).toBe(older)
  psql(`
    UPDATE content_knowledge_like SET liked_at=now()-interval '8 days' WHERE article_id='${older}';
    UPDATE content_knowledge_read SET last_read_at=now()-interval '8 days' WHERE article_id='${older}';
  `)
  expect(await engagement(request, older)).toMatchObject({ readerCount: 0, likeCount: 2 })
  expect((await request.put(action(older, 'like'), { headers: merchant.headers })).status()).toBe(200)
  expect((await feed(request))[0]).toBe(lead)
})
