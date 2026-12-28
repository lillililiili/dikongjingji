<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { distanceMetres, formatDistance } from '@/features/place/application/map-projection'
import { createRegeoPrefill } from '@/features/place/application/regeo-prefill'
import type { MapPoint } from '@/features/place/domain/map-place'
import { wgs84ToGcj02 } from '@/shared/map/map-coordinate'
import LineIcon from '@/shared/ui/LineIcon.vue'

import {
  addressMapService,
  defaultCityCenterWgs84,
  gcj02ToWgs84,
  panMercatorPoint,
  type AddressMapPlace,
  type AddressMapService,
} from '../application/address-map'

export interface AddressMapPickPayload {
  point: MapPoint
  locationName: string
  streetAddress: string
  cityCode: string | null
}

const props = withDefaults(defineProps<{
  autoLocate: boolean
  addressRevision: number
  cityCode: string
  cityName: string | null
  locationName: string
  point: MapPoint | null
  service?: AddressMapService
}>(), {
  service: () => addressMapService,
})

const emit = defineEmits<{
  pick: [payload: AddressMapPickPayload]
  openRegion: []
}>()

const MAP_LOGICAL_WIDTH = 640
const MAP_LOGICAL_HEIGHT = 360
const MIN_ZOOM = 12
const MAX_ZOOM = 17

const SEARCH_ICON = 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14zM20 20l-4-4'
const LOCATE_ICON = 'M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5'
const PIN_ICON = 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5z'
const PIN_MARKER_SVG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 42"><path d="M16 40C16 40 4 26.8 4 15.5C4 8.6 9.37 3 16 3C22.63 3 28 8.6 28 15.5C28 26.8 16 40 16 40Z" fill="#ff6a00" stroke="#ffffff" stroke-width="2.2"/><circle cx="16" cy="15.2" r="5" fill="#ffffff"/></svg>',
)}`
const CART_BACKDROP_SVG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">'
  + '<rect width="640" height="360" fill="#edf2f7"/>'
  + '<path d="M0 262 Q 180 232 340 274 T 640 248 L 640 360 L 0 360 Z" fill="#dceaf7" opacity="0.72"/>'
  + '<rect x="38" y="34" width="142" height="76" rx="12" fill="#e1ecd8" opacity="0.85"/>'
  + '<rect x="436" y="42" width="156" height="88" rx="14" fill="#e4e9f0"/>'
  + '<rect x="220" y="48" width="168" height="68" rx="10" fill="#e4e9f0"/>'
  + '<rect x="74" y="158" width="136" height="72" rx="10" fill="#e4e9f0"/>'
  + '<rect x="256" y="164" width="142" height="70" rx="10" fill="#e6ecf2"/>'
  + '<rect x="442" y="166" width="134" height="62" rx="10" fill="#e1ecd8" opacity="0.78"/>'
  + '<g stroke="#ffffff" stroke-linecap="round" fill="none">'
  + '<path d="M-20 136 L 660 136" stroke-width="14"/>'
  + '<path d="M-20 248 L 660 226" stroke-width="10"/>'
  + '<path d="M206 -20 L 194 380" stroke-width="13"/>'
  + '<path d="M416 -20 L 428 380" stroke-width="11"/>'
  + '<path d="M-10 72 L 650 88" stroke-width="6" opacity="0.85"/>'
  + '<path d="M98 -10 L 112 370" stroke-width="6" opacity="0.85"/>'
  + '<path d="M316 -10 L 312 370" stroke-width="6" opacity="0.85"/>'
  + '<path d="M532 -10 L 542 370" stroke-width="6" opacity="0.85"/>'
  + '</g>'
  + '<path d="M-20 136 L 660 136" stroke="#ffd8b5" stroke-width="3" fill="none" opacity="0.85"/>'
  + '</svg>',
)}`

const zoom = ref(16)
const gcjCenter = ref<MapPoint>(wgs84ToGcj02(props.point ?? defaultCityCenterWgs84(props.cityCode || '370500')))
const gpsPoint = ref<MapPoint | null>(null)
const locating = ref(false)
const resolving = ref(false)
const resolvedStreet = ref('')
const keyword = ref('')
const searchFocused = ref(false)
const searching = ref(false)
const places = ref<AddressMapPlace[]>([])
const mapAvailable = ref(true)
const tileUrl = ref('')
const tileLoaded = ref(false)
const tileFailed = ref(false)
const dragOffset = ref({ x: 0, y: 0 })
const dragging = ref(false)
const statusTip = ref('')

