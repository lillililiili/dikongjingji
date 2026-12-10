<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { http } from '@/core/http'
import type { MapPoint, PickedPlace } from './ops-common'

interface Coordinates { longitude: number, latitude: number }
interface Place { name: string, address: string, source: string, mapPoint: Coordinates, point: Coordinates }
interface Results { places: Place[], center: Coordinates | null, mapAvailable: boolean }

const props = withDefaults(defineProps<{
  cityCode: string
  name: string
  address: string
  point: MapPoint | null
  pointLabel: string
  optionalName?: boolean
  merchant?: boolean
}>(), { optionalName: false })
const emit = defineEmits<{ confirm: [value: PickedPlace] }>()
const base = computed(() => '/api/v1/' + (props.merchant ? 'provider' : 'ops') + '/activity-map')
const open = ref(false)
const keyword = ref('')
const places = ref<Place[]>([])
const selected = ref<Place | null>(null)
const center = ref<Coordinates | null>(null)
const zoom = ref(16)
const pinSet = ref(false)
const name = ref('')
const address = ref('')
const image = ref('')
const hint = ref('')
const imageError = ref('')
const searching = ref(false)
const resolving = ref(false)
const available = ref(false)
const canSave = computed(() => pinSet.value && !!selected.value && (props.optionalName || !!name.value.trim())
  && !!address.value.trim() && !resolving.value)
let searchRequest = 0
let imageRequest = 0
let selectionRequest = 0
let drag: { x: number, y: number, id: number } | null = null

function clearImage() {
  if (image.value) URL.revokeObjectURL(image.value)
  image.value = ''
}
function invalidate() {
  searchRequest++
  imageRequest++
  selectionRequest++
  clearImage()
  drag = null
}
onBeforeUnmount(invalidate)
watch(open, value => { if (!value) invalidate() }, { flush: 'sync' })
watch(() => props.cityCode, () => { open.value = false })

