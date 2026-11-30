import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as authContext from '../application/service-flow/booking-auth-context'
import {
  BOOKING_DRAFT_STORAGE_KEY,
  BOOKING_DRAFT_TTL_MS,
  saveBookingDraft,
  takeBookingDraft,
  type BookingDraftStorage,
} from '../application/service-flow/booking-draft-store'
import { createEmptyBookingDraft, type BookingDraft } from '../domain/service-flow/booking'
import bookingPageSource from '../presentation/booking/pages/InspectionBookingPage.vue?raw'

// F15（链路 1B-4）：预约表单中途被要求登录，登录回来要还能看到刚填的地点、长度、项目、联系人。

const SERVICE_ID = '33333333-3333-3333-3333-333333333333'
const NOW = Date.parse('2026-11-29T02:00:00Z')

function memoryStorage(): BookingDraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    read: (key) => map.get(key) ?? null,
    write: (key, value) => { map.set(key, value) },
    remove: (key) => { map.delete(key) },
  }
}

function filledDraft(): BookingDraft {
  return {
    ...createEmptyBookingDraft(),
    locationAddress: '东营市东营区黄河路 100 号',
    locationLongitude: 118.67,
    locationLatitude: 37.43,
    lineLengthKm: '12.5',
    inspectionItemCodes: ['TOWER', 'LINE'],
    contactName: '王工',
    contactMobile: '13800000000',
    note: '沿线有新建塔基',
    attachments: [{
      localId: 'a1',
      filePath: '/tmp/site.jpg',
      originalName: 'site.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1024,
      sha256: '',
      status: 'PENDING_UPLOAD',
    }],
  }
}

describe('booking draft across a login (F15)', () => {
  it('keeps every typed field except the attachments and hands the draft back once', () => {
    const storage = memoryStorage()
    saveBookingDraft(storage, SERVICE_ID, filledDraft(), '12/01 上午', NOW)

    const restored = takeBookingDraft(storage, SERVICE_ID, NOW + 60_000)

    expect(restored).toEqual({
      fields: {
        locationAddress: '东营市东营区黄河路 100 号',
        locationLongitude: 118.67,
        locationLatitude: 37.43,
        lineLengthKm: '12.5',
        preferredServiceTime: null,
        inspectionItemCodes: ['TOWER', 'LINE'],
        contactName: '王工',
        contactMobile: '13800000000',
        note: '沿线有新建塔基',
        agreementAccepted: false,
      },
      preferredServiceTimeText: '12/01 上午',
    })
    expect(storage.map.has(BOOKING_DRAFT_STORAGE_KEY)).toBe(false)
    expect(takeBookingDraft(storage, SERVICE_ID, NOW + 60_000)).toBeNull()
  })

  it('does not give the draft to another service or after 30 minutes, and skips an empty form', () => {
    const storage = memoryStorage()
    saveBookingDraft(storage, SERVICE_ID, filledDraft(), '', NOW)
    expect(takeBookingDraft(storage, 'other-service', NOW)).toBeNull()

    saveBookingDraft(storage, SERVICE_ID, filledDraft(), '', NOW)
    expect(takeBookingDraft(storage, SERVICE_ID, NOW + BOOKING_DRAFT_TTL_MS + 1)).toBeNull()

    saveBookingDraft(storage, SERVICE_ID, createEmptyBookingDraft(), '', NOW)
    expect(storage.map.has(BOOKING_DRAFT_STORAGE_KEY)).toBe(false)
  })

  it('is wired into the booking page: saved when the login takes over, restored on load', () => {
    expect(bookingPageSource).toContain('onBookingAuthenticationRecovery(() =>')
    expect(bookingPageSource).toContain('saveBookingDraft(uniBookingDraftStorage, serviceId, draft.value, preferredServiceTimeText.value)')
    expect(bookingPageSource).toContain('restoreDraft(serviceId)')
    expect(bookingPageSource).toContain('draft.value = { ...restored.fields, attachments: [] }')
  })
})

describe('authentication recovery tells the open page first', () => {
  const storage = new Map<string, unknown>()
  let redirects: string[]

  beforeEach(() => {
    storage.clear()
    redirects = []
    vi.stubGlobal('getCurrentPages', () => [{
      route: 'pages/service/inspection/booking',
      options: { serviceId: SERVICE_ID, cityCode: '370500' },
    }])
    vi.stubGlobal('uni', {
      getStorageSync: (key: string) => storage.get(key),
      setStorageSync: (key: string, value: unknown) => storage.set(key, value),
      removeStorageSync: (key: string) => storage.delete(key),
      redirectTo: (options: { url: string }) => redirects.push(options.url),
      reLaunch: (options: { url: string }) => redirects.push(options.url),
    })
  })

  afterEach(() => {
    authContext.completeBookingAuthenticationRecovery()
    authContext.clearBookingAuthSession()
    vi.unstubAllGlobals()
  })

  it('runs the registered listener before redirecting to the login, and not after it unsubscribed', () => {
    const calls: string[] = []
    const stop = authContext.onBookingAuthenticationRecovery(() => {
      calls.push(`listener:${redirects.length}`)
    })

    authContext.beginBookingAuthenticationRecovery()

    expect(calls).toEqual(['listener:0'])
    expect(redirects[0]).toContain('/pages/service/inspection/login?returnUrl=')
    expect(decodeURIComponent(redirects[0] ?? '')).toContain(`/pages/service/inspection/booking?serviceId=${SERVICE_ID}&cityCode=370500`)

    authContext.completeBookingAuthenticationRecovery()
    stop()
    authContext.beginBookingAuthenticationRecovery()
    expect(calls).toEqual(['listener:0'])
  })
})