let active = true
let locationRevision = 0
let searchSeq = 0
let tileSeq = 0
let searchDebounce: ReturnType<typeof setTimeout> | null = null
let dragStart: {
  x: number
  y: number
  time: number
  width: number
  height: number
  center: MapPoint
} | null = null

const effectiveCityCode = computed(() => (/^[0-9]{6}$/.test(props.cityCode) ? props.cityCode : '370500'))
const showSearchPanel = computed(() => searchFocused.value || keyword.value.trim().length > 0)
const quickPlaces = computed(() => places.value.slice(0, 5))

const calloutText = computed(() => {
  if (dragging.value) return '松开确认标点位置'
  if (locating.value) return '正在获取当前位置…'
  if (resolving.value) return '正在识别收货位置…'
  if (props.locationName.trim()) return props.locationName.trim()
  if (resolvedStreet.value.trim()) return resolvedStreet.value.trim()
  if (props.point) return '已标记收货位置 · 拖动可微调'
  return '拖动或点击地图标记收货位置'
})

const coordinateBadge = computed(() => {
  const target = props.point
  if (!target) return null
  return `${target.longitude.toFixed(4)}°E, ${target.latitude.toFixed(4)}°N`
})

const prefill = createRegeoPrefill({
  reverse: (point) => props.service.reverse(point),
  onAddress: (address, point) => {
    if (!active) return
    resolving.value = false
    const current = props.point
    if (current && (Math.abs(current.latitude - point.latitude) > 0.0005 || Math.abs(current.longitude - point.longitude) > 0.0005)) {
      return
    }
    const streetPart = [address.district, address.street].filter(Boolean).join('')
    const displayStreet = streetPart || address.formattedAddress
    resolvedStreet.value = displayStreet
    emit('pick', {
      point,
      locationName: streetPart || address.district || '地图选点位置',
      streetAddress: address.formattedAddress,
      cityCode: address.cityCode,
    })
  },
})

async function refreshTile(): Promise<void> {
  const seq = ++tileSeq
  if (!mapAvailable.value) {
    tileUrl.value = ''
    tileLoaded.value = false
    tileFailed.value = true
    return
  }
  try {
    const url = await props.service.buildPreviewUrl({
      gcjPoint: gcjCenter.value,
      zoom: zoom.value,
      width: MAP_LOGICAL_WIDTH,
      height: MAP_LOGICAL_HEIGHT,
    })
    if (!active || seq !== tileSeq) return
    tileFailed.value = false
    tileLoaded.value = false
    tileUrl.value = url
  } catch {
    if (active && seq === tileSeq) {
      tileFailed.value = true
    }
  }
}

async function runSearch(initial = false): Promise<void> {
  const seq = ++searchSeq
  searching.value = true
  statusTip.value = ''
  try {
    const saved = initial ? props.point : null
    const result = await props.service.search(effectiveCityCode.value, keyword.value.trim(), saved)
    if (!active || seq !== searchSeq) return
    places.value = result.places
    mapAvailable.value = result.mapAvailable
    if (initial) {
      if (props.point) {
        gcjCenter.value = wgs84ToGcj02(props.point)
      } else if (result.center) {
        gcjCenter.value = result.center
      } else {
        gcjCenter.value = wgs84ToGcj02(defaultCityCenterWgs84(effectiveCityCode.value))
      }
      await refreshTile()
    }
  } catch {
    if (active && seq === searchSeq) {
      statusTip.value = '附近地点加载较慢，可直接拖动地图或手填地址'
    }
  } finally {
    if (active && seq === searchSeq) searching.value = false
  }
}

function scheduleSearch(): void {
  if (searchDebounce) clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => {
    void runSearch(false)
  }, 240)
}

// 用户开始选择或手填地址后，忽略迟到的设备定位和地址解析结果。
function cancelPendingLocation(): void {
  locationRevision++
  locating.value = false
  prefill.cancel()
  resolving.value = false
}

