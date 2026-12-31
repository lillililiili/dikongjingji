import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import pages from '../../pages.json'
import tabBarSource from '../components/RootAppTabBar.vue?raw'
import { useHomeChannelStore } from '../state/home-channel'
import {
  DEFAULT_HOME_CHANNEL,
  HOME_CHANNELS,
  homeBrowsePath,
  isHomeChannelSearchable,
  isHomeEntryTargetVisible,
  readHomeBrowseView,
  resolveHomeSearchPlaceholder,
  resolveVisibleHomeChannels,
} from './home-channels'
import { openHomeChannel, openHomeMall, openHomeVenues } from './home-entry'
import { availableInClosedCity } from './home-carousel'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { ROOT_TABS, formatRootTabBadge } from './root-tabs'

const vueSources = import.meta.glob('../../**/*.vue', {
  eager: true,
  import: 'default',
  query: '?raw',
}) as Record<string, string>

describe('root tabs', () => {
  it('puts the shop between discover and cart', () => {
    expect(ROOT_TABS.map((tab) => tab.code)).toEqual([
      'HOME',
      'DISCOVER',
      'SHOP',
      'CART',
      'MINE',
    ])
    expect(ROOT_TABS.map((tab) => tab.label)).toEqual([
      '首页',
      '发现',
      '商城',
      '购物车',
      '我的',
    ])
  })

  it('registers the same five pages in the native tab bar that switchTab relies on', () => {
    expect(pages.tabBar.list.map((item) => `/${item.pagePath}`)).toEqual(
      ROOT_TABS.map((tab) => tab.path),
    )
    expect(pages.tabBar.list.map((item) => item.text)).toEqual(
      ROOT_TABS.map((tab) => tab.label),
    )
    expect(pages.tabBar.selectedColor).toBe('#ff6a00')

    const registeredPaths = pages.pages.map((page) => `/${page.path}`)
    for (const tab of ROOT_TABS) {
      expect(registeredPaths).toContain(tab.path)
    }
  })

  it('caps the badge at 99+ and hides zero or missing counts', () => {
    expect(formatRootTabBadge(undefined)).toBe('')
    expect(formatRootTabBadge(0)).toBe('')
    expect(formatRootTabBadge(3)).toBe('3')
    expect(formatRootTabBadge(99)).toBe('99')
    expect(formatRootTabBadge(100)).toBe('99+')
  })
})

describe('root tab bar', () => {
  it('uses five equal 60px columns and the approved colors', () => {
    expect(tabBarSource).toContain('grid-template-columns: repeat(5, minmax(0, 1fr))')
    expect(tabBarSource).toContain('height: calc(60px + env(safe-area-inset-bottom))')
    expect(tabBarSource).toContain("ACTIVE_TAB_COLOR = '#ff6a00'")
    expect(tabBarSource).toContain("INACTIVE_TAB_COLOR = '#738096'")
    expect(tabBarSource).toContain(':size="24"')
    expect(tabBarSource).toContain('border-top: 1px solid #eff1f3')
  })

  it('renders a single raised shop button and the store-backed cart badge', () => {
    expect(tabBarSource).toContain("uni.hideTabBar({ animation: false, fail: () => undefined })")
    expect(pages.tabBar.custom).toBe(true)
    expect(tabBarSource).toContain("CART: badgeStore.cartCount")
    expect(tabBarSource).toContain("transform: translateY(-2px)")
    expect(tabBarSource).not.toContain("uni.setTabBarBadge")
  })

  it('reports a repeated tap on the active tab instead of switching', () => {
    expect(tabBarSource).toContain("emit('reselect')")
  })

  it('appears only on the five root pages', () => {
    const mountedOn = Object.entries(vueSources)
      .filter(([, source]) => source.includes('<RootAppTabBar'))
      .map(([path]) => path.replace('../../', ''))
      .sort()

    expect(mountedOn).toEqual([
      'pages/cart/index.vue',
      'pages/discover/index.vue',
      'pages/home/index.vue',
      'pages/mine/index.vue',
      'pages/shop/index.vue',
    ])
  })
})

