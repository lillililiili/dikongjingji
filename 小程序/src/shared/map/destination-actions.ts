import { openMpLocation } from '../platform/navigation'
import { readRuntimePlatform } from '../platform/runtime-info'
import { destinationPageUrl, mapApps, positionOf, routeUrl, type Destination } from './destination'

export function copyDestination(place: Destination) {
  uni.setClipboardData({ data: place.address || place.name,
    success: () => uni.showToast({ title: '已复制地址', icon: 'none' }),
    fail: () => uni.showModal({ title: place.name, content: place.address, showCancel: false }),
  })
}

export function viewDestination(place: Destination) {
  uni.navigateTo({ url: destinationPageUrl(place) })
}

export function chooseNavigation(place: Destination) {
  const pos = positionOf(place)
  if (!pos) {
    uni.showModal({ title: '暂无精确位置', content: place.address || place.name, confirmText: '复制地址',
      success: ({ confirm }) => { if (confirm) copyDestination(place) },
    })
    return
  }
  // #ifdef MP-WEIXIN
  void openMpLocation({
    latitude: pos.latitude,
    longitude: pos.longitude,
    name: place.name,
    address: place.address,
  })
  return
  // #endif
  // #ifndef MP-WEIXIN
  const ios = readRuntimePlatform().platform === 'ios'
  const choices = mapApps.filter(app => {
    if (app.id === 'apple' && !ios) return false
    // #ifdef APP-PLUS
    try { return plus.runtime.isApplicationExist({ pname: app.pkg, action: app.ios }) }
    catch { return false }
    // #endif
    // #ifndef APP-PLUS
    return true
    // #endif
  })
  const items = [...choices.map(app => app.label), '网页版地图', '复制地址']
  uni.showActionSheet({ title: '选择导航地图 · ' + place.name, itemList: items,
    success: ({ tapIndex }) => {
      if (tapIndex === items.length - 1) { copyDestination(place); return }
      const app = choices[tapIndex]
      const web = routeUrl(app?.id ?? 'amap', place, false, ios, !app)!
      // #ifdef APP-PLUS
      const openWeb = () => plus.runtime.openURL(routeUrl('amap', place, false, ios, true)!, () => uni.showModal({
        title: '未能打开地图', content: place.address, confirmText: '复制地址',
        success: ({ confirm }) => { if (confirm) copyDestination(place) },
      }))
      if (app) plus.runtime.openURL(routeUrl(app.id, place, true, ios)!, openWeb, ios ? undefined : app.pkg)
      else openWeb()
      // #endif
      // #ifdef H5
      window.location.assign(web)
      // #endif
    },
  })
  // #endif
}
