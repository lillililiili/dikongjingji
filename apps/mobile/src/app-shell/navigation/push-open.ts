import { pushPayloadTarget } from '../../features/message/application/push-payload'
import { messageTargetUrl } from './message-destination'

// Tapping a push opens the page its in-app message would open (messageTargetUrl), so both entries agree.
// A tap that starts the App arrives before the first page is up: it waits for ready() (App onShow) and
// only the latest one is kept. The vendor can report one tap twice, so the same page within two seconds
// opens once. Pushes that arrive while the App is open ('receive') open nothing.

export interface PushTap {
  type: 'click' | 'receive'
  data?: { payload?: unknown } | null
}

export interface PushOpenerOptions {
  navigate(url: string): void
  now(): number
  /** Runs the tap that started the App a moment later, once the first page has mounted. */
  defer(run: () => void): void
}

export const PUSH_TAP_DEDUPE_MS = 2000

export function createPushOpener(options: PushOpenerOptions) {
  let isReady = false
  let pending: string | null = null
  let last: { url: string; at: number } | null = null

  function open(url: string): void {
    const at = options.now()
    if (last && last.url === url && at - last.at < PUSH_TAP_DEDUPE_MS) return
    last = { url, at }
    options.navigate(url)
  }

  return {
    handle(tap: PushTap): void {
      if (tap.type !== 'click') return
      const url = messageTargetUrl(pushPayloadTarget(tap.data?.payload))
      if (!url) return
      if (isReady) open(url)
      else pending = url
    },

    ready(): void {
      isReady = true
      if (pending) {
        const url = pending
        pending = null
        options.defer(() => open(url))
      }
    },
  }
}

/** Opens a page from a push; a full page stack replaces the top page instead of failing. */
export function navigateFromPush(url: string): void {
  uni.navigateTo({
    url,
    fail: () => {
      uni.redirectTo({ url })
    },
  })
}

// App onShow runs before the home page has mounted on a cold start; a navigateTo then can be lost.
const COLD_START_DELAY_MS = 300

let installed: ReturnType<typeof createPushOpener> | null = null

/** App onLaunch: listen to push taps where uni can (App builds); H5 has no push and nothing happens. */
export function installPushOpener(): ReturnType<typeof createPushOpener> | null {
  if (installed) return installed
  if (typeof uni.onPushMessage !== 'function') return null
  const opener = createPushOpener({
    navigate: navigateFromPush,
    now: () => Date.now(),
    defer: (run) => setTimeout(run, COLD_START_DELAY_MS),
  })
  try {
    uni.onPushMessage((result) => opener.handle(result))
  } catch {
    return null
  }
  installed = opener
  return opener
}

/** App onShow: the first page is up, a tap that started the App may open now. */
export function pushOpenerReady(): void {
  installed?.ready()
}