watch(() => props.addressRevision, cancelPendingLocation)

function onKeywordInput(event: Event): void {
  cancelPendingLocation()
  const next = ((event as Event & { detail?: { value?: string } }).detail?.value ?? '').toString().slice(0, 60)
  keyword.value = next
  scheduleSearch()
}

function clearSearch(): void {
  keyword.value = ''
  searchFocused.value = false
  void runSearch(false)
}

function selectPlace(place: AddressMapPlace): void {
  cancelPendingLocation()
  keyword.value = ''
  searchFocused.value = false
  statusTip.value = ''
  gcjCenter.value = { ...place.mapPoint }
  resolvedStreet.value = place.address || place.name
  zoom.value = 16
  void refreshTile()
  const combinedStreet = place.address
    ? (place.address.includes(place.name) ? place.address : `${place.address} ${place.name}`)
    : place.name
  emit('pick', {
    point: { ...place.point },
    locationName: place.name,
    streetAddress: combinedStreet,
    cityCode: /^[0-9]{6}$/.test(props.cityCode) ? props.cityCode : null,
  })
}

function useTypedAsPinAddress(): void {
  const text = keyword.value.trim()
  if (!text) return
  cancelPendingLocation()
  const wgs = props.point ?? gcj02ToWgs84(gcjCenter.value)
  resolvedStreet.value = text
  keyword.value = ''
  searchFocused.value = false
  emit('pick', {
    point: wgs,
    locationName: text,
    streetAddress: text,
    cityCode: /^[0-9]{6}$/.test(props.cityCode) ? props.cityCode : null,
  })
}

function dropPinAtGcj(nextGcj: MapPoint): void {
  gcjCenter.value = nextGcj
  const nextWgs = gcj02ToWgs84(nextGcj)
  resolvedStreet.value = ''
  resolving.value = true
  statusTip.value = ''
  void refreshTile()
  // 先立即同步坐标与临时状态，逆地理返回后再自动补齐街道地址；即使逆地理 204 也能保存坐标。
  emit('pick', {
    point: nextWgs,
    locationName: '',
    streetAddress: '',
    cityCode: null,
  })
  prefill.settled(nextWgs)
  setTimeout(() => {
    if (active && resolving.value) resolving.value = false
  }, 3600)
}

function changeZoom(delta: number): void {
  const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom.value + delta))
  if (next === zoom.value) return
  zoom.value = next
  void refreshTile()
}

async function locateMe(): Promise<void> {
  if (locating.value) return
  const revision = locationRevision
  locating.value = true
  statusTip.value = ''
  prefill.cancel()
  const located = await props.service.locate().catch(() => null)
  if (!active || revision !== locationRevision) return
  locating.value = false
  if (!located) {
    statusTip.value = '定位失败，请检查定位权限，或搜索小区、拖动地图选点'
    return
  }
  gpsPoint.value = located
  zoom.value = 16
  const nextGcj = wgs84ToGcj02(located)
  gcjCenter.value = nextGcj
  resolving.value = true
  void refreshTile()
  emit('pick', {
    point: located,
    locationName: '当前定位位置',
    streetAddress: '',
    cityCode: null,
  })
  prefill.settled(located)
  setTimeout(() => {
    if (active && resolving.value) resolving.value = false
  }, 3600)
}

type PointerLikeEvent = Event & {
  touches?: ArrayLike<{ clientX: number; clientY: number }>
  changedTouches?: ArrayLike<{ clientX: number; clientY: number }>
  clientX?: number
  clientY?: number
  currentTarget?: EventTarget | null
}

function readPointer(event: PointerLikeEvent): { x: number; y: number } | null {
  const touch = event.touches?.[0] ?? event.changedTouches?.[0]
  if (touch) return { x: touch.clientX, y: touch.clientY }
  if (typeof event.clientX === 'number' && typeof event.clientY === 'number') {
    return { x: event.clientX, y: event.clientY }
  }
  return null
}

function readBox(target: EventTarget | null | undefined): { left: number; top: number; width: number; height: number } {
  const el = target as { getBoundingClientRect?: () => { left: number; top: number; width: number; height: number } } | null
  if (el && typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return rect
  }
  return { left: 0, top: 0, width: 358, height: 236 }
}

