import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { openSignedIn, randomPhone, signUpByApi } from './support/account-fixtures'
import { testAdmin, testApi } from './support/test-stack'
import { psql } from './support/trade-fixtures'

const platform = testApi + '/api/v1/platform/support'
const inboxPath = '/support/conversations'
const bearer = (token: string) => ({ Authorization: 'Bearer ' + token })
test.use({ trace: 'off' })

async function login(request: APIRequestContext, loginName: string, password: string) {
  const res = await request.post(testApi + '/api/v1/auth/login', { data: { loginName, password } })
  expect(res.status()).toBe(200)
  return (await res.json()).accessToken as string
}

async function openAgent(request: APIRequestContext, page: Page, operator: string, displayName: string) {
  const loginName = 'desk-' + randomUUID().slice(0, 12)
  const password = 'T3!' + randomBytes(16).toString('hex')
  const result = await request.post(testApi + '/api/v1/ops/support-accounts', {
    headers: { ...bearer(operator), 'Idempotency-Key': randomUUID() },
    data: { loginName, password, displayName },
  })
  expect(result.status()).toBe(200)
  const { accountId } = await result.json()
  const token = await login(request, loginName, password)
  await page.goto(testAdmin + inboxPath)
  await page.locator('[autocomplete=username]').fill(loginName)
  await page.locator('[autocomplete=current-password]').fill(password)
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  await expect(page.getByTestId('reception-toggle')).toBeVisible()
  return { accountId: accountId as string, headers: bearer(token), page }
}

async function sendCustomer(page: Page, text: string) {
  await page.getByTestId('support-chat-input').locator('textarea').fill(text)
  await page.getByTestId('support-chat-send').click()
  await expect(page.getByTestId('support-chat-log')).toContainText(text)
}

async function anotherInquiry(request: APIRequestContext) {
  const user = await signUpByApi(request, randomPhone())
  const opened = await request.post(testApi + '/api/v1/conversations', {
    headers: user.headers, data: { counterpartKind: 'PLATFORM' },
  })
  expect(opened.ok()).toBe(true)
  const { conversationId } = await opened.json()
  const sent = await request.post(testApi + '/api/v1/conversations/' + conversationId + '/messages', {
    headers: { ...user.headers, 'Idempotency-Key': randomUUID() }, data: { text: '想了解服务预约流程。' },
  })
  expect(sent.status()).toBe(201)
  return conversationId as string
}

async function reply(page: Page, text: string) {
  await page.locator('.thread textarea').fill(text)
  await page.getByRole('button', { name: '发送', exact: true }).click()
}

