import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'

import { expect, test } from '@playwright/test'

import { loginWithConsent } from './support/consent'
import { openSignedIn } from './support/account-fixtures'
import { testAdmin } from './support/test-stack'
import { API, apiLogin, BUYER, CITY, devPassword, MERCHANT } from './support/trade-fixtures'

const path = '/api/v1/content/knowledge-submissions'
const review = '/api/v1/ops/content/knowledge-submissions'

test('访客从发布面板选资讯投稿，登录后回到所选表单', async ({ page }) => {
  await page.goto('/#/pages/discover/index')
  await page.getByTestId('discover-publish').click()
  await expect(page.getByTestId('publish-video')).toBeVisible()
  await expect(page.getByTestId('publish-mine')).toBeVisible()
  await page.getByTestId('publish-knowledge').click()
  await expect(page).toHaveURL(/pages\/service\/inspection\/login/)
  await expect(page.getByTestId('login-resume')).toContainText('资讯投稿')
  const account = page.getByTestId('login-password-name')
  if (!await account.isVisible()) await page.getByTestId('login-switch-mode').click()
  await account.locator('input').fill(BUYER)
  await page.getByTestId('login-password-value').locator('input').fill(devPassword())
  await loginWithConsent(page, page.getByTestId('login-password-submit'))
  await expect(page.getByTestId('knowledge-write')).toBeVisible()
})

