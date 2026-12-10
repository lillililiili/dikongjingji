import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import pages from '../../pages.json'
import tabBarSource from '../components/RootAppTabBar.vue?raw'
import { useHomeChannelStore } from '../state/home-channel'
import {
  DEFAULT_HOME_CHANNEL,
  HOME_CHANNELS,
  isHomeChannelSearchable,
  isHomeEntryTargetVisible,
  resolveHomeSearchPlaceholder,
  resolveVisibleHomeChannels,
} from './home-channels'
import { openHomeChannel, openHomeMall } from './home-entry'
import { ROOT_TABS, formatRootTabBadge } from './root-tabs'

const vueSources = import.meta.glob('../../**/*.vue', {
  eager: true,
  import: 'default',
  query: '?raw',
}) as Record<string, string>

describe('root tabs', () => {
  it('keeps the plan C order and labels', () => {
    expect(ROOT_TABS.map((tab) => tab.code)).toEqual([
      'HOME',
      'DISCOVER',
      'MESSAGE',
      'CART',
      'MINE',
    ])
    expect(ROOT_TABS.map((tab) => tab.label)).toEqual([
      '首页',
      '发现',
      '消息',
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
    expect(tabBarSource).toContain('border-top: 1px solid #e7ecf4')
  })

  it('hides the native bar that uni.switchTab still needs', () => {
    expect(tabBarSource).toMatch(
      /onShow\(\(\) => \{\s*uni\.hideTabBar\(\{ animation: false, fail: \(\) => undefined \}\)/,
    )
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
      'pages/message/index.vue',
      'pages/mine/index.vue',
    ])
  })
})

describe('home channels', () => {
  it('keeps the four browsing channels on home', () => {
    expect(HOME_CHANNELS.map((channel) => channel.label)).toEqual([
      '推荐',
      '专业服务',
      '赛事研学',
      '体验',
    ])
    expect(DEFAULT_HOME_CHANNEL).toBe('RECOMMEND')
  })

  it('shows unfinished channels only in preview builds', () => {
    expect(resolveVisibleHomeChannels(true)).toHaveLength(4)
    expect(resolveVisibleHomeChannels(false).map((channel) => channel.code))
      .toEqual(['RECOMMEND', 'SERVICE'])
  })

  it('swaps the search placeholder with the channel', () => {
    expect(resolveHomeSearchPlaceholder('RECOMMEND', true)).toBe('搜索无人机、机器人、配件')
    expect(resolveHomeSearchPlaceholder('SERVICE', true)).toBe('搜索机器人巡检服务、场景或关键词')
    expect(resolveHomeSearchPlaceholder('ACTIVITY', true)).toBe('搜索机器人赛事、培训、研学')
    expect(resolveHomeSearchPlaceholder('EXPERIENCE', true)).toBe('搜索机器人体验项目或场馆')
  })

  it('does not promise device or activity search in public builds', () => {
    expect(resolveHomeSearchPlaceholder('RECOMMEND', false))
      .toBe('搜索机器人巡检服务、场景或关键词')
  })

  it('sends only the recommend and service channels to the inspection catalog', () => {
    expect(isHomeChannelSearchable('RECOMMEND')).toBe(true)
    expect(isHomeChannelSearchable('SERVICE')).toBe(true)
    expect(isHomeChannelSearchable('ACTIVITY')).toBe(false)
  })

  it('respects release switches when opening carousel destinations', () => {
    expect(isHomeEntryTargetVisible({ type: 'CHANNEL', channel: 'MALL' }, true)).toBe(true)
    expect(isHomeEntryTargetVisible({ type: 'CHANNEL', channel: 'SERVICE' }, false)).toBe(true)
    expect(isHomeEntryTargetVisible({ type: 'CHANNEL', channel: 'MALL' }, false)).toBe(false)
    expect(isHomeEntryTargetVisible(
      { type: 'PAGE', url: '/pages/service/inspection/catalog', publiclyAvailable: true },
      false,
    )).toBe(true)
  })
})

describe('home channel entry', () => {
  const switchTab = vi.fn()
  const navigateTo = vi.fn()

  beforeEach(() => {
    setActivePinia(createPinia())
    switchTab.mockReset()
    navigateTo.mockReset()
    vi.stubGlobal('uni', { switchTab, navigateTo })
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
