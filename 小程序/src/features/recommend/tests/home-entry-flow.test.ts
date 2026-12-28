import { afterEach, describe, expect, it, vi } from 'vitest'
import { homeShortcuts, mallEntries } from '../application/home-entries'
import { useIndustryNews } from '../application/industry-news'
import { openDiscoverChannel, takeDiscoverChannel } from '@/app-shell/navigation/discover-entry'
import { ROOT_TAB_PATHS } from '@/shared/platform/navigation'
import { MESSAGE_CENTER_PATH, SHOP_ROOT_PATH } from '@/app-shell/navigation/root-tabs'
import type { ContentArticleCard, ContentFeedPage } from '@/features/content/domain/content'

const flags = { mall: true, rental: true, course: true, content: true, demand: true, local: true, preview: true }
const codes = (changes: Partial<typeof flags>) => homeShortcuts({ ...flags, ...changes }).map(item => item.code)

describe('首页和商城入口', () => {
  it('uses the native shop tab and ordinary message route', () => {
    expect(ROOT_TAB_PATHS.size).toBe(5)
    expect(ROOT_TAB_PATHS.has(SHOP_ROOT_PATH)).toBe(true)
    expect(ROOT_TAB_PATHS.has(MESSAGE_CENTER_PATH)).toBe(false)
  })
  it('keeps robots first and gates preview and city features independently', () => {
    expect(codes({})).toEqual(['ROBOT', 'RENTAL', 'DEMAND', 'INSURANCE', 'DRONE', 'PARTS', 'COURSE', 'VIDEO'])
    expect(codes({ local: false })).toEqual(['ROBOT', 'DRONE', 'PARTS', 'COURSE', 'VIDEO'])
    expect(codes({ preview: false, content: false, course: false, rental: false })).toEqual(['ROBOT', 'DEMAND', 'DRONE', 'PARTS'])
    expect(codes({ mall: false, preview: false, demand: false, content: false })).toEqual([])
    expect(mallEntries(false, false).map(item => item.code)).toEqual(['ROBOT', 'DRONE', 'PARTS'])
  })
  afterEach(() => { vi.unstubAllGlobals(); takeDiscoverChannel() })
  it('selects a channel once, ignoring an earlier failed tab switch', () => {
    const switchTab = vi.fn()
    vi.stubGlobal('uni', { switchTab, showToast: vi.fn() })
    openDiscoverChannel('VIDEO')
    openDiscoverChannel('KNOWLEDGE')
    expect(switchTab.mock.calls[0][0].url).toBe('/pages/discover/index')
    switchTab.mock.calls[0][0].fail()
    expect(takeDiscoverChannel()).toBe('KNOWLEDGE')
    expect(takeDiscoverChannel()).toBeUndefined()
    openDiscoverChannel('VIDEO')
    switchTab.mock.calls[2][0].fail()
    expect(takeDiscoverChannel()).toBeUndefined()
  })
})

const article: ContentArticleCard = {
  articleId: 'story', kind: 'KNOWLEDGE', title: '巡检应用', cityCode: '370500',
  author: { kind: 'PLATFORM', organizationId: null, name: '编辑部' },
  sponsored: false, sample: false, coverImage: null, publishedAt: '2026-12-28T10:00:00+08:00', video: null,
}
const page = (...items: ContentArticleCard[]): ContentFeedPage => ({ items, total: items.length, hasMore: false })

describe('行业聚焦', () => {
  it('filters previews, other cities and videos in a public build', async () => {
    const loadFeed = vi.fn(async () => page(article, { ...article, sample: true },
      { ...article, cityCode: '370100' }, { ...article, kind: 'VIDEO' }))
    const news = useIndustryNews({ loadFeed }, false)
    await news.load('370500')
    expect(loadFeed).toHaveBeenCalledWith('KNOWLEDGE', '370500', 1, 6)
    expect(news.items.value).toEqual([article])
  })
  it('ignores a response from the previous city and recovers after retry', async () => {
    let finish!: (result: ContentFeedPage) => void
    const slow = new Promise<ContentFeedPage>(resolve => { finish = resolve })
    const loadFeed = vi.fn().mockReturnValueOnce(slow).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(page({ ...article, cityCode: null }))
    const news = useIndustryNews({ loadFeed }, false)
    const old = news.load('370500')
    await news.load('370100')
    finish(page(article))
    await old
    expect(news.failed.value).toBe(true)
    expect(news.items.value).toEqual([])
    await news.load('370100')
    expect(news.failed.value).toBe(false)
    expect(news.items.value).toHaveLength(1)
  })
})
