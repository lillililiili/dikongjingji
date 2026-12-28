<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

import { wgs84ToGcj02 } from '@/shared/map/map-coordinate'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { mpHeaderBarStyle } from '@/shared/ui/mp-nav-metrics'

const mpHeadStyle = mpHeaderBarStyle()

import type { MapPlaceProvider } from '../application/map-place-provider'
import {
  distanceMetres,
  formatDistance,
  formatPoint,
  gcj02ToWgs84,
  panMercatorPoint,
} from '../application/map-projection'
import { createRegeoPrefill } from '../application/regeo-prefill'
import {
  isNativeAppRuntime,
  openNativeAuthorizeSettings,
  watchBrowserGeolocationGranted,
} from '../data/device-location'
import {
  MAP_ADDRESS_MAX,
  MAP_PICK_TIPS,
  MAP_PICK_TITLES,
  type LocationFailReason,
  type MapPickPurpose,
  type MapPlace,
  type MapPoint,
  type PickedPlace,
} from '../domain/map-place'

const props = defineProps<{
  provider: MapPlaceProvider
  purpose: MapPickPurpose
  city: { code: string; name: string }
}>()
const component = getCurrentInstance()

const emit = defineEmits<{
  back: []
  confirm: [place: PickedPlace]
}>()

type Pick = { kind: 'PLACE'; place: MapPlace } | { kind: 'PIN' | 'ADDRESS' } | null

const MAP_LOGICAL_WIDTH = 640
const MAP_LOGICAL_HEIGHT = 360
const MIN_ZOOM = 12
const MAX_ZOOM = 17
const QUICK_SEARCH_KEYWORDS = ['工业园', '写字楼', '政务中心', '广场'] as const

const SEARCH_ICON = 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14zM20 20l-4-4'
const PIN_ICON = 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5z'
const INFO_ICON = 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v5M12 7.5h.01'
const EDIT_ICON = 'M4 20h4l10.5-10.5a1.5 1.5 0 0 0-4-4L4 16v4zM13.5 6.5l4 4'
const LOCATE_ICON = 'M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5'

