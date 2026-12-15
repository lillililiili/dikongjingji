import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { openSignedIn, randomPhone, signUpByApi } from './support/account-fixtures'
import { testAdmin, testApi } from './support/test-stack'
import { psql } from './support/trade-fixtures'

const platform = testApi + '/api/v1/platform/support'
const inboxPath = '/support/conversations'
const bearer = (token: string) => ({ Authorization: 'Bearer ' + token })
const endNotice = '本次接待已结束。如仍需帮助，可以在这里继续留言。'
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
  return { conversationId: conversationId as string, headers: user.headers }
}

async function unreadChatNotices(request: APIRequestContext, headers: Record<string, string>, id: string) {
  expect(id).toMatch(/^[0-9a-f-]{36}$/i)
  const inbox = await request.get(testApi + '/api/v1/conversations', { headers })
  expect(inbox.ok()).toBe(true)
  expect((await inbox.json()).items).toContainEqual(expect.objectContaining({ conversationId: id }))
  // 客服未读由会话列表展示。普通通知不能重复展示，底层提醒仍需去重并在进入会话时标为已读。
  const res = await request.get(testApi + '/api/v1/notifications?page=1&size=50', { headers })
  expect(res.ok()).toBe(true)
  expect((await res.json()).items).not.toContainEqual(expect.objectContaining({ category: 'CUSTOMER_SERVICE' }))
  const events = psql(`SELECT n.event_code FROM notification_message n
    JOIN support_conversation c ON c.id = n.target_id AND c.customer_id = n.recipient_id
    WHERE c.id = '${id}' AND n.target_type = 'CONVERSATION' AND n.category = 'CUSTOMER_SERVICE'
      AND n.status = 'ACTIVE' AND n.read_at IS NULL`)
  return events.split(/\r?\n/).filter(Boolean)
}

