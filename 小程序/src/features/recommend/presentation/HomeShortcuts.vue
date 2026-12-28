<script setup lang="ts">
import { computed } from 'vue'
import { openDiscoverChannel } from '@/app-shell/navigation/discover-entry'
import type { HomeEntryTarget } from '@/app-shell/navigation/home-channels'
import { DEMAND_PREVIEW_ENABLED } from '@/features/demand/application/demand-preview'
import { DEMAND_PUBLISH_PATH } from '@/features/demand/navigation/demand-routes'
import { PLATFORM_PREVIEW_ENABLED } from '@/features/platform/application/platform-preview'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { COURSE_PREVIEW_ENABLED } from '@/features/course/application/course-preview'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { RENTAL_PREVIEW_ENABLED } from '@/features/rental/application/rental-preview'
import { homeShortcuts, shortcutIcons, type HomeShortcut } from '../application/home-entries'

const props = defineProps<{ local: boolean }>()
const emit = defineEmits<{ select: [target: HomeEntryTarget] }>()
const entries = computed(() => homeShortcuts({
  mall: MALL_PREVIEW_ENABLED, rental: RENTAL_PREVIEW_ENABLED, course: COURSE_PREVIEW_ENABLED,
  demand: DEMAND_PREVIEW_ENABLED, content: CONTENT_PREVIEW_ENABLED, preview: PLATFORM_PREVIEW_ENABLED,
  local: props.local,
}))

function select(code: HomeShortcut['code']): void {
  switch (code) {
    case 'VIDEO': openDiscoverChannel('VIDEO'); break
    case 'DEMAND': uni.navigateTo({ url: DEMAND_PUBLISH_PATH }); break
    case 'INSURANCE': uni.showToast({ title: '保险服务暂未开放', icon: 'none' }); break
    default: emit('select', { type: 'CHANNEL', channel: 'MALL', mallCategory: code })
  }
}
</script>

<template>
  <view v-if="entries.length" class="quick" aria-label="常用功能">
    <button v-for="item in entries" :key="item.code" class="quick__item message-obstacle" hover-class="quick__item--pressed" :data-testid="'shortcut-' + item.code" @tap="select(item.code)">
      <image class="quick__icon" :src="shortcutIcons[item.icon]" mode="aspectFit" aria-hidden="true" />
      <text>{{ item.label }}</text>
    </button>
  </view>
</template>

<style scoped>
.quick { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); row-gap: 6px; padding: 11px 0 6px; }
.quick__item {
  margin: 0; padding: 4px 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  color: #1c2533; min-height: 54px; min-width: 0; border-radius: 10px; font-size: 13px; font-weight: 500; line-height: 18px; gap: 5px; background: transparent;
}
.quick__item::after { border: 0; }
.quick__icon { width: 24px; height: 24px; flex: none; transition: transform .15s; }
.quick__item--pressed, .quick__item:active { background: #fff4eb; }
.quick__item--pressed .quick__icon, .quick__item:active .quick__icon { transform: scale(.94); }
@media (max-width: 350px) {
  .quick__item { min-height: 50px; font-size: 12px; gap: 4px; }
  .quick__icon { width: 22px; height: 22px; }
}
</style>
