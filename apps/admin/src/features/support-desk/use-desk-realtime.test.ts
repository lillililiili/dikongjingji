import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '@/core/http/api-error'
import { usePagedList } from '@/core/ui/use-paged-list'
import { provideDeskRealtime, useDeskRealtime } from './use-desk-realtime'
import type { SupportDeskApi } from './support-desk-api'

class Socket {
  static OPEN = 1
  static all: Socket[] = []
  readyState = Socket.OPEN
  onclose: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  sent: string[] = []
  constructor(readonly url: string) { Socket.all.push(this) }
  send(body: string) { this.sent.push(body) }
  emit(data: object) { this.onmessage?.({ data: JSON.stringify(data) }) }
  close() { this.readyState = 3; this.onclose?.() }
}

function createDesk(sync = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)) {
  const api = { ticket: vi.fn().mockResolvedValue({ ticket: 'short-lived' }), reply: vi.fn() }
  const wrapper = mount(defineComponent({
    setup: () => useDeskRealtime(api as unknown as SupportDeskApi, sync, () => true),
    template: '<div>{{ state }}</div>',
  }))
  return { api, sync, wrapper }
}

describe('工作台客服实时连接', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Socket.all = []
    vi.stubGlobal('WebSocket', Socket)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('同一收件箱只建一条连接，两个面板按会话分别刷新，切换后不会读旧会话', async () => {
    const api = { ticket: vi.fn().mockResolvedValue({ ticket: 'inbox' }) } as unknown as SupportDeskApi
    const queue = vi.fn().mockResolvedValue(undefined)
    const history = vi.fn().mockResolvedValue(undefined)
    const selected = ref('a')
    const Thread = defineComponent({
      props: { id: { type: String, required: true } },
      setup(props) {
        const id = props.id
        return useDeskRealtime(api, () => history(id), event => event.conversationId === id && event.reason === 'message')
      },
      template: '<span>{{ state }}</span>',
    })
    const wrapper = mount(defineComponent({
      setup() {
        provideDeskRealtime(api, queue, () => true)
        return { selected }
      },
      components: { Thread }, template: '<Thread :key="selected" :id="selected" />',
    }))
    await flushPromises()
    const socket = Socket.all[0]!
    socket.emit({ type: 'ready' })
    await flushPromises()
    queue.mockClear()
    history.mockClear().mockRejectedValueOnce(new ApiRequestError(503, 'COMMON_SERVICE_UNAVAILABLE', '', null))
    socket.emit({ type: 'changed', conversationId: 'a', reason: 'message' })
    await flushPromises()
    socket.emit({ type: 'changed', conversationId: 'b', reason: 'read' })
    await flushPromises()
    expect(queue).toHaveBeenCalledTimes(2)
    expect(history.mock.calls).toEqual([['a']])
    selected.value = 'b'
    await flushPromises()
    await vi.advanceTimersByTimeAsync(1000)
    expect(history.mock.calls).toEqual([['a'], ['b']])
    socket.emit({ type: 'changed', conversationId: 'a', reason: 'message' })
    socket.emit({ type: 'changed', conversationId: 'b', reason: 'message' })
    await flushPromises()
    expect(history.mock.calls).toEqual([['a'], ['b'], ['b']])
    const calls = queue.mock.calls.length
    socket.emit({ type: 'queueChanged' })
    await flushPromises()
    expect(queue).toHaveBeenCalledTimes(calls + 1)
    expect(history.mock.calls).toEqual([['a'], ['b'], ['b']])
    expect(api.ticket).toHaveBeenCalledOnce()
    expect(Socket.all).toHaveLength(1)
    wrapper.unmount()
  })

  it('切换客户后允许另一条回复先确认，两个回执按请求分别归属', async () => {
    const { wrapper, api } = createDesk()
    await flushPromises()
    const socket = Socket.all[0]!
    socket.emit({ type: 'ready' })
    const sendA = wrapper.vm.reply('a', '给甲', 'request-a')
    const sendB = wrapper.vm.reply('b', '给乙', 'request-b')
    socket.emit({ type: 'ack', conversationId: 'b', requestId: 'request-b', message: { text: '给乙' } })
    expect(await sendB).toMatchObject({ text: '给乙' })
    api.reply.mockResolvedValue({ text: '给甲' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(await sendA).toMatchObject({ text: '给甲' })
    expect(api.reply).toHaveBeenCalledExactlyOnceWith('a', '给甲', 'request-a')
    wrapper.unmount()
  })

  it('票据建连，列表收到消息或已读都会更新；断线重连后再补齐', async () => {
    const { wrapper, api, sync } = createDesk()
    await flushPromises()
    const socket = Socket.all[0]!
    expect(new URL(socket.url).search).toBe('?ticket=short-lived')
    expect(new URL(socket.url).pathname).toBe('/api/v1/support/realtime/ws')
    socket.emit({ type: 'ready' })
    await flushPromises()
    sync.mockClear()
    socket.emit({ type: 'changed', conversationId: 'A', reason: 'message' })
    socket.emit({ type: 'changed', conversationId: 'A', reason: 'read' })
    await flushPromises()
    expect(sync).toHaveBeenCalledTimes(2)
    socket.close()
    await vi.advanceTimersByTimeAsync(1500)
    expect(api.ticket).toHaveBeenCalledTimes(2)
    Socket.all[1]!.emit({ type: 'ready' })
    await flushPromises()
    expect(sync).toHaveBeenCalledTimes(3)
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(api.ticket).toHaveBeenCalledTimes(2)
  })

  it('收到服务端回执显示数据库消息，丢失回执时复用同一键走 HTTP', async () => {
    const { wrapper, api } = createDesk()
    await flushPromises()
    const socket = Socket.all[0]!
    socket.emit({ type: 'ready' })
    const message = { messageId: 'saved', seq: 7, text: '你好' }
    const sent = wrapper.vm.reply('c1', '你好', 'uuid-1')
    expect(JSON.parse(socket.sent[0]!)).toEqual({ type: 'send', text: '你好', conversationId: 'c1', requestId: 'uuid-1' })
    socket.emit({ type: 'ack', conversationId: 'c1', message, requestId: 'uuid-1' })
    expect(await sent).toEqual(message)
    expect(api.reply).not.toHaveBeenCalled()
    api.reply.mockResolvedValue({ ...message, seq: 8 })
    const uncertain = wrapper.vm.reply('c1', '再见', 'uuid-2')
    socket.close()
    expect((await uncertain).seq).toBe(8)
    expect(api.reply).toHaveBeenCalledWith('c1', '再见', 'uuid-2')
    wrapper.unmount()
  })

  it('列表在线收到了最后一条变更，HTTP 短暂不可用后独立重试并显示新数据', async () => {
    const page = (s: string) => ({ items: [s], total: 1, hasMore: false, page: 1, size: 20 })
    const loader = vi.fn().mockResolvedValue(page('之前的咨询'))
    const list = usePagedList(loader, {})
    const { wrapper } = createDesk(vi.fn(list.refresh))
    await flushPromises()
    const socket = Socket.all[0]!
    socket.emit({ type: 'ready' })
    await flushPromises()
    loader.mockRejectedValueOnce(new ApiRequestError(503, 'COMMON_SERVICE_UNAVAILABLE', '', null))
      .mockResolvedValue(page('新的咨询'))
    socket.emit({ type: 'changed', conversationId: 'A', reason: 'message' })
    await flushPromises()
    expect(list.items.value).toEqual(['之前的咨询'])
    expect(list.error.value).toBeTruthy()
    await vi.advanceTimersByTimeAsync(1000)
    expect(list.items.value).toEqual(['新的咨询'])
    expect(list.error.value).toBe('')
    expect(Socket.all).toHaveLength(1)
    wrapper.unmount()
  })

  it.each([401, 403])('查询返回 %i 不自动重试，关闭页面取消临时错误重试', async status => {
    const { wrapper, sync } = createDesk()
    await flushPromises()
    const socket = Socket.all[0]!
    socket.emit({ type: 'ready' })
    await flushPromises()
    sync.mockClear().mockRejectedValueOnce(new ApiRequestError(status, 'COMMON_FORBIDDEN', '', null))
    socket.emit({ type: 'changed', conversationId: 'A', reason: 'read' })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(2000)
    socket.emit({ type: 'changed', conversationId: 'A', reason: 'message' })
    expect(sync).toHaveBeenCalledTimes(1)
    sync.mockRejectedValueOnce(new ApiRequestError(503, 'COMMON_SERVICE_UNAVAILABLE', '', null))
    await wrapper.vm.refresh()
    expect(sync).toHaveBeenCalledTimes(2)
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sync).toHaveBeenCalledTimes(2)
  })

  it('业务拒绝直接提示且不再次提交，隐藏标签页停止读取和重连', async () => {
    const { wrapper, api, sync } = createDesk()
    await flushPromises()
    const socket = Socket.all[0]!
    socket.emit({ type: 'ready' })
    const request = wrapper.vm.reply('c1', '回复', 'key')
    socket.emit({ type: 'error', requestId: 'key', code: 'FORBIDDEN', message: '无权限', status: 403 })
    await expect(request).rejects.toMatchObject({ status: 403 })
    expect(api.reply).not.toHaveBeenCalled()
    const visibility = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    sync.mockClear()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sync).not.toHaveBeenCalled()
    expect(api.ticket).toHaveBeenCalledTimes(1)
    visibility.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(sync).toHaveBeenCalledOnce()
    expect(api.ticket).toHaveBeenCalledTimes(2)
    visibility.mockRestore()
    wrapper.unmount()
  })
})
