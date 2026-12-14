import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { testAdmin, testApi } from './support/test-stack'

test.use({ trace: 'off', viewport: { width: 1366, height: 900 } })

test('运营新建的专业服务草稿可删除，内容引用期间保留，取消删除后仍可编辑', async ({ page, request }) => {
  const password = process.env.DEV_OPERATOR_PASSWORD
  test.skip(!password, '需独立测试库运营账号')
  const title = '航拍草稿-' + randomUUID().slice(0, 8)
  const base = testApi + '/api/v1/ops/pro-services'
  await page.goto(testAdmin + '/pro-services/new')
  await page.locator('input[autocomplete=username]').fill('dev-operator')
  await page.locator('input[autocomplete=current-password]').fill(password!)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  const formField = (label: string) => page.locator('.el-form-item').filter({ has: page.getByText(label, { exact: true }) })
  await formField('服务商').locator('.el-select').click()
  await page.getByRole('option').filter({ hasNotText: '已停用' }).first().click()
  await formField('场景分类').locator('.el-select').click()
  await page.getByRole('option', { name: '文旅', exact: true }).click()
  await formField('标题').locator('input').fill(title)
  await formField('简介').locator('input').fill('仅供删除验收')
  await page.getByText('按项目报价', { exact: true }).click()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  const dialog = page.locator('.el-message-box')
  const created = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/ops/pro-services' && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  const response = await created
  expect(response.status()).toBe(201)
  const { serviceId, version } = await response.json()
  const headers = { Authorization: (await response.request().headerValue('authorization'))! }
  const url = base + '/' + serviceId
  const articleBase = testApi + '/api/v1/ops/content/articles'
  const data = { title: '引用' + title, authorKind: 'PLATFORM', authorName: '测试运营', kind: 'KNOWLEDGE',
    blocks: [], refs: [{ type: 'PRO_SERVICE', refId: serviceId, title }] }
  const article = await request.post(articleBase, { headers, data })
  expect(article.status()).toBe(201)
  const source = await article.json()
  await page.goto(testAdmin + '/pro-services')
  const row = page.getByRole('row').filter({ hasText: title })
  const remove = row.getByRole('button', { name: '删除', exact: true })
  await expect(row).toBeVisible()
  await expect(remove).toHaveCount(0)
  const blocked = await request.delete(url, { headers, params: { version } })
  expect(blocked.status()).toBe(409)
  expect((await blocked.json()).code).toBe('OPS_PRO_SERVICE_NOT_DELETABLE')
  expect((await request.delete(articleBase + '/' + source.articleId, { headers, params: { version: source.version } })).ok()).toBe(true)
  await page.reload()
  await remove.click()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(remove).toBeVisible()
  expect((await request.get(url, { headers })).ok()).toBe(true)
  await remove.click()
  const deletion = page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/pro-services/' + serviceId) && r.request().method() === 'DELETE')
  await dialog.getByRole('button', { name: '删除', exact: true }).click()
  expect((await deletion).status()).toBe(200)
  await expect(row).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: '新建服务' })).toBeVisible()
  await expect(row).toHaveCount(0)
  expect((await request.get(url, { headers })).status()).toBe(404)
  const dangling = await request.post(articleBase, { headers, data })
  expect(dangling.status()).toBe(422)
  expect((await dangling.json()).code).toBe('OPS_CONTENT_TARGET_DELETED')
})