async function rejectedSocketReply(page: Page, ticket: string, conversationId: string) {
  return page.evaluate(({ ticket, conversationId }) => new Promise<number>((resolve, reject) => {
    const url = new URL('/api/v1/support/realtime/ws', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('ticket', ticket)
    const socket = new WebSocket(url)
    const requestId = crypto.randomUUID()
    const timeout = setTimeout(() => { socket.close(); reject(new Error('客服回复没有回执')) }, 8_000)
    socket.onmessage = ({ data }) => {
      const frame = JSON.parse(data)
      if (frame.type === 'ready') socket.send(JSON.stringify({ type: 'send', conversationId, requestId, text: '原负责人回复' }))
      if (frame.requestId === requestId && (frame.type === 'error' || frame.type === 'ack')) {
        clearTimeout(timeout)
        socket.close()
        resolve(frame.type === 'ack' ? 200 : frame.status)
      }
    }
  }), { ticket, conversationId })
}

test('双客服与客户：无人接待排队、转交收回原负责人权限、掉线重新分配、结束后再次咨询', async ({ browser, page, request }) => {
  test.skip(!process.env.DEV_OPERATOR_PASSWORD || process.env.E2E_OPS_CONTENT_TEST !== '1', '需要独立客服验收库和运营测试凭据')
  test.setTimeout(190_000)
  const operator = await login(request, 'dev-operator', process.env.DEV_OPERATOR_PASSWORD!)
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const a = await openAgent(request, await contextA.newPage(), operator, '接待甲')
  const b = await openAgent(request, await contextB.newPage(), operator, '接待乙')
  const customer = await signUpByApi(request, randomPhone())
  const opened = await request.post(testApi + '/api/v1/conversations', {
    headers: customer.headers, data: { counterpartKind: 'PLATFORM' },
  })
  expect(opened.ok()).toBe(true)
  const { conversationId: id } = await opened.json()
  const history = platform + '/conversations/' + id + '/messages'
  const customerHistory = testApi + '/api/v1/conversations/' + id + '/messages'
  const assignment = async (conversationId = id) => {
    const res = await request.get(platform + '/conversations/' + conversationId + '/messages', { headers: bearer(operator) })
    expect(res.status()).toBe(200)
    return (await res.json()).conversation.assignment
  }
  const row = (desk: Page) => desk.locator(`button[data-conversation-id="${id}"]`)
  const publish = (headers: Record<string, string>, text: string) => request.post(history, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() }, data: { text },
  })
  const status = page.getByTestId('support-reception-status')
  try {
    await openSignedIn(page, customer.token, '/pages/support/chat?conversationId=' + id)
    await sendCustomer(page, '我想确认明天的到馆预约。')
    await expect(status).toContainText('排队')
    expect(await assignment()).toMatchObject({ state: 'WAITING', operatorId: null })
    const second = await anotherInquiry(request)
    expect((await assignment(second)).state).toBe('WAITING')
    await a.page.locator('[data-scope=WAITING]').click()
    await expect(row(a.page)).toBeVisible()
    await a.page.getByTestId('reception-toggle').click()
    await expect.poll(async () => (await assignment()).operatorId).toBe(a.accountId)
    await expect.poll(async () => (await assignment(second)).operatorId).toBe(a.accountId)
    for (const conversationId of [id, second]) expect(conversationId).toMatch(/^[0-9a-f-]{36}$/)
    const order = psql(`SELECT conversation_id FROM support_reception_event WHERE action='ASSIGN'
      AND conversation_id IN ('${id}', '${second}') ORDER BY id`)
    expect(order.split(/\r?\n/)).toEqual([id, second])
    await expect(status).toContainText('客服已接入')
    await a.page.locator('[data-scope=MINE]').click()
    await row(a.page).click()
    await reply(a.page, '已接到您的咨询。')
    await expect(page.getByTestId('support-chat-log')).toContainText('已接到您的咨询。')
    await b.page.getByTestId('reception-toggle').click()
    await expect(b.page.getByTestId('reception-toggle')).toHaveAttribute('aria-pressed', 'true')
    const third = await anotherInquiry(request)
    await expect.poll(async () => (await assignment(third)).operatorId).toBe(b.accountId)
    await sendCustomer(page, '请帮我核对入场时间。')
    const previous = await assignment()
    expect(previous.operatorId).toBe(a.accountId)
    await a.page.getByTestId('reception-transfer').click()
    await a.page.getByTestId('transfer-target').selectOption(b.accountId)
    await a.page.getByTestId('confirm-transfer').click()
    await expect.poll(async () => (await assignment()).operatorId).toBe(b.accountId)
    const staleTransfer = await request.post(platform + '/conversations/' + id + '/transfer', {
      headers: bearer(operator), data: { operatorId: a.accountId, version: previous.version },
    })
    expect([409, 412]).toContain(staleTransfer.status())
    expect([403, 404, 409]).toContain((await publish(bearer(operator), '主管查看时不应代发')).status())
    expect([403, 404]).toContain((await request.get(history, { headers: a.headers })).status())
    await expect(a.page.locator('.thread textarea')).not.toBeVisible()
    expect([403, 404, 409]).toContain((await publish(a.headers, '已转交后不应发送')).status())
    const ticket = await request.post(testApi + '/api/v1/support/realtime/ticket', {
      headers: a.headers, data: { scope: 'PLATFORM' },
    })
    expect(ticket.ok()).toBe(true)
    expect([403, 404, 409]).toContain(await rejectedSocketReply(a.page, (await ticket.json()).ticket, id))
    await row(b.page).click()
    await reply(b.page, '您的预约是明天上午九点。')
    await expect(page.getByTestId('support-chat-log')).toContainText('您的预约是明天上午九点。')

    await sendCustomer(page, '请问入场时需要带什么？')
    await expect(b.page.locator('.thread__messages')).toContainText('请问入场时需要带什么？')
    await contextB.close()
    // Allow the normal 90-second lease and the following server sweep.
    await expect.poll(async () => (await assignment()).operatorId, { timeout: 120_000 }).toBe(a.accountId)
    await row(a.page).click()
    await reply(a.page, '到馆时出示预约凭证即可。')
    await expect(page.getByTestId('support-chat-log')).toContainText('到馆时出示预约凭证即可。')
    expect([403, 404, 409]).toContain((await publish(b.headers, '掉线转派后不应发送')).status())
    await a.page.getByTestId('reception-end').click()
    await a.page.getByTestId('confirm-end').click()
    await expect(status).toContainText('本次接待已结束')
    expect((await assignment()).state).toBe('ENDED')
    expect([403, 404, 409]).toContain((await publish(a.headers, '已结束后不应发送')).status())
    await sendCustomer(page, '谢谢，还想再咨询一个问题。')
    await expect(status).toContainText('客服已接入')
    expect(await assignment()).toMatchObject({ state: 'ACTIVE', operatorId: a.accountId })
    const records = await request.get(customerHistory, { headers: customer.headers })
    const { conversation, items } = await records.json()
    expect(conversation).not.toHaveProperty('assignment')
    expect(conversation).not.toHaveProperty('operatorId')
    expect(items.map((m: { text: string }) => m.text)).toEqual([
      '我想确认明天的到馆预约。', '已接到您的咨询。', '请帮我核对入场时间。', '您的预约是明天上午九点。',
      '请问入场时需要带什么？', '到馆时出示预约凭证即可。', '谢谢，还想再咨询一个问题。',
    ])
  } finally {
    for (const agent of [a, b]) {
      await request.put(platform + '/reception', { headers: agent.headers, data: { accepting: false } })
    }
    await contextA.close()
    await contextB.close()
  }
})
