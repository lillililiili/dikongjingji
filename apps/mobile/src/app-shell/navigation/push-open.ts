import { pushPayloadMessageId, pushPayloadTarget } from '../../features/message/application/push-payload'
import { messageTargetUrl } from './message-destination'

// Tapping a push opens the page its in-app message would open (messageTargetUrl), so both entries agree.
// A tap that starts the App arrives before the first page is up: it waits for ready() (App onShow) and
// only the latest one is kept. The vendor can report one tap twice, so the same page within two seconds
// opens once. Pushes that arrive while the App is open ('receive') open nothing. The in-app message the
// push was sent for is marked read when its page opens, as a tap in 消息 would.

export interface PushTap {
  type: 'click' | 'receive'
  data?: { payload?: unknown } | null
}

export interface PushOpenerOptions {
  navigate(url: string, complete: (opened: boolean) => void): void
  now(): number
  /** Runs the tap that started the App a moment later, once the first page has mounted. */
  defer(run: () => void): void
  /** Marks the in-app message read; failures (signed out, another account's message) are swallowed. */
  markRead(messageId: string): void
}

interface PendingOpen {
  url: string
  messageIds: Set<string>
}

export const PUSH_TAP_DEDUPE_MS = 2000

export function createPushOpener(options: PushOpenerOptions) {
  let isReady = false
  let pending: PendingOpen | null = null
  let last: (PendingOpen & { at: number; opened: boolean }) | null = null

  function open(request: PendingOpen): void {
    const at = options.now()
    if (last?.url === request.url && (!last.opened || at - last.at < PUSH_TAP_DEDUPE_MS)) {
      for (const id of request.messageIds) {
        if (last.messageIds.has(id)) continue
        last.messageIds.add(id)
        if (last.opened) options.markRead(id)
      }
      return
    }
    const navigation = { ...request, at, opened: false }
    last = navigation
    options.navigate(request.url, (opened) => {
      if (!opened) {
        if (last === navigation) last = null
        return
      }
      navigation.opened = true
      navigation.at = options.now()
      for (const id of navigation.messageIds) options.markRead(id)
    })
  }

  return {
    handle(tap: PushTap): void {
      if (tap.type !== 'click') return
      const payload = tap.data?.payload
      const url = messageTargetUrl(pushPayloadTarget(payload))
      if (!url) return
      const id = pushPayloadMessageId(payload)
      // On cold start, only the final destination opens. Keep all taps that lead to it.
      if (!isReady || pending) {
        if (pending?.url !== url) pending = { url, messageIds: new Set() }
        if (id) pending.messageIds.add(id)
        return
      }
      open({ url, messageIds: new Set(id ? [id] : []) })
    },

    ready(): void {
      if (isReady) return
      isReady = true
      if (pending) {
        options.defer(() => {
          const request = pending
          pending = null
          if (request) open(request)
        })
      }
    },
  }
}