function onWindowUp(): void {
  finishDrag()
}

function startDrag(event: Event): void {
  const pointer = readPointer(event as PointerLikeEvent)
  if (!pointer) return
  const box = readBox((event as PointerLikeEvent).currentTarget)
  cancelPendingLocation()
  dragging.value = true
  dragStart = {
    x: pointer.x,
    y: pointer.y,
    time: Date.now(),
    width: box.width,
    height: box.height,
    center: { ...gcjCenter.value },
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('mouseup', onWindowUp)
    window.addEventListener('touchend', onWindowUp)
  }
}

function moveDrag(event: Event): void {
  if (!dragStart) return
  const pointer = readPointer(event as PointerLikeEvent)
  if (!pointer) return
  dragOffset.value = {
    x: pointer.x - dragStart.x,
    y: pointer.y - dragStart.y,
  }
}

function finishDrag(event?: Event): void {
  if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('mouseup', onWindowUp)
    window.removeEventListener('touchend', onWindowUp)
  }
  if (!dragStart) return
  const start = dragStart
  const offset = { ...dragOffset.value }
  dragStart = null
  dragging.value = false
  dragOffset.value = { x: 0, y: 0 }

  const distance = Math.hypot(offset.x, offset.y)
  const scaleX = MAP_LOGICAL_WIDTH / Math.max(120, start.width)
  const scaleY = MAP_LOGICAL_HEIGHT / Math.max(120, start.height)

  if (distance >= 5) {
    // 拖拽地图：地图向右拖 (+x)，中心图钉往西移 (-x)
    const nextGcj = panMercatorPoint(start.center, -offset.x * scaleX, -offset.y * scaleY, zoom.value)
    dropPinAtGcj(nextGcj)
    return
  }

  // 轻点地图空白处（小于 5px 且有点击坐标）：将中心图钉直接移到所点位置
  if (event && Date.now() - start.time < 350) {
    const pointer = readPointer(event as PointerLikeEvent)
    const box = readBox((event as PointerLikeEvent).currentTarget)
    if (pointer && box.left !== 0 && box.width > 0) {
      const clickDx = pointer.x - (box.left + box.width / 2)
      const clickDy = pointer.y - (box.top + box.height / 2)
      if (Math.hypot(clickDx, clickDy) >= 10) {
        const nextGcj = panMercatorPoint(start.center, clickDx * scaleX, clickDy * scaleY, zoom.value)
        dropPinAtGcj(nextGcj)
      }
    }
  }
}

function distanceLabel(place: AddressMapPlace): string {
  const anchor = props.point ?? gpsPoint.value
  if (!anchor) return place.address
  const dist = formatDistance(distanceMetres(anchor, place.point))
  return place.address ? `${dist} · ${place.address}` : dist
}

watch(() => props.cityCode, (next, prev) => {
  if (!next || next === prev) return
  keyword.value = ''
  void runSearch(true)
})

watch(() => props.point, (next) => {
  if (!next) return
  const targetGcj = wgs84ToGcj02(next)
  if (Math.abs(targetGcj.latitude - gcjCenter.value.latitude) > 0.0002
    || Math.abs(targetGcj.longitude - gcjCenter.value.longitude) > 0.0002) {
    gcjCenter.value = targetGcj
    void refreshTile()
  }
})

onMounted(() => {
  void runSearch(true)
  if (props.autoLocate) void locateMe()
})

onBeforeUnmount(() => {
  active = false
  if (searchDebounce) clearTimeout(searchDebounce)
  prefill.cancel()
  finishDrag()
})
</script>

