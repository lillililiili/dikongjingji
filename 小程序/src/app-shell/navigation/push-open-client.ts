import { getBookingAuthContext } from '../../features/inspection/application/service-flow/booking-auth-context'
import { messageApi } from '../../features/message/data/message-api-client'
import { refreshMessageUnread } from '../state/root-tab-badges'
import { createPushOpener } from './push-open'

// The App's one push opener: wired to uni's push events, the router and the 消息 API (push-open.ts has the rules).

/** Opens a page from a push; a full page stack replaces the top page instead of failing. */
export function navigateFromPush(url: string, complete: (opened: boolean) => void): void {
  uni.navigateTo({
    url,
    success: () => complete(true),
    fail: () => {
      uni.redirectTo({ url, success: () => complete(true), fail: () => complete(false) })
    },
  })
}

// App onShow runs before the home page has mounted on a cold start; a navigateTo then can be lost.
const COLD_START_DELAY_MS = 300

let installed: ReturnType<typeof createPushOpener> | null = null

/** App onLaunch: listen to push taps where uni can (App builds); H5 has no push and nothing happens. */
export function installPushOpener(): ReturnType<typeof createPushOpener> | null {
  // The uni wrapper can exist even when the Android shell has no native Push module.
  if (import.meta.env.VITE_NATIVE_PUSH_ENABLED === 'false') return null
  if (installed) return installed
  if (typeof uni.onPushMessage !== 'function') return null
  const opener = createPushOpener({
    navigate: navigateFromPush,
    now: () => Date.now(),
    defer: (run) => setTimeout(run, COLD_START_DELAY_MS),
    markRead: (messageId) => {
      void markPushedMessageRead(messageId)
    },
  })
  try {
    uni.onPushMessage((result) => opener.handle(result))
  } catch {
    return null
  }
  installed = opener
  return opener
}

/** The server only marks the signed-in account's own message; the 消息 tab's badge follows. */
async function markPushedMessageRead(messageId: string): Promise<void> {
  const token = getBookingAuthContext().getAccessToken()
  if (!token) return
  try {
    await messageApi.markRead(token, messageId)
  } catch {
    return
  }
  await refreshMessageUnread()
}

/** App onShow: the first page is up, a tap that started the App may open now. */
export function pushOpenerReady(): void {
  installed?.ready()
}
