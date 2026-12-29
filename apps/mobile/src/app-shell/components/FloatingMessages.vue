<script setup lang="ts">
import { onHide, onShow } from '@dcloudio/uni-app'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { formatRootTabBadge, type RootTabCode } from '@/app-shell/navigation/root-tabs'
import { MESSAGE_TAB_PATH } from '@/features/inspection/navigation/inspection-routes'
import LineIcon from '@/shared/ui/LineIcon.vue'

const props = defineProps<{ count: number; page: RootTabCode }>()
const storageKey = 'rrdk.message.position'
const size = 46
const left = ref(0)
const top = ref(0)
const typing = ref(false)
const badge = computed(() => formatRootTabBadge(props.count))
type Point = { clientX: number; clientY: number }
type Dock = { side: 'left' | 'right'; ratio: number }
let dock: Dock | undefined
let origin: { x: number; y: number; left: number; top: number } | null = null
let drag = false
let suppressUntil = 0
let width = 0
let min = 0
let max = 0

function restore() {
  const info = uni.getSystemInfoSync()
  width = info.windowWidth
  min = (info.statusBarHeight || 0) + 58
  max = Math.max(min, info.windowHeight - (info.safeAreaInsets?.bottom || 0) - size - (props.page === 'CART' ? 144 : 84))
  try {
    const saved = uni.getStorageSync(storageKey)
    if ((saved?.side === 'left' || saved?.side === 'right') && Number.isFinite(saved.ratio)
      && saved.ratio >= 0 && saved.ratio <= 1) dock = saved
  } catch { /* Storage may be unavailable on the device. */ }
  left.value = dock?.side === 'left' ? 8 : width - size - 8
  if (dock) {
    top.value = min + (max - min) * dock.ratio
    return
  }
  // Keep the unpositioned button off the insurance shortcut, news link and cart action bar.
  const home = info.windowHeight < 630 ? min + 120 : min + 475 + (width - 320) * 0.45
  const initial = props.page === 'HOME' ? home : max - 24
  top.value = Math.max(min, Math.min(max, initial))
}

function start(p: Point) {
  drag = false
  origin = { x: p.clientX, y: p.clientY, left: left.value, top: top.value }
}
function move(p: Point) {
  if (!origin) return
  const dx = p.clientX - origin.x
  const dy = p.clientY - origin.y
  if (!drag && Math.hypot(dx, dy) < 6) return
  drag = true
  left.value = Math.min(width - size, Math.max(0, origin.left + dx))
  top.value = Math.min(max, Math.max(min, origin.top + dy))
}
function end() {
  if (!origin) return
  origin = null
  if (!drag) return
  suppressUntil = Date.now() + 350
  const right = left.value + size / 2 > width / 2
  left.value = right ? width - size - 8 : 8
  dock = { side: right ? 'right' : 'left', ratio: (top.value - min) / Math.max(1, max - min) }
  try { uni.setStorageSync(storageKey, dock) } catch { /* Keep the in-memory position. */ }
}
function open() {
  if (Date.now() > suppressUntil) uni.navigateTo({ url: MESSAGE_TAB_PATH })
}
function keyboard(event: { height: number }) { typing.value = event.height > 0 }
function hide() { origin = null; typing.value = false }
onShow(restore)
onHide(hide)
onMounted(() => {
  restore()
  uni.onWindowResize?.(restore)
  uni.onKeyboardHeightChange?.(keyboard)
  // #ifdef H5
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', end)
  // #endif
})
onBeforeUnmount(() => {
  uni.offWindowResize?.(restore)
  uni.offKeyboardHeightChange?.(keyboard)
  // #ifdef H5
  window.removeEventListener('mousemove', move)
  window.removeEventListener('mouseup', end)
  // #endif
})
</script>

<template>
  <button v-show="!typing" class="bubble" data-testid="floating-messages" :style="{ left: left + 'px', top: top + 'px' }"
    :aria-label="count ? '消息，' + count + ' 条未读' : '消息'"
    @touchstart="start($event.touches[0])" @touchmove.stop.prevent="move($event.touches[0])"
    @touchend="end" @touchcancel="end" @mousedown="start" @click="open">
    <LineIcon d="M18 9a6 6 0 0 0-12 0c0 6-2.5 6-2.5 8h17C20.5 15 18 15 18 9M10 20a2.5 2.5 0 0 0 4 0" :size="19" color="#182432" />
    <text>消息</text>
    <text v-if="badge" class="count">{{ badge }}</text>
  </button>
</template>

<style scoped>
.bubble {
  position: fixed; z-index: 18; width: 46px; height: 46px; display: flex; flex-direction: column; gap: 1px;
  align-items: center; justify-content: center; padding: 0; margin: 0; background: rgba(255,255,255,.97);
  border: 1px solid #edf0f4; box-shadow: 0 3px 14px #10243f24; color: #17202b; border-radius: 50%;
  font-size: 10px; font-weight: 600; line-height: 12px; overflow: visible; touch-action: none; user-select: none;
}
.bubble::after { border: 0; }
.count { position: absolute; top: -4px; right: -3px; min-width: 16px; padding: 1px 3px; line-height: 14px; border-radius: 10px; background: #dc381c; color: white; }
</style>