describe('home channels', () => {
  it('keeps the three browsing channels on home', () => {
    expect(HOME_CHANNELS.map((channel) => channel.label)).toEqual([
      '推荐',
      '专业服务',
      '赛事研学',
    ])
    expect(DEFAULT_HOME_CHANNEL).toBe('RECOMMEND')
  })

  it('opens the released home channels in public builds', () => {
    expect(resolveVisibleHomeChannels(true)).toHaveLength(3)
    expect(resolveVisibleHomeChannels(false).map((channel) => channel.code))
      .toEqual(['RECOMMEND', 'SERVICE', 'ACTIVITY'])
  })

  it('swaps the search placeholder with the channel', () => {
    expect(resolveHomeSearchPlaceholder('RECOMMEND', true)).toBe('搜索机器人、配件、无人机')
    expect(resolveHomeSearchPlaceholder('SERVICE', true)).toBe('搜索机器人巡检服务、场景或关键词')
    expect(resolveHomeSearchPlaceholder('ACTIVITY', true)).toBe('搜索赛事、活动或研学')
    expect(resolveHomeSearchPlaceholder('VENUE', true)).toBe('搜索本市场馆')
    expect(resolveHomeSearchPlaceholder('EXPERIENCE', true)).toBe('搜索本市场馆')
  })

  it('resolves legacy and current home links and preserves the selected city on reload', () => {
    expect(readHomeBrowseView({ channel: 'EXPERIENCE' })).toBe('VENUE')
    expect(readHomeBrowseView({ channel: 'experience' })).toBe('VENUE')
    expect(readHomeBrowseView({ channel: 'activity', section: 'venues' })).toBe('VENUE')
    expect(readHomeBrowseView({ channel: 'activity' })).toBe('ACTIVITY')
    expect(readHomeBrowseView({ channel: 'activity', section: 'unknown' })).toBe('ACTIVITY')
    expect(readHomeBrowseView({ channel: 'obsolete' })).toBeNull()
    expect(homeBrowsePath('VENUE', '370500')).toBe('/pages/home/index?cityCode=370500&channel=activity&section=venues')
    expect(homeBrowsePath('ACTIVITY')).toBe('/pages/home/index?channel=activity')
    expect(homeBrowsePath('RECOMMEND')).toBe('/pages/home/index')
  })

  it('only offers nationwide destinations in a city preparing to open', () => {
    expect(availableInClosedCity({ type: 'CHANNEL', id: 'EXPERIENCE' })).toBe(false)
    expect(availableInClosedCity({ type: 'CHANNEL', id: 'ACTIVITY' })).toBe(false)
    expect(availableInClosedCity({ type: 'CHANNEL', id: 'MALL' })).toBe(true)
  })

  it('uses product search placeholder in recommend channel when mall is publicly released', () => {
    expect(resolveHomeSearchPlaceholder('RECOMMEND', false))
      .toBe('搜索机器人、配件、无人机')
  })

  it('sends only the recommend and service channels to the inspection catalog', () => {
    expect(isHomeChannelSearchable('RECOMMEND')).toBe(true)
    expect(isHomeChannelSearchable('SERVICE')).toBe(true)
    expect(isHomeChannelSearchable('ACTIVITY')).toBe(false)
  })

  it('respects release switches when opening carousel destinations', () => {
    expect(isHomeEntryTargetVisible({ type: 'CHANNEL', channel: 'MALL' }, true)).toBe(true)
    expect(isHomeEntryTargetVisible({ type: 'CHANNEL', channel: 'SERVICE' }, false)).toBe(true)
    expect(isHomeEntryTargetVisible({ type: 'CHANNEL', channel: 'MALL' }, false)).toBe(true)
    expect(isHomeEntryTargetVisible(
      { type: 'PAGE', url: '/pages/service/inspection/catalog', publiclyAvailable: true },
      false,
    )).toBe(true)
    expect(isHomeEntryTargetVisible(
      { type: 'PAGE', url: '/pages/service/inspection/catalog', publiclyAvailable: false },
      false,
    )).toBe(false)
  })
})

describe('home channel entry', () => {
  const switchTab = vi.fn()
  const navigateTo = vi.fn()
  const reLaunch = vi.fn()

  beforeEach(() => {
    setActivePinia(createPinia())
    switchTab.mockReset()
    navigateTo.mockReset()
    reLaunch.mockReset()
    vi.stubGlobal('uni', { switchTab, navigateTo, reLaunch })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starts on the recommend channel', () => {
    expect(useHomeChannelStore().activeChannel).toBe('RECOMMEND')
  })

  it('selects the channel before switching because switchTab drops query parameters', () => {
    openHomeChannel('SERVICE')

    expect(useHomeChannelStore().activeChannel).toBe('SERVICE')
    expect(switchTab).toHaveBeenCalledOnce()
    expect(switchTab).toHaveBeenCalledWith({ url: '/pages/home/index' })
  })

  it('opens old experience destinations in venue reservations and keeps activity links on enrollments', () => {
    const home = useHomeChannelStore()
    openHomeChannel('EXPERIENCE')
    expect(home.activeChannel).toBe('ACTIVITY')
    expect(home.activeView).toBe('VENUE')
    expect(switchTab).toHaveBeenCalledWith({ url: '/pages/home/index' })
    home.selectTab('RECOMMEND')
    home.selectTab('ACTIVITY')
    expect(home.activeView).toBe('VENUE')
    openHomeChannel('ACTIVITY')
    expect(home.activeChannel).toBe('ACTIVITY')
    expect(home.activeView).toBe('ACTIVITY')
  })

  it('keeps the city of a shared venue when returning to the venue list', () => {
    openHomeVenues('370100')
    expect(reLaunch).toHaveBeenCalledWith({ url: '/pages/home/index?cityCode=370100&channel=activity&section=venues' })
    useCurrentCityStore().setCurrentCity({ code: '370100', name: '济南市' })
    openHomeVenues('370100')
    expect(switchTab).toHaveBeenCalledWith({ url: '/pages/home/index' })
    expect(useHomeChannelStore().activeView).toBe('VENUE')
  })

  it('retains the selected service type on a return and resets it when leaving the channel', () => {
    const home = useHomeChannelStore()
    openHomeChannel('SERVICE')
    expect(home.activeServiceType).toBe('INSPECTION')
    home.activeServiceType = 'AERIAL'
    openHomeChannel('SERVICE')
    expect(useHomeChannelStore().activeServiceType).toBe('AERIAL')

    home.selectChannel('RECOMMEND')
    openHomeChannel('SERVICE')
    expect(home.activeServiceType).toBe('INSPECTION')
  })

  it('opens shopping links on their own page and preserves the previous home channel', () => {
    openHomeChannel('SERVICE')
    openHomeChannel('MALL')
    expect(navigateTo).toHaveBeenLastCalledWith({ url: '/pages/mall/index' })
    openHomeMall({ category: 'DRONE', keyword: '  航拍  ' })
    expect(navigateTo).toHaveBeenLastCalledWith({
      url: `/pages/mall/index?keyword=${encodeURIComponent('航拍')}&category=DRONE`,
    })
    expect(useHomeChannelStore().activeChannel).toBe('SERVICE')
  })
})
