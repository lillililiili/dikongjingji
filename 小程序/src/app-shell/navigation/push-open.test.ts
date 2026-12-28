import { describe, expect, it, vi } from 'vitest'

import appSource from '../../App.vue?raw'
import { readUniPushDevice } from '../../features/message/application/push-registration'
import { pushPayloadMessageId, pushPayloadTarget } from '../../features/message/application/push-payload'
import { createPushOpener, PUSH_TAP_DEDUPE_MS } from './push-open'
import { installPushOpener, navigateFromPush } from './push-open-client'

vi.mock('../../features/message/data/message-api-client', () => ({ messageApi: {} }))
vi.mock('../../features/inspection/application/service-flow/booking-auth-context', () => ({ getBookingAuthContext: vi.fn() }))
vi.mock('../state/root-tab-badges', () => ({ refreshMessageUnread: vi.fn() }))

const ORDER = 'c2000000-0000-4000-8000-000000000501'
const SERVICE_ORDER = 'c2000000-0000-4000-8000-000000000601'
const VISIT = 'c2000000-0000-4000-8000-000000000602'

const MESSAGE = 'c2000000-0000-4000-8000-0000000000aa'
const OTHER_MESSAGE = 'c2000000-0000-4000-8000-0000000000bb'

function payload(targetType: string, targetId: string | null, targetSubId: string | null = null,
  messageId: string | null = null): string {
  return JSON.stringify({ targetType, targetId, targetSubId, messageId, category: 'TRADE_LOGISTICS' })
}

function opener(waitForNavigation = false) {
  const opened: string[] = []
  const read: string[] = []
  const deferred: Array<() => void> = []
  const navigations: Array<(opened: boolean) => void> = []
  let clock = 1_000
  const subject = createPushOpener({
    navigate: (url, complete) => {
      opened.push(url)
      if (waitForNavigation) navigations.push(complete)
      else complete(true)
    },
    now: () => clock,
    defer: (run) => deferred.push(run),
    markRead: (id) => read.push(id),
  })
  return {
    subject,
    opened,
    read,
    finishNavigation: (opened: boolean) => navigations.shift()?.(opened),
    runDeferred: () => deferred.splice(0).forEach((run) => run()),
    advance: (ms: number) => {
      clock += ms
    },
  }
}

describe('reading a push payload', () => {
  it('reads the same stable ids as the in-app message, as a string or already parsed', () => {
    expect(pushPayloadTarget(payload('TRADE_ORDER', ORDER))).toEqual({ type: 'TRADE_ORDER', id: ORDER, subId: null })
    expect(pushPayloadTarget({ targetType: 'INSPECTION_DELIVERY', targetId: SERVICE_ORDER, targetSubId: VISIT }))
      .toEqual({ type: 'INSPECTION_DELIVERY', id: SERVICE_ORDER, subId: VISIT })
  })

  it('opens nothing for a broken payload or a target this version does not know', () => {
    expect(pushPayloadTarget('not json')).toBeNull()
    expect(pushPayloadTarget(null)).toBeNull()
    expect(pushPayloadTarget(payload('SOMETHING_NEW', ORDER))).toBeNull()
    expect(pushPayloadTarget(payload('TRADE_ORDER', null))).toBeNull()
    expect(pushPayloadTarget(payload('TRADE_ORDER', '  '))).toBeNull()
  })
})

describe('the in-app message a push was sent for', () => {
  it('is read from the payload when there is one', () => {
    expect(pushPayloadMessageId(payload('TRADE_ORDER', ORDER, null, MESSAGE))).toBe(MESSAGE)
    expect(pushPayloadMessageId(payload('SYSTEM_NOTICE', ORDER))).toBeNull()
    expect(pushPayloadMessageId('garbage')).toBeNull()
  })

  it('点击租赁提醒打开租赁订单，同一条推送只处理一次', () => {
    const { subject, opened, read } = opener()
    subject.ready()
    const tap = { type: 'click' as const, data: { payload: payload('RENTAL_ORDER', ORDER, null, MESSAGE) } }
    subject.handle(tap)
    subject.handle(tap)
    expect(opened).toEqual(['/pages/rental/order?rentalOrderId=' + ORDER])
    expect(read).toEqual([MESSAGE])
  })

  it('is marked read when its page opens, once per tap, and not for a push without one', () => {
    const { subject, opened, read } = opener()
    subject.ready()
    const tap = { type: 'click' as const, data: { payload: payload('TRADE_ORDER', ORDER, null, MESSAGE) } }
    subject.handle(tap)
    subject.handle(tap)
    expect(opened).toHaveLength(1)
    expect(read).toEqual([MESSAGE])
    subject.handle({ type: 'click', data: { payload: payload('LIVE_ROOM', 'r1') } })
    expect(read).toEqual([MESSAGE])
  })

  it('waits with the page when the tap started the App', () => {
    const { subject, read, runDeferred } = opener()
    subject.handle({ type: 'click', data: { payload: payload('TRADE_ORDER', ORDER, null, MESSAGE) } })
    subject.ready()
    expect(read).toEqual([])
    runDeferred()
    expect(read).toEqual([MESSAGE])
  })

  it('opens one page for distinct messages and marks each once after navigation succeeds', () => {
    const { subject, opened, read, finishNavigation } = opener(true)
    subject.ready()
    const tap = (id: string) => subject.handle({
      type: 'click', data: { payload: payload('TRADE_ORDER', ORDER, null, id) },
    })
    tap(MESSAGE)
    tap(OTHER_MESSAGE)
    tap(MESSAGE)
    expect(opened).toHaveLength(1)
    expect(read).toEqual([])
    finishNavigation(true)
    tap(OTHER_MESSAGE)
    expect(read).toEqual([MESSAGE, OTHER_MESSAGE])
    const third = 'c2000000-0000-4000-8000-0000000000cc'
    tap(third)
    expect(read).toEqual([MESSAGE, OTHER_MESSAGE, third])
    expect(opened).toHaveLength(1)
  })

  it('leaves failed navigation unread and allows the user to open it again immediately', () => {
    const { subject, opened, read, finishNavigation } = opener(true)
    subject.ready()
    const tap = { type: 'click' as const, data: { payload: payload('TRADE_ORDER', ORDER, null, MESSAGE) } }
    subject.handle(tap)
    finishNavigation(false)
    expect(read).toEqual([])
    subject.handle(tap)
    expect(opened).toHaveLength(2)
    finishNavigation(true)
    expect(read).toEqual([MESSAGE])
  })

  it('keeps distinct messages for the same destination while the cold start is pending', () => {
    const { subject, opened, read, runDeferred } = opener()
    subject.handle({ type: 'click', data: { payload: payload('TRADE_ORDER', ORDER, null, MESSAGE) } })
    subject.ready()
    subject.handle({ type: 'click', data: { payload: payload('TRADE_ORDER', ORDER, null, OTHER_MESSAGE) } })
    expect(opened).toHaveLength(0)
    runDeferred()
    expect(opened).toHaveLength(1)
    expect(read).toEqual([MESSAGE, OTHER_MESSAGE])
  })

  it('a message the app cannot open is not marked read either', () => {
    const { subject, read } = opener()
    subject.ready()
    subject.handle({ type: 'receive', data: { payload: payload('TRADE_ORDER', ORDER, null, MESSAGE) } })
    subject.handle({ type: 'click', data: { payload: payload('SOMETHING_NEW', ORDER, null, MESSAGE) } })
    expect(read).toEqual([])
  })
})

