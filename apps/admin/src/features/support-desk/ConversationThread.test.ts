import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '@/core/http/api-error'
import { DESK_DRAFT_STORAGE_KEY, tokenStore } from '@/core/auth/token-store'

import type { DeskConversation, DeskMessagePage, SupportDeskApi, SupportMessage } from './support-desk-api'

const showError = vi.fn()
vi.mock('@/core/ui/feedback', () => ({ confirmAction: vi.fn(), showError, notifyRecorded: vi.fn() }))

const { default: ConversationThread } = await import('./ConversationThread.vue')

const CONVERSATION: DeskConversation = {
  conversationId: 'c-1',
  counterpartKind: 'MERCHANT',
  customer: { name: '王女士（示例）' },
  lastMessage: { senderSide: 'CUSTOMER', kind: 'TEXT', preview: '什么时候发货', sentAt: '2026-11-23T01:00:00Z' },
  unreadCount: 2,
  createdAt: '2026-11-22T01:00:00Z',
}

function message(seq: number, overrides: Partial<SupportMessage> = {}): SupportMessage {
  return {
    messageId: `m-${seq}`, seq, senderSide: 'CUSTOMER', mine: false, kind: 'TEXT', text: `客户第${seq}条`, card: null,
    sentAt: '2026-11-23T01:00:00Z', ...overrides,
  }
}

