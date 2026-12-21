import { PRODUCT_SEARCH_PLACEHOLDER } from '@/features/search/domain/search'

export type HomeChannelCode =
  | 'RECOMMEND'
  | 'SERVICE'
  | 'ACTIVITY'
  | 'EXPERIENCE'
  | 'MALL'

export type HomeTabCode = Exclude<HomeChannelCode, 'MALL' | 'EXPERIENCE'>
export type HomeBrowseView = HomeTabCode | 'VENUE'

export interface HomeChannelDefinition {
  code: HomeTabCode
  label: string
  searchPlaceholder: string
  publiclyAvailable: boolean
}

// Catalog links from the shell can still request a specific product category.
export type HomeMallCategory = 'DRONE' | 'ROBOT' | 'PARTS' | 'RENTAL' | 'COURSE'

// Keep the target codes of already-published banners and links.
// MALL opens the catalog; EXPERIENCE opens venue reservations under ACTIVITY.
export type HomeEntryTarget =
  | { type: 'CHANNEL'; channel: HomeChannelCode; mallCategory?: HomeMallCategory }
  | { type: 'PAGE'; url: string; publiclyAvailable: boolean }

const INSPECTION_SEARCH_PLACEHOLDER = '搜索机器人巡检服务、场景或关键词'

export const DEFAULT_HOME_CHANNEL = 'RECOMMEND'

// Release switches control which optional tabs are visible in public builds.
export const HOME_CHANNELS: readonly HomeChannelDefinition[] = [
  { code: 'RECOMMEND', label: '推荐', searchPlaceholder: PRODUCT_SEARCH_PLACEHOLDER, publiclyAvailable: true },
  { code: 'SERVICE', label: '专业服务', searchPlaceholder: INSPECTION_SEARCH_PLACEHOLDER, publiclyAvailable: true },
  { code: 'ACTIVITY', label: '赛事研学', searchPlaceholder: '搜索赛事、活动或研学', publiclyAvailable: __RELEASE_FEATURE_ACTIVITY__ || __RELEASE_FEATURE_EXPERIENCE__ },
]

function isChannelVisible(
  channel: HomeChannelCode,
  previewEnabled: boolean,
): boolean {
  if (channel === 'MALL') return previewEnabled || __RELEASE_FEATURE_MALL__
  if (channel === 'EXPERIENCE') return previewEnabled || __RELEASE_FEATURE_EXPERIENCE__
  if (channel === 'ACTIVITY') return previewEnabled || __RELEASE_FEATURE_ACTIVITY__
  return resolveVisibleHomeChannels(previewEnabled)
    .some((candidate) => candidate.code === channel)
}

export function isHomeEntryTargetVisible(
  target: HomeEntryTarget,
  previewEnabled: boolean,
): boolean {
  return target.type === 'CHANNEL'
    ? isChannelVisible(target.channel, previewEnabled)
    : previewEnabled || target.publiclyAvailable
}

export function resolveVisibleHomeChannels(
  previewEnabled: boolean,
): readonly HomeChannelDefinition[] {
  return previewEnabled
    ? HOME_CHANNELS
    : HOME_CHANNELS.filter((channel) => channel.publiclyAvailable)
}

export function resolveHomeSearchPlaceholder(
  channel: HomeBrowseView | HomeChannelCode,
  previewEnabled: boolean,
): string {
  if (channel === 'EXPERIENCE' || channel === 'VENUE') return '搜索本市场馆'
  if (!previewEnabled && channel === 'RECOMMEND' && !__RELEASE_FEATURE_MALL__) return INSPECTION_SEARCH_PLACEHOLDER
  return HOME_CHANNELS.find((candidate) => candidate.code === channel)
    ?.searchPlaceholder ?? INSPECTION_SEARCH_PLACEHOLDER
}

/** Accept saved links to the old experience tab when opening the App from outside. */
export function readHomeBrowseView(query?: Record<string, unknown>): HomeBrowseView | null {
  const channel = typeof query?.channel === 'string' ? query.channel.toLowerCase() : ''
  if (channel === 'experience') return 'VENUE'
  if (channel === 'activity') return query?.section === 'venues' ? 'VENUE' : 'ACTIVITY'
  if (channel === 'service') return 'SERVICE'
  if (channel === 'recommend') return 'RECOMMEND'
  return null
}

export function homeBrowsePath(view: HomeBrowseView, cityCode?: string | null): string {
  const params: string[] = []
  if (cityCode) params.push('cityCode=' + encodeURIComponent(cityCode))
  if (view === 'VENUE') params.push('channel=activity', 'section=venues')
  else if (view !== 'RECOMMEND') params.push('channel=' + view.toLowerCase())
  return '/pages/home/index' + (params.length ? '?' + params.join('&') : '')
}

export function isHomeChannelSearchable(channel: HomeChannelCode): boolean {
  return channel === 'RECOMMEND' || channel === 'SERVICE'
}
