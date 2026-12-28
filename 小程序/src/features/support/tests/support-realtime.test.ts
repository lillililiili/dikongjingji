import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSupportRealtime, type ChatSocket } from '../application/support-realtime'

class Socket implements ChatSocket {
  frames: Record<string, unknown>[] = []
  close = vi.fn()
  receive: (event: { data: string }) => void = () => {}
  closed: () => void = () => {}
  onClose(f: () => void) { this.closed = f }
  onError() {}
  onMessage(f: (event: { data: string | ArrayBuffer }) => void) { this.receive = f }
  send(options: { data: string }) { this.frames.push(JSON.parse(options.data)) }
  emit(frame: object) { this.receive({ data: JSON.stringify(frame) }) }
}
const message = {
  messageId: 'm', seq: 3, senderSide: 'CUSTOMER' as const, kind: 'TEXT' as const,
  text: '还需要等多久', card: null, mine: true, sentAt: '2026-12-09T03:00:00Z',
}
function setup() {
  vi.useFakeTimers()
  const urls = vi.fn().mockResolvedValue('wss://api.test/path?ticket=oneTime')
  const sockets: Socket[] = []
  const sync = vi.fn().mockResolvedValue(undefined)
  let owner = 'a'
  const realtime = createSupportRealtime({
    sync, getAccount: () => owner, getUrl: urls,
    accepts: change => change.conversationId === 'c',
    connect: () => { const s = new Socket(); sockets.push(s); return s },
  })
  realtime.start()
  return { realtime, sync, sockets, urls, changeAccount: () => { owner = 'b' } }
}
afterEach(() => { vi.useRealTimers() })

describe('客户实时客服连接', () => {
  it('ready 后主动同步，收到本会话通知即更新，消息以数据库确认为准', async () => {
    const { realtime, sync, sockets } = setup()
    await vi.advanceTimersByTimeAsync(0)
    const socket = sockets[0]
    socket.emit({ type: 'ready' })
    await vi.advanceTimersByTimeAsync(0)
    socket.emit({ type: 'changed', conversationId: 'another', reason: 'message' })
    expect(sync).toHaveBeenCalledTimes(1)
    socket.emit({ type: 'changed', conversationId: 'c', reason: 'message' })
    expect(sync).toHaveBeenCalledTimes(2)
    const http = vi.fn()
    const pending = realtime.send('c', 'k', { text: message.text }, http)
    expect(socket.frames).toEqual([{ type: 'send', conversationId: 'c', requestId: 'k', text: message.text }])
    socket.emit({ type: 'ack', conversationId: 'c', requestId: 'k', message })
    await expect(pending).resolves.toEqual(message)
    expect(http).not.toHaveBeenCalled()
    realtime.stop()
  })

  it('确认丢失时通过同一发送调用恢复，服务端业务拒绝不会触发双发', async () => {
    const { realtime, sockets } = setup()
    await vi.advanceTimersByTimeAsync(0)
    const socket = sockets[0]
    socket.emit({ type: 'ready' })
    const http = vi.fn().mockResolvedValue(message)
    const pending = realtime.send('c', 'stable', { text: message.text }, http)
    await vi.advanceTimersByTimeAsync(6_001)
    await expect(pending).resolves.toEqual(message)
    expect(http).toHaveBeenCalledTimes(1)
    socket.emit({ type: 'ack', requestId: 'stable', conversationId: 'c', message })
    const rejected = realtime.send('c', 'second', { text: message.text }, http)
    socket.emit({ type: 'error', requestId: 'second', code: 'FORBIDDEN', status: 403 })
    await expect(rejected).rejects.toMatchObject({ status: 403 })
    expect(http).toHaveBeenCalledTimes(1)
    realtime.stop()
  })

  it('断开后换一次性票据并补齐消息，离开页面后不重连', async () => {
    const { realtime, sync, sockets, urls } = setup()
    await vi.advanceTimersByTimeAsync(0)
    sockets[0].emit({ type: 'ready' })
    sockets[0].closed()
    await vi.advanceTimersByTimeAsync(1001)
    expect(urls).toHaveBeenCalledTimes(2)
    sockets[1].emit({ type: 'ready' })
    expect(sync).toHaveBeenCalledTimes(2)
    realtime.stop()
    sockets[1].closed()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(urls).toHaveBeenCalledTimes(2)
  })

  it('切换账号时丢弃旧连接推送，不以新账号重试未确认的消息', async () => {
    const { realtime, sync, sockets, changeAccount } = setup()
    await vi.advanceTimersByTimeAsync(0)
    sockets[0].emit({ type: 'ready' })
    const http = vi.fn()
    const send = realtime.send('c', 'k', {text: '上一位客户'}, http)
    changeAccount()
    sockets[0].emit({ type: 'changed', conversationId: 'c', reason: 'message' })
    realtime.stop()
    await expect(send).rejects.toThrow()
    expect(http).not.toHaveBeenCalled()
    expect(sync).toHaveBeenCalledTimes(1)
  })
})
