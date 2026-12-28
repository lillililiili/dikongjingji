<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onHide, onResize, onShow } from '@dcloudio/uni-app'
import { messagePosition, type Obstacle, type Point } from '../state/message-position'
import { readWindowInfo } from '@/shared/platform/runtime-info'
import { getMpNavMetrics } from '@/shared/ui/mp-nav-metrics'
import { MESSAGE_CENTER_PATH, formatRootTabBadge } from '../navigation/root-tabs'
import { useRootTabBadgeStore } from '../state/root-tab-badges'
import LineIcon from '@/shared/ui/LineIcon.vue'

const props = defineProps<{
  floating?: boolean
  scrolling?: boolean
  hiddenByPage?: boolean
  backTopVisible?: boolean
  checkout?: boolean
}>()

function viewport() {
  const info = readWindowInfo()
  const safeBottom = info.safeAreaInsets?.bottom ?? (info.screenHeight && info.safeArea
    ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0)
  return {
    width: info.windowWidth || 375,
    height: (info.windowHeight || 667) - 60 - safeBottom,
    top: getMpNavMetrics()?.capsuleBottom ?? info.statusBarHeight ?? 0,
  }
}
const bounds = ref(viewport())
const dock = ref<{ left: boolean; y: number }>()
const drag = ref<Point>()
let origin: Point | undefined
let start: Point | undefined
let suppressTapUntil = 0
const obstacles = ref<Obstacle[]>([])
if (props.floating) {
  let active = true
  let timers: ReturnType<typeof setTimeout>[] = []
  let version = 0
  function cancel() {
    version++
    timers.forEach(timer => clearTimeout(timer))
    timers = []
  }
  function measure() {
    if (!active || props.hiddenByPage || props.scrolling || props.checkout) return
    const request = ++version
    // The floating button lives in a sibling component, so query from the current page.
    uni.createSelectorQuery().selectAll('.message-host >>> .message-obstacle').boundingClientRect(result => {
      if (request !== version || !Array.isArray(result)) return
      obstacles.value = result.filter(rect => rect.width && rect.height) as Obstacle[]
    }).exec()
  }
  function update() {
    cancel()
    active = true
    bounds.value = viewport()
    timers = [150, 850, 2000].map(ms => setTimeout(measure, ms))
  }
  watch(() => props.scrolling || props.hiddenByPage, busy => { if (!busy) measure() })
  onMounted(update)
  onResize(update)
  onShow(update)
  onHide(() => { active = false; cancel() })
  onBeforeUnmount(cancel)
}
const position = computed(() => {
  const { width, height, top } = bounds.value
  const target = drag.value ?? { x: dock.value?.left ? 0 : width, y: dock.value?.y ?? height - 120 }
  return messagePosition(target, width, height, top, !!props.backTopVisible, !!props.checkout, !drag.value, obstacles.value)
})
const style = computed(() => props.floating
  ? { left: (position.value.x - 22) + 'px', top: (position.value.y - 22) + 'px' } : {})
type TouchEventLike = { touches: ArrayLike<{ clientX: number; clientY: number }> }
function begin(event: TouchEventLike) {
  if (!props.floating || !event.touches.length) return
  const touch = event.touches[0]
  start = { x: touch.clientX, y: touch.clientY }
  origin = position.value
  suppressTapUntil = 0
}
function move(event: TouchEventLike) {
  if (!start || !origin || !event.touches.length) return
  const dx = event.touches[0].clientX - start.x
  const dy = event.touches[0].clientY - start.y
  if (!drag.value && Math.hypot(dx, dy) < 5) return
  drag.value = { x: origin.x + dx, y: origin.y + dy }
}
function finish() {
  if (drag.value) {
    dock.value = { left: drag.value.x < bounds.value.width / 2, y: drag.value.y }
    suppressTapUntil = Date.now() + 350
  }
  start = drag.value = undefined
}
const badges = useRootTabBadgeStore()
const unread = computed(() => formatRootTabBadge(badges.messageUnread))
function openMessages(): void {
  if (Date.now() < suppressTapUntil) return
  uni.navigateTo({ url: MESSAGE_CENTER_PATH })
}
</script>

<template>
  <button v-if="!hiddenByPage" class="inbox-entry" :style="style"
    :class="{ 'inbox-entry--float': floating, 'inbox-entry--quiet': scrolling && !drag }"
    @touchstart="begin" @touchmove.stop.prevent="move" @touchend="finish" @touchcancel="finish" data-testid="message-entry"
    :aria-label="unread ? '消息中心，未读' + unread : '消息中心'" @tap="openMessages">
    <LineIcon name="bell" :size="floating ? 18 : 21" color="#202c42" />
    <text v-if="floating" class="inbox-entry__label">消息</text>
    <text v-if="unread" class="inbox-entry__badge">{{ unread }}</text>
  </button>
</template>

<style scoped>
.inbox-entry {
  position: relative; display: flex; align-items: center; justify-content: center; flex-direction: column;
  padding: 0; margin: 0; width: 44px; height: 44px; box-sizing: border-box; background: rgba(255,255,255,.78);
  color: var(--app-ink); line-height: 1.2; overflow: visible; border-radius: 50%;
}
.inbox-entry::after { border: 0; }
.inbox-entry--float {
  position: fixed; z-index: 60; border: 1px solid #e4e8ed;
  background: #fff; box-shadow: 0 3px 14px #101c3224;
  transition: opacity .2s, transform .2s;
}
.inbox-entry--quiet { opacity: .64; transform: scale(.8); }
.inbox-entry__label { font-size: 10px; margin-top: 1px; }
.inbox-entry__badge {
  position: absolute; top: -3px; right: -4px; min-width: 16px; padding: 0 4px; box-sizing: border-box;
  font-size: 11px; line-height: 16px; color: white; background: #ff5900; border: 1.5px solid #fff; border-radius: 10px;
}
.inbox-entry--float .inbox-entry__badge { background: #f55318; border-width: 1px; }
</style>
