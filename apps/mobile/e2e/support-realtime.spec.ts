import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { openSignedIn, randomPhone, signUpByApi } from './support/account-fixtures'
import { testAdmin, testApi } from './support/test-stack'
import { apiLogin, devPassword } from './support/trade-fixtures'
import { setTestReception, startDeskReception } from './support/reception-fixtures'

test.use({ trace: 'off' })

const socketPath = '/api/v1/support/realtime/ws'

function observeChat(page: Page) {
  const sent: string[] = []
  const received: string[] = []
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== socketPath) return
    socket.on('framesent', frame => sent.push(JSON.parse(String(frame.payload)).type))
    socket.on('framereceived', frame => received.push(JSON.parse(String(frame.payload)).type))
  })
  return { sent, received }
}

async function sendFromCustomer(page: Page, text: string) {
  await page.getByTestId('support-chat-input').locator('textarea').fill(text)
  await page.getByTestId('support-chat-send').click()
}

async function sendFromDesk(page: Page, text: string) {
  await page.locator('.thread textarea').fill(text)
  await page.getByRole('button', { name: '发送', exact: true }).click()
}

test('客户和客服实时收发，断线后自动补齐，已发送消息仅保存一次', async ({ browser, page, request }) => {
  test.setTimeout(150_000)
  const customer = await signUpByApi(request, randomPhone())
  const desk = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  const clientFrames = observeChat(page)
  const deskFrames = observeChat(desk)
  // Expose only the normal close operation so this test can simulate a lost customer socket.
  await page.addInitScript((path: string) => {
    const NativeSocket = window.WebSocket
    window.WebSocket = class extends NativeSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        if (new URL(String(url), location.href).pathname === path) {
          Object.assign(window, { dropSupportConnection: () => this.close() })
        }
      }
    }
  }, socketPath)
  try {
    await desk.goto(testAdmin + '/support/conversations')
    await desk.locator('input[autocomplete=username]').fill('dev-support')
    await desk.locator('input[autocomplete=current-password]').fill(devPassword())
    await desk.locator('form').getByRole('button', { name: '登录' }).click()
    await startDeskReception(desk)
    await expect.poll(() => deskFrames.received.includes('ready')).toBe(true)
    await openSignedIn(page, customer.token, '/pages/support/chat?kind=PLATFORM')
    await expect.poll(() => clientFrames.received.includes('ready')).toBe(true)

    const tag = randomUUID().slice(0, 8)
    const question = '请问如何预约到馆 ' + tag
    await sendFromCustomer(page, question)
    const entry = desk.locator('button[data-conversation-id]').filter({ hasText: question })
    await expect(entry).toBeVisible()
    await entry.click()
    await expect(desk.locator('.thread__messages')).toContainText(question)
    await expect(desk.getByTestId('desk-inbox').getByText('实时接收中', { exact: true })).toBeVisible()
    const answer = '可以在体验频道选择场次 ' + tag
    await sendFromDesk(desk, answer)
    await expect(page.getByTestId('support-chat')).toContainText(answer)
    // The push can succeed while the history request briefly fails. The customer will not send another event.
    let rejectedHistory = false
    await desk.route('**/platform/support/conversations/*/messages*', route => {
      if (route.request().method() === 'GET' && !rejectedHistory) {
        rejectedHistory = true
        return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
      }
      return route.continue()
    })
    const followUp = '已找到场次 ' + tag
    await sendFromCustomer(page, followUp)
    await expect(desk.locator('.thread__messages')).toContainText(followUp)
    expect(rejectedHistory).toBe(true)
    for (const frames of [clientFrames, deskFrames]) {
      expect(frames.sent).toContain('send')
      expect(frames.received).toContain('ack')
      expect(frames.received).toContain('changed')
    }
    const previousConnections = clientFrames.received.filter(type => type === 'ready').length
    const duringOutage = '已为您确认开放时间 ' + tag
    await page.context().setOffline(true)
    try {
      await page.evaluate(() => (window as Window & {dropSupportConnection(): void}).dropSupportConnection())
      await sendFromDesk(desk, duringOutage)
      await expect(desk.locator('.thread__messages')).toContainText(duringOutage)
    } finally {
      await page.context().setOffline(false)
    }
    await expect.poll(() => clientFrames.received.filter(type => type === 'ready').length, {timeout: 25_000})
      .toBeGreaterThan(previousConnections)
    await expect(page.getByTestId('support-chat')).toContainText(duringOutage)
    const list = await request.get(testApi + '/api/v1/conversations', { headers: customer.headers })
    expect(list.ok()).toBe(true)
    const [{ conversationId }] = (await list.json()).items
    await page.goto('/#/pages/message/index')
    const inboxRow = page.getByTestId('conversation-' + conversationId)
    await expect(inboxRow).toBeVisible()
    const next = '体验馆入口在一楼 ' + tag
    await sendFromDesk(desk, next)
    await expect(inboxRow).toContainText(next)
    await expect(inboxRow.getByTestId('conversation-unread')).toHaveText('1')
    await inboxRow.click()
    await expect(page.getByTestId('support-chat')).toContainText(next)
    const history = await request.get(testApi + '/api/v1/conversations/' + conversationId + '/messages', { headers: customer.headers })
    expect(history.ok()).toBe(true)
    expect((await history.json()).items.map((message: {text: string}) => message.text))
      .toEqual([question, answer, followUp, duringOutage, next])
  } finally {
    await desk.close()
  }
})

test('客户阅读历史时保留位置，回到最新消息后才清除新回复的未读数', async ({ page, request }) => {
  test.setTimeout(90_000)
  const customer = await signUpByApi(request, randomPhone())
  const staff = await apiLogin(request, 'dev-support')
  expect(staff).toBeTruthy()
  await setTestReception(request, staff!.headers, true)
  const opened = await request.post(testApi + '/api/v1/conversations', {
    headers: customer.headers, data: { counterpartKind: 'PLATFORM' },
  })
  expect(opened.ok()).toBe(true)
  const { conversationId } = await opened.json()
  const messages = '/conversations/' + conversationId + '/messages'
  for (let i = 1; i <= 16; i++) {
    const row = await request.post(testApi + '/api/v1' + messages, {
      headers: { ...customer.headers, 'Idempotency-Key': randomUUID() },
      data: { text: '第 ' + i + ' 条咨询\n想核对这一场的预约时间' },
    })
    expect(row.status()).toBe(201)
  }
  const unread = async () => {
    const response = await request.get(testApi + '/api/v1' + messages, { headers: customer.headers })
    return (await response.json()).conversation.unreadCount
  }
  await page.setViewportSize({ width: 390, height: 560 })
  await openSignedIn(page, customer.token, '/pages/support/chat?conversationId=' + conversationId)
  const first = page.getByTestId('support-message-1')
  await expect(page.getByTestId('support-message-16')).toBeInViewport()
  await page.getByTestId('support-chat-log').hover()
  await page.mouse.wheel(0, -2000)
  await expect(first).toBeInViewport()
  const reply = await request.post(testApi + '/api/v1/platform/support' + messages, {
    headers: { ...staff!.headers, 'Idempotency-Key': randomUUID() }, data: { text: '新的预约回复' },
  })
  expect(reply.status()).toBe(201)
  const jump = page.getByRole('button', { name: /查看新消息/ })
  await expect(jump).toBeVisible()
  await expect(first).toBeInViewport()
  expect(await unread()).toBe(1)
  await jump.click()
  await expect(page.getByTestId('support-message-17')).toBeInViewport()
  await expect.poll(unread).toBe(0)
})
