<script setup lang="ts">
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import { computed, ref, watch } from 'vue'

import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { liveCityCode } from '@/features/live/application/live-city'
import { LIVE_PREVIEW_ENABLED } from '@/features/live/application/live-preview'
import { buildLiveRoomUrl, LIVE_ROOM_PATH, parseLiveTarget, type LiveTarget } from '@/features/live/navigation/live-routes'
import LiveRoomPage from '@/features/live/presentation/room/LiveRoomPage.vue'
import LiveUnavailable from '@/features/live/presentation/shared/LiveUnavailable.vue'
import { useCurrentCityStore } from '@/shared/city/state/current-city'

const DISCOVER_PATH = '/pages/discover/index'

const cityStore = useCurrentCityStore()
const target = ref<LiveTarget | null>(null)
const pendingRoom = ref<string | null>(null)
const shown = ref(false)
const muted = ref(true)
const cityCode = computed(() => (target.value ? liveCityCode(target.value.cityCode, cityStore.currentCity) : ''))
const rooms = computed(() => target.value ? [target.value.roomId, ...(pendingRoom.value ? [pendingRoom.value] : [])] : [])
let switchTimer: ReturnType<typeof setTimeout> | undefined

function cancelSwitch(): void {
  clearTimeout(switchTimer)
  pendingRoom.value = null
}

function switchFailed(id: string): void {
  if (pendingRoom.value !== id) return
  cancelSwitch()
  uni.showToast({ title: '这场直播暂时无法播放，稍后再试', icon: 'none' })
}

function prepareRoom(id: string): void {
  if (!shown.value || pendingRoom.value || id === target.value?.roomId) return
  pendingRoom.value = id
  switchTimer = setTimeout(() => switchFailed(id), 15_000)
}

function presentRoom(id: string): void {
  if (pendingRoom.value !== id || !shown.value) return
  target.value = { roomId: id, cityCode: cityCode.value }
  cancelSwitch()
}

// #ifdef H5
// Uni restores the page's original URL when returning from a detail. Keep links and reloads on the visible room.
watch([shown, target], ([active, current]) => {
  if (!active || !current) return
  const url = new URL(window.location.href)
  const [path, query] = url.hash.slice(1).split('?')
  if (path !== LIVE_ROOM_PATH || new URLSearchParams(query).get('roomId') === current.roomId) return
  url.hash = buildLiveRoomUrl(current.roomId, cityCode.value)
  window.history.replaceState(window.history.state, '', url)
}, { flush: 'post' })
// #endif

function hide(): void {
  shown.value = false
  cancelSwitch()
}

// Back goes where the user came from; opened on its own (a shared link, a notification), back is 发现.
function goBack(): void {
  if (getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  uni.switchTab({ url: DISCOVER_PATH })
}

function open(url: string): void {
  uni.navigateTo({ url })
}

// An ended room opens its notice at the same place in the navigation stack.
function replace(url: string): void {
  uni.redirectTo({ url })
}

function login(returnUrl: string): void {
  uni.navigateTo({ url: buildInspectionLoginUrl(returnUrl) })
}

onLoad((query) => {
  target.value = parseLiveTarget(query as Record<string, unknown> | undefined)
})

// Comments and counts are polled only while the room is in front.
onShow(() => { shown.value = true })
onHide(hide)
onUnload(hide)
</script>

<template>
  <view v-if="LIVE_PREVIEW_ENABLED && target && cityCode" class="live-stack" :aria-busy="Boolean(pendingRoom)">
    <view
      v-for="id in rooms"
      :key="id"
      :class="['live-layer', { 'live-layer--pending': id !== target.roomId }]"
      :aria-hidden="id !== target.roomId"
      :inert="id !== target.roomId"
    >
      <LiveRoomPage
        :room-id="id"
        :city-code="cityCode"
        :shown="shown"
        :preparing="id !== target.roomId"
        :muted="muted"
        @sound="muted = !muted"
        @switch-room="prepareRoom"
        @prepared="presentRoom(id)"
        @unavailable="switchFailed(id)"
        @cancel-switch="cancelSwitch"
        @back="goBack"
        @open="open"
        @replace="replace"
        @login="login"
      />
    </view>
  </view>
  <LiveUnavailable v-else-if="!LIVE_PREVIEW_ENABLED" />
  <view v-else class="live-missing" data-testid="live-room-invalid">
    <text>没有找到这个直播间</text>
  </view>
</template>

<style scoped>
.live-stack {
  position: relative;
  height: 100vh;
  overflow: hidden;
}

.live-layer {
  position: absolute;
  z-index: 1;
  inset: 0;
}

.live-layer--pending {
  z-index: 0;
  pointer-events: none;
  /* #ifdef APP-PLUS */
  /* Native video sits above the WebView. Keep its decoder off the visible stage until ready. */
  left: 100%;
  right: -100%;
  /* #endif */
}

.live-missing {
  display: flex;
  min-height: 100vh;
  align-items: center;
  justify-content: center;
  color: #8a929b;
  background: #f7f8fa;
  font-size: 14px;
}
</style>