describe('tapping a push', () => {
  it.each([true, false])('reports the actual result of a full-stack redirect (%s)', (redirectOpened) => {
    const complete = vi.fn()
    const navigateTo = vi.fn()
    const redirectTo = vi.fn()
    vi.stubGlobal('uni', { navigateTo, redirectTo })
    try {
      const url = `/subpkg/mine/goods-order?orderId=${ORDER}`
      navigateFromPush(url, complete)
      navigateTo.mock.calls[0][0].fail()
      expect(complete).not.toHaveBeenCalled()
      expect(redirectTo.mock.calls[0][0].url).toBe(url)
      redirectTo.mock.calls[0][0][redirectOpened ? 'success' : 'fail']()
      expect(complete.mock.calls).toEqual([[redirectOpened]])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('opens the page its in-app message would open', () => {
    const { subject, opened } = opener()
    subject.ready()
    subject.handle({ type: 'click', data: { payload: payload('TRADE_ORDER', ORDER) } })
    subject.handle({ type: 'click', data: { payload: payload('INSPECTION_DELIVERY', SERVICE_ORDER, VISIT) } })
    expect(opened[0]).toBe(`/subpkg/mine/goods-order?orderId=${ORDER}`)
    expect(opened[1].split('?')[0]).toBe('/pages/service/inspection/delivery')
  })

  it('waits for the first page when the tap started the App, and keeps only the latest tap', () => {
    const { subject, opened, runDeferred } = opener()
    subject.handle({ type: 'click', data: { payload: payload('LIVE_ROOM', 'r1') } })
    subject.handle({ type: 'click', data: { payload: payload('TRADE_ORDER', ORDER) } })
    expect(opened).toEqual([])
    subject.ready()
    expect(opened).toEqual([])
    runDeferred()
    expect(opened).toEqual([`/subpkg/mine/goods-order?orderId=${ORDER}`])
    // ready() again (the App comes back to the front) opens nothing more.
    subject.ready()
    runDeferred()
    expect(opened).toHaveLength(1)
  })

  it('opens one tap reported twice once, but the same page again after a while', () => {
    const { subject, opened, advance } = opener()
    subject.ready()
    const tap = { type: 'click' as const, data: { payload: payload('TRADE_ORDER', ORDER) } }
    subject.handle(tap)
    subject.handle(tap)
    expect(opened).toHaveLength(1)
    advance(PUSH_TAP_DEDUPE_MS)
    subject.handle(tap)
    expect(opened).toHaveLength(2)
  })

  it('ignores pushes that arrive while the App is open and taps it cannot read', () => {
    const { subject, opened } = opener()
    subject.ready()
    subject.handle({ type: 'receive', data: { payload: payload('TRADE_ORDER', ORDER) } })
    subject.handle({ type: 'click', data: { payload: 'garbage' } })
    subject.handle({ type: 'click', data: null })
    expect(opened).toEqual([])
  })

  it('skips native push listeners and client IDs when the package lacks Push', async () => {
    const onPushMessage = vi.fn()
    const getPushClientId = vi.fn(({ fail }) => fail())
    vi.stubGlobal('uni', {
      getSystemInfoSync: () => ({ uniPlatform: 'app', platform: 'android' }),
      onPushMessage,
      getPushClientId,
    })
    vi.stubEnv('VITE_NATIVE_PUSH_ENABLED', 'false')
    try {
      installPushOpener()
      await readUniPushDevice()
      expect(onPushMessage).not.toHaveBeenCalled()
      expect(getPushClientId).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    }
  })

  it('is installed when the App launches and released when it shows', () => {
    expect(appSource).toMatch(/onLaunch\([\s\S]*installPushOpener\(\)/)
    expect(appSource).toMatch(/onShow\([\s\S]*pushOpenerReady\(\)/)
  })
})