<template>
  <view class="address-map" data-testid="address-map-card">
    <!-- 顶部搜索栏：城市切换 + 小区/写字楼/街道搜索 -->
    <view class="address-map__search-bar">
      <button
        class="address-map__city-btn"
        data-testid="address-map-city"
        aria-label="切换城市"
        @click="emit('openRegion')"
      >
        <LineIcon :d="PIN_ICON" :size="15" color="#ff6a00" :stroke-width="2.1" />
        <text class="address-map__city-text">{{ cityName || '选择城市' }}</text>
        <LineIcon d="M6 9l6 6l6-6" :size="13" color="#627187" :stroke-width="2.2" />
      </button>

      <view class="address-map__search-box">
        <LineIcon :d="SEARCH_ICON" :size="16" color="#738096" :stroke-width="2" />
        <input
          class="address-map__search-input"
          data-testid="address-map-search"
          type="text"
          :value="keyword"
          placeholder="搜索小区、写字楼、学校或街道"
          placeholder-class="address-map__placeholder"
          aria-label="搜索收货地点"
          @focus="searchFocused = true"
          @input="onKeywordInput"
        />
        <button
          v-if="keyword || searchFocused"
          class="address-map__search-clear"
          aria-label="收起搜索"
          @click="clearSearch"
        >
          <text class="address-map__search-cancel">取消</text>
        </button>
      </view>
    </view>

    <!-- 搜索联想与结果面板 -->
    <view v-if="showSearchPanel" class="address-map__results" data-testid="address-map-results">
      <view v-if="searching" class="address-map__result-empty">
        <text>正在搜索匹配地点…</text>
      </view>
      <template v-else-if="places.length > 0">
        <button
          v-for="place in places"
          :key="place.key"
          class="address-map__result-item"
          data-testid="address-map-place-item"
          @click="selectPlace(place)"
        >
          <view class="address-map__result-icon">
            <LineIcon :d="PIN_ICON" :size="17" color="#ff6a00" :stroke-width="2" />
          </view>
          <view class="address-map__result-copy">
            <view class="address-map__result-head">
              <text class="address-map__result-name">{{ place.name }}</text>
              <text class="address-map__result-tag">{{ place.source }}</text>
            </view>
            <text class="address-map__result-addr">{{ distanceLabel(place) || '点击填入该地点坐标与地址' }}</text>
          </view>
          <text class="address-map__result-use">选用</text>
        </button>
      </template>
      <view v-else-if="keyword.trim()" class="address-map__result-empty">
        <text>未搜到“{{ keyword.trim() }}”相关建筑</text>
        <button
          class="address-map__use-typed"
          data-testid="address-map-use-typed"
          @click="useTypedAsPinAddress"
        >
          使用“{{ keyword.trim() }}”作为当前标点地址
        </button>
      </view>
      <view v-else class="address-map__result-empty">
        <text>输入小区、大厦或街道关键词快速定位</text>
      </view>
    </view>

    <!-- 交互式地图标点视窗 -->
    <view
      class="address-map__viewport"
      data-testid="address-map-viewport"
      role="region"
      :aria-label="`收货地址地图标点：${calloutText}`"
      @touchstart="startDrag"
      @touchmove.stop.prevent="moveDrag"
      @touchend="finishDrag($event)"
      @touchcancel="finishDrag()"
      @mousedown="startDrag"
      @mousemove="moveDrag"
      @mouseup="finishDrag($event)"
    >
      <view
        class="address-map__canvas"
        :style="{
          transform: `translate(${dragOffset.x}px, ${dragOffset.y}px) scale(${1 + (zoom - 15) * 0.03})`,
        }"
      >
        <image class="address-map__backdrop" :src="CART_BACKDROP_SVG" mode="aspectFill" lazy-load />
        <image
          v-if="tileUrl && !tileFailed"
          class="address-map__tile"
          :src="tileUrl"
          mode="aspectFill"
          @load="tileLoaded = true"
          @error="tileFailed = true" lazy-load
        />
      </view>

      <!-- 中心落点标点与气泡 -->
      <view :class="['address-map__pin-wrap', { 'address-map__pin-wrap--dragging': dragging }]" data-testid="address-map-pin">
        <view class="address-map__bubble">
          <text class="address-map__bubble-text">{{ calloutText }}</text>
        </view>
        <view class="address-map__bubble-arrow" />
        <image class="address-map__pin-img" :src="PIN_MARKER_SVG" mode="aspectFit" lazy-load />
        <view class="address-map__pin-shadow" />
      </view>

      <!-- 缩放按钮组 -->
      <view class="address-map__zoom" @touchstart.stop @mousedown.stop @mouseup.stop>
        <button
          class="address-map__zoom-btn"
          aria-label="放大地图"
          :disabled="zoom >= MAX_ZOOM"
          @click.stop="changeZoom(1)"
        >
          ＋
        </button>
        <view class="address-map__zoom-divider" />
        <button
          class="address-map__zoom-btn"
          aria-label="缩小地图"
          :disabled="zoom <= MIN_ZOOM"
          @click.stop="changeZoom(-1)"
        >
          −
        </button>
      </view>

      <!-- 定位到当前位置按钮 -->
      <button
        class="address-map__locate"
        data-testid="address-map-locate"
        aria-label="定位到当前位置"
        :disabled="locating"
        @touchstart.stop
        @mousedown.stop
        @mouseup.stop
        @click.stop="locateMe"
      >
        <LineIcon :d="LOCATE_ICON" :size="20" :color="locating ? '#ff6a00' : '#202c42'" :stroke-width="2" />
      </button>

      <!-- 左下角底图状态说明 -->
      <view class="address-map__badge">
        <text>{{ tileLoaded && !tileFailed ? '高德地图 · 拖动微调落点' : '拖动或点击地图微调落点' }}</text>
      </view>
    </view>

    <!-- 地图底部：已选标点状态条 + 附近/本城推荐快捷点选 -->
    <view class="address-map__footer">
      <view class="address-map__picked-row">
        <view :class="['address-map__dot', { 'address-map__dot--active': Boolean(point) }]" />
        <view class="address-map__picked-copy">
          <text class="address-map__picked-title">
            {{ point ? (locationName || resolvedStreet || '已标记地图坐标') : '尚未标记精确坐标（选点可自动带入地址）' }}
          </text>
          <text v-if="statusTip" class="address-map__picked-sub address-map__picked-sub--warn">{{ statusTip }}</text>
          <text v-else-if="coordinateBadge" class="address-map__picked-sub">经纬度 {{ coordinateBadge }}</text>
        </view>
      </view>

      <scroll-view
        v-if="!showSearchPanel && quickPlaces.length > 0"
        class="address-map__chips"
        scroll-x
        :show-scrollbar="false"
      >
        <view class="address-map__chip-track">
          <text class="address-map__chip-prefix">附近推荐：</text>
          <button
            v-for="place in quickPlaces"
            :key="place.key"
            :class="['address-map__chip', { 'address-map__chip--active': locationName === place.name }]"
            @click="selectPlace(place)"
          >
            {{ place.name }}
          </button>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<style scoped>
