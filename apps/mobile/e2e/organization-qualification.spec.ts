import { randomUUID } from 'node:crypto'
import { expect, test, type Page, type APIResponse } from '@playwright/test'
import { testApi, testAdmin, testContainer, testDatabase, testFiles } from './support/test-stack'

test.use({ trace: 'off', screenshot: 'off' })

async function login(page: Page, account: string, password: string) {
  await page.goto(testAdmin + '/login')
  await page.locator('input[autocomplete="username"]').fill(account)
  await page.locator('input[autocomplete="current-password"]').fill(password)
  const wait = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST')
  await page.getByRole('button', {name: '登录', exact: true}).click()
  const res = await wait
  expect(res.status()).toBe(200)
  await expect(page).not.toHaveURL(/\/login(\?|$)/)
  return { Authorization: 'Bearer ' + (await res.json()).accessToken }
}

async function ok(response: APIResponse) {
  expect(response.ok(), response.status() + ' ' + new URL(response.url()).pathname).toBe(true)
  return response.json()
}

test('企业补证、撤回、退回重提、独立复核和变更草稿', async ({ browser, page, request }) => {
  test.setTimeout(150000)
  test.skip(!process.env.DEV_OPERATOR_PASSWORD, '需要独立验收运营账号')
  for (const origin of [testApi, testAdmin]) expect(['127.0.0.1','localhost']).toContain(new URL(origin).hostname)
  process.env.PG_CONTAINER = testContainer
  process.env.PG_DB = testDatabase
  process.env.S6_JAVA_TMPDIR = testFiles
  process.env.BASE_URL = testApi
  const fx = require('../../../infra/scripts/s6-rehearsal/lib.cjs')
  const ids = new Set<string>()
  const other = await browser.newContext()
  const enterprise = await other.newPage()
  const unique = randomUUID().slice(0, 8)
  const creditCode = '9137050000' + unique.toUpperCase()
  const name = '资质验收机构' + unique
  const username = 'qual-' + unique
  const status = enterprise.getByTestId('qualification-status')
  try {
    const platform = await login(page, 'dev-operator', process.env.DEV_OPERATOR_PASSWORD!)
    const detail = await ok(await request.post(testApi + '/api/v1/ops/organizations', {
      headers: {...platform, 'Idempotency-Key': randomUUID()}, data: {name, type:'PROVIDER',cityCode:'370100',creditCode},
    }))
    const id = detail.organization.organizationId
    ids.add(id)
    const ops = testApi + '/api/v1/ops/organizations/' + id
    const account = await ok(await request.post(ops + '/accounts',{headers:platform,data:{loginName:username,displayName:name,roles:['PROVIDER_OPERATOR']}}))
    ids.add(account.accountId ?? account.account.accountId)
    ids.add(username)
    const member = await login(enterprise, username, account.initialPassword)
    const mine = testApi + '/api/v1/provider/organization'
    await enterprise.goto(testAdmin + '/workbench/organization')
    await expect(status).toHaveText('待补资料')
    await enterprise.getByLabel('统一社会信用代码').fill(creditCode)
    await enterprise.getByRole('button',{name:'保存草稿',exact:true}).click()
    await expect(enterprise.getByText('草稿已保存',{exact:true})).toBeVisible()
    await enterprise.getByRole('button',{name:'提交审核',exact:true}).click()
    await expect(enterprise.getByText('请上传营业执照后再提交',{exact:true})).toBeVisible()
    const draft = await ok(await request.get(mine, {headers:member}))
    const incomplete = await request.put(mine + '/qualification',{headers:member,data:{subjectName:name,licenseNumber:creditCode,version:draft.qualification.version}})
    expect(incomplete.status()).toBe(409)
    expect((await incomplete.json()).code).toBe('OPS_QUALIFICATION_INCOMPLETE')
    await enterprise.locator('input[type=file]').first().setInputFiles({name:'执照.pdf',mimeType:'application/pdf',buffer:fx.PDF})
    await expect(enterprise.getByRole('button',{name:'执照.pdf',exact:true})).toBeVisible()
    await enterprise.getByRole('button',{name:'提交审核',exact:true}).click()
    await expect(status).toHaveText('待审核')
    await expect(enterprise.getByLabel('统一社会信用代码')).toHaveCount(0)
    await enterprise.getByRole('button',{name:'撤回申请',exact:true}).click()
    await enterprise.locator('.el-popconfirm:visible button').last().click()
    await expect(status).toHaveText('待补资料')
    await enterprise.getByRole('button',{name:'提交审核',exact:true}).click()
    await expect(status).toHaveText('待审核')
    const detailUrl = testAdmin + '/organizations/' + id
    const legacyReview = detailUrl + '/qualification/review'
    await page.goto(detailUrl)
    await expect(page.getByRole('button',{name:'进入独立审核页'})).toHaveCount(0)
    await expect(page.getByRole('button',{name:'执照.pdf',exact:true})).toBeVisible()
    await expect(page.getByRole('button',{name:'审核通过',exact:true})).toBeEnabled()
    await expect(page.locator('input[type=file]')).toHaveCount(0)
    await page.getByRole('button',{name:'退回补正',exact:true}).click()
    await page.getByRole('button',{name:'确认退回'}).click()
    await expect(page.getByText('请填写企业可以据此补正的原因')).toBeVisible()
    await page.getByLabel('退回原因').fill('请补充经营范围')
    await page.getByRole('button',{name:'确认退回'}).click()
    await expect(page.getByTestId('qualification-status')).toHaveText('退回补正')
    await enterprise.reload()
    await expect(enterprise.getByText('退回原因：请补充经营范围')).toBeVisible()
    await enterprise.getByRole('button',{name:'按意见补正'}).click()
    await enterprise.getByLabel('经营范围').fill('机器人技术服务')
    await enterprise.getByRole('button',{name:'提交审核',exact:true}).click()
    await expect(status).toHaveText('待审核')
    await page.goto(legacyReview)
    await expect(page).toHaveURL(detailUrl)
    await page.getByRole('button',{name:'审核通过',exact:true}).click()
    await page.getByRole('button',{name:'确认通过',exact:true}).click()
    await expect(page.getByTestId('qualification-status')).toHaveText('已通过')
    await enterprise.reload()
    await enterprise.getByRole('button',{name:'申请变更'}).click()
    await enterprise.getByLabel('行业资质说明').fill('核对新版资料')
    await enterprise.getByRole('button',{name:'保存草稿',exact:true}).click()
    await expect(enterprise.getByText('草稿已保存',{exact:true})).toBeVisible()
    const change = await ok(await request.get(mine,{headers:member}))
    expect(change.organization.qualificationReviewedAt).toBeTruthy()
    // 运营协助填报、上传，企业正式提交后，同一运营可以审核这版申请。
    const assistUrl = detailUrl + '/qualification/assist'
    const reviewUrl = ops + '/qualification/review'
    await page.goto(assistUrl)
    await page.getByLabel('经营范围').fill('机器人技术服务及维修')
    await page.getByRole('button',{name:'保存草稿',exact:true}).click()
    await expect(page.getByText('草稿已保存',{exact:true})).toBeVisible()
    await page.locator('input[type=file]').first().setInputFiles({name:'代传执照.pdf',mimeType:'application/pdf',buffer:fx.PDF})
    await expect(page.getByRole('button',{name:'代传执照.pdf',exact:true})).toBeVisible()
    await enterprise.reload()
    await enterprise.getByRole('button',{name:'提交审核',exact:true}).click()
    await expect(status).toHaveText('待审核')
    await page.goto(detailUrl)
    const approve = page.getByRole('button',{name:'审核通过',exact:true})
    const reject = page.getByRole('button',{name:'退回补正',exact:true})
    await expect(approve).toBeEnabled()
    await expect(reject).toBeEnabled()
    expect((await ok(await request.get(reviewUrl,{headers:platform}))).canReview).toBe(true)
    const pending = await ok(await request.get(mine,{headers:member}))
    expect(pending.organization.qualificationReviewedAt).toBeNull()
    expect(pending.qualification.history.map((h:{event:string})=>h.event)).toEqual(expect.arrayContaining(['SUBMITTED','WITHDRAWN','REJECTED','APPROVED']))
    expect(pending.qualification.submittedByName).toBe(name)
    await approve.click()
    await page.getByRole('button',{name:'确认通过',exact:true}).click()
    await expect(page.getByTestId('qualification-status')).toHaveText('已通过')
    await enterprise.reload()
    await expect(status).toHaveText('已通过')

    // 同一运营正式代交下一版后，需要其他运营审核。
    await page.goto(assistUrl)
    await page.getByRole('button',{name:'申请变更',exact:true}).click()
    await page.getByRole('button',{name:'提交审核',exact:true}).click()
    await expect(page.getByTestId('qualification-status')).toHaveText('待审核')
    await page.goto(detailUrl)
    await expect(page.getByText('本版申请由当前账号提交，请由另一位平台运营人员审核。',{exact:true})).toBeVisible()
    await expect(approve).toBeDisabled()
    await expect(reject).toBeDisabled()
    const own = await ok(await request.get(reviewUrl,{headers:platform}))
    expect(own.canReview).toBe(false)
    for (const decision of ['APPROVE','REJECT']) {
      const result = await request.post(reviewUrl,{headers:platform,data:{
        decision, reason: decision === 'REJECT' ? '请补充经营范围' : undefined, version:own.detail.qualification.version,
      }})
      expect(result.status()).toBe(403)
      expect((await result.json()).code).toBe('OPS_QUALIFICATION_SELF_REVIEW')
    }
    // 撤回后由企业重提，运营的上一版提交记录不影响新一版。
    await page.goto(assistUrl)
    await page.getByRole('button',{name:'撤回申请',exact:true}).click()
    await page.locator('.el-popconfirm:visible button').last().click()
    await expect(page.getByTestId('qualification-status')).toHaveText('待补资料')
    await enterprise.reload()
    await enterprise.getByRole('button',{name:'提交审核',exact:true}).click()
    await expect(status).toHaveText('待审核')
    await page.goto(detailUrl)
    await expect(approve).toBeEnabled()
    await reject.click()
    await page.getByLabel('退回原因').fill('请上传更新后的执照')
    await page.getByRole('button',{name:'确认退回'}).click()
    await expect(page.getByTestId('qualification-status')).toHaveText('退回补正')
    await enterprise.reload()
    await expect(enterprise.getByText('退回原因：请上传更新后的执照')).toBeVisible()
  } finally {
    await other.close()
    if (ids.size) { fx.removeLocalFiles(ids); fx.purge([...ids]) }
  }
})
