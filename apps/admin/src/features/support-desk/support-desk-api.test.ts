import { describe, expect, it, vi } from 'vitest'

import { createApiClient } from '@/core/http/api-client'
import { ApiRequestError, errorMessage } from '@/core/http/api-error'

import {
  createSupportDeskApi,
  createReceptionApi,
  lastMessageLabel,
  mergeMessages,
  replyError,
  type SupportMessage,
} from './support-desk-api'

function fakeHttp() {
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () =>
    new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
  const http = createApiClient({ getToken: () => 't', onUnauthorized: vi.fn(), fetchImpl, newRequestId: () => 'r' })
  return { http, api: createSupportDeskApi(http), fetchImpl }
}

function message(seq: number, overrides: Partial<SupportMessage> = {}): SupportMessage {
  return {
    messageId: `m-${seq}`, seq, senderSide: 'CUSTOMER', mine: false, kind: 'TEXT', text: `第${seq}条`, card: null,
    sentAt: '2026-11-23T01:00:00Z', ...overrides,
  }
}

describe('客服会话接口', () => {
  it('用当前登录身份领取本端需要的票据', async () => {
    const { api, http, fetchImpl } = fakeHttp()
    await api.ticket()
    await createSupportDeskApi(http, 'platform').ticket()
    const scopes = fetchImpl.mock.calls.map(([url, init]) => {
      expect(url).toBe('/api/v1/support/realtime/ticket')
      expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer t' } })
      return JSON.parse(String(init?.body)).scope
    })
    expect(scopes).toEqual(['PROVIDER', 'PLATFORM'])
  })
  it('会话分页、消息按 before 往前翻、回复带幂等键、标已读', async () => {
    const { api, fetchImpl } = fakeHttp()
    await api.conversations({}, 2, 20)
    await api.messages('c-1')
    await api.messages('c-1', 31, 30)
    await api.reply('c-1', '  好的，明天发货 ', 'key-1')
    await api.read('c-1')

    const urls = fetchImpl.mock.calls.map(([url]) => String(url))
    expect(urls).toEqual([
      '/api/v1/provider/conversations?page=2&size=20',
      '/api/v1/provider/conversations/c-1/messages?size=30',
      '/api/v1/provider/conversations/c-1/messages?before=31&size=30',
      '/api/v1/provider/conversations/c-1/messages',
      '/api/v1/provider/conversations/c-1/read',
    ])
    const reply = fetchImpl.mock.calls[3]![1]!
    expect(reply.method).toBe('POST')
    expect(JSON.parse(String(reply.body))).toEqual({ text: '好的，明天发货' })
    expect(reply.headers).toMatchObject({ 'Idempotency-Key': 'key-1' })
    expect(fetchImpl.mock.calls[4]![1]!.method).toBe('POST')
  })

  it('平台客服一侧（1.1.0）：同样四个接口换成 /platform/support，列表能带 sort；机构一侧不带 sort', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
    const http = createApiClient({ getToken: () => 't', onUnauthorized: vi.fn(), fetchImpl, newRequestId: () => 'r' })
    const platform = createSupportDeskApi(http, 'platform')
    await platform.conversations({ sort: 'UNREAD_FIRST' }, 1, 20)
    await platform.conversations({}, 1, 20)
    await platform.messages('c-9')
    await platform.reply('c-9', '已转给商家处理', 'key-9')
    await platform.read('c-9')
    await createSupportDeskApi(http).conversations({ sort: 'UNREAD_FIRST' }, 1, 20)

    expect(fetchImpl.mock.calls.map(([url]) => String(url))).toEqual([
      '/api/v1/platform/support/conversations?page=1&size=20&sort=UNREAD_FIRST',
      '/api/v1/platform/support/conversations?page=1&size=20',
      '/api/v1/platform/support/conversations/c-9/messages?size=30',
      '/api/v1/platform/support/conversations/c-9/messages',
      '/api/v1/platform/support/conversations/c-9/read',
      '/api/v1/provider/conversations?page=1&size=20',
    ])
    expect(fetchImpl.mock.calls[3]![1]!.headers).toMatchObject({ 'Idempotency-Key': 'key-9' })
  })

  it('业务错误码有中文说明', () => {
    expect(errorMessage(new ApiRequestError(409, 'SUPPORT_IDEMPOTENCY_KEY_REUSED', 'x', 't'))).toContain('重新发送')
  })

  it('按客户与队列在服务端分页筛选，机构请求沿用原有契约', async () => {
    const { http, api, fetchImpl } = fakeHttp()
    const filters = { keyword: '  小雨  ', scope: 'MINE', queue: 'AWAITING_REPLY', sort: 'LATEST' } as const
    await createSupportDeskApi(http, 'platform').conversations(filters, 3, 20)
    await api.conversations(filters, 2, 20)
    const urls = fetchImpl.mock.calls.map(([url]) => new URL(String(url), 'http://localhost'))
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({
      page: '3', size: '20', keyword: '小雨', scope: 'MINE', queue: 'AWAITING_REPLY', sort: 'LATEST',
    })
    expect(Object.fromEntries(urls[1]!.searchParams)).toEqual({ page: '2', size: '20' })
  })

  it('开启/续租接待与带原版本转交、结束接待均使用平台接口', async () => {
    const { http, fetchImpl } = fakeHttp()
    const api = createReceptionApi(http)
    await api.status()
    await api.setAccepting(true)
    await api.heartbeat()
    await api.agents()
    await api.transfer('c-1', 's-2', 7)
    await api.end('c-1', 8)
    expect(fetchImpl.mock.calls.map(([url, init]) => [
      init?.method, String(url).replace('/api/v1/platform/support', ''), init?.body ? JSON.parse(String(init.body)) : null,
    ])).toEqual([
      ['GET', '/reception', null], ['PUT', '/reception', { accepting: true }], ['POST', '/reception/heartbeat', null],
      ['GET', '/reception/agents', null], ['POST', '/conversations/c-1/transfer', { operatorId: 's-2', version: 7 }],
      ['POST', '/conversations/c-1/end', { version: 8 }],
    ])
  })
})

