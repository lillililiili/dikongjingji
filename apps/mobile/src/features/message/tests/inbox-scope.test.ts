import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useCurrentCityStore } from '../../../shared/city/state/current-city'

import { currentInboxScope } from '../application/inbox-scope-client'
import { createMessageCenter, type MessageCenterState } from '../application/message-center'
import { createMessageApi } from '../data/message-api'

const JINAN = {
  code: '370100',
  name: '济南市',
  pinyin: 'jinan',
  initials: 'jn',
  provinceCode: '370000',
  provinceName: '山东省',
}

// The 消息 tab opened as the first page of the App: no page has put a city into the shared store yet.
function openMessageTabFirst(storage: Record<string, unknown> = {}) {
  vi.stubGlobal('uni', { getStorageSync: (key: string) => storage[key] ?? '' })
  const urls: string[] = []
  const api = createMessageApi(async <T>(input: { url: string }) => {
    urls.push(input.url)
    return (input.url.includes('unread-count')
      ? { count: 1 }
      : { hasMore: false, unreadCount: 1, items: [] }) as T
  })
  let state: MessageCenterState = { kind: 'loading' }
  const center = createMessageCenter({
    api,
    getAccessToken: () => 'token',
    getState: () => state,
    setState: (next) => { state = next },
    getInboxScope: currentInboxScope,
  })
  return { api, center, urls, state: () => state }
}

describe('inbox scope before any page has chosen a city', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubEnv('VITE_INSPECTION_DEFAULT_CITY_CODE', '370500')
    vi.stubEnv('VITE_INSPECTION_DEFAULT_CITY_NAME', '东营市')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('sends the default city with the first list read and the first unread count', async () => {
    const { api, center, urls } = openMessageTabFirst()

    await center.load()
    await api.loadUnreadCount('token', currentInboxScope())

    expect(urls).toEqual([
      '/api/v1/notifications?page=1&size=20&systemNotices=true&cityCode=370500',
      '/api/v1/notifications/unread-count?systemNotices=true&cityCode=370500',
    ])
    // The shared city is left for the home page to resolve (location first).
    expect(useCurrentCityStore().currentCity).toBeNull()
  })

  it('uses the last city picked by hand when the person chooses the home city manually', async () => {
    const { api, center, urls } = openMessageTabFirst({
      'account.manuallyChooseHomeCity': true,
      'platform.recent-cities': JSON.stringify([JINAN]),
    })

    await center.load()
    await api.loadUnreadCount('token', currentInboxScope())

    expect(urls).toEqual([
      '/api/v1/notifications?page=1&size=20&systemNotices=true&cityCode=370100',
      '/api/v1/notifications/unread-count?systemNotices=true&cityCode=370100',
    ])
  })

  it('reads with the new city once the shared city is set or changed', async () => {
    const { center, urls } = openMessageTabFirst()
    await center.load()

    useCurrentCityStore().setCurrentCity({ code: '370100', name: '济南市' })
    await center.load()

    expect(urls[1]).toBe('/api/v1/notifications?page=1&size=20&systemNotices=true&cityCode=370100')
  })

  it('still reads the nationwide announcements when no city can be found', async () => {
    vi.stubEnv('VITE_INSPECTION_DEFAULT_CITY_CODE', '')
    vi.stubEnv('VITE_INSPECTION_DEFAULT_CITY_NAME', '')
    const { api, center, urls, state } = openMessageTabFirst()

    await center.load()
    await expect(api.loadUnreadCount('token', currentInboxScope())).resolves.toBe(1)

    expect(urls).toEqual([
      '/api/v1/notifications?page=1&size=20&systemNotices=true',
      '/api/v1/notifications/unread-count?systemNotices=true',
    ])
    expect(state()).toMatchObject({ kind: 'ready', unreadCount: 1 })
  })

  it('does not fail when device storage cannot be read', async () => {
    const { center, urls } = openMessageTabFirst()
    vi.stubGlobal('uni', { getStorageSync: () => { throw new Error('storage unavailable') } })

    await center.load()

    expect(urls).toEqual(['/api/v1/notifications?page=1&size=20&systemNotices=true&cityCode=370500'])
  })
})