test('知识投稿在审核前不可见，审核后按城市发布，退回、下线和删除各自生效', async ({ page, request, browser }, info) => {
  test.setTimeout(180_000)
  const password = process.env.DEV_OPERATOR_PASSWORD
  test.skip(!password, '需要独立验收栈提供的运营账号')
  const user = await apiLogin(request, BUYER)
  const other = await apiLogin(request, MERCHANT)
  if (!user || !other || !password) throw new Error('请先启动验收栈')
  const title = '机器人使用笔记' + Date.now().toString(36)
  const body = '第一次体验编程机器人。\n先熟悉操作界面，再看演示。'
  const photo = await request.get(API + '/api/v1/dev-media/images/preview/robot-rover.jpg')
  expect(photo.status()).toBe(200)
  const file = { name: 'robot.jpg', mimeType: 'image/jpeg', buffer: await photo.body() }
  const id = (name: string) => page.getByTestId(name)
  const mine = (key: string) => id('my-videos-item-' + key)
  const search = async (cityCode: string, channel = 'KNOWLEDGE') => {
    const response = await request.get(API + '/api/v1/content/feed', {
      params: { cityCode, channel, page: 1, size: 10, keyword: title },
    })
    expect(response.status()).toBe(200)
    return (await response.json()).items
  }
  const snap = async (name: string) => page.screenshot({ path: info.outputPath(name + '.png') })
  const choose = async (name: string) => {
    const picker = page.waitForEvent('filechooser')
    await id(name).click()
    await (await picker).setFiles(file)
  }

  await openSignedIn(page, user.token, '/pages/discover/index')
  await id('discover-publish').click()
  await id('publish-knowledge').click()
  await id('knowledge-submit').click()
  await expect(id('knowledge-error')).toContainText('标题')
  await id('knowledge-title').locator('input').fill(title)
  await id('knowledge-body').locator('textarea').fill(body)
  await choose('knowledge-cover')
  await choose('knowledge-add')
  await expect(id('knowledge-add')).toContainText('1/9')
  await id('knowledge-category-TECHNOLOGY').click()
  await id('knowledge-ai-no').click()
  await id('knowledge-rights').click()
  await snap('write')
  const submitted = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST')
  await id('knowledge-submit').click()
  const response = await submitted
  expect(response.status(), (await response.text()).slice(0, 180)).toBe(201)
  const draft = response.request().postDataJSON()
  const key = response.request().headers()['idempotency-key']
  const { submissionId } = await response.json()
  const submit = (data: typeof draft, requestKey: string) => request.post(API + path, {
    headers: { ...user.headers, 'Idempotency-Key': requestKey }, data,
  })
  const op = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  const ids = [submissionId]
  try {
    await expect(mine(submissionId)).toContainText('审核中')
    await id('mine-video').click()
    await expect(mine(submissionId)).toHaveCount(0)
    await id('mine-knowledge').click()
    await expect(mine(submissionId)).toContainText(title)
    await snap('pending')
    await mine(submissionId).getByText('查看投稿').click()
    await expect(id('knowledge-pending-body')).toContainText('先熟悉操作界面')
    await expect(id('knowledge-pending').locator('textarea, input')).toHaveCount(0)
    await snap('pending-readonly')
    await id('knowledge-pending-back').click()
    await expect(id('knowledge-pending')).toHaveCount(0)
    await expect(mine(submissionId)).toContainText('审核中')
    const replay = await submit(draft, key)
    expect(replay.status()).toBe(200)
    expect((await replay.json()).submissionId).toBe(submissionId)
    expect((await submit({ ...draft, body: '另一篇' }, key)).status()).toBe(409)
    expect(await search(CITY)).toHaveLength(0)
    expect((await request.get(API + review, { headers: user.headers })).status()).toBe(403)
    expect((await request.delete(API + path + '/' + submissionId, { headers: other.headers })).status()).toBe(404)
    const rejected = await submit({ ...draft, title: '待补充' + title, imageUrls: [] }, randomUUID())
    expect(rejected.status()).toBe(201)
    const rejectedId = (await rejected.json()).submissionId
    ids.push(rejectedId)

    await op.goto(testAdmin + '/video-reviews')
    await op.getByPlaceholder('请输入用户名').fill('dev-operator')
    await op.getByPlaceholder('请输入密码').fill(password)
    await op.locator('form').getByRole('button', { name: '登录' }).click()
    await op.getByTestId('review-knowledge').click()
    const action = (name: string, key = submissionId) => op.getByTestId('knowledge-review-' + name + '-' + key)
    await action('play').click()
    const preview = op.getByTestId('knowledge-review-preview')
    await expect(preview).toContainText(body)
    await expect(preview.locator('img')).toHaveCount(2)
    await expect.poll(() => preview.locator('img').evaluateAll(imgs => imgs.every(img => (img as HTMLImageElement).naturalWidth > 0))).toBe(true)
    // 短正文配一张方形封面和一张方形配图，打开预览就应能完整核对两张图。
    await expect(preview.locator('img').first()).toBeInViewport({ ratio: 0.99 })
    await expect(preview.locator('img').last()).toBeInViewport({ ratio: 0.99 })
    await op.locator('.el-dialog:visible .el-dialog__headerbtn').first().click()
    await action('reject', rejectedId).click()
    await op.locator('.el-dialog:visible textarea').fill('请补充使用步骤')
    await op.getByTestId('video-review-reject-confirm').click()
    await expect(op.getByText('退回原因：请补充使用步骤')).toBeVisible()
    await action('approve').click()
    const approved = op.waitForResponse(r => r.url().endsWith('/' + submissionId + '/approve'))
    await expect(op.getByTestId('knowledge-review-confirm')).toBeDisabled()
    await op.getByTestId('knowledge-rights-checked').click()
    await op.getByTestId('knowledge-review-confirm').click()
    const approvedResponse = await approved
    expect(approvedResponse.status(), (await approvedResponse.text()).slice(0, 180)).toBe(200)
    const { articleId } = await approvedResponse.json()
    expect(await search(CITY)).toMatchObject([{ articleId, kind: 'KNOWLEDGE', author: { kind: 'USER' } }])
    expect(await search(CITY, 'RECOMMEND')).toMatchObject([{ articleId }])
    expect(await search('370100')).toHaveLength(0)
    const article = API + '/api/v1/content/articles/' + articleId + '?cityCode='
    expect((await request.get(article + '370100')).status()).toBe(404)
    await page.reload()
    await expect(mine(rejectedId)).toContainText('请补充使用步骤')
    await expect(mine(submissionId)).toContainText('已发布')
    await mine(submissionId).click()
    await expect(id('content-article-title')).toHaveText(title)
    await expect(id('content-article')).toContainText('先熟悉操作界面')
    await expect(id('content-article-figure')).toBeVisible()
    await expect(id('content-article-author')).toContainText('用户投稿')
    await expect(id('content-article-author-avatar')).toHaveCSS('background-color', 'rgb(122, 90, 248)')
    // H5 的 uni-image 用 div 背景绘制，隐藏的 img 下载完毕时画面可能仍为空。
    const figure = id('content-article-figure-image')
    await expect(figure.locator('div').first()).toHaveCSS('background-image', /^url\(/)
    await figure.locator('img').evaluate(async (img: HTMLImageElement) => {
      await img.decode()
      await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    })
    await snap('article')
    // 运营列表在数据库筛选后再分页。举报详情按作品定位，不回退到未筛选的列表。
    const authorization = await approvedResponse.request().headerValue('authorization')
    if (!authorization) throw new Error('审核操作缺少运营登录凭据')
    const operator = { headers: { Authorization: authorization } }
    const filtered = async (params: Record<string, string>) => {
      const result = await request.get(API + review, { headers: operator.headers, params: { ...params, size: '1' } })
      expect(result.status()).toBe(200)
      return result.json()
    }
    expect(await filtered({ articleId, keyword: '东营', category: 'TECHNOLOGY', source: 'ORIGINAL' }))
      .toMatchObject({ total: 1, items: [{ submissionId }] })
    const hiddenBy: Record<string, string>[] = [
      { keyword: '%' }, { category: 'POLICY' }, { source: 'LICENSED' }, { status: 'PENDING' },
    ]
    for (const params of hiddenBy) {
      expect(await filtered({ articleId, ...params })).toMatchObject({ total: 0, items: [] })
    }
    expect(await filtered({ articleId, keyword: title })).toMatchObject({ total: 1, items: [{ submissionId }] })
    expect(await filtered({ articleId: randomUUID() })).toMatchObject({ total: 0, items: [] })
    const video = await request.get(API + '/api/v1/ops/content/video-submissions', {
      headers: operator.headers, params: { articleId },
    })
    expect(video.status()).toBe(200)
    expect(await video.json()).toMatchObject({ total: 0, items: [] })
    const report = await request.post(API + '/api/v1/content/social/report', {
      headers: other.headers, data: { articleId, cityCode: CITY, reason: 'OTHER' },
    })
    expect(report.status()).toBe(200)
    const queue = '/api/v1/ops/content/social/moderation'
    await op.goto(testAdmin + '/content/social')
    const searchReport = op.getByPlaceholder('搜索作品标题、评论或原因')
    await searchReport.fill(title)
    const searched = op.waitForResponse(r => {
      const url = new URL(r.url())
      return url.pathname === queue && url.searchParams.get('keyword') === title
    })
    await searchReport.press('Enter')
    const { items } = await (await searched).json()
    expect(items).toMatchObject([{ articleId, type: 'REPORT', reason: 'OTHER', closed: false }])
    const row = op.locator('tr').filter({ hasText: title })
    await expect(row).toHaveCount(1)
    await row.getByRole('button', { name: '查看投稿' }).click()
    await expect.poll(() => new URL(op.url()).searchParams.get('articleId')).toBe(articleId)
    await expect(action('remove')).toBeVisible()
    await expect(action('play', rejectedId)).toHaveCount(0)
    const reason = '请补充图片拍摄地点说明后重新投稿'
    expect((await request.post(API + review + '/' + submissionId + '/remove', {
      headers: operator.headers, data: { reason: '  ' },
    })).status()).toBe(400)
    await action('remove').click()
    await op.getByPlaceholder('请说明具体的下架原因').fill(reason)
    await op.screenshot({ path: info.outputPath('review-removal.png'), animations: 'disabled' })
    await op.getByTestId('knowledge-review-remove-confirm').click()
    await expect.poll(() => search(CITY)).toHaveLength(0)
    expect((await request.get(article + CITY)).status()).toBe(404)
    await page.goBack()
    await page.reload()
    await expect(mine(submissionId)).toContainText('已下线')
    await expect(mine(submissionId)).toContainText(reason)
    await snap('removal-feedback')
    const archived = await request.post(API + '/api/v1/ops/content/social/moderate', {
      headers: operator.headers, data: { id: items[0].id, version: items[0].version, action: 'close' },
    })
    expect(archived.status()).toBe(200)
    const closed = await request.get(API + queue, {
      headers: operator.headers, params: { keyword: title, tab: 'closed' },
    })
    expect(await closed.json()).toMatchObject({ items: [{ articleId, closed: true }] })
    expect((await request.get(article + CITY)).status()).toBe(404)
    await id('my-videos-delete-' + rejectedId).click()
    await page.locator('.uni-modal__btn_primary').click()
    await expect(mine(rejectedId)).toHaveCount(0)
  } finally {
    await op.close()
    for (const item of ids) await request.delete(API + path + '/' + item, { headers: user.headers })
  }
})

test('全国授权转载保留草稿、退回再投和私有核验，核验后才显示来源与 AI 声明', async ({ page, request, browser }) => {
  test.setTimeout(180_000)
  const password = process.env.DEV_OPERATOR_PASSWORD
  test.skip(!password, '需要独立验收栈提供的运营账号')
  const author = await apiLogin(request, 'dev-organizer')
  const reader = await apiLogin(request, 'dev-provider')
  if (!author || !reader || !password) throw new Error('请先启动验收栈')
  const title = '隔离验收 · 无人机摄影构图 ' + randomUUID().slice(0, 8)
  const ids: string[] = []
  let saved: { id: string; revision: number } | null = null
  const id = (name: string) => page.getByTestId(name).last()
  const choose = async (name: string, file: string) => {
    const picker = page.waitForEvent('filechooser')
    await id(name).click()
    await (await picker).setFiles(resolve(__dirname, '../src/static/images/preview/', file))
  }
  const op = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  const submit = async () => {
    const response = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST')
    await id('knowledge-submit').click()
    const submitted = await response
    expect(submitted.status()).toBe(201)
    const item = await submitted.json()
    ids.push(item.submissionId)
    expect(item).toMatchObject({ title, status: 'PENDING', hasProof: true, cityCode: 'ALL', source: 'LICENSED', aiGenerated: true })
    expect(item).not.toHaveProperty('proofId')
    await expect(id('my-videos-item-' + item.submissionId)).toBeVisible()
    return item
  }

  try {
    await openSignedIn(page, author.token, '/pages/content/write')
    await id('knowledge-title').locator('input').fill(title)
    await id('knowledge-category-TECHNOLOGY').click()
    await id('knowledge-body').locator('textarea').fill('远景和前景可以相互映衬。')
    await choose('knowledge-cover', 'content-drone-buy.jpg')
    await id('knowledge-licensed').click()
    await id('knowledge-author').locator('input').fill('隔离测试作者')
    await id('knowledge-url').locator('input').fill('https://news.example.org/test-only')
    await choose('knowledge-proof', 'content-patrol-drone.jpg')
    await id('knowledge-all').click()
    await id('knowledge-ai-yes').click()
    await id('knowledge-rights').click()
    const saving = page.waitForResponse(r => r.url().includes(path + '/drafts/') && r.request().method() === 'PUT')
    await id('knowledge-save').click()
    const response = await saving
    expect(response.status()).toBe(200)
    const result = await response.json()
    saved = { id: result.id, revision: result.revision }
    const drafts = API + path + '/drafts'
    const privateList = await (await request.get(drafts, { headers: reader.headers })).json()
    expect(privateList.items.some((item: { id: string }) => item.id === result.id)).toBe(false)
    const stale = await request.put(drafts + '/' + result.id, {
      headers: author.headers, data: { ...result.draft, draftRevision: 0 },
    })
    expect(stale.status()).toBe(409)
    const copied = await request.put(drafts + '/' + randomUUID(), {
      headers: reader.headers, data: { ...result.draft, draftRevision: 0 },
    })
    expect(copied.status()).toBe(400)
    await id('knowledge-edit-' + result.id).click()
    await expect(id('knowledge-title').locator('input')).toHaveValue(title)
    await id('knowledge-submit').click()
    await expect(id('knowledge-error')).toContainText('授权')
    await id('knowledge-rights').click()
    const first = await submit()
    saved = null
    const ownList = await (await request.get(drafts, { headers: author.headers })).json()
    expect(ownList.items.some((item: { id: string }) => item.id === result.id)).toBe(false)
    const proof = API + review + '/' + first.submissionId + '/proof'
    expect((await request.get(proof, { headers: author.headers })).status()).toBe(403)
    expect((await request.get(proof, { headers: reader.headers })).status()).toBe(403)
    await op.goto(testAdmin + '/news-reviews?status=PENDING')
    await op.getByPlaceholder('请输入用户名').fill('dev-operator')
    await op.getByPlaceholder('请输入密码').fill(password)
    await op.locator('form').getByRole('button', { name: '登录' }).click()
    await op.getByTestId('knowledge-review-reject-' + first.submissionId).click()
    await op.locator('.el-dialog:visible textarea').fill('请补充构图细节')
    await op.getByTestId('video-review-reject-confirm').click()
    await expect(op.getByTestId('knowledge-review-reject-' + first.submissionId)).toHaveCount(0)
    const revise = API + path + '/' + first.submissionId + '/revise'
    expect((await request.get(revise, { headers: reader.headers })).status()).toBe(404)
    await page.reload()
    await id('my-videos-item-' + first.submissionId).getByText('修改后重新投稿').click()
    await expect(id('knowledge-author').locator('input')).toHaveValue('隔离测试作者')
    await id('knowledge-body').locator('textarea').fill('测试示例。近景保留树影，远景保留山体。')
    await id('knowledge-rights').click()
    const revision = await submit()
    expect(revision.revisionOf).toBe(first.submissionId)
    await op.reload()
    const image = op.waitForResponse(r => r.url().endsWith('/' + revision.submissionId + '/proof'))
    await op.getByTestId('knowledge-review-approve-' + revision.submissionId).click()
    const receipt = await image
    expect(receipt.status()).toBe(200)
    expect(receipt.headers()['cache-control']).toContain('no-store')
    await expect(op.getByTestId('knowledge-review-confirm')).toBeDisabled()
    await op.getByTestId('knowledge-rights-checked').click()
    const next = op.waitForResponse(r => r.url().endsWith('/' + revision.submissionId + '/approve'))
    await op.getByTestId('knowledge-review-confirm').click()
    const { articleId } = await (await next).json()
    for (const city of [CITY, '370100']) {
      const article = await (await request.get(API + '/api/v1/content/articles/' + articleId + '?cityCode=' + city)).json()
      expect(article.newsCategory).toBe('TECHNOLOGY')
      expect(article.newsSource).toMatch(/授权转载.*隔离测试作者.*AI/)
      expect(article.blocks).toContainEqual(expect.objectContaining({ type: 'NOTICE', text: expect.stringContaining('news.example.org') }))
      expect(JSON.stringify(article)).not.toContain(result.draft.proofId)
    }
  } finally {
    await op.close()
    for (const key of ids.reverse()) await request.delete(API + path + '/' + key, { headers: author.headers })
    if (saved) await request.delete(API + path + '/drafts/' + saved.id + '?revision=' + saved.revision, { headers: author.headers })
  }
})