.address-map {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 4px 16px rgba(32, 44, 66, 0.06);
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

.address-map__search-bar {
  display: flex;
  padding: 10px 12px;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid #eef2f8;
  background: #ffffff;
}

.address-map__city-btn {
  display: inline-flex;
  min-height: 38px;
  max-width: 118px;
  padding: 0 10px;
  flex-shrink: 0;
  align-items: center;
  gap: 4px;
  border-radius: 999px;
  background: #fff5ed;
}

.address-map__city-text {
  overflow: hidden;
  color: #202c42;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.address-map__search-box {
  display: flex;
  min-width: 0;
  height: 38px;
  padding: 0 6px 0 12px;
  flex: 1;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  background: #f3f6fb;
}

.address-map__search-input {
  min-width: 0;
  height: 36px;
  flex: 1;
  color: #202c42;
  font-size: 14px;
}

.address-map__placeholder {
  color: #8b97ab;
}

.address-map__search-clear {
  display: inline-flex;
  min-width: 44px;
  height: 36px;
  padding: 0 8px;
  align-items: center;
  justify-content: center;
}

.address-map__search-cancel {
  color: #536178;
  font-size: 13px;
  white-space: nowrap;
}

.address-map__results {
  display: flex;
  max-height: 230px;
  overflow-y: auto;
  flex-direction: column;
  border-bottom: 1px solid #eef2f8;
  background: #ffffff;
}

.address-map__result-item {
  display: flex;
  width: 100%;
  min-height: 56px;
  padding: 10px 14px;
  align-items: center;
  gap: 10px;
  border-bottom: 1px solid #f4f6fa;
  text-align: left;
  box-sizing: border-box;
}

.address-map__result-icon {
  display: flex;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #fff3e8;
}

.address-map__result-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 3px;
}