async function reply(page: Page, text: string) {
  const input = page.locator('.thread textarea')
  await input.fill(text)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(input).toHaveValue('')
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

test('双客服与客户：排队、转交、掉线重新分配、结束通知与再次咨询', async ({ browser, page, request }, testInfo) => {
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
  const notices = page.getByTestId('support-chat-system')
  const replayEnd = (version: number) => request.post(platform + '/conversations/' + id + '/end', {
    headers: a.headers, data: { version },
  })
  try {
    await openSignedIn(page, customer.token, '/pages/support/chat?conversationId=' + id)
    await sendCustomer(page, '我想确认明天的到馆预约。')
    await expect(status).toContainText('排队')
    expect(await assignment()).toMatchObject({ state: 'WAITING', operatorId: null })
    const { conversationId: second, headers: secondCustomer } = await anotherInquiry(request)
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
    const { conversationId: third } = await anotherInquiry(request)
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
    const version = (await assignment()).version
    await a.page.getByTestId('reception-end').click()
    const dialog = a.page.getByRole('dialog')
    await expect(dialog).toContainText('系统')
    await a.page.screenshot({ path: testInfo.outputPath('desk-confirm-end.png'), animations: 'disabled' })
    await a.page.setViewportSize({ width: 430, height: 820 })
    await expect(a.page.getByTestId('confirm-end')).toBeInViewport()
    await a.page.screenshot({ path: testInfo.outputPath('desk-confirm-end-430.png'), animations: 'disabled' })
    await a.page.setViewportSize({ width: 1440, height: 900 })
    await a.page.getByTestId('confirm-end').click()
    await expect(status).toContainText('本次接待已结束')
    await expect(notices).toHaveCount(1)
    await expect(notices).toContainText(endNotice)
    await expect(notices).toContainText('系统通知')
    await expect(a.page.getByTestId('desk-system-message')).toHaveCount(1)
    await expect(a.page.getByTestId('desk-system-message')).toContainText(endNotice)
    expect((await replayEnd(version)).ok()).toBe(true)
    await page.reload()
    await expect(notices).toHaveCount(1)
    await expect(notices).toContainText(endNotice)
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 820 })
      await notices.scrollIntoViewIfNeeded()
      await expect(notices).toBeInViewport()
      expect(await notices.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: testInfo.outputPath('customer-ended-' + width + '.png') })
    }
    const ended = await assignment()
    expect(ended).toMatchObject({ state: 'ENDED', canReply: false })
    expect(psql(`SELECT action FROM support_reception_event WHERE conversation_id='${id}' ORDER BY id DESC LIMIT 1`)).toBe('END')
    expect([403, 404, 409]).toContain((await publish(a.headers, '已结束后不应发送')).status())
    await sendCustomer(page, '谢谢，还想再咨询一个问题。')
    await expect(status).toContainText('客服已接入')
    expect(await assignment()).toMatchObject({ state: 'ACTIVE', operatorId: a.accountId })
    expect((await replayEnd(version)).ok()).toBe(false)
    await expect(status).toContainText('客服已接入')
    const records = await request.get(customerHistory, { headers: customer.headers })
    const { conversation, items } = await records.json()
    expect(conversation).not.toHaveProperty('assignment')
    expect(conversation).not.toHaveProperty('operatorId')
    expect(items.map((m: { text: string }) => m.text)).toEqual([
      '我想确认明天的到馆预约。', '已接到您的咨询。', '请帮我核对入场时间。', '您的预约是明天上午九点。',
      '请问入场时需要带什么？', '到馆时出示预约凭证即可。', endNotice, '谢谢，还想再咨询一个问题。',
    ])
    expect(items.filter((m: { systemEvent?: string }) => m.systemEvent === 'RECEPTION_ENDED')).toEqual([
      expect.objectContaining({ text: endNotice, mine: false, senderSide: 'COUNTERPART', kind: 'TEXT' }),
    ])
    // A customer who misses the real-time event gets one unread message, even if ending is retried.
    await page.goto('about:blank')
    const nextVersion = (await assignment()).version
    const raced = await Promise.all([replayEnd(nextVersion), replayEnd(nextVersion)])
    expect(raced.map(r => r.ok())).toEqual([true, true])
    await expect.poll(async () => (await assignment()).state).toBe('ENDED')
    const customerSummary = async () => {
      const res = await request.get(testApi + '/api/v1/conversations', { headers: customer.headers })
      expect(res.ok()).toBe(true)
      return (await res.json()).items.find((item: { conversationId: string }) => item.conversationId === id)
    }
    expect(await customerSummary()).toMatchObject({
      receptionState: 'ENDED', unreadCount: 1, lastMessage: { preview: endNotice },
    })
    await expect.poll(() => unreadChatNotices(request, customer.headers, id))
      .toEqual(['SUPPORT_RECEPTION_ENDED'])
    await openSignedIn(page, customer.token, '/pages/support/chat?conversationId=' + id)
    await expect(notices).toHaveCount(2)
    await expect(notices.last()).toContainText(endNotice)
    await expect.poll(async () => (await customerSummary()).unreadCount).toBe(0)
    await expect.poll(async () => (await unreadChatNotices(request, customer.headers, id)).length).toBe(0)
    expect((await assignment()).state).toBe('ENDED')

    // A manual reply and the automatic closure share one inbox reminder for this offline customer.
    const secondDesk = platform + '/conversations/' + second
    expect((await request.post(secondDesk + '/messages', {
      headers: { ...a.headers, 'Idempotency-Key': randomUUID() }, data: { text: '预约入口在场馆详情页。' },
    })).ok()).toBe(true)
    await expect.poll(async () => (await unreadChatNotices(request, secondCustomer, second)).length).toBe(1)
    expect((await request.post(secondDesk + '/end', {
      headers: a.headers, data: { version: (await assignment(second)).version },
    })).ok()).toBe(true)
    expect(await unreadChatNotices(request, secondCustomer, second)).toHaveLength(1)
  } finally {
    for (const agent of [a, b]) {
      await request.put(platform + '/reception', { headers: agent.headers, data: { accepting: false } })
    }
    await contextA.close()
    await contextB.close()
  }
})
