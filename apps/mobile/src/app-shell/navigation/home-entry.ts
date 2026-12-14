import { useHomeChannelStore } from '../state/home-channel'
import { homeBrowsePath, type HomeChannelCode } from './home-channels'
import { HOME_ROOT_PATH } from './root-tabs'
import { buildMallCatalogUrl, type MallCatalogTarget } from '@/features/mall/navigation/mall-routes'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import { readHomeCityCode } from '../../../../../packages/home-carousel/destination'

// uni.switchTab drops query parameters, so the target channel travels through the store.
export function openHomeChannel(channel: HomeChannelCode): void {
  if (channel === 'MALL') {
    openHomeMall({})
    return
  }
  useHomeChannelStore().selectChannel(channel)
  uni.switchTab({ url: HOME_ROOT_PATH })
}

/** A shared venue detail can be opened before the user has ever selected its city. */
export function openHomeVenues(venueCityCode: string): void {
  const cityCode = readHomeCityCode({ cityCode: venueCityCode })
  if (cityCode && useCurrentCityStore().currentCity?.code !== cityCode) {
    uni.reLaunch({ url: homeBrowsePath('VENUE', cityCode) })
    return
  }
  openHomeChannel('EXPERIENCE')
}

// Existing browse and carousel links open the same catalog as a product search.
export function openHomeMall(request: MallCatalogTarget): void {
  uni.navigateTo({ url: buildMallCatalogUrl(request) })
}
