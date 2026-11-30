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
  navigate(url: string): void
  now(): number
  /** Runs the tap that started the App a moment later, once the first page has mounted. */
  defer(run: () => void): void
  /** Marks the in-app message read; failures (signed out, another account's message) are swallowed. */
  markRead(messageId: string): void
}

interface PendingOpen {
  url: string
  messageId: string | null
}

export const PUSH_TAP_DEDUPE_MS = 2000

export function createPushOpener(options: PushOpenerOptions) {
  let isReady = false
  let pending: PendingOpen | null = null
  let last: { url: string; at: number } | null = null

  function open({ url, messageId }: PendingOpen): void {
    const at = options.now()
    if (last && last.url === url && at - last.at < PUSH_TAP_DEDUPE_MS) return
    last = { url, at }
    options.navigate(url)
    if (messageId) options.markRead(messageId)
  }

  return {
    handle(tap: PushTap): void {
      if (tap.type !== 'click') return
      const payload = tap.data?.payload
      const url = messageTargetUrl(pushPayloadTarget(payload))
      if (!url) return
      const request = { url, messageId: pushPayloadMessageId(payload) }
      if (isReady) open(request)
      else pending = request
    },

    ready(): void {
      isReady = true
      if (pending) {
        const request = pending
        pending = null
        options.defer(() => open(request))
      }
    },
  }
}