async function show() {
  open.value = true
  selected.value = null
  center.value = null
  pinSet.value = false
  resolving.value = false
  hint.value = ''
  imageError.value = ''
  name.value = props.name
  address.value = props.address
  places.value = []
  keyword.value = ''
  zoom.value = 16
  await search(true)
}
async function search(initial = false) {
  const request = ++searchRequest
  searching.value = true
  hint.value = ''
  try {
    const saved = initial ? props.point : null
    const result = await http.get<Results>(base.value + '/search', {
      cityCode: props.cityCode, keyword: keyword.value.trim(),
      longitude: saved?.longitude, latitude: saved?.latitude,
    })
    if (request !== searchRequest) return
    places.value = result.places
    available.value = result.mapAvailable
    if (initial && result.center) {
      center.value = result.center
      if (saved) {
        selected.value = { name: props.name, address: props.address, source: '', point: saved, mapPoint: result.center }
        pinSet.value = true
      }
      await loadImage()
    }
    if (request !== searchRequest) return
    if (!result.mapAvailable && !result.places.length) {
      hint.value = keyword.value.trim() ? '高德地图暂不可用，未找到匹配的常用地点，请更换关键词。' : '高德地图暂不可用，当前城市暂无常用地点。'
    } else if (!result.mapAvailable) hint.value = '高德地图暂不可用，可以选择已维护的常用地点。'
    else if (!result.places.length && keyword.value.trim()) hint.value = '没有找到地点，请更换关键词或在地图上点选。'
  } catch {
    if (request === searchRequest) hint.value = '地点搜索失败，请重试。'
  } finally {
    if (request === searchRequest) searching.value = false
  }
}
async function loadImage() {
  const request = ++imageRequest
  clearImage()
  imageError.value = ''
  if (!available.value || !center.value) return
  const q = new URLSearchParams({ longitude: String(center.value.longitude), latitude: String(center.value.latitude), zoom: String(zoom.value) })
  try {
    const { blob } = await http.download(base.value + '/image?' + q)
    if (request === imageRequest) image.value = URL.createObjectURL(blob)
  } catch {
    if (request === imageRequest) imageError.value = '底图加载失败'
  }
}
function usePlace(place: Place) {
  selectionRequest++
  resolving.value = false
  selected.value = place
  name.value = place.name
  address.value = place.address
  center.value = place.mapPoint
  pinSet.value = true
  zoom.value = 17
  void loadImage()
}
function changeZoom(by: number) {
  zoom.value = Math.max(3, Math.min(17, zoom.value + by))
  void loadImage()
}
// The provider returns a 600 × 300 Web Mercator image at the requested zoom.
async function move(dx: number, dy: number) {
  if (!center.value || !image.value) return
  const world = 256 * 2 ** zoom.value
  const lat = center.value.latitude * Math.PI / 180
  const y = Math.asinh(Math.tan(lat)) - dy * 2 * Math.PI / world
  const target = {
    longitude: center.value.longitude + dx * 360 / world,
    latitude: Math.atan(Math.sinh(y)) * 180 / Math.PI,
  }
  if (Math.abs(target.longitude) > 180 || Math.abs(target.latitude) > 85) return
  center.value = target
  selected.value = null
  pinSet.value = false
  hint.value = ''
  const request = ++selectionRequest
  resolving.value = true
  void loadImage()
  try {
    const resolved = await http.get<{ address: string, point: Coordinates }>(base.value + '/resolve', {
      cityCode: props.cityCode, ...target,
    })
    if (request !== selectionRequest) return
    address.value = resolved.address
    selected.value = { name: name.value, address: resolved.address, source: '', mapPoint: target, point: resolved.point }
    pinSet.value = true
  } catch {
    if (request === selectionRequest) hint.value = '未能确认该点属于所选城市，请重新选点。'
  } finally {
    if (request === selectionRequest) resolving.value = false
  }
}
function down(e: PointerEvent) {
  if (!image.value || e.button !== 0 || !e.isPrimary) return
  drag = { x: e.clientX, y: e.clientY, id: e.pointerId }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function up(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const dx = drag.x - e.clientX, dy = drag.y - e.clientY
  drag = null
  const click = Math.hypot(dx, dy) < 5
  void move((click ? e.clientX - box.left - box.width / 2 : dx) * 600 / box.width,
    (click ? e.clientY - box.top - box.height / 2 : dy) * 300 / box.height)
}
function confirm() {
  if (!canSave.value || !selected.value) return
  emit('confirm', { name: name.value.trim(), address: address.value.trim(), point: { ...selected.value.point, cityCode: props.cityCode } })
  open.value = false
}
</script>

<template>
  <div class="picker-entry">
    <el-button :disabled="!cityCode" @click="show">地图选点</el-button>
    <span>{{ point ? `已确认${pointLabel}` : cityCode ? '尚未选点' : '请先选择城市' }}</span>
  </div>
  <el-dialog v-model="open" :title="`选择${pointLabel}`" width="min(680px, 94vw)" append-to-body destroy-on-close>
    <div class="search-line">
      <el-input v-model="keyword" placeholder="搜索园区、楼栋、入口或常用地点" maxlength="120" clearable
                :aria-label="`搜索${pointLabel}`" @keyup.enter="search()" />
      <el-button :loading="searching" @click="search()">搜索</el-button>
    </div>
    <p v-if="hint" role="status">{{ hint }}</p>
    <ul v-if="places.length" class="place-list">
      <li v-for="p in places" :key="p.source + p.name + p.point.longitude + p.point.latitude">
        <button type="button" @click="usePlace(p)">
          <strong>{{ p.name }}</strong><small>{{ p.source }}</small><span>{{ p.address }}</span>
        </button>
      </li>
    </ul>
    <template v-if="center && available">
      <div class="toolbar"><span>点击地图或拖动，将标记对准{{ pointLabel }}</span>
        <el-button-group>
          <el-button aria-label="缩小地图" :disabled="zoom <= 3" @click="changeZoom(-1)">−</el-button>
          <el-button aria-label="放大地图" :disabled="zoom >= 17" @click="changeZoom(1)">＋</el-button>
        </el-button-group>
      </div>
      <div class="meeting-map" tabindex="0" role="group" :aria-label="`${pointLabel}地图，可用方向键移动标记`"
           @pointerdown="down" @pointerup="up" @pointercancel="drag = null"
           @keydown.left.prevent="move(-12, 0)" @keydown.right.prevent="move(12, 0)"
           @keydown.up.prevent="move(0, -12)" @keydown.down.prevent="move(0, 12)">
        <template v-if="image"><img :src="image" alt="所选地点周边的高德地图" draggable="false"><i aria-hidden="true" /></template>
        <span v-else>{{ imageError || '正在加载地图…' }}</span>
      </div>
      <el-button v-if="imageError" link @click="loadImage">重试加载底图</el-button>
    </template>
    <div v-if="pinSet || resolving" class="selected-fields">
      <label>{{ pointLabel }}名称<el-input v-model="name" maxlength="120" placeholder="例如园区 3 栋" /></label>
      <label>详细地址<el-input v-model="address" maxlength="240" /></label>
    </div>
    <template #footer>
      <el-button @click="open = false">取消</el-button>
      <el-button type="primary" :disabled="!canSave" :loading="resolving" @click="confirm">使用此{{ pointLabel }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.picker-entry, .search-line, .toolbar { display: flex; align-items: center; gap: 10px; }
.picker-entry span, .toolbar span, small, .place-list span { color: var(--el-text-color-secondary); }
.place-list { max-height: 160px; overflow: auto; margin: 10px 0; padding: 0; list-style: none; }
.place-list button { width: 100%; padding: 7px 10px; background: transparent; border: 0; text-align: left; cursor: pointer; color: inherit; }
.place-list button:hover, .place-list button:focus-visible { background: var(--el-fill-color-light); }
.place-list span { display: block; }
small { margin-left: 8px; }
.toolbar { margin: 12px 0 6px; justify-content: space-between; }
.meeting-map { position: relative; display: grid; place-items: center; aspect-ratio: 2; background: var(--el-fill-color-light); touch-action: none; cursor: crosshair; user-select: none; }
.meeting-map img { width: 100%; height: 100%; pointer-events: none; }
.meeting-map i { position: absolute; left: 50%; top: 50%; width: 16px; height: 16px; box-sizing: border-box; border: 3px solid #bc2b1c; border-radius: 50%; box-shadow: 0 0 0 2px white; transform: translate(-50%, -50%); pointer-events: none; }
.selected-fields label { display: block; margin-top: 10px; }
</style>