function pendingReply() {
  let resolve!: (message: SupportMessage) => void
  const promise = new Promise<SupportMessage>(done => { resolve = done })
  return { promise, resolve }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function button(wrapper: ReturnType<typeof mount>, text: string) {
  const found = wrapper.findAll('button').find((candidate) => candidate.text().includes(text))
  if (!found) throw new Error(`no button ${text}`)
  return found
}

function mountThread(api: Partial<SupportDeskApi>, conversationId = 'c-1', embedded = false) {
  return mount(ConversationThread, {
    props: { api: api as SupportDeskApi, conversationId, embedded },
    global: { plugins: [ElementPlus] },
    attachTo: document.body,
  })
}

describe('客服会话', () => {
  beforeEach(() => {
    tokenStore.clear()
    document.body.innerHTML = ''
    showError.mockReset()
  })

  it('结束通知按系统消息展示，同文的人工回复仍然显示在聊天气泡内', async () => {
    const text = '本次接待已结束。如仍需帮助，可以在这里继续留言。'
    const wrapper = mountThread({ side: 'platform', messages: vi.fn().mockResolvedValue({
      conversation: { ...CONVERSATION, counterpartKind: 'PLATFORM', unreadCount: 0 },
      items: [message(1, { senderSide: 'COUNTERPART', mine: true, text }),
        message(2, { senderSide: 'COUNTERPART', systemEvent: 'RECEPTION_ENDED', text })],
      hasMore: false,
    }) })
    await settle()
    const notice = wrapper.get('[data-testid="desk-system-message"]')
    expect(notice.text()).toContain('系统通知')
    expect(notice.text()).toContain(text)
    expect(wrapper.get('.message--mine .message__text').text()).toBe(text)
    expect(wrapper.findAll('.message--customer')).toHaveLength(0)
    wrapper.unmount()
  })

  it('主管查看别人的平台接待只能读；当前负责人可回复，失去访问权限后立即清空历史和编辑区', async () => {
    const assignment = { state: 'ACTIVE' as const, operatorId: 'agent-b', operatorName: '客服乙',
      canEnd: false, canReply: false, canTransfer: true, version: 2, waitingSince: null }
    const page = { conversation: { ...CONVERSATION, counterpartKind: 'PLATFORM', assignment }, items: [message(1)], hasMore: false }
    const api = { side: 'platform' as const, messages: vi.fn().mockResolvedValue(page), read: vi.fn() }
    const wrapper = mountThread(api)
    await settle()
    expect(wrapper.get('[data-testid=reception-owner]').text()).toContain('客服乙')
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(api.read).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid=reception-transfer]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=reception-end]').exists()).toBe(false)
    api.messages.mockResolvedValue({ ...page, conversation: { ...page.conversation, unreadCount: 0,
      assignment: { ...assignment, canReply: true, canEnd: true } } })
    await (wrapper.vm as unknown as { load(): Promise<void> }).load()
    await settle()
    expect(wrapper.find('textarea').exists()).toBe(true)
    api.messages.mockRejectedValue(new ApiRequestError(404, 'COMMON_NOT_FOUND', '', null))
    await (wrapper.vm as unknown as { load(): Promise<void> }).load()
    await settle()
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(wrapper.find('.message__text').exists()).toBe(false)
    expect(wrapper.get('[data-testid=reception-readonly]').text()).toContain('接待范围')
    wrapper.unmount()
  })

  it('转交后首次加载已确认可回复，标读尚未完成时立即点击发送也只发送一次', async () => {
    let finishRead!: (value: DeskConversation) => void
    const conversation: DeskConversation = {
      ...CONVERSATION, counterpartKind: 'PLATFORM',
      assignment: { state: 'ACTIVE', operatorId: 'b', operatorName: '客服乙', canReply: true,
        canTransfer: true, canEnd: true, waitingSince: null, version: 3 },
    }
    const read = vi.fn(() => new Promise<DeskConversation>(resolve => { finishRead = resolve }))
    const reply = vi.fn().mockResolvedValue(message(2, { senderSide: 'COUNTERPART', mine: true, text: '我来处理' }))
    const wrapper = mountThread({ side: 'platform', messages: vi.fn().mockResolvedValue({
      conversation, items: [message(1)], hasMore: false,
    }), read, reply })
    try {
      await settle()
      expect(read).toHaveBeenCalledOnce()
      await wrapper.get('textarea').setValue('我来处理')
      const send = button(wrapper, '发送')
      expect(send.attributes('disabled')).toBeUndefined()
      await send.trigger('click')
      await settle()
      expect(reply).toHaveBeenCalledExactlyOnceWith('c-1', '我来处理', expect.any(String))
      await wrapper.get('textarea').setValue('下一条草稿')
      finishRead({ ...conversation, unreadCount: 0 })
      await settle()
      expect(wrapper.get('.message--mine .message__text').text()).toBe('我来处理')
      expect(wrapper.get('textarea').element.value).toBe('下一条草稿')
    } finally {
      wrapper.unmount()
    }
  })

  it('快捷键发送，普通回车和输入法确认不误发，发送中可继续编辑下一条', async () => {
    const result = pendingReply()
    const reply = vi.fn().mockReturnValue(result.promise)
    const wrapper = mountThread({ messages: vi.fn().mockResolvedValue({
      conversation: { ...CONVERSATION, unreadCount: 0 }, items: [], hasMore: false,
    }), reply }, 'c-1', true)
    await settle()
    await wrapper.get('[data-testid="thread-back"]').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
    const input = wrapper.get('textarea')
    await input.setValue('第一行\n第二行')
    await input.trigger('keydown', { key: 'Enter' })
    await input.trigger('compositionstart')
    await input.trigger('keydown', { key: 'Enter', ctrlKey: true })
    await input.trigger('compositionend')
    await input.trigger('keydown', { key: 'Enter', metaKey: true, isComposing: true })
    expect(reply).not.toHaveBeenCalled()
    await input.trigger('keydown', { key: 'Enter', metaKey: true })
    await input.trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(reply).toHaveBeenCalledExactlyOnceWith('c-1', '第一行\n第二行', expect.any(String))
    await input.setValue('下一条')
    result.resolve(message(2, { mine: true, senderSide: 'COUNTERPART', text: '第一行\n第二行' }))
    await settle()
    expect(input.element.value).toBe('下一条')
    expect(wrapper.get('.message--mine .message__text').text()).toBe('第一行\n第二行')
    wrapper.unmount()
  })

  it('按会话和本次登录恢复草稿，退出清除，迟到的回执不会覆盖另一位客户的输入', async () => {
    tokenStore.set('operator-one', 3600)
    const result = pendingReply()
    const api = { side: 'platform' as const, messages: vi.fn().mockResolvedValue({
      conversation: { ...CONVERSATION, unreadCount: 0 }, items: [], hasMore: false,
    }), reply: vi.fn().mockReturnValue(result.promise) }
    let wrapper = mountThread(api)
    await settle()
    await wrapper.get('textarea').setValue('回复甲')
    await button(wrapper, '发送').trigger('click')
    wrapper.unmount()
    wrapper = mountThread(api, 'c-2')
    await settle()
    expect(wrapper.get('textarea').element.value).toBe('')
    await wrapper.get('textarea').setValue('回复乙')
    result.resolve(message(1, { mine: true, text: '回复甲' }))
    await settle()
    expect(wrapper.get('textarea').element.value).toBe('回复乙')
    expect(wrapper.findAll('.message')).toHaveLength(0)
    wrapper.unmount()
    wrapper = mountThread(api, 'c-1')
    await settle()
    expect(wrapper.get('textarea').element.value).toBe('')
    wrapper.unmount()
    wrapper = mountThread(api, 'c-2')
    await settle()
    expect(wrapper.get('textarea').element.value).toBe('回复乙')
    expect(sessionStorage.getItem(DESK_DRAFT_STORAGE_KEY)).toContain('回复乙')
    wrapper.unmount()
    tokenStore.clear()
    expect(sessionStorage.getItem(DESK_DRAFT_STORAGE_KEY)).toBeNull()
    tokenStore.set('operator-two', 3600)
    wrapper = mountThread(api, 'c-2')
    await settle()
    expect(wrapper.get('textarea').element.value).toBe('')
    wrapper.unmount()
  })

  it('回到已打开的会话会自动补消息，失败可重试且保留草稿', async () => {
    const page = { conversation: { ...CONVERSATION, unreadCount: 0 }, items: [message(1)], hasMore: false }
    const messages = vi.fn().mockResolvedValueOnce(page).mockRejectedValueOnce(new Error('网络中断'))
      .mockResolvedValueOnce({ ...page, items: [message(2)] })
    const wrapper = mountThread({ messages })
    await settle()
    await wrapper.get('textarea').setValue('尚未发送')
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(wrapper.text()).toContain('网络中断')
    await button(wrapper, '重新加载').trigger('click')
    await settle()
    expect(wrapper.text()).toContain('客户第2条')
    expect(wrapper.get('textarea').element.value).toBe('尚未发送')
    wrapper.unmount()
  })

  it('重试原文沿用幂等键，修改回复后以新键发送', async () => {
    const reply = vi.fn().mockRejectedValueOnce(new Error('断线')).mockRejectedValueOnce(new Error('断线'))
      .mockResolvedValueOnce(message(2, { text: '另一条' }))
    const wrapper = mountThread({ messages: vi.fn().mockResolvedValue({ conversation: { ...CONVERSATION, unreadCount: 0 },
      items: [message(1)], hasMore: false }), reply })
    await settle()
    await wrapper.get('textarea').setValue('原文')
    for (let i = 0; i < 2; i++) {
      await button(wrapper, '发送').trigger('click')
      await settle()
    }
    await wrapper.get('textarea').setValue('另一条')
    await button(wrapper, '发送').trigger('click')
    await settle()
    expect(reply.mock.calls[1]![2]).toBe(reply.mock.calls[0]![2])
    expect(reply.mock.calls[2]![2]).not.toBe(reply.mock.calls[1]![2])
    wrapper.unmount()
  })

  it('最新一页读取遇到 503 会保留消息和草稿，恢复后自动补齐', async () => {
    vi.useFakeTimers()
    const page = (n: number) => ({
      conversation: { ...CONVERSATION, unreadCount: 0 }, items: [message(n)], hasMore: false, nextBefore: null,
    })
    const messages = vi.fn().mockResolvedValueOnce(page(1))
      .mockRejectedValueOnce(new ApiRequestError(503, 'COMMON_SERVICE_UNAVAILABLE', '', null)).mockResolvedValue(page(2))
    const wrapper = mountThread({ messages })
    try {
      await flushPromises()
      await wrapper.get('textarea').setValue('草稿仍在')
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()
      expect(wrapper.text()).toContain('客户第1条')
      expect(messages).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1000)
      await flushPromises()
      expect(messages).toHaveBeenCalledTimes(3)
      expect(wrapper.text()).toContain('客户第2条')
      expect(wrapper.get('textarea').element.value).toBe('草稿仍在')
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it('自动补齐断线期间多页消息并保留旧记录，浏览历史时不强制滚到底部', async () => {
    const page = (from: number, to: number, before: number | null) => ({
      conversation: { ...CONVERSATION, unreadCount: 0 },
      items: Array.from({ length: to - from + 1 }, (_, i) => message(from + i)),
      hasMore: before !== null, nextBefore: before,
    })
    const latest = { ...page(34, 63, 34), conversation: { ...CONVERSATION, unreadCount: 61 } }
    const messages = vi.fn().mockResolvedValueOnce(page(1, 2, null))
      .mockResolvedValueOnce(latest).mockResolvedValueOnce(page(4, 33, 4)).mockResolvedValueOnce(page(1, 3, null))
      .mockResolvedValue(latest)
    const read = vi.fn().mockResolvedValue({ ...CONVERSATION, unreadCount: 0 })
    const wrapper = mountThread({ messages, read })
    await settle()
    const pane = wrapper.get('.thread__messages').element as HTMLElement
    Object.defineProperties(pane, { scrollHeight: { get: () => 1600 }, clientHeight: { get: () => 300 } })
    pane.scrollTop = 100
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(messages.mock.calls.map(call => call[1])).toEqual([undefined, undefined, 34, 4])
    expect(wrapper.findAll('.message')).toHaveLength(63)
    expect(wrapper.text()).toContain('客户第3条')
    expect(pane.scrollTop).toBe(100)
    expect(read).not.toHaveBeenCalled()
    await button(wrapper, '回到最新').trigger('click')
    await settle()
    expect(pane.scrollTop).toBe(1600)
    expect(read).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('进来读最新一页并标已读；卡片显示类型和标题；更早的消息按 before 往前翻', async () => {
    const latest: DeskMessagePage = {
      conversation: CONVERSATION,
      items: [
        message(31, { kind: 'CARD', text: null, card: { type: 'MALL_ORDER', refId: 'o-1', title: '编程机器人套装', subtitle: '待发货' } }),
        message(32),
      ],
      hasMore: true,
      nextBefore: 31,
    }
    const earlier: DeskMessagePage = { conversation: CONVERSATION, items: [message(30)], hasMore: false, nextBefore: null }
    const messages = vi.fn().mockResolvedValueOnce(latest).mockResolvedValueOnce(earlier)
    const read = vi.fn().mockResolvedValue({ ...CONVERSATION, unreadCount: 0 })
    const wrapper = mountThread({ messages, read })
    await settle()

    expect(messages).toHaveBeenCalledWith('c-1')
    expect(read).toHaveBeenCalledWith('c-1')
    expect(wrapper.text()).toContain('商城订单')
    expect(wrapper.text()).toContain('编程机器人套装')

    await button(wrapper, '更早的消息').trigger('click')
    await settle()
    expect(messages).toHaveBeenLastCalledWith('c-1', 31)
    expect(wrapper.text()).toContain('客户第30条')
    expect(wrapper.text()).toContain('没有更早的消息了')
    wrapper.unmount()
  })

  it('没有未读不调 read；留手机号的回复不发；正常回复带幂等键，发完换新键', async () => {
    const page: DeskMessagePage = {
      conversation: { ...CONVERSATION, unreadCount: 0 }, items: [message(1)], hasMore: false, nextBefore: null,
    }
    const messages = vi.fn().mockResolvedValue(page)
    const read = vi.fn()
    const reply = vi.fn()
      .mockResolvedValueOnce(message(2, { senderSide: 'COUNTERPART', mine: true, text: '明天发货' }))
      .mockResolvedValueOnce(message(3, { senderSide: 'COUNTERPART', mine: true, text: '已发出' }))
    const wrapper = mountThread({ messages, read, reply })
    await settle()
    expect(read).not.toHaveBeenCalled()

    const textarea = wrapper.find('textarea')
    await textarea.setValue('加我 13812345678')
    await button(wrapper, '发送').trigger('click')
    await settle()
    expect(reply).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('不要留手机号')

    await textarea.setValue('明天发货')
    await button(wrapper, '发送').trigger('click')
    await settle()
    expect(reply).toHaveBeenCalledWith('c-1', '明天发货', expect.any(String))
    expect(wrapper.text()).toContain('明天发货')
    expect((textarea.element as HTMLTextAreaElement).value).toBe('')

    await textarea.setValue('已发出')
    await button(wrapper, '发送').trigger('click')
    await settle()
    expect(reply.mock.calls[1]![2]).not.toBe(reply.mock.calls[0]![2])
    wrapper.unmount()
  })
})
