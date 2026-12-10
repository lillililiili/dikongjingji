export type HomeChannelCode =
  | 'RECOMMEND'
  | 'SERVICE'
  | 'ACTIVITY'
  | 'EXPERIENCE'
  | 'MALL'

export interface HomeChannelDefinition {
  code: HomeChannelCode
  label: string
  searchPlaceholder: string
  publiclyAvailable: boolean
}

// Catalog links from the shell can still request a specific product category.
export type HomeMallCategory = 'DRONE' | 'ROBOT' | 'PARTS' | 'RENTAL' | 'COURSE'

// Existing MALL targets lead to the standalone catalog. Other CHANNEL targets select a home tab.
export type HomeEntryTarget =
  | { type: 'CHANNEL'; channel: HomeChannelCode; mallCategory?: HomeMallCategory }
  | { type: 'PAGE'; url: string; publiclyAvailable: boolean }

const INSPECTION_SEARCH_PLACEHOLDER = '搜索机器人巡检服务、场景或关键词'

export const DEFAULT_HOME_CHANNEL = 'RECOMMEND'

// Release switches control which optional tabs are visible in public builds.
export const HOME_CHANNELS: readonly HomeChannelDefinition[] = [
  { code: 'RECOMMEND', label: '推荐', searchPlaceholder: '搜索无人机、机器人、配件', publiclyAvailable: true },
  { code: 'SERVICE', label: '专业服务', searchPlaceholder: INSPECTION_SEARCH_PLACEHOLDER, publiclyAvailable: true },
  { code: 'ACTIVITY', label: '赛事研学', searchPlaceholder: '搜索机器人赛事、培训、研学', publiclyAvailable: __RELEASE_FEATURE_ACTIVITY__ },
  { code: 'EXPERIENCE', label: '体验', searchPlaceholder: '搜索机器人体验项目或场馆', publiclyAvailable: __RELEASE_FEATURE_EXPERIENCE__ },
]

function isChannelVisible(
  channel: HomeChannelCode,
  previewEnabled: boolean,
): boolean {
  if (channel === 'MALL') return previewEnabled || __RELEASE_FEATURE_MALL__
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

// Public builds only search the inspection catalog, so they must not promise devices or activities.
export function resolveHomeSearchPlaceholder(
  channel: HomeChannelCode,
  previewEnabled: boolean,
): string {
  if (!previewEnabled && !(channel === 'RECOMMEND' && __RELEASE_FEATURE_MALL__)) return INSPECTION_SEARCH_PLACEHOLDER
  return HOME_CHANNELS.find((candidate) => candidate.code === channel)
    ?.searchPlaceholder ?? INSPECTION_SEARCH_PLACEHOLDER
}

export function isHomeChannelSearchable(channel: HomeChannelCode): boolean {
  return channel === 'RECOMMEND' || channel === 'SERVICE'
}
