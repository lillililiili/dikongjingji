import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { openSignedIn, randomPhone, signUpByApi } from './support/account-fixtures'
import { testAdmin, testApi } from './support/test-stack'
import { apiLogin, devPassword, psql } from './support/trade-fixtures'
import { setTestReception, startDeskReception } from './support/reception-fixtures'

async function newConversation(request: APIRequestContext, name: string, question: string) {
  const phone = randomPhone()
  const customer = await signUpByApi(request, phone)
  // Give the two accounts distinct searchable names before taking the conversation's name snapshot.
  expect(name).toMatch(/^[\p{Script=Han}·a-f0-9]+$/u)
  psql(`UPDATE identity_user SET display_name='${name}' WHERE mobile='${phone}'`)
  const opened = await request.post(testApi + '/api/v1/conversations', {
    headers: customer.headers, data: { counterpartKind: 'PLATFORM' },
  })
  expect(opened.ok()).toBe(true)
  const { conversationId } = await opened.json()
  const messages = testApi + '/api/v1/conversations/' + conversationId + '/messages'
  const sent = await request.post(messages, {
    headers: { ...customer.headers, 'Idempotency-Key': randomUUID() }, data: { text: question },
  })
  expect(sent.status()).toBe(201)
  return { customer, conversationId, messages }
}

async function openDesk(page: Page, path: string) {
  await page.goto(testAdmin + path)
  await page.locator('input[autocomplete=username]').fill('dev-support')
  await page.locator('input[autocomplete=current-password]').fill(devPassword())
  await page.locator('form').getByRole('button', { name: '登录' }).click()
  await expect(page.getByTestId('desk-inbox')).toBeVisible()
  await startDeskReception(page)
}

test('同页接待两位客户：分清已读和待回复，恢复各自草稿并在窄屏继续回复', async ({ browser, page, request }, testInfo) => {
  test.setTimeout(120_000)
  const tag = randomUUID().slice(0, 6)
  const a = await newConversation(request, '许安宁·' + tag, '周末的机器人体验可以带孩子一起参加吗？')
  const b = await newConversation(request, '林嘉悦·' + tag, '想了解巡检的服务范围，可以先咨询吗？')
  const staff = await apiLogin(request, 'dev-support')
  expect(staff).toBeTruthy()
  await setTestReception(request, staff!.headers, true)
  const list = async (queue: string, size = 20, index = 1, keyword = tag) => {
    const result = await request.get(testApi + '/api/v1/platform/support/conversations', {
      headers: staff!.headers, params: { queue, keyword, page: index, size },
    })
    expect(result.ok()).toBe(true)
    return result.json()
  }
  const first = await list('AWAITING_REPLY', 1)
  const second = await list('AWAITING_REPLY', 1, 2)
  expect(first.total).toBe(2)
  expect(new Set([first.items[0].conversationId, second.items[0].conversationId])).toEqual(new Set([a.conversationId, b.conversationId]))
  expect((await list('UNREAD')).total).toBe(2)

  const desk = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    await openDesk(desk, '/support/conversations?queue=AWAITING_REPLY')
    const search = desk.getByTestId('queue-search')
    const row = (id: string) => desk.locator(`button[data-conversation-id="${id}"]`)
    const draft = desk.locator('.thread textarea')
    await search.fill(tag)
    await search.press('Enter')
    await expect(desk.locator('button[data-conversation-id]')).toHaveCount(2)
    expect((await list('UNREAD')).total).toBe(2)
    await row(a.conversationId).click()
    await expect.poll(async () => (await list('UNREAD')).total).toBe(1)
    expect((await list('AWAITING_REPLY')).total).toBe(2)
    const dashboard = await request.get(testApi + '/api/v1/ops/dashboard', { headers: staff!.headers })
    expect(dashboard.ok()).toBe(true)
    expect((await dashboard.json()).todo.conversationsAwaitingReply).toBe((await list('AWAITING_REPLY', 1, 1, '')).total)

    const answer = '可以，请先添加参与人，再到体验馆选择适合孩子的场次。'
    await draft.fill(answer)
    await row(b.conversationId).click()
    await expect(draft).toHaveValue('')
    await draft.fill('请问您计划在哪个城市开展巡检？')
    await row(a.conversationId).click()
    await expect(draft).toHaveValue(answer)
    await desk.reload()
    await expect(draft).toHaveValue(answer)
    await expect(desk.getByRole('navigation', { name: '已打开页面页签' }).getByText('回复客户', { exact: true })).toHaveCount(0)
    await openSignedIn(page, a.customer.token, '/pages/support/chat?conversationId=' + a.conversationId)
    await draft.press('Control+Enter')
    await expect(page.getByTestId('support-chat')).toContainText(answer)
    await expect(draft).toHaveValue('')
    await expect.poll(async () => (await list('AWAITING_REPLY')).total).toBe(1)
    await expect(row(a.conversationId)).toHaveCount(0)
    const history = await request.get(a.messages, { headers: a.customer.headers })
    expect((await history.json()).items.filter((m: { text: string }) => m.text === answer)).toHaveLength(1)

    await desk.locator('[data-queue="ALL"]').click()
    await search.fill(tag)
    await search.press('Enter')
    await expect(row(a.conversationId)).toBeVisible()
    await expect(desk.locator('.thread__messages')).toContainText(answer)
    await testInfo.attach('客服收件箱宽屏', { body: await desk.screenshot(), contentType: 'image/png' })
    await desk.goto(testAdmin + '/support/conversations/' + b.conversationId)
    await expect(desk).toHaveURL(url => url.pathname === '/support/conversations' && url.searchParams.get('conversationId') === b.conversationId)
    await expect(draft).toHaveValue('请问您计划在哪个城市开展巡检？')
    await desk.setViewportSize({ width: 430, height: 850 })
    const back = desk.getByTestId('thread-back')
    await expect(back).toBeInViewport()
    await expect(draft).toBeInViewport()
    await testInfo.attach('客服收件箱窄屏', { body: await desk.screenshot(), contentType: 'image/png' })
    await back.click()
    await expect(search).toBeInViewport()
    await search.fill('林嘉悦·' + tag)
    await search.press('Enter')
    await expect(row(a.conversationId)).toHaveCount(0)
    await row(b.conversationId).click()
    await expect(draft).toHaveValue('请问您计划在哪个城市开展巡检？')
  } finally {
    await setTestReception(request, staff!.headers, false)
    await desk.close()
  }
})

