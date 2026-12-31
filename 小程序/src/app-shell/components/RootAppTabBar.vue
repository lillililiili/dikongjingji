<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app'
import { computed } from 'vue'

import {
  ROOT_TABS,
  formatRootTabBadge,
  type RootTabCode,
  type RootTabDefinition,
} from '@/app-shell/navigation/root-tabs'
import {
  refreshCartCount,
  refreshMessageUnread,
  useRootTabBadgeStore,
} from '@/app-shell/state/root-tab-badges'
import { reportPushDevice } from '@/features/message/application/push-registration-client'
import MessageEntry from './MessageEntry.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import MpPrivacyAuthorizationModal from '@/shared/ui/MpPrivacyAuthorizationModal.vue'
import type { LineIconName } from '@/shared/ui/line-icons'

const props = defineProps<{
  messageHidden?: boolean
  scrolling?: boolean
  backTopVisible?: boolean
  active: RootTabCode
  badgeCounts?: Partial<Record<RootTabCode, number>>
  newContentTabs?: readonly RootTabCode[]
}>()

const emit = defineEmits<{
  reselect: []
}>()

// The five tab icons of the 2026-11-14 boards (HomeFull.html `tabs`).
const TAB_ICONS: Record<RootTabCode, LineIconName> = {
  HOME: 'tabHome',
  DISCOVER: 'tabDiscover',
  SHOP: 'store',
  CART: 'tabCart',
  MINE: 'tabMine',
}
const ACTIVE_TAB_COLOR = '#ff6a00'
const INACTIVE_TAB_COLOR = '#738096'

const badgeStore = useRootTabBadgeStore()
// Message unread counts now belong to MessageEntry, never to the shop tab.
const badgeCounts = computed<Partial<Record<RootTabCode, number>>>(() => ({
  CART: badgeStore.cartCount,
  ...props.badgeCounts,
}))

onShow(() => {
  // #ifndef MP-WEIXIN
  uni.hideTabBar({ animation: false, fail: () => undefined })
  // #endif
  // Every root page shows this bar, so the unread number is read again whenever one is shown.
  void refreshMessageUnread()
  // The visible cart already publishes the authoritative count from its item request.
  if (props.active !== 'CART') void refreshCartCount()
  // #ifndef MP-WEIXIN
  // S5-9: after signing in the person lands on a root page; the device is reported once per account.
  reportPushDevice()
  // #endif
})

function iconColor(code: RootTabCode): string {
  return code === props.active ? ACTIVE_TAB_COLOR : INACTIVE_TAB_COLOR
}

function badgeLabel(code: RootTabCode): string {
  return formatRootTabBadge(badgeCounts.value[code])
}

function showsNewContentDot(code: RootTabCode): boolean {
  return code !== props.active && Boolean(props.newContentTabs?.includes(code))
}

function openTab(tab: RootTabDefinition): void {
  if (tab.code === props.active) {
    emit('reselect')
    return
  }

  uni.switchTab({ url: tab.path })
}
</script>

<template>
  <MessageEntry v-if="active !== 'MINE'" floating :hidden-by-page="messageHidden"
    :scrolling="scrolling" :back-top-visible="backTopVisible" :checkout="active === 'CART'" />
  <view class="root-tab-bar">
    <button
      v-for="tab in ROOT_TABS"
      :key="tab.code"
      class="root-tab-bar__item"
      :class="{ 'root-tab-bar__item--active': tab.code === active, 'root-tab-bar__item--shop': tab.code === 'SHOP' }"
      :data-testid="`root-tab-${tab.code.toLowerCase()}`"
      :aria-label="tab.label"
      @click="openTab(tab)"
    >
      <view class="root-tab-bar__icon">
        <view v-if="tab.code === 'SHOP'" class="shop-disc">
          <LineIcon :size="29" :stroke-width="1.55" color="#fff" d="M4 7h16l1 14H3L4 7ZM8 8V6a4 4 0 0 1 8 0v2M8 12l4 3 4-3" />
        </view>
        <LineIcon v-else :name="TAB_ICONS[tab.code]" :size="24" :color="iconColor(tab.code)" />
      </view>
      <text class="root-tab-bar__label">{{ tab.label }}</text>
      <text v-if="badgeLabel(tab.code)" class="root-tab-bar__badge">
        {{ badgeLabel(tab.code) }}
      </text>
      <view v-if="showsNewContentDot(tab.code)" class="root-tab-bar__dot" />
    </button>
  </view>
  <!-- #ifdef MP-WEIXIN -->
  <MpPrivacyAuthorizationModal />
  <!-- #endif -->
</template>

<style scoped>
.root-tab-bar {
  position: fixed;
  z-index: 20;
  right: 0;
  bottom: 0;
  left: 0;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  height: calc(60px + env(safe-area-inset-bottom));
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid #eff1f3;
  background: #fff;
  box-shadow: 0 -2px 15px rgba(35,42,55,.043);
  box-sizing: border-box;
}

.root-tab-bar__item {
  position: relative;
  display: flex;
  width: 100%;
  min-width: 0;
  height: 100%;
  margin: 0;
  padding: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border: 0;
  border-radius: 0;
  color: #738096;
  background: transparent;
  box-sizing: border-box;
  line-height: 1;
}

.root-tab-bar__item::after {
  border: 0;
}

.root-tab-bar__item--active {
  color: #ff6a00;
}

.root-tab-bar__icon {
  display: flex;
  line-height: 1;
}

/* The selected icon floats on a soft orange shadow (light-theme.css `.theme-nav`). */
.root-tab-bar__item--active .root-tab-bar__icon {
  filter: drop-shadow(0 2px 4px rgba(255, 106, 0, 0.19));
}

.root-tab-bar__label {
  font-size: 12px;
  line-height: 14px;
}

.root-tab-bar__item--active .root-tab-bar__label {
  font-weight: 500;
}

.root-tab-bar__item--shop { overflow: visible; }
.root-tab-bar__item--shop .root-tab-bar__label { font-weight: 700; }
.root-tab-bar__item--shop .root-tab-bar__icon {
  height: 24px; align-items: flex-end; overflow: visible; filter: none;
}
.shop-disc {
  display: flex; align-items: center; justify-content: center; box-sizing: border-box;
  width: 48px; height: 48px; border: 4px solid white; border-radius: 50%; margin-bottom: -2px;
  background: linear-gradient(155deg, #ff9640, #ff5900 68%);
  box-shadow: 0 4px 12px rgba(255,99,0,.18) inset, 0 -4px 12px rgba(29,37,52,.063);
  transition: transform .2s, box-shadow .2s;
}
.root-tab-bar__item--active .shop-disc {
  background: #e94b00; transform: translateY(-2px); box-shadow: 0 3px 12px rgba(255,99,0,.32);
  animation: shop-lift .2s ease-out;
}
@keyframes shop-lift { from { transform: translateY(0); } to { transform: translateY(-2px); } }

.root-tab-bar__badge {
  position: absolute;
  top: 4px;
  left: 50%;
  min-width: 16px;
  height: 16px;
  margin-left: 5px;
  padding: 0 4px;
  border-radius: 8px;
  color: #ffffff;
  background: #ff5200;
  box-sizing: border-box;
  font-size: 11px;
  line-height: 16px;
  text-align: center;
}

.root-tab-bar__dot {
  position: absolute;
  top: 7px;
  left: 50%;
  width: 8px;
  height: 8px;
  margin-left: 9px;
  border-radius: 50%;
  background: #ff5200;
}
</style>
