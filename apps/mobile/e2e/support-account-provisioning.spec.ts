import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { openSignedIn, randomPhone, signUpByApi } from './support/account-fixtures'
import { testAdmin } from './support/test-stack'
import { API, apiLogin, psql } from './support/trade-fixtures'
import { startDeskReception } from './support/reception-fixtures'

const accounts = API + '/api/v1/ops/support-accounts'
const menu = '/platform/support-accounts'
const loginUrl = API + '/api/v1/auth/login'
const knownPassword = () => process.env.DEV_OPERATOR_PASSWORD!
const newDraft = () => ({
  loginName: 'desk-' + randomUUID().slice(0, 12), displayName: '验收客服',
  password: 'Cs1!' + randomBytes(18).toString('hex'),
})
test.use({ viewport: { width: 1366, height: 900 }, trace: 'off' })
test.beforeEach(() => {
  test.skip(!knownPassword() || process.env.E2E_OPS_CONTENT_TEST !== '1', '需要独立测试库与运营员测试凭据')
  test.setTimeout(120_000)
})

async function loginPage(page: Page, path: string, loginName: string, password: string) {
  await page.goto(testAdmin + path)
  await page.locator('input[autocomplete=username]').fill(loginName)
  await page.locator('input[autocomplete=current-password]').fill(password)
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  await expect(page).toHaveURL(testAdmin + path)
}

async function login(request: APIRequestContext, loginName: string, password: string) {
  const response = await request.post(loginUrl, { data: { loginName, password } })
  expect(response.status()).toBe(200)
  const data = await response.json()
  return { headers: { Authorization: 'Bearer ' + data.accessToken }, refreshToken: data.refreshToken }
}

test('运营开通专职客服，回复 App 平台会话，停用后旧会话与新登录均失效', async ({ page, browser, request }) => {
  const draft = newDraft()
  await loginPage(page, menu, 'dev-operator', knownPassword())
  await page.getByRole('button', { name: '开通客服账号' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: '显示名' }).fill(draft.displayName)
  await dialog.getByRole('textbox', { name: '用户名' }).fill(draft.loginName)
  await dialog.locator('input[type=password]').fill(draft.password)
  await dialog.getByRole('button', { name: '确认开通' }).click()
  const row = page.locator('.el-table__row').filter({ hasText: draft.loginName })
  await expect(row).toContainText('在用')
  const customer = await signUpByApi(request, randomPhone())
  const customerPage = await browser.newPage({ baseURL: process.env.PLAYWRIGHT_BASE_URL })
  await openSignedIn(customerPage, customer.token, '/pages/mine/help')
  await customerPage.getByTestId('help-contact-platform').click()
  const question = '请查询我的预约 ' + draft.loginName
  await customerPage.getByTestId('support-chat-input').locator('textarea').fill(question)
  await customerPage.getByTestId('support-chat-send').click()
  const support = await browser.newPage()
  await loginPage(support, '/support/conversations', draft.loginName, draft.password)
  await startDeskReception(support)
  await support.locator('button[data-conversation-id]').filter({ hasText: question }).click()
  const answer = '请在我的预约中查看 ' + draft.loginName
  await support.locator('.thread textarea').fill(answer)
  await support.getByRole('button', { name: '发送' }).click()
  await expect(customerPage.getByTestId('support-chat')).toContainText(answer, { timeout: 25_000 })
  await support.goto(testAdmin + menu)
  await expect(support).toHaveURL(/\/forbidden/)
  const staff = await login(request, draft.loginName, draft.password)
  expect((await request.get(API + '/api/v1/ops/feedback', { headers: staff.headers })).status()).toBe(200)
  expect((await request.put(API + '/api/v1/ops/cities/370500/service-status', {
    headers: staff.headers, data: { serviceStatus: 'OPEN', note: '权限边界验收', version: 0 },
  })).status()).toBe(403)
  expect((await request.post(accounts, { headers: { ...staff.headers, 'Idempotency-Key': randomUUID() }, data: newDraft() })).status()).toBe(403)
  await row.getByRole('button', { name: '停用' }).click()
  await page.getByRole('button', { name: '确认停用' }).click()
  await expect(row).toContainText('已停用')
  await page.reload()
  await expect(row).toContainText('已停用')
  expect((await request.get(API + '/api/v1/ops/feedback', { headers: staff.headers })).status()).toBe(401)
  expect((await request.post(API + '/api/v1/auth/refresh', { data: { refreshToken: staff.refreshToken } })).status()).toBe(401)
  expect((await request.post(loginUrl, { data: { loginName: draft.loginName, password: draft.password } })).status()).toBe(401)
  await customerPage.close()
  await support.close()
})

