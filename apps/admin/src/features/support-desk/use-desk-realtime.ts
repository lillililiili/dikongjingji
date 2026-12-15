import { inject, onBeforeUnmount, onMounted, provide, ref, type InjectionKey } from 'vue'

import { tokenStore } from '@/core/auth/token-store'
import { ApiRequestError } from '@/core/http/api-error'
import type { SupportDeskApi, SupportMessage } from './support-desk-api'

type Change = { conversationId: string; reason: 'message' | 'read' | 'assignment' }
const accessDenied = (e: unknown) => e instanceof ApiRequestError && (e.status === 401 || e.status === 403)
const retryable = (e: unknown) => e instanceof ApiRequestError
  && (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500)
type ServerFrame =
  | { type: 'ready' | 'pong' }
  | { type: 'queueChanged' }
  | ({ type: 'changed' } & Change)
  | { type: 'ack'; requestId: string; conversationId: string; message: SupportMessage }
  | { type: 'error'; requestId: string; code: string; message: string; status: number }

type Sync = () => Promise<void>
type Accepts = (event: Change) => boolean

function createSubscriber(sync: Sync, accepts: Accepts, visible: () => boolean) {
  let syncing = false
  let dirty = false
  let syncDenied = false
  let syncRetry: number | undefined
  let syncDelay = 1000

  async function refresh(): Promise<void> {
    if (!visible() || syncDenied || syncRetry !== undefined) return
    dirty = true
    if (syncing) return
    syncing = true
    try {
      while (dirty && visible()) {
        dirty = false
        await sync()
        syncDelay = 1000
      }
    } catch (failure) {
      syncDenied = accessDenied(failure)
      // A healthy socket only signals changes. Retry the REST read independently
      // so the most recent event isn't lost while the HTTP service recovers.
      if (retryable(failure) && visible()) {
        syncRetry = window.setTimeout(() => {
          syncRetry = undefined
          void refresh()
        }, syncDelay)
        syncDelay = Math.min(20_000, syncDelay * 2)
      }
    } finally {
      syncing = false
    }
  }

  function cancelSyncRetry(): void {
    window.clearTimeout(syncRetry)
    syncRetry = undefined
  }

  return { accepts, refresh, cancelSyncRetry, retry: () => { cancelSyncRetry(); syncDenied = false; return refresh() } }
}