.address-map__result-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.address-map__result-name {
  overflow: hidden;
  color: #202c42;
  font-size: 14px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.address-map__result-tag {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  color: #738096;
  background: #f0f4fa;
  font-size: 11px;
  white-space: nowrap;
}

.address-map__result-addr {
  overflow: hidden;
  color: #627187;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.address-map__result-use {
  flex-shrink: 0;
  padding: 5px 12px;
  border-radius: 999px;
  color: #ba470b;
  background: #fff0e3;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.address-map__result-empty {
  display: flex;
  padding: 16px;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  color: #738096;
  font-size: 13px;
}

.address-map__use-typed {
  min-height: 36px;
  padding: 0 14px;
  display: inline-flex;
  align-items: center;
  border: 1px solid #ff6a00;
  border-radius: 999px;
  color: #ba470b;
  background: #fff7f0;
  font-size: 13px;
}

.address-map__viewport {
  position: relative;
  width: 100%;
  height: 224px;
  overflow: hidden;
  background: #edf2f7;
  touch-action: none;
  user-select: none;
}

.address-map__canvas {
  position: absolute;
  inset: -16px;
  transition: transform 0.08s ease-out;
}

.address-map__backdrop,
.address-map__tile {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.address-map__pin-wrap {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  transform: translate(-50%, -100%);
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
  pointer-events: none;
}

.address-map__pin-wrap--dragging {
  transform: translate(-50%, calc(-100% - 8px));
}

.address-map__bubble {
  max-width: 240px;
  padding: 6px 11px;
  border-radius: 999px;
  background: rgba(32, 44, 66, 0.92);
  box-shadow: 0 4px 12px rgba(20, 30, 48, 0.22);
}

.address-map__bubble-text {
  display: block;
  overflow: hidden;
  color: #ffffff;
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.address-map__bubble-arrow {
  width: 0;
  height: 0;
  margin-bottom: 2px;
  border-top: 5px solid rgba(32, 44, 66, 0.92);
  border-right: 5px solid transparent;
  border-left: 5px solid transparent;
}

.address-map__pin-img {
  width: 32px;
  height: 40px;
}

.address-map__pin-shadow {
  width: 14px;
  height: 5px;
  margin-top: -2px;
  border-radius: 50%;
  background: rgba(32, 44, 66, 0.26);
}

.address-map__zoom {
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.95);
  box-shadow: 0 2px 8px rgba(32, 44, 66, 0.14);
}

.address-map__zoom-btn {
  display: flex;
  width: 40px;
  height: 40px;
  align-items: center;
  justify-content: center;
  color: #202c42;
  font-size: 18px;
  font-weight: 600;
}

.address-map__zoom-btn[disabled] {
  color: #b4bfce;
}

.address-map__zoom-divider {
  height: 1px;
  background: #e8eef6;
}

.address-map__locate {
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

.address-map__badge {
  position: absolute;
  bottom: 12px;
  left: 12px;
  padding: 3px 9px;
  border-radius: 6px;
  color: #536178;
  background: rgba(255, 255, 255, 0.9);
  font-size: 11px;
  line-height: 16px;
  pointer-events: none;
}

.address-map__footer {
  display: flex;
  padding: 10px 14px;
  flex-direction: column;
  gap: 8px;
  background: #ffffff;
}

.address-map__picked-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.address-map__dot {
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  border-radius: 50%;
  background: #c9d3e1;
}

.address-map__dot--active {
  background: #ff6a00;
  box-shadow: 0 0 0 3px rgba(255, 106, 0, 0.16);
}

.address-map__picked-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.address-map__picked-title {
  overflow: hidden;
  color: #202c42;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.address-map__picked-sub {
  color: #738096;
  font-size: 11px;
}

.address-map__picked-sub--warn {
  color: #ba470b;
}

.address-map__chips {
  width: 100%;
  white-space: nowrap;
}

.address-map__chip-track {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.address-map__chip-prefix {
  color: #738096;
  font-size: 12px;
}

.address-map__chip {
  display: inline-flex;
  height: 30px;
  padding: 0 10px;
  align-items: center;
  border: 1px solid #e3eaf4;
  border-radius: 999px;
  color: #536178;
  background: #f7f9fc;
  font-size: 12px;
  white-space: nowrap;
}

.address-map__chip--active {
  border-color: #ff6a00;
  color: #ba470b;
  background: #fff2e6;
  font-weight: 500;
}
</style>
