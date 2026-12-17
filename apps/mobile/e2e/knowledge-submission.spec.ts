import { randomUUID } from 'node:crypto'

import { expect, test } from '@playwright/test'

import { loginWithConsent } from './support/consent'
import { openSignedIn } from './support/account-fixtures'
import { testAdmin } from './support/test-stack'
import { API, apiLogin, BUYER, CITY, devPassword, MERCHANT } from './support/trade-fixtures'

const path = '/api/v1/content/knowledge-submissions'
const review = '/api/v1/ops/content/knowledge-submissions'

test('访客从发布面板选写知识，登录后回到所选表单', async ({ page }) => {
  await page.goto('/#/pages/discover/index')
  await page.getByTestId('discover-publish').click()
  await expect(page.getByTestId('publish-video')).toBeVisible()
  await expect(page.getByTestId('publish-mine')).toBeVisible()
  await page.getByTestId('publish-knowledge').click()
  await expect(page).toHaveURL(/pages\/service\/inspection\/login/)
  await expect(page.getByTestId('login-resume')).toContainText('写知识')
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
    await op.getByRole('button', { name: '通过并发布' }).click()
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
    await action('remove').click()
    await op.locator('.el-message-box:visible').getByRole('button', { name: '下线' }).click()
    await expect.poll(() => search(CITY)).toHaveLength(0)
    expect((await request.get(article + CITY)).status()).toBe(404)
    await page.goBack()
    await page.reload()
    await expect(mine(submissionId)).toContainText('已下线')
    await id('my-videos-delete-' + rejectedId).click()
    await page.locator('.uni-modal__btn_primary').click()
    await expect(mine(rejectedId)).toHaveCount(0)
  } finally {
    await op.close()
    for (const item of ids) await request.delete(API + path + '/' + item, { headers: user.headers })
  }
})