test('客服翻阅上一页历史时，新消息保留未读并可一键回到最新', async ({ page, request }) => {
  test.setTimeout(90_000)
  const tag = randomUUID().slice(0, 6)
  const firstMessage = '想核对到馆预约的安排'
  const chat = await newConversation(request, '周嘉·' + tag, firstMessage)
  const post = async (text: string) => {
    const result = await request.post(chat.messages, {
      headers: { ...chat.customer.headers, 'Idempotency-Key': randomUUID() }, data: { text },
    })
    expect(result.status()).toBe(201)
  }
  for (let index = 2; index <= 32; index++) await post('预约记录 ' + index)
  const staff = await apiLogin(request, 'dev-support')
  expect(staff).toBeTruthy()
  await setTestReception(request, staff!.headers, true)
  const unread = async () => {
    const result = await request.get(testApi + '/api/v1/platform/support/conversations/' + chat.conversationId + '/messages', { headers: staff!.headers })
    expect(result.ok()).toBe(true)
    return (await result.json()).conversation.unreadCount
  }
  await page.setViewportSize({ width: 1280, height: 760 })
  await openDesk(page, '/support/conversations?conversationId=' + chat.conversationId)
  const log = page.getByRole('region', { name: '聊天记录' })
  await expect(log.getByText('预约记录 32', { exact: true })).toBeInViewport()
  await expect.poll(unread).toBe(0)
  await expect(log.getByText(firstMessage)).toHaveCount(0)
  await log.getByRole('button', { name: '查看更早的消息' }).click()
  const first = log.getByText(firstMessage, { exact: true })
  await first.scrollIntoViewIfNeeded()
  await expect(first).toBeInViewport()
  await post('补充说明：我们会按预约时间到馆。')
  const jump = page.getByRole('button', { name: /回到最新|查看最新/ })
  await expect(jump).toBeVisible()
  await expect(first).toBeInViewport()
  expect(await unread()).toBe(1)
  await jump.click()
  await expect(log.getByText('补充说明：我们会按预约时间到馆。')).toBeInViewport()
  await expect.poll(unread).toBe(0)
})