describe('回复规则', () => {
  it('不能空、最多 500 字（按码点）、不含控制字符、不留手机号', () => {
    expect(replyError('   ')).toBe('请先写回复内容')
    expect(replyError('好'.repeat(500))).toBeNull()
    expect(replyError('好'.repeat(501))).toContain('500')
    expect(replyError('第一行\n第二行')).toBeNull()
    expect(replyError('a\u0007b')).toContain('不能显示的字符')
    expect(replyError('打我电话 13812345678')).toContain('不要留手机号')
    expect(replyError('电话13812345678吧')).toContain('不要留手机号')
    // 订单号里的长数字不是手机号。
    expect(replyError('订单 MO2026112313812345678 已发货')).toBeNull()
    expect(replyError('运单 SF1234567890')).toBeNull()
  })
})

describe('列表和消息', () => {
  it('最后一条写清谁说的，卡片标出来', () => {
    expect(lastMessageLabel(null)).toBe('—')
    expect(lastMessageLabel({ senderSide: 'COUNTERPART', kind: 'TEXT', systemEvent: 'RECEPTION_ENDED', preview: '本次接待已结束。', sentAt: '' }))
      .toBe('系统通知：本次接待已结束。')
    expect(lastMessageLabel({ senderSide: 'CUSTOMER', kind: 'TEXT', preview: '什么时候发货', sentAt: '' }))
      .toBe('客户：什么时候发货')
    expect(lastMessageLabel({ senderSide: 'COUNTERPART', kind: 'CARD', preview: '巡检机器狗', sentAt: '' }))
      .toBe('我方：[卡片] 巡检机器狗')
  })

  it('更早的消息接在前面，按序号去重排序', () => {
    const merged = mergeMessages([message(3), message(4)], [message(1), message(2), message(3, { text: '新' })])
    expect(merged.map((item) => item.seq)).toEqual([1, 2, 3, 4])
    expect(merged[2]!.text).toBe('新')
  })
})
