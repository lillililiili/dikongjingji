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
import { MESSAGE_TAB_PATH } from '@/features/inspection/navigation/inspection-routes'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { reportPushDevice } from '@/features/message/application/push-registration-client'
import FloatingMessages from './FloatingMessages.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import type { LineIconName } from '@/shared/ui/line-icons'

const props = defineProps<{
  active: RootTabCode
  badgeCounts?: Partial<Record<RootTabCode, number>>
  newContentTabs?: readonly RootTabCode[]
}>()

const emit = defineEmits<{
  reselect: []
}>()

// Older release configurations without the mall keep a direct message entry.
type VisibleTab = RootTabDefinition | { code: 'MESSAGE'; label: string; path: string }
const visibleTabs: readonly VisibleTab[] = MALL_PREVIEW_ENABLED ? ROOT_TABS : ROOT_TABS.map(tab =>
  tab.code === 'SHOP' ? { code: 'MESSAGE' as const, label: '消息', path: MESSAGE_TAB_PATH } : tab)
const TAB_ICONS: Record<VisibleTab['code'], LineIconName> = {
  HOME: 'tabHome',
  DISCOVER: 'tabDiscover',
  SHOP: 'tabCart',
  MESSAGE: 'tabMessage',
  CART: 'tabCart',
  MINE: 'tabMine',
}
const ACTIVE_TAB_COLOR = '#ff6a00'
const INACTIVE_TAB_COLOR = '#738096'

const badgeStore = useRootTabBadgeStore()
const badgeCounts = computed<Partial<Record<RootTabCode, number>>>(() => ({
  CART: badgeStore.cartCount,
  ...props.badgeCounts,
}))

// uni.switchTab only targets pages listed in the native tab bar, so it is hidden rather than removed.
onShow(() => {
  uni.hideTabBar({ animation: false, fail: () => undefined })
  // Every root page shows this bar, so the unread number is read again whenever one is shown.
  void refreshMessageUnread()
  void refreshCartCount()
  // S5-9: after signing in the person lands on a root page; the device is reported once per account.
  reportPushDevice()
})

function iconColor(code: VisibleTab['code']): string {
  return code === props.active ? ACTIVE_TAB_COLOR : INACTIVE_TAB_COLOR
}

function badgeLabel(code: VisibleTab['code']): string {
  return formatRootTabBadge(code === 'MESSAGE' ? badgeStore.messageUnread : badgeCounts.value[code])
}

function showsNewContentDot(code: VisibleTab['code']): boolean {
  return code !== 'MESSAGE' && code !== props.active && Boolean(props.newContentTabs?.includes(code))
}

function openTab(tab: VisibleTab): void {
  if (tab.code === 'MESSAGE') {
    uni.navigateTo({ url: tab.path })
    return
  }
  if (tab.code === props.active) {
    emit('reselect')
    return
  }

  uni.switchTab({ url: tab.path })
}
</script>

<template>
  <FloatingMessages v-if="MALL_PREVIEW_ENABLED" :count="badgeStore.messageUnread" :page="active" />
  <view class="root-tab-bar">
    <button
      v-for="tab in visibleTabs"
      :key="tab.code"
      class="root-tab-bar__item"
      :class="{ 'root-tab-bar__item--active': tab.code === active }"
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
  border-top: 1px solid #e7ecf4;
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 -2px 15px rgba(35, 42, 55, 0.045);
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

.root-tab-bar__item:nth-child(3) { overflow: visible; }
.root-tab-bar__item:nth-child(3) .root-tab-bar__icon { height: 24px; align-items: flex-end; }
.shop-disc {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border: 4px solid white;
  background: linear-gradient(155deg, #ff9640, #ff5900 68%);
  border-radius: 50%;
  box-shadow: 0 -4px 12px #1d253410;
  margin-bottom: -2px;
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
