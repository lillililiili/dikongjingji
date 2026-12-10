import { onBeforeUnmount, onMounted, ref } from 'vue'

import { tokenStore } from '@/core/auth/token-store'
import { ApiRequestError } from '@/core/http/api-error'
import type { SupportDeskApi, SupportMessage } from './support-desk-api'

type Change = { conversationId: string; reason: 'message' | 'read' }
const accessDenied = (e: unknown) => e instanceof ApiRequestError && (e.status === 401 || e.status === 403)
const retryable = (e: unknown) => e instanceof ApiRequestError
  && (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500)
type ServerFrame =
  | { type: 'ready' | 'pong' }
  | ({ type: 'changed' } & Change)
  | { type: 'ack'; requestId: string; conversationId: string; message: SupportMessage }
  | { type: 'error'; requestId: string; code: string; message: string; status: number }

// A page owns one connection. Lists receive all changes in their desk scope; a
// thread only rereads its own conversation. Payloads always come from the API.
export function useDeskRealtime(api: SupportDeskApi, sync: () => Promise<void>, accepts: (event: Change) => boolean) {
  const state = ref<'connecting' | 'online' | 'retrying' | 'restricted'>('connecting')
  let mounted = false
  let connection = 0
  let socket: WebSocket | null = null
  let ticketRequest: AbortController | null = null
  let reconnectTimer: number | undefined
  let maintenance: number | undefined
  let nextDelay = 1000
  let lastFrame = 0
  let connectedAt: number | null = null
  let syncing = false
  let dirty = false
  let syncDenied = false
  let ticketDenied = false
  let syncRetry: number | undefined
  let syncDelay = 1000
  let pending: {
    id: string; conversationId: string; timer: number
    resolve: (message: SupportMessage | null) => void; reject: (error: Error) => void
  } | null = null
  const visible = () => mounted && !document.hidden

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

  function releasePending(): void {
    if (!pending) return
    window.clearTimeout(pending.timer)
    pending.resolve(null)
    pending = null
  }

  function disconnect(): void {
    connection++
    connectedAt = null
    ticketRequest?.abort()
    ticketRequest = null
    window.clearTimeout(reconnectTimer)
    releasePending()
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
    } else if (frame.type === 'changed' && accepts(frame)) {
      void refresh()
    } else if (frame.type === 'ack' && pending?.id === frame.requestId
      && pending.conversationId === frame.conversationId) {
      window.clearTimeout(pending.timer)
      pending.resolve(frame.message)
      pending = null
    } else if (frame.type === 'error' && pending && pending.id === frame.requestId) {
      window.clearTimeout(pending.timer)
      pending.reject(new ApiRequestError(frame.status, frame.code, frame.message, null))
      pending = null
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
        pending = { id: requestId, conversationId: id, resolve, reject, timer: window.setTimeout(releasePending, 5000) }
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
    cancelSyncRetry()
    state.value = ticketDenied ? 'restricted' : 'connecting'
    if (visible()) {
      void refresh()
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
    cancelSyncRetry()
    window.clearInterval(maintenance)
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('online', resume)
  })
  return {
    refresh: () => { cancelSyncRetry(); syncDenied = false; return refresh() },
    reply, state,
  }
}
