import { useHomeChannelStore } from '../state/home-channel'
import type { HomeChannelCode, HomeMallCategory } from './home-channels'
import { HOME_ROOT_PATH } from './root-tabs'
import { buildMallCatalogUrl } from '@/features/mall/navigation/mall-routes'

// uni.switchTab drops query parameters, so the target channel travels through the store.
export function openHomeChannel(channel: HomeChannelCode): void {
  if (channel === 'MALL') {
    openHomeMall({})
    return
  }
  useHomeChannelStore().selectChannel(channel)
  uni.switchTab({ url: HOME_ROOT_PATH })
}

// Existing browse and carousel links open the same catalog as a product search.
export function openHomeMall(request: { category?: HomeMallCategory; keyword?: string }): void {
  uni.navigateTo({ url: buildMallCatalogUrl(request) })
}