const PIN_IMAGE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 42"><path d="M16 40C16 40 4 26.8 4 15.5C4 8.6 9.37 3 16 3C22.63 3 28 8.6 28 15.5C28 26.8 16 40 16 40Z" fill="#ff6a00" stroke="#ffffff" stroke-width="2.2"/><circle cx="16" cy="15.2" r="5" fill="#ffffff"/></svg>',
)}`

const pin = ref<MapPoint | null>(null)
const pinAnchoredByUser = ref(false)
const located = ref<MapPoint | null>(null)
const locating = ref(true)
const locateFailReason = ref<LocationFailReason>('permission_denied')
const showLocationGuide = ref(false)
const waitingSettingsReturn = ref(false)

const zoom = ref(16)
const mapAvailable = ref(false)
const tileUrl = ref('')
const tileLoaded = ref(false)
const tileFailed = ref(false)
const mapReady = computed(() => Boolean(pin.value && mapAvailable.value && tileUrl.value && tileLoaded.value && !tileFailed.value))

const places = ref<MapPlace[]>([])
const loading = ref(true)
const loadFailed = ref(false)
const keyword = ref('')
const pick = ref<Pick>(null)
const manualAddress = ref('')
const placeDetailNote = ref('')
const regeoLoading = ref(false)
const dragging = ref(false)
const offset = ref({ x: 0, y: 0 })

let selectionRevision = 0
let tileRevision = 0
let dragFrom: {
  x: number
  y: number
  time: number
  width: number
  height: number
  point: MapPoint
} | null = null
let searchRevision = 0
let searchTimer: ReturnType<typeof setTimeout> | null = null
let regeoGuardTimer: ReturnType<typeof setTimeout> | null = null
let stopPermissionWatch: () => void = () => undefined
let active = true

const prefill = createRegeoPrefill({
  reverse: (point) => props.provider.reverse(point),
  onAddress: (address, point) => {
    const here = pin.value
    if (!active || pick.value?.kind !== 'PIN' || !here
      || here.latitude !== point.latitude || here.longitude !== point.longitude) return
    regeoLoading.value = false
    manualAddress.value = address.formattedAddress.slice(0, MAP_ADDRESS_MAX)
  },
})

const typed = computed(() => keyword.value.trim())
const cityDisplay = computed(() => props.city.name.trim() || '当前城市')
const listTitle = computed(() => (typed.value ? '搜索结果' : located.value ? '附近地点' : '本城地点'))
const denied = computed(() => !locating.value && !located.value)

const pinLabel = computed(() => {
  if (dragging.value) return '松开选定此位置'
  if (pick.value?.kind === 'PLACE') return pick.value.place.name
  if (pick.value?.kind === 'PIN') {
    return regeoLoading.value ? '图钉位置 · 正在识别…' : '图钉位置'
  }
  return '拖动或点击地图选点'
})

const picked = computed<PickedPlace | null>(() => {
  if (pick.value?.kind === 'PLACE') {
    const place = pick.value.place
    const extra = placeDetailNote.value.trim()
    const mergedAddress = extra
      ? `${place.address} ${extra}`.slice(0, MAP_ADDRESS_MAX)
      : place.address
    return { name: place.name, address: mergedAddress, point: place.point }
  }
  if (pick.value?.kind === 'PIN' || pick.value?.kind === 'ADDRESS') {
    const address = manualAddress.value.trim()
    const point = pick.value.kind === 'PIN' ? pin.value : null
    if (address.length >= 2 && (point || props.purpose === 'DEMAND')) return { name: address, address, point }
  }
  return null
})

const tip = computed(() => MAP_PICK_TIPS[props.purpose])
const title = computed(() => MAP_PICK_TITLES[props.purpose])

const deniedBannerHint = computed(() => {
  if (locateFailReason.value === 'insecure_context') {
    return '未开启定位（需 HTTPS 或本机地址），可手动搜索'
  }
  if (locateFailReason.value === 'timeout' || locateFailReason.value === 'position_unavailable') {
    return '未开启定位或暂未获取到信号，可手动搜索'
  }
  return '未开启定位，可手动搜索'
})

const deniedActionText = computed(() => {
  if (locating.value) return '定位中…'
  if (locateFailReason.value === 'timeout' || locateFailReason.value === 'position_unavailable') {
    return '重新定位'
  }
  return '去开启'
})

const locationGuideContent = computed(() => {
  if (isNativeAppRuntime()) {
    return {
      title: '开启应用定位权限',
      desc: '开启定位后可自动移至您的当前位置，并按距离推荐周边地点。',
      steps: [
        '在手机「系统设置 → 应用管理 / 隐私 → 定位服务」中找到本应用',
        '将位置信息权限设为「使用应用期间允许」',
        '返回本页面后将自动刷新定位，也可点击下方按钮立即重试',
      ],
      canRetry: true,
    }
  }
  if (locateFailReason.value === 'insecure_context') {
    return {
      title: '当前访问地址受浏览器定位限制',
      desc: '浏览器安全策略规定仅在 HTTPS 或 localhost / 127.0.0.1 地址下才允许调用定位。',
      steps: [
        '开发调试请改用 http://127.0.0.1 或 http://localhost 打开页面',
        '线上环境请通过正式 HTTPS 域名访问',
        '当前无需开启定位，您可直接搜索地点、拖动地图或手填地址',
      ],
      canRetry: false,
    }
  }
  if (locateFailReason.value === 'timeout' || locateFailReason.value === 'position_unavailable') {
    return {
      title: '暂未获取到当前位置',
      desc: '浏览器权限可能已允许，但系统定位服务未开启或当前网络定位响应超时。',
      steps: [
        '电脑端请确认系统「设置 → 隐私和安全性 → 位置」已开启定位服务',
        '手机端请确认顶部状态栏「GPS / 位置信息」开关已打开',
        '确认后点击「重新获取定位」，或直接在地图上拖动/搜索选点',
      ],
      canRetry: true,
    }
  }
  return {
    title: '开启浏览器定位权限',
    desc: '浏览器当前拦截了本页面的位置权限，按以下两步开启后即可自动定位：',
    steps: [
      '点击浏览器地址栏最左侧的「锁形」或「站点设置」图标',
      '找到「位置信息 / 定位」权限，将其切换为「允许」',
      '切换后无需刷新页面，系统会自动定位，或点击下方「重新获取定位」',
    ],
    canRetry: true,
  }
})

/** 计算“我的位置”蓝点相对于当前地图中心的像素偏移 */
const myLocationPixelStyle = computed<Record<string, string> | null>(() => {
  if (!located.value || !pin.value) return null
  const dist = distanceMetres(pin.value, located.value)
  if (dist > 30_000) return null
  const worldPixels = 256 * 2 ** zoom.value
  const centerGcj = wgs84ToGcj02(pin.value)
  const meGcj = wgs84ToGcj02(located.value)
  const dxLogical = ((meGcj.longitude - centerGcj.longitude) / 360) * worldPixels
  const toMercY = (lat: number) => Math.asinh(Math.tan((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180))
  const dyLogical = ((toMercY(centerGcj.latitude) - toMercY(meGcj.latitude)) / (2 * Math.PI)) * worldPixels
  const left = 50 + dxLogical * 100 / MAP_LOGICAL_WIDTH
  const top = 50 + dyLogical * 100 / MAP_LOGICAL_HEIGHT
  if (left < 0 || left > 100 || top < 0 || top > 100) return null
  return { left: left + '%', top: top + '%', transform: 'translate(-50%, -50%)' }
})

function subLine(place: MapPlace): string {
  const anchor = located.value
  if (anchor) {
    const dist = formatDistance(distanceMetres(anchor, place.point))
    return place.address ? `${dist} · ${place.address}` : dist
  }
  return place.address
}

function sourceTag(place: MapPlace): string {
  if (place.source === '高德地图') return '地图'
  if (place.source === '常用地点') return '常用'
  return ''
}

async function refreshTile(): Promise<void> {
  const revision = ++tileRevision
  if (!pin.value || !mapAvailable.value || typeof props.provider.buildPreviewUrl !== 'function') {
    tileUrl.value = ''
    tileLoaded.value = false
    return
  }
  try {
    const nextUrl = await props.provider.buildPreviewUrl({
      gcjPoint: wgs84ToGcj02(pin.value),
      zoom: zoom.value,
      width: MAP_LOGICAL_WIDTH,
      height: MAP_LOGICAL_HEIGHT,
    })
    if (!active || revision !== tileRevision || (nextUrl === tileUrl.value && !tileFailed.value)) return
    tileFailed.value = false
    tileLoaded.value = false
    tileUrl.value = nextUrl
  } catch {
    if (active && revision === tileRevision) {
      tileFailed.value = true
    }
  }
}

function startRegeoGuard(): void {
  if (regeoGuardTimer) clearTimeout(regeoGuardTimer)
  regeoLoading.value = true
  regeoGuardTimer = setTimeout(() => {
    if (active) regeoLoading.value = false
  }, 3600)
}

function clearRegeoState(): void {
  regeoLoading.value = false
  if (regeoGuardTimer) {
    clearTimeout(regeoGuardTimer)
    regeoGuardTimer = null
  }
}

async function loadPlaces(): Promise<void> {
  const revision = ++searchRevision
  loading.value = true
  loadFailed.value = false
  places.value = []
  try {
    const queryAnchor = located.value ?? (pinAnchoredByUser.value ? pin.value : null)
    if (typeof props.provider.searchMap === 'function') {
      const response = await props.provider.searchMap(props.city, typed.value, queryAnchor)
      if (!active || revision !== searchRevision) return
      places.value = response.places
      mapAvailable.value = response.mapAvailable
      if (!pinAnchoredByUser.value && !located.value && (!pick.value || pick.value.kind === 'ADDRESS')) {
        const suggested = response.places[0]?.point ?? response.center
        if (suggested) pin.value = suggested
      }
      refreshTile()
      return
    }
    const found = await props.provider.list(props.city, typed.value, queryAnchor)
    if (!active || revision !== searchRevision) return
    places.value = found
    if (!pinAnchoredByUser.value && !located.value && !pick.value && found.length > 0) {
      pin.value = found[0].point
    }
  } catch {
    if (revision === searchRevision) loadFailed.value = true
  } finally {
    if (revision === searchRevision) loading.value = false
  }
}

function scheduleLoadPlaces(immediate = false): void {
  if (searchTimer) {
    clearTimeout(searchTimer)
    searchTimer = null
  }
  if (immediate) {
    void loadPlaces()
    return
  }
  searchTimer = setTimeout(() => {
    searchTimer = null
    void loadPlaces()
  }, 140)
}

async function locate(userInitiated = false): Promise<boolean> {
  locating.value = true
  const selectionAtStart = selectionRevision
  let point: MapPoint | null = null
  if (typeof props.provider.locateWithReason === 'function') {
    const attempt = await props.provider.locateWithReason()
    if (attempt.ok) {
      point = attempt.point
    } else {
      locateFailReason.value = attempt.reason
    }
  } else {
    point = await props.provider.locate()
    if (!point) locateFailReason.value = 'permission_denied'
  }
  if (!active) return false
  locating.value = false

  if (!point) return false

  located.value = point
  showLocationGuide.value = false
  waitingSettingsReturn.value = false

  if (selectionRevision === selectionAtStart) {
    pin.value = point
    pinAnchoredByUser.value = true
    zoom.value = 16
    refreshTile()
    if (userInitiated) {
      manualAddress.value = ''
      pick.value = { kind: 'PIN' }
      startRegeoGuard()
      prefill.settled(point)
      uni.showToast({ title: '已定位到当前位置', icon: 'none' })
    } else {
      pick.value = null
      const revisionAfterLocate = selectionRevision
      void props.provider.reverse(point).then((addr) => {
        if (!active || !addr?.formattedAddress || selectionRevision !== revisionAfterLocate) return
        manualAddress.value = addr.formattedAddress.slice(0, MAP_ADDRESS_MAX)
        pick.value = { kind: 'PIN' }
      }).catch(() => undefined)
    }
    await loadPlaces()
  }
  return true
}

async function handleEnableLocation(): Promise<void> {
  if (locating.value) return
  const ok = await locate(true)
  if (ok || !active) return

  if (isNativeAppRuntime() && locateFailReason.value === 'permission_denied') {
    if (openNativeAuthorizeSettings()) {
      waitingSettingsReturn.value = true
      uni.showToast({ title: '开启定位权限后返回即可自动刷新', icon: 'none', duration: 2500 })
      return
    }
  }
  showLocationGuide.value = true
}

async function retryFromGuide(): Promise<void> {
  const ok = await locate(true)
  if (!ok && active) {
    uni.showToast({
      title: locateFailReason.value === 'permission_denied'
        ? '仍未检测到定位授权，请先在地址栏或系统设置中允许'
        : '暂未获取到位置信号，可直接在地图选点或搜索',
      icon: 'none',
      duration: 2400,
    })
  }
}

function dismissGuideAndManual(): void {
  showLocationGuide.value = false
  activateManualPin('')
}

// 回到我的位置 / 点击地图右下角定位按钮
function relocate(): void {
  if (locating.value) return
  if (!located.value) {
    void handleEnableLocation()
    return
  }
  if (keyword.value) {
    keyword.value = ''
  }
  void locate(true)
}

function changeZoom(delta: number): void {
  const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom.value + delta))
  if (next === zoom.value) return
  zoom.value = next
  refreshTile()
}

function onInput(event: Event): void {
  selectionRevision++
  const next = ((event as Event & { detail?: { value?: string } }).detail?.value ?? '').toString().slice(0, 80)
  keyword.value = next
  scheduleLoadPlaces(next.trim().length === 0)
}

function applyQuickKeyword(word: string): void {
  selectionRevision++
  keyword.value = word
  scheduleLoadPlaces(true)
}

function choose(place: MapPlace): void {
  selectionRevision++
  clearRegeoState()
  prefill.cancel()
  placeDetailNote.value = ''
  pick.value = { kind: 'PLACE', place }
  pin.value = place.point
  pinAnchoredByUser.value = true
  refreshTile()
}

function activateManualPin(initialText: string): void {
  selectionRevision++
  clearRegeoState()
  prefill.cancel()
  manualAddress.value = initialText.slice(0, MAP_ADDRESS_MAX)
  // 手填地址只提供文字。业务坐标需来自选中的地点、设备或已加载的地图。
  pick.value = { kind: 'ADDRESS' }
}

function useTypedAddress(): void {
  activateManualPin(typed.value)
}

function setManualAddress(event: Event): void {
  clearRegeoState()
  prefill.cancel()
  manualAddress.value = ((event as Event & { detail?: { value?: string } }).detail?.value ?? '').toString().slice(0, MAP_ADDRESS_MAX)
}

function clearManualAddress(): void {
  manualAddress.value = ''
}

function setPlaceDetailNote(event: Event): void {
  placeDetailNote.value = ((event as Event & { detail?: { value?: string } }).detail?.value ?? '').toString().slice(0, 40)
}

type PointerEventLike = Event & {
  touches?: ArrayLike<{ clientX: number; clientY: number }>
  changedTouches?: ArrayLike<{ clientX: number; clientY: number }>
  clientX?: number
  clientY?: number
  currentTarget?: EventTarget | null
}

function pointOf(event: PointerEventLike): { x: number; y: number } | null {
  const touch = event.touches?.[0] ?? event.changedTouches?.[0]
  if (touch) return { x: touch.clientX, y: touch.clientY }
  return typeof event.clientX === 'number' && typeof event.clientY === 'number' ? { x: event.clientX, y: event.clientY } : null
}

type MapBounds = { left: number; top: number; width: number; height: number }
let nativeMapBounds: MapBounds | null = null

function measureMap(): void {
  if (!component?.proxy) return
  void nextTick(() => {
    if (!active) return
    uni.createSelectorQuery().in(component.proxy).select('.map-pick__map').boundingClientRect((result) => {
      const rect = Array.isArray(result) ? result[0] : result
      if (rect && typeof rect.left === 'number' && typeof rect.top === 'number'
          && rect.width && rect.height) {
        nativeMapBounds = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      }
    }).exec()
  })
}

function readBox(target: EventTarget | null | undefined): MapBounds | null {
  const el = target as { getBoundingClientRect?: () => { left: number; top: number; width: number; height: number } } | null
  if (el && typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return rect
  }
  return nativeMapBounds
}

function onWindowRelease(): void {
  endDrag()
}

function startDrag(event: Event): void {
  if (dragFrom || !mapReady.value || !pin.value) return
  const at = pointOf(event as PointerEventLike)
  if (!at) return
  const box = readBox((event as PointerEventLike).currentTarget)
  if (!box) { measureMap(); return }
  selectionRevision++
  clearRegeoState()
  prefill.cancel()
  dragging.value = true
  dragFrom = {
    ...at,
    time: Date.now(),
    width: box.width,
    height: box.height,
    point: pin.value,
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('mouseup', onWindowRelease)
    window.addEventListener('touchend', onWindowRelease)
  }
}

function moveDrag(event: Event): void {
  if (!dragFrom) return
  const at = pointOf(event as PointerEventLike)
  if (!at) return
  offset.value = { x: at.x - dragFrom.x, y: at.y - dragFrom.y }
}

function applyPinMove(moved: MapPoint): void {
  pin.value = moved
  pinAnchoredByUser.value = true
  if (pick.value?.kind !== 'ADDRESS') manualAddress.value = ''
  pick.value = { kind: 'PIN' }
  refreshTile()
  startRegeoGuard()
  prefill.settled(moved)
}

function endDrag(event?: Event): void {
  if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('mouseup', onWindowRelease)
    window.removeEventListener('touchend', onWindowRelease)
  }
  if (!dragFrom) return
  const start = dragFrom
  const { x, y } = offset.value
  dragFrom = null
  dragging.value = false
  offset.value = { x: 0, y: 0 }

  const distance = Math.hypot(x, y)
  const scaleX = MAP_LOGICAL_WIDTH / Math.max(120, start.width)
  const scaleY = MAP_LOGICAL_HEIGHT / Math.max(120, start.height)

  if (distance >= 4) {
    const moved = gcj02ToWgs84(panMercatorPoint(wgs84ToGcj02(start.point), -x * scaleX, -y * scaleY, zoom.value))
    applyPinMove(moved)
    return
  }

  // 点击地图任意空白处时直接将中心图钉落到点击点
  if (event && Date.now() - start.time < 350) {
    const pointer = pointOf(event as PointerEventLike)
    const box = readBox((event as PointerEventLike).currentTarget)
    if (pointer && box && box.width > 0 && box.height > 0) {
      const clickDx = pointer.x - (box.left + box.width / 2)
      const clickDy = pointer.y - (box.top + box.height / 2)
      if (Math.hypot(clickDx, clickDy) >= 12) {
        const moved = gcj02ToWgs84(panMercatorPoint(wgs84ToGcj02(start.point), clickDx * scaleX, clickDy * scaleY, zoom.value))
        applyPinMove(moved)
      }
    }
  }
}

function confirm(): void {
  if (picked.value) emit('confirm', picked.value)
}

function handlePageShow(): void {
  if (!active || locating.value || located.value) return
  if (waitingSettingsReturn.value || showLocationGuide.value) {
    void locate(true)
  }
}

function handleVisibilityReturn(): void {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
  handlePageShow()
}

defineExpose({
  handlePageShow,
})

watch(() => props.city.code, (nextCode, prevCode) => {
  if (!nextCode || nextCode === prevCode) return
  selectionRevision++
  pick.value = null
  pin.value = null
  located.value = null
  pinAnchoredByUser.value = false
  mapAvailable.value = false
  clearRegeoState()
  prefill.cancel()
  void refreshTile()
  void loadPlaces()
})

watch([denied, mapReady], measureMap)
onMounted(() => {
  measureMap()
  uni.onWindowResize?.(measureMap)
  void loadPlaces()
  void locate(false)
  stopPermissionWatch = watchBrowserGeolocationGranted(() => {
    if (active && !located.value && !locating.value) {
      void locate(true)
    }
  })
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', handleVisibilityReturn)
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('focus', handleVisibilityReturn)
  }
})

onUnmounted(() => {
  active = false
  uni.offWindowResize?.(measureMap)
  searchRevision++
  if (searchTimer) clearTimeout(searchTimer)
  clearRegeoState()
  stopPermissionWatch()
  if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('visibilitychange', handleVisibilityReturn)
  }
  if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('focus', handleVisibilityReturn)
  }
  prefill.cancel()
  dragFrom = null
  endDrag()
})
</script>

<template>
  <view class="map-pick" data-testid="map-pick" :data-located="located ? 'true' : 'false'">
    <!-- 顶部导航栏与城市搜索框 -->
    <view class="map-pick__top">
      <view class="map-pick__head" :style="mpHeadStyle">
        <button class="map-pick__back" data-testid="map-pick-back" aria-label="返回" @click="emit('back')">
          <LineIcon name="back" :size="22" color="#202c42" :stroke-width="2" />
        </button>
        <text class="map-pick__title" role="heading">{{ title }}</text>
        <view class="map-pick__city-tag" :aria-label="`当前检索城市：${cityDisplay}`">
          <LineIcon :d="PIN_ICON" :size="13" color="#ff6a00" :stroke-width="2.1" />
          <text class="map-pick__city-name">{{ cityDisplay }}</text>
        </view>
      </view>

      <view class="map-pick__search-row">
        <view class="map-pick__search">
          <LineIcon :d="SEARCH_ICON" :size="18" color="#627187" :stroke-width="2" />
          <input
            class="map-pick__input"
            data-testid="map-pick-search"
            type="text"
            confirm-type="search"
            :value="keyword"
            placeholder="搜索小区、楼宇、园区或街道"
            placeholder-class="map-pick__placeholder"
            aria-label="搜索地点"
            @input="onInput"
            @confirm="scheduleLoadPlaces(true)"
          />
          <button
            v-if="keyword"
            class="map-pick__clear"
            aria-label="清除搜索关键词"
            @click="onInput({ detail: { value: '' } } as unknown as Event)"
          >
            <view class="map-pick__clear-dot">
              <LineIcon name="close" :size="10" color="#ffffff" :stroke-width="2.6" />
            </view>
          </button>
        </view>
      </view>
    </view>

    <!-- 定位未开启状态横幅：点击优先发起真实授权/重定位，仍受阻时给出分平台开启引导 -->
    <view v-if="denied" class="map-pick__denied" role="status" data-testid="map-pick-denied">
      <LineIcon :d="INFO_ICON" :size="16" color="#ff6a00" :stroke-width="2" />
      <text class="map-pick__denied-text">{{ deniedBannerHint }}</text>
      <button
        class="map-pick__denied-go"
        data-testid="map-pick-enable-location"
        :disabled="locating"
        @click="handleEnableLocation"
      >
        {{ deniedActionText }}
      </button>
    </view>

    <!-- Picking an arbitrary point requires a loaded map of this location. -->
    <view
      class="map-pick__map"
      data-testid="map-pick-map"
      role="region"
      :aria-label="`地图，图钉在 ${pinLabel}`"
      @touchstart="startDrag"
      @touchmove.stop.prevent="moveDrag"
      @touchend="endDrag($event)"
      @touchcancel="endDrag()"
      @mousedown="startDrag"
      @mousemove="moveDrag"
      @mouseup="endDrag($event)"
    >
      <view
        class="map-pick__layer"
        :style="{ transform: `translate(${offset.x}px, ${offset.y}px)` }"
      >
        <image
          v-if="tileUrl && !tileFailed"
          class="map-pick__tile"
          :key="tileUrl"
          :src="tileUrl"
          mode="scaleToFill"
          @load="tileLoaded = true"
          @error="tileFailed = true" lazy-load
        />
        <view v-if="mapReady && myLocationPixelStyle" class="map-pick__me" :style="myLocationPixelStyle" />
      </view>

      <!-- 中心选点大头针 -->
      <view v-if="mapReady" :class="['map-pick__pin', { 'map-pick__pin--dragging': dragging }]" data-testid="map-pick-pin">
        <view class="map-pick__pin-bubble">
          <text class="map-pick__pin-label">{{ pinLabel }}</text>
        </view>
        <view class="map-pick__pin-arrow" />
        <image class="map-pick__pin-image" :src="PIN_IMAGE" mode="aspectFit" lazy-load />
        <view class="map-pick__pin-shadow" />
      </view>

      <!-- 右上角缩放控制 -->
      <view v-if="mapReady" class="map-pick__zoom" @touchstart.stop @mousedown.stop @mouseup.stop>
        <button
          class="map-pick__zoom-btn"
          aria-label="放大地图"
          :disabled="zoom >= MAX_ZOOM"
          @click.stop="changeZoom(1)"
        >
          ＋
        </button>
        <view class="map-pick__zoom-sep" />
        <button
          class="map-pick__zoom-btn"
          aria-label="缩小地图"
          :disabled="zoom <= MIN_ZOOM"
          @click.stop="changeZoom(-1)"
        >
          −
        </button>
      </view>

      <!-- 右下角常驻定位按钮：未授权时点击触发定位授权，已定位时点击回到我的位置 -->
      <button
        :class="['map-pick__relocate', { 'map-pick__relocate--active': Boolean(located), 'map-pick__relocate--busy': locating }]"
        data-testid="map-pick-relocate"
        :aria-label="located ? '回到我的位置' : '定位到当前位置'"
        @touchstart.stop
        @mousedown.stop
        @mouseup.stop
        @click.stop="relocate"
      >
        <LineIcon :d="LOCATE_ICON" :size="21" :color="locating || located ? '#ff6a00' : '#202c42'" :stroke-width="1.9" />
      </button>

      <text v-if="mapReady" class="map-pick__sketch">高德地图 · 拖动或点击地图微调落点</text>
      <view v-else class="map-pick__map-state" role="status" data-testid="map-pick-map-unavailable">
        <text class="map-pick__map-state-title">{{ loading || (tileUrl && !tileFailed && !tileLoaded) ? '正在加载地图…' : '地图暂不可用' }}</text>
        <text>可搜索地点或使用当前位置</text>
        <button v-if="tileFailed" class="map-pick__use-typed" @click.stop="refreshTile">重新加载地图</button>
      </view>
    </view>

    <!-- 主体内容区：当前选点卡片 + 推荐/检索地点列表 -->
    <view class="map-pick__body">
      <view class="map-pick__card map-pick__card--chosen" data-testid="map-pick-chosen">
        <view v-if="pick" class="map-pick__chosen">
          <view class="map-pick__chosen-icon">
            <LineIcon :d="PIN_ICON" :size="20" color="#ff6a00" :stroke-width="1.9" />
          </view>
          <view class="map-pick__chosen-body">
            <template v-if="pick.kind === 'PLACE'">
              <view class="map-pick__chosen-title-row">
                <text class="map-pick__chosen-name">{{ pick.place.name }}</text>
                <text class="map-pick__coord-pill">{{ formatPoint(pick.place.point) }}</text>
              </view>
              <text class="map-pick__chosen-address">{{ pick.place.address }}</text>
              <input
                class="map-pick__supplement"
                type="text"
                :value="placeDetailNote"
                maxlength="40"
                placeholder="补充门牌、厂区出入口或具体点位（选填）"
                placeholder-class="map-pick__placeholder"
                aria-label="补充具体点位"
                @input="setPlaceDetailNote"
              />
            </template>

            <template v-else>
              <view class="map-pick__chosen-title-row">
                <text class="map-pick__chosen-name">{{ pick.kind === 'PIN' && pin ? '图钉位置 · ' + formatPoint(pin) : '手填地址' }}</text>
                <text v-if="regeoLoading" class="map-pick__regeo-badge">识别中…</text>
              </view>
              <view class="map-pick__manual-wrap">
                <input
                  class="map-pick__manual"
                  data-testid="map-pick-manual"
                  type="text"
                  :value="manualAddress"
                  :maxlength="MAP_ADDRESS_MAX"
                  placeholder="填写详细地址，如街道、园区、门牌号（必填）"
                  placeholder-class="map-pick__placeholder"
                  aria-label="详细地址"
                  @input="setManualAddress"
                />
                <button
                  v-if="manualAddress"
                  class="map-pick__manual-clear"
                  aria-label="清空详细地址"
                  @click="clearManualAddress"
                >
                  <view class="map-pick__clear-dot">
                    <LineIcon name="close" :size="10" color="#ffffff" :stroke-width="2.6" />
                  </view>
                </button>
              </view>
            </template>
          </view>
        </view>

        <view v-else class="map-pick__chosen map-pick__chosen--empty">
          <view class="map-pick__chosen-icon map-pick__chosen-icon--empty">
            <LineIcon :d="PIN_ICON" :size="20" color="#6b7a90" :stroke-width="1.8" />
          </view>
          <view class="map-pick__empty-copy">
            <text class="map-pick__empty">{{ mapReady ? '在地图上拖动选点，或搜索地址' : '搜索地点或填写地址' }}</text>
            <text class="map-pick__empty-sub">{{ purpose === 'INSPECTION' ? '巡检地点需准确坐标，可选择常用地点或使用当前位置' : '填写详细地址后即可带回需求表单' }}</text>
          </view>
          <button
            class="map-pick__manual-btn"
            data-testid="map-pick-manual-trigger"
            @click="activateManualPin('')"
          >
            <LineIcon :d="EDIT_ICON" :size="14" color="#ba470b" :stroke-width="2" />
            <text>手填地址</text>
          </button>
        </view>

        <text v-if="pick?.kind === 'ADDRESS' && purpose === 'INSPECTION'" class="map-pick__tip">
          巡检需要准确坐标。请选择搜索结果、定位到作业地点，或在地图加载后选点。
        </text>
        <text v-else-if="tip" class="map-pick__tip">{{ tip }}</text>
      </view>

      <!-- 候选地点列表卡片 -->
      <view class="map-pick__card map-pick__card--list">
        <view class="map-pick__list-head">
          <text class="map-pick__list-title">{{ listTitle }}</text>
          <text v-if="!loading && places.length > 0" class="map-pick__list-count">共 {{ places.length }} 处</text>
        </view>

        <template v-if="places.length > 0">
          <button
            v-for="place in places"
            :key="place.placeId"
            :class="['map-pick__place', { 'map-pick__place--on': pick?.kind === 'PLACE' && pick.place.placeId === place.placeId }]"
            role="radio"
            :aria-checked="pick?.kind === 'PLACE' && pick.place.placeId === place.placeId"
            :data-testid="`map-pick-place-${place.placeId.split(':').pop()}`"
            @click="choose(place)"
          >
            <view class="map-pick__place-body">
              <view class="map-pick__place-title-row">
                <text :class="['map-pick__place-name', { 'map-pick__place-name--on': pick?.kind === 'PLACE' && pick.place.placeId === place.placeId }]">
                  {{ place.name }}
                </text>
                <text
                  v-if="sourceTag(place)"
                  :class="['map-pick__place-tag', { 'map-pick__place-tag--common': place.source === '常用地点' }]"
                >
                  {{ sourceTag(place) }}
                </text>
              </view>
              <text class="map-pick__place-sub">{{ subLine(place) || '点击选定此地点坐标' }}</text>
            </view>
            <view v-if="pick?.kind === 'PLACE' && pick.place.placeId === place.placeId" class="map-pick__radio map-pick__radio--on">
              <LineIcon name="check" :size="12" color="#ffffff" :stroke-width="3.2" />
            </view>
            <view v-else class="map-pick__radio" />
          </button>
        </template>

        <view v-if="loading" class="map-pick__skeleton" role="status">
          <view class="map-pick__skeleton-row" />
          <view class="map-pick__skeleton-row map-pick__skeleton-row--short" />
          <text class="map-pick__status-text">正在查询地点…</text>
        </view>

        <view v-else-if="loadFailed" class="map-pick__none" role="alert">
          <text class="map-pick__none-title">地点列表加载失败，仍可直接拖动地图选点</text>
          <view class="map-pick__none-actions">
            <button class="map-pick__use-typed" role="button" @click="loadPlaces">重新加载</button>
            <button class="map-pick__ghost-action" @click="activateManualPin('')">直接手填地址</button>
          </view>
        </view>

        <view v-else-if="typed && places.length === 0" class="map-pick__none" data-testid="map-pick-none">
          <text class="map-pick__none-title">没有找到“{{ typed }}”相关的地点，换个关键词试试</text>
          <button
            class="map-pick__use-typed"
            data-testid="map-pick-use-typed"
            @click="useTypedAddress"
          >
            使用地址“{{ typed }}”
          </button>
        </view>

        <view v-else-if="places.length === 0" class="map-pick__none">
          <text class="map-pick__none-title">当前城市暂无预置常用地点，可在上方搜索建筑/街道或在地图点选</text>
          <view class="map-pick__quick-chips">
            <text class="map-pick__quick-label">快捷检索：</text>
            <button
              v-for="word in QUICK_SEARCH_KEYWORDS"
              :key="word"
              class="map-pick__quick-chip"
              @click="applyQuickKeyword(word)"
            >
              {{ word }}
            </button>
          </view>
        </view>
      </view>
    </view>

    <!-- 底部确认操作栏 -->
    <view class="map-pick__foot">
      <button
        class="map-pick__confirm"
        data-testid="map-pick-confirm"
        :disabled="!picked"
        @click="confirm"
      >
        确认地址
      </button>
    </view>

    <!-- 定位权限开启指引弹层（针对 Web 浏览器地址栏授权 / 系统定位服务关闭提供分步引导与一键重测） -->
    <view
      v-if="showLocationGuide"
      class="map-pick__guide-mask"
      data-testid="map-pick-location-guide"
      @click="showLocationGuide = false"
    >
      <view class="map-pick__guide-sheet" role="dialog" :aria-label="locationGuideContent.title" @click.stop>
        <view class="map-pick__guide-head">
          <text class="map-pick__guide-title">{{ locationGuideContent.title }}</text>
          <button class="map-pick__guide-close" aria-label="关闭定位指引" @click="showLocationGuide = false">
            <LineIcon name="close" :size="18" color="#627187" :stroke-width="2.2" />
          </button>
        </view>
        <text class="map-pick__guide-desc">{{ locationGuideContent.desc }}</text>
        <view class="map-pick__guide-steps">
          <view v-for="(step, idx) in locationGuideContent.steps" :key="idx" class="map-pick__guide-step">
            <text class="map-pick__guide-num">{{ idx + 1 }}</text>
            <text class="map-pick__guide-step-text">{{ step }}</text>
          </view>
        </view>
        <view class="map-pick__guide-actions">
          <button
            class="map-pick__guide-secondary"
            @click="dismissGuideAndManual"
          >
            先手动填地址
          </button>
          <button
            v-if="locationGuideContent.canRetry"
            class="map-pick__guide-primary"
            :disabled="locating"
            @click="retryFromGuide"
          >
            {{ locating ? '正在定位…' : '重新获取定位' }}
          </button>
          <button
            v-else
            class="map-pick__guide-primary"
            @click="showLocationGuide = false"
          >
            知道了
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
/* 遵循 2026-11-14 原型画板 MapPick (390 宽) 及项目橙色主视觉设计令牌 */
.map-pick {
  display: flex;
  min-height: 100vh;
  flex-direction: column;
  color: #202c42;
  background: #f5f7fc;
}

button {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: 1.2;
}

button::after {
  border: 0;
}

.map-pick__top {
  flex: none;
  background: #ffffff;
}

.map-pick__head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: calc(var(--status-bar-height, 0px) + 8px) 16px 8px 8px;
}

.map-pick__back {
  display: flex;
  width: 44px;
  height: 44px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
}

.map-pick__back:active {
  background: #f3f6fb;
}

.map-pick__title {
  min-width: 0;
  flex: 1 1 auto;
  font-size: 18px;
  font-weight: 700;
  line-height: 25px;
}

.map-pick__city-tag {
  display: inline-flex;
  max-width: 120px;
  height: 28px;
  padding: 0 10px;
  flex: none;
  align-items: center;
  gap: 4px;
  border-radius: 999px;
  background: #fff4eb;
  border: 1px solid #ffe0c4;
}

.map-pick__city-name {
  overflow: hidden;
  color: #a63c00;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-pick__search-row {
  padding: 0 16px 12px;
}

.map-pick__search {
  display: flex;
  height: 42px;
  align-items: center;
  gap: 8px;
  padding: 0 4px 0 14px;
  border-radius: 999px;
  background: #eef2f8;
  border: 1px solid transparent;
  box-sizing: border-box;
  transition: border-color 140ms ease, background-color 140ms ease;
}

.map-pick__search:focus-within {
  border-color: #ffb37a;
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(255, 106, 0, 0.08);
}

.map-pick__input {
  min-width: 0;
  height: 38px;
  flex: 1 1 auto;
  color: #202c42;
  font-size: 14px;
}

.map-pick__placeholder {
  color: #6b7a90;
}

.map-pick__clear {
  display: flex;
  width: 44px;
  height: 40px;
  flex: none;
  align-items: center;
  justify-content: center;
}

.map-pick__clear-dot {
  display: flex;
  width: 17px;
  height: 17px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #b8c4d6;
}

.map-pick__denied {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  border-top: 1px solid #ffd8b8;
  border-bottom: 1px solid #ffd8b8;
  background: #fff3e6;
}

.map-pick__denied-text {
  min-width: 0;
  flex: 1 1 auto;
  color: #a63c00;
  font-size: 13px;
  line-height: 18px;
}

.map-pick__denied-go {
  display: inline-flex;
  min-width: 68px;
  min-height: 32px;
  flex: none;
  align-items: center;
  justify-content: center;
  padding: 0 13px;
  border: 1px solid #ff6a00;
  border-radius: 999px;
  color: #a63c00;
  background: #ffffff;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  box-sizing: border-box;
}

.map-pick__denied-go:active {
  background: #ffe8d4;
}

.map-pick__denied-go[disabled] {
  opacity: 0.65;
}

.map-pick__map {
  position: relative;
  height: 248px;
  flex: none;
  overflow: hidden;
  background: #e9eff6;
  border-bottom: 1px solid #e2e8f0;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.map-pick__map-state {
  position: absolute;
  inset: 0 64px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: #546377;
  font-size: 13px;
}
.map-pick__map-state-title {
  color: #26364b;
  font-size: 15px;
  font-weight: 600;
}
.map-pick__map:active {
  cursor: grabbing;
}

.map-pick__layer {
  position: absolute;
  inset: 0;
  transition: transform 80ms linear;
}

.map-pick__tile {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.map-pick__me {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 15px;
  height: 15px;
  border: 3px solid #ffffff;
  border-radius: 50%;
  background: #2f80ed;
  box-shadow: 0 0 0 7px rgba(47, 128, 237, 0.2);
  box-sizing: border-box;
  pointer-events: none;
}

.map-pick__pin {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  transform: translate(-50%, -100%);
  pointer-events: none;
  transition: transform 140ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.map-pick__pin--dragging {
  transform: translate(-50%, calc(-100% - 7px));
}

.map-pick__pin-bubble {
  max-width: 240px;
  padding: 5px 10px;
  border-radius: 8px;
  background: rgba(32, 44, 66, 0.94);
  box-shadow: 0 4px 12px rgba(32, 44, 66, 0.22);
}

.map-pick__pin-label {
  display: block;
  overflow: hidden;
  color: #ffffff;
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-pick__pin-arrow {
  width: 0;
  height: 0;
  margin-bottom: 2px;
  border-top: 5px solid rgba(32, 44, 66, 0.94);
  border-right: 5px solid transparent;
  border-left: 5px solid transparent;
}

.map-pick__pin-image {
  width: 30px;
  height: 38px;
}

.map-pick__pin-shadow {
  width: 12px;
  height: 4px;
  margin-top: -2px;
  border-radius: 50%;
  background: rgba(32, 44, 66, 0.28);
}

.map-pick__zoom {
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 2px 10px rgba(32, 44, 66, 0.14);
}

.map-pick__zoom-btn {
  display: flex;
  width: 40px;
  height: 40px;
  align-items: center;
  justify-content: center;
  color: #202c42;
  font-size: 19px;
  font-weight: 600;
}

.map-pick__zoom-btn:active {
  background: #f2f5fa;
}

.map-pick__zoom-btn[disabled] {
  color: #b5c0d0;
}

.map-pick__zoom-sep {
  height: 1px;
  background: #e7ecf3;
}

.map-pick__relocate {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 2px 10px rgba(32, 44, 66, 0.16);
}

.map-pick__relocate:active {
  background: #fff3e8;
}

.map-pick__relocate--busy {
  animation: map-pick-pulse 1.1s ease-in-out infinite;
}

@keyframes map-pick-pulse {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(0.93); }
}

@media (prefers-reduced-motion: reduce) {
  .map-pick__relocate--busy,
  .map-pick__pin,
  .map-pick__layer {
    animation: none;
    transition: none;
  }
}

.map-pick__sketch {
  position: absolute;
  bottom: 12px;
  left: 12px;
  max-width: calc(100% - 76px);
  overflow: hidden;
  padding: 3px 9px;
  border-radius: 6px;
  color: #536178;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 1px 4px rgba(32, 44, 66, 0.08);
  font-size: 11px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}

.map-pick__body {
  display: flex;
  width: 100%;
  max-width: 600px;
  margin: 0 auto;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 12px;
  padding: 12px 16px 20px;
  box-sizing: border-box;
}

.map-pick__card {
  display: flex;
  flex-direction: column;
  padding: 0 12px;
  border-radius: 14px;
  background: #ffffff;
  border: 1px solid rgba(226, 232, 240, 0.75);
  box-shadow: 0 2px 10px rgba(32, 44, 66, 0.04);
}

.map-pick__chosen {
  display: flex;
  min-height: 68px;
  align-items: center;
  gap: 8px;
}

.map-pick__chosen--empty {
  padding: 6px 0;
}

.map-pick__chosen-icon {
  display: flex;
  width: 34px;
  height: 34px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #fff0e3;
}

.map-pick__chosen-icon--empty {
  background: #eef2f8;
}

.map-pick__chosen-body {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 4px;
  padding: 12px 0;
}

.map-pick__chosen-title-row {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.map-pick__chosen-name {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  font-size: 15px;
  font-weight: 700;
  line-height: 22px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-pick__coord-pill {
  flex: none;
  padding: 2px 7px;
  border-radius: 6px;
  color: #627187;
  background: #f2f5fa;
  font-size: 11px;
  line-height: 15px;
}

.map-pick__regeo-badge {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  color: #a63c00;
  background: #fff0e3;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
}

.map-pick__chosen-address {
  overflow: hidden;
  color: #536178;
  font-size: 13px;
  line-height: 19px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-pick__supplement {
  height: 34px;
  margin-top: 2px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid #e6ecf4;
  background: #f8fafd;
  color: #202c42;
  font-size: 13px;
}

.map-pick__manual-wrap {
  display: flex;
  height: 38px;
  margin-top: 2px;
  padding: 0 4px 0 10px;
  align-items: center;
  border-radius: 8px;
  border: 1px solid #dce4f0;
  background: #f7f9fc;
}

.map-pick__manual-wrap:focus-within {
  border-color: #ff8c3a;
  background: #ffffff;
}

.map-pick__manual {
  min-width: 0;
  height: 36px;
  flex: 1 1 auto;
  color: #202c42;
  font-size: 14px;
}

.map-pick__manual-clear {
  display: flex;
  width: 36px;
  height: 36px;
  flex: none;
  align-items: center;
  justify-content: center;
}

.map-pick__empty-copy {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
}

.map-pick__empty {
  color: #36455c;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
}

.map-pick__empty-sub {
  color: #6b7a90;
  font-size: 12px;
  line-height: 17px;
}

.map-pick__manual-btn {
  display: inline-flex;
  min-height: 34px;
  padding: 0 9px;
  flex: none;
  align-items: center;
  gap: 3px;
  border-radius: 999px;
  border: 1px solid #ffd2ad;
  background: #fff5ec;
  color: #a63c00;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.map-pick__manual-btn:active {
  background: #ffe6d0;
}

.map-pick__tip {
  padding: 0 0 11px;
  color: #627187;
  font-size: 12px;
  line-height: 17px;
}

.map-pick__list-head {
  display: flex;
  height: 42px;
  align-items: center;
  justify-content: space-between;
}

.map-pick__list-title {
  color: #536178;
  font-size: 13px;
  font-weight: 600;
  line-height: 18px;
}

.map-pick__list-count {
  color: #7b899e;
  font-size: 12px;
}

.map-pick__place {
  display: flex;
  width: 100%;
  min-height: 56px;
  padding: 9px 4px;
  align-items: center;
  gap: 10px;
  border-top: 1px solid #f0f3f8;
  color: #202c42;
  text-align: left;
  box-sizing: border-box;
}

.map-pick__place:active {
  background: #f9fbfe;
}

.map-pick__place-body {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 3px;
}

.map-pick__place-title-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.map-pick__place-name {
  overflow: hidden;
  font-size: 14px;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-pick__place-name--on {
  color: #a63c00;
  font-weight: 600;
}

.map-pick__place-tag {
  flex: none;
  padding: 1px 6px;
  border-radius: 4px;
  color: #627187;
  background: #eff3f9;
  font-size: 11px;
  line-height: 15px;
}

.map-pick__place-tag--common {
  color: #a63c00;
  background: #fff2e6;
}

.map-pick__place-sub {
  overflow: hidden;
  color: #6b7a90;
  font-size: 12px;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-pick__radio {
  width: 20px;
  height: 20px;
  flex: none;
  border: 1.5px solid #c5d0e0;
  border-radius: 50%;
  background: #ffffff;
  box-sizing: border-box;
}

.map-pick__radio--on {
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: #ff6a00;
}

.map-pick__skeleton {
  display: flex;
  padding: 8px 0 16px;
  flex-direction: column;
  gap: 8px;
}

.map-pick__skeleton-row {
  height: 14px;
  width: 78%;
  border-radius: 6px;
  background: #eef2f8;
}

.map-pick__skeleton-row--short {
  width: 52%;
}

.map-pick__status-text {
  color: #6b7a90;
  font-size: 12px;
}

.map-pick__none {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 6px 0 16px;
  border-top: 1px solid #f0f3f8;
}

.map-pick__none-title {
  color: #627187;
  font-size: 13px;
  line-height: 19px;
}

.map-pick__none-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.map-pick__use-typed {
  align-self: flex-start;
  min-height: 36px;
  padding: 6px 14px;
  border: 1px solid #ff6a00;
  border-radius: 999px;
  color: #a63c00;
  background: #fff8f2;
  font-size: 13px;
  font-weight: 600;
  line-height: 20px;
}

.map-pick__use-typed:active {
  background: #ffe9d6;
}

.map-pick__ghost-action {
  min-height: 36px;
  padding: 6px 14px;
  border: 1px solid #d5deeb;
  border-radius: 999px;
  color: #536178;
  background: #ffffff;
  font-size: 13px;
  line-height: 20px;
}

.map-pick__quick-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.map-pick__quick-label {
  color: #738096;
  font-size: 12px;
}

.map-pick__quick-chip {
  min-height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid #e1e7f0;
  background: #f6f8fc;
  color: #36455c;
  font-size: 12px;
  line-height: 28px;
}

.map-pick__quick-chip:active {
  border-color: #ffb884;
  background: #fff3e8;
  color: #a63c00;
}

.map-pick__foot {
  position: sticky;
  bottom: 0;
  z-index: 5;
  padding: 10px 16px calc(16px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid #e5ebf3;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(8px);
}

.map-pick__confirm {
  display: flex;
  width: 100%;
  max-width: 568px;
  height: 46px;
  margin: 0 auto;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  box-shadow: 0 4px 12px rgba(255, 106, 0, 0.24);
  font-size: 16px;
  font-weight: 600;
}

.map-pick__confirm:active {
  background: #e85d00;
}

.map-pick__confirm[disabled] {
  background: #c9d3e1;
  box-shadow: none;
  color: #ffffff;
}

/* 定位权限开启引导弹层 */
.map-pick__guide-mask {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(20, 29, 46, 0.48);
}

.map-pick__guide-sheet {
  display: flex;
  width: 100%;
  max-width: 520px;
  padding: 18px 20px calc(22px + env(safe-area-inset-bottom, 0px));
  flex-direction: column;
  gap: 12px;
  border-radius: 20px 20px 0 0;
  background: #ffffff;
  box-sizing: border-box;
}

.map-pick__guide-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.map-pick__guide-title {
  color: #202c42;
  font-size: 17px;
  font-weight: 700;
  line-height: 24px;
}

.map-pick__guide-close {
  display: flex;
  width: 36px;
  height: 36px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #f3f6fb;
}

.map-pick__guide-desc {
  color: #536178;
  font-size: 13px;
  line-height: 19px;
}

.map-pick__guide-steps {
  display: flex;
  padding: 12px 14px;
  flex-direction: column;
  gap: 10px;
  border-radius: 12px;
  background: #f7f9fc;
  border: 1px solid #e9eef6;
}

.map-pick__guide-step {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.map-pick__guide-num {
  display: inline-flex;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #fff0e3;
  color: #ff6a00;
  font-size: 12px;
  font-weight: 700;
}

.map-pick__guide-step-text {
  min-width: 0;
  flex: 1 1 auto;
  color: #202c42;
  font-size: 13px;
  line-height: 20px;
}

.map-pick__guide-actions {
  display: flex;
  margin-top: 4px;
  gap: 10px;
}

.map-pick__guide-secondary {
  display: flex;
  height: 44px;
  flex: 1;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  border: 1px solid #d5deeb;
  background: #ffffff;
  color: #36455c;
  font-size: 14px;
  font-weight: 600;
}

.map-pick__guide-primary {
  display: flex;
  height: 44px;
  flex: 1.3;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: #ff6a00;
  color: #ffffff;
  font-size: 14px;
  font-weight: 600;
}

.map-pick__guide-primary[disabled] {
  opacity: 0.65;
}

@media (max-width: 340px) {
  .map-pick__body {
    padding: 10px 12px 18px;
  }

  .map-pick__search-row {
    padding: 0 12px 10px;
  }

  .map-pick__denied {
    padding: 8px 12px;
  }
}
</style>