test('并发开通只写一份账号和审计，冲突不改密，运营、老账号及机构人员均受保护', async ({ request }) => {
  const draft = newDraft()
  const operator = await login(request, 'dev-operator', knownPassword())
  const headers = { ...operator.headers, 'Idempotency-Key': randomUUID() }
  expect((await request.get(accounts)).status()).toBe(401)
  const provider = await apiLogin(request, 'dev-provider')
  expect(provider).toBeTruthy()
  expect((await request.get(accounts, { headers: provider!.headers })).status()).toBe(403)
  const results = await Promise.all([1, 2].map(() => request.post(accounts, {
    headers, data: { ...draft, roles: ['PLATFORM_OPERATOR'] },
  })))
  expect(results.map(r => r.status())).toEqual([200, 200])
  const created = await results[0].json()
  expect(await results[1].json()).toEqual(created)
  expect(Object.keys(created)).toEqual(['accountId'])
  const id = created.accountId as string
  expect(id).toMatch(/^[a-f0-9-]{36}$/)
  const wrongPassword = await request.post(accounts, { headers, data: { ...draft, password: newDraft().password } })
  expect(wrongPassword.status()).toBe(409)
  expect((await wrongPassword.json()).code).toBe('OPS_IDEMPOTENCY_KEY_REUSED')
  await login(request, draft.loginName, draft.password)
  for (const loginName of ['dev-operator', 'dev-support', 'dev-provider']) {
    const blocked = await request.post(accounts, { headers: { ...headers, 'Idempotency-Key': randomUUID() }, data: { ...draft, loginName } })
    expect(blocked.status()).toBe(409)
    const existing = psql(`SELECT id FROM identity_user WHERE login_name='${loginName}'`)
    expect((await request.post(accounts + '/' + existing + '/disable', { headers })).status()).toBe(404)
  }
  const disabled = await Promise.all([1, 2].map(() => request.post(accounts + '/' + id + '/disable', { headers })))
  expect(disabled.map(r => r.status())).toEqual([204, 204])
  expect(psql(`SELECT string_agg(r.role_code, ',') FROM identity_user_role ur JOIN identity_role r ON r.id=ur.role_id WHERE ur.user_id='${id}'`)).toBe('PLATFORM_SUPPORT')
  expect(psql(`SELECT action_code, count(*) FROM identity_auth_audit WHERE target_id='${id}' AND actor_user_id=(SELECT id FROM identity_user WHERE login_name='dev-operator') GROUP BY action_code ORDER BY action_code`))
    .toBe('SUPPORT_ACCOUNT_CREATE|1\nSUPPORT_ACCOUNT_DISABLE|1')
  await login(request, 'dev-operator', knownPassword())
})

test('第二家平台机构看不到该账号，已承担其他角色的账号也受保护', async ({ request }) => {
  const operator = await login(request, 'dev-operator', knownPassword())
  const headers = { ...operator.headers, 'Idempotency-Key': randomUUID() }
  const draft = newDraft()
  const created = await request.post(accounts, { headers, data: draft })
  expect(created.status()).toBe(200)
  const { accountId } = await created.json()
  expect(accountId).toMatch(/^[a-f0-9-]{36}$/)
  const other = newDraft()
  const org = randomUUID()
  const user = randomUUID()
  // Isolated test fixtures for a second platform tenant and an account with a second responsibility.
  psql(`BEGIN;
    INSERT INTO identity_organization(id,organization_code,organization_type,organization_name)
      VALUES ('${org}','${org}','PLATFORM','客服隔离验收');
    INSERT INTO identity_user(id,login_name,display_name,password_hash,default_organization_id)
      VALUES ('${user}','${other.loginName}','隔离运营',crypt('${other.password}',gen_salt('bf')),'${org}');
    INSERT INTO identity_organization_member(organization_id,user_id) VALUES ('${org}','${user}');
    INSERT INTO identity_user_role(user_id,role_id) SELECT '${user}',id FROM identity_role WHERE role_code='PLATFORM_OPERATOR';
    COMMIT;`)
  try {
    const otherSession = await login(request, other.loginName, other.password)
    const otherHeaders = { ...otherSession.headers, 'Idempotency-Key': randomUUID() }
    const list = await request.get(accounts, { headers: otherHeaders })
    expect(list.status()).toBe(200)
    expect((await list.json()).total).toBe(0)
    expect((await request.post(accounts + '/' + accountId + '/disable', { headers: otherHeaders })).status()).toBe(404)
    psql(`INSERT INTO identity_user_role(user_id,role_id) SELECT '${accountId}',id FROM identity_role WHERE role_code='CUSTOMER'`)
    expect((await request.post(accounts + '/' + accountId + '/disable', { headers })).status()).toBe(404)
    expect(psql(`SELECT status FROM identity_user WHERE id='${accountId}'`)).toBe('ACTIVE')
  } finally {
    psql(`UPDATE identity_user_role SET valid_until=now() WHERE user_id='${accountId}' AND role_id=(SELECT id FROM identity_role WHERE role_code='CUSTOMER');
          UPDATE identity_user SET status='DISABLED',token_version=token_version+1 WHERE id='${user}';`)
    expect((await request.post(accounts + '/' + accountId + '/disable', { headers })).status()).toBe(204)
  }
})
