import { toSupportMessage } from '../data/support-api'
import type { SupportMessage, SupportMessageBody } from '../domain/support'

export type ConnectionState = 'connecting' | 'online' | 'reconnecting'
export interface SupportChange { conversationId: string; reason: 'message' | 'read' | 'assignment' }
export interface ChatSocket {
  onMessage(listener: (event: { data: string | ArrayBuffer }) => void): void
  onClose(listener: () => void): void
  onError(listener: () => void): void
  send(options: { data: string; fail: () => void }): void
  close(options: object): void
}
interface Options {
  getAccount(): string | null
  getUrl(): Promise<string>
  connect(url: string): ChatSocket
  sync(change: SupportChange | null): Promise<void>
  accepts?(change: SupportChange): boolean
  onState?(value: ConnectionState): void
}

const uncertain = () => new Error('客服连接中断，发送结果待确认')
const reconnectLimit = 20_000

/** One foreground page owns this connection. The database catches up on every ready and during outages. */
export function createSupportRealtime(options: Options) {
  let active = false
  let owner: string | null = null
  let version = 0
  let attempt = 0
  let task: ChatSocket | null = null
  let online = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let fallback: ReturnType<typeof setInterval> | undefined
  let syncRetry: ReturnType<typeof setTimeout> | undefined
  let syncVersion: number | null = null
  let needsSync = false
  let awaitingPong = false
  const pending = new Map<string, {
    conversationId: string; resolve: (msg: SupportMessage) => void; reject: (error: Error) => void
    timeout: ReturnType<typeof setTimeout>
  }>()

  function current() { return active && owner !== null && owner === options.getAccount() }

  async function sync(change: SupportChange | null = null) {
    if (!current() || (change && options.accepts && !options.accepts(change))) return
    if (syncVersion === version) { needsSync = true; return }
    const requested = version
    syncVersion = requested
    clearTimeout(syncRetry)
    try {
      do {
        needsSync = false
        await options.sync(change)
        change = null
      } while (needsSync && current() && version === requested)
    } catch {
      if (current() && version === requested) syncRetry = setTimeout(() => { void sync() }, 3_000)
    } finally {
      if (syncVersion === requested) syncVersion = null
    }
  }

  function disconnect() {
    clearTimeout(timer)
    clearTimeout(syncRetry)
    clearInterval(heartbeat)
    online = false
    awaitingPong = false
    const old = task
    task = null
    old?.close({})
    for (const item of pending.values()) {
      clearTimeout(item.timeout)
      item.reject(uncertain())
    }
    pending.clear()
  }

  function retry() {
    ++version
    disconnect()
    if (!current()) return
    options.onState?.('reconnecting')
    if (!fallback) fallback = setInterval(() => { void sync() }, 10_000)
    const delay = Math.min(1000 * 2 ** Math.min(attempt++, 5), reconnectLimit)
    timer = setTimeout(open, delay)
  }

  async function open() {
    if (!current()) return
    const cycle = ++version
    const alive = () => cycle === version && current()
    timer = setTimeout(() => { if (alive()) retry() }, 12_000)
    try {
      const url = await options.getUrl()
      if (!alive()) return
      const socket = options.connect(url)
      task = socket
      socket.onClose(() => { if (alive()) retry() })
      socket.onError(() => { if (alive()) retry() })
      socket.onMessage(event => {
        if (!alive() || typeof event.data !== 'string') return
        let frame
        try { frame = JSON.parse(event.data) } catch { return }
        if (!frame || typeof frame !== 'object') return
        if (frame.type === 'ready' && !online) {
          clearTimeout(timer)
          clearInterval(fallback)
          fallback = undefined
          attempt = 0
          online = true
          options.onState?.('online')
          void sync()
          heartbeat = setInterval(() => {
            if (!alive()) return
            if (awaitingPong) { retry(); return }
            awaitingPong = true
            socket.send({ data: JSON.stringify({ type: 'ping' }), fail: () => { if (alive()) retry() } })
          }, 20_000)
        } else if (frame.type === 'pong') {
          awaitingPong = false
        } else if (frame.type === 'changed' && typeof frame.conversationId === 'string' &&
          (frame.reason === 'message' || frame.reason === 'read' || frame.reason === 'assignment')) {
          void sync({ conversationId: frame.conversationId, reason: frame.reason })
        } else if (frame.type === 'ack' || frame.type === 'error') {
          const item = pending.get(frame.requestId)
          if (!item || (frame.type === 'ack' && item.conversationId !== frame.conversationId)) return
          pending.delete(frame.requestId)
          clearTimeout(item.timeout)
          if (frame.type === 'error') {
            item.reject(Object.assign(new Error(frame.message || '发送失败'), { status: frame.status, code: frame.code }))
          } else {
            const message = frame.message && toSupportMessage(frame.message)
            if (message && message.messageId && Number.isInteger(message.seq)) item.resolve(message)
            else item.reject(uncertain())
          }
        }
      })
    } catch {
      if (alive()) retry()
    }
  }

  function stop() {
    active = false
    ++version
    clearInterval(fallback)
    fallback = undefined
    disconnect()
  }

  return {
    start() {
      if (current()) return
      stop()
      owner = options.getAccount()
      if (!owner) return
      active = true
      attempt = 0
      options.onState?.('connecting')
      void open()
    },
    stop,
    async send(conversationId: string, requestId: string, body: SupportMessageBody, http: () => Promise<SupportMessage>) {
      if (!current() || !online || !task) return http()
      const sendingOwner = owner
      const socket = task
      try {
        return await new Promise<SupportMessage>((resolve, reject) => {
          const fail = () => {
            const item = pending.get(requestId)
            if (item) clearTimeout(item.timeout)
            pending.delete(requestId)
            reject(uncertain())
          }
          pending.set(requestId, { conversationId, resolve, reject, timeout: setTimeout(fail, 6_000) })
          socket.send({ data: JSON.stringify({ type: 'send', conversationId, requestId, ...body }), fail })
        })
      } catch (error) {
        // If the socket committed before its ack was lost, HTTP returns that same message for this key.
        if ((error && typeof error === 'object' && 'status' in error) || sendingOwner !== options.getAccount()) throw error
        return http()
      }
    },
  }
}