function createDeskChannel(api: SupportDeskApi) {
  const state = ref<'connecting' | 'online' | 'retrying' | 'restricted'>('connecting')
  const subscribers = new Set<ReturnType<typeof createSubscriber>>()
  let mounted = false
  let connection = 0
  let socket: WebSocket | null = null
  let ticketRequest: AbortController | null = null
  let reconnectTimer: number | undefined
  let maintenance: number | undefined
  let nextDelay = 1000
  let lastFrame = 0
  let connectedAt: number | null = null
  let ticketDenied = false
  const pending = new Map<string, {
    conversationId: string; timer: number
    resolve: (message: SupportMessage | null) => void; reject: (error: Error) => void
  }>()
  const visible = () => mounted && !document.hidden

  function refresh(change?: Change): void {
    for (const subscriber of subscribers) {
      if (!change || subscriber.accepts(change)) {
        // A new owner can regain history access after an earlier denial.
        if (change?.reason === 'assignment') void subscriber.retry()
        else void subscriber.refresh()
      }
    }
  }

  function takePending(id: string) {
    const request = pending.get(id)
    if (request) {
      window.clearTimeout(request.timer)
      pending.delete(id)
    }
    return request
  }

  function disconnect(): void {
    connection++
    connectedAt = null
    ticketRequest?.abort()
    ticketRequest = null
    window.clearTimeout(reconnectTimer)
    for (const id of pending.keys()) takePending(id)?.resolve(null)
    if (!socket) return
    socket.onclose = socket.onerror = socket.onmessage = null
    socket.close()
    socket = null
  }

  function retry(): void {
    disconnect()
    if (!visible() || ticketDenied) return
    state.value = 'retrying'
    const delay = nextDelay
    nextDelay = Math.min(delay * 2, 20_000)
    reconnectTimer = window.setTimeout(connect, delay + Math.random() * delay * 0.2)
  }

  function receive(data: string): void {
    let frame: ServerFrame
    try { frame = JSON.parse(data) } catch { retry(); return }
    if (!frame || typeof frame !== 'object') { retry(); return }
    lastFrame = Date.now()
    if (frame.type === 'ready') {
      state.value = 'online'
      nextDelay = 1000
      void refresh()
    } else if (frame.type === 'changed') {
      refresh(frame)
    } else if (frame.type === 'queueChanged') {
      // The server deliberately omits identifiers when ownership belongs to someone else.
      refresh({ conversationId: '', reason: 'assignment' })
    } else if (frame.type === 'ack' && pending.get(frame.requestId)?.conversationId === frame.conversationId) {
      takePending(frame.requestId)?.resolve(frame.message)
    } else if (frame.type === 'error') {
      takePending(frame.requestId)?.reject(new ApiRequestError(frame.status, frame.code, frame.message, null))
    }
  }

  async function connect(): Promise<void> {
    if (!visible() || ticketDenied) return
    disconnect()
    const current = connection
    connectedAt = Date.now()
    ticketRequest = new AbortController()
    try {
      const { ticket } = await api.ticket(ticketRequest.signal)
      if (current !== connection || !visible()) return
      ticketRequest = null
      const url = new URL('/api/v1/support/realtime/ws', window.location.origin)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('ticket', ticket)
      socket = new WebSocket(url.href)
      socket.onclose = socket.onerror = retry
      socket.onmessage = event => receive(event.data)
    } catch (failure) {
      if (current !== connection) return
      if (accessDenied(failure)) {
        ticketDenied = true
        disconnect()
        state.value = 'restricted'
      } else retry()
    }
  }

  async function reply(id: string, text: string, requestId: string): Promise<SupportMessage> {
    const generation = tokenStore.generation
    if (state.value === 'online' && socket?.readyState === WebSocket.OPEN) {
      const active = socket
      const message = await new Promise<SupportMessage | null>((resolve, reject) => {
        const timer = window.setTimeout(() => takePending(requestId)?.resolve(null), 5000)
        pending.set(requestId, { conversationId: id, resolve, reject, timer })
        try { active.send(JSON.stringify({ type: 'send', conversationId: id, requestId, text })) }
        catch { retry() }
      })
      if (message) return message
    }
    if (!mounted || tokenStore.generation !== generation) throw new Error('会话已关闭')
    // Delivery may have succeeded just before the socket disappeared.
    return api.reply(id, text, requestId)
  }

  function checkConnection(): void {
    if (!visible()) return
    if (state.value !== 'online') {
      if (connectedAt !== null && Date.now() - connectedAt > 15_000) retry()
      void refresh()
    } else if (Date.now() - lastFrame > 35_000) {
      retry()
      void refresh()
    } else if (socket?.readyState === WebSocket.OPEN) {
      try { socket.send(JSON.stringify({ type: 'ping' })) } catch { retry() }
    }
  }

  function resume(): void {
    disconnect()
    state.value = ticketDenied ? 'restricted' : 'connecting'
    // An assignment can change while this tab is hidden, including access that was previously denied.
    for (const subscriber of subscribers) void subscriber.retry()
    if (visible()) {
      void connect()
    }
  }

  onMounted(() => {
    mounted = true
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    maintenance = window.setInterval(checkConnection, 10_000)
    resume()
  })
  onBeforeUnmount(() => {
    mounted = false
    disconnect()
    window.clearInterval(maintenance)
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('online', resume)
  })
  function subscribe(sync: Sync, accepts: Accepts) {
    let attached = false
    const subscriber = createSubscriber(sync, accepts, () => attached && visible())
    onMounted(() => {
      attached = true
      subscribers.add(subscriber)
      void subscriber.refresh()
    })
    onBeforeUnmount(() => {
      attached = false
      subscribers.delete(subscriber)
      subscriber.cancelSyncRetry()
    })
    return { state, reply, refresh: subscriber.retry }
  }
  return { api, subscribe }
}

const channelKey: InjectionKey<ReturnType<typeof createDeskChannel>> = Symbol('deskChannel')

function matchesChannel(shared: ReturnType<typeof createDeskChannel> | null, api: SupportDeskApi): boolean {
  if (!shared) return false
  return shared.api === api || (api.side !== undefined && shared.api.side === api.side)
}

/** A platform or provider inbox shares its socket with the layout notice and selected conversation. */
export function provideDeskRealtime(api: SupportDeskApi, sync: Sync, accepts: Accepts) {
  const shared = inject(channelKey, null)
  const channel = matchesChannel(shared, api) ? shared! : createDeskChannel(api)
  if (channel !== shared) provide(channelKey, channel)
  return channel.subscribe(sync, accepts)
}

export function useDeskRealtime(api: SupportDeskApi, sync: Sync, accepts: Accepts) {
  const shared = inject(channelKey, null)
  const channel = matchesChannel(shared, api) ? shared! : createDeskChannel(api)
  return channel.subscribe(sync, accepts)
}
