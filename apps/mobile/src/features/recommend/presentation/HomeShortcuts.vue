<script setup lang="ts">
import { computed } from 'vue'
import { openDiscover } from '@/app-shell/navigation/discover-entry'
import { SOCIETY_PREVIEW_ENABLED } from '@/features/society/application/society-preview'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import { COURSE_PREVIEW_ENABLED } from '@/features/course/application/course-preview'
import { DEMAND_PREVIEW_ENABLED } from '@/features/demand/application/demand-preview'
import { buildDemandPublishUrl } from '@/features/demand/navigation/demand-routes'
import { buildMallCatalogUrl } from '@/features/mall/navigation/mall-routes'
import type { MallCategory } from '@/features/mall/domain/mall'
import { shortcutIcons } from './shortcut-icons'

const props = defineProps<{ city: string; local: boolean; shop?: boolean }>()
interface Shortcut { label: string; icon: keyof typeof shortcutIcons; run: () => void }

function category(label: string, icon: Shortcut['icon'], category: MallCategory): Shortcut {
  return { label, icon, run: () => uni.navigateTo({
    url: buildMallCatalogUrl({ category, cityCode: props.city, shelf: props.local ? 'CITY' : 'NATIONWIDE' }),
  }) }
}
const shortcuts = computed<Shortcut[]>(() => {
  const drone = category(props.shop ? '无人机' : '选无人机', 'drone', 'DRONE')
  const rental = category(props.shop ? '设备租赁' : '租设备', 'calendar', 'RENTAL')
  const products = [category('机器人', 'robot', 'ROBOT'), category('配件耗材', 'box', 'PARTS')]
  const courses = COURSE_PREVIEW_ENABLED ? [category('在线课程', 'course', 'COURSE')] : []
  const society: Shortcut = { label: '会员服务', icon: 'society', run: () => uni.navigateTo({ url: '/pages/society/index' }) }
  if (props.shop || !props.local) {
    return [drone, ...products, ...(props.local ? [rental] : []), ...courses,
      ...(!props.shop && SOCIETY_PREVIEW_ENABLED ? [society] : [])]
  }
  const items: Shortcut[] = [drone, rental]
  if (DEMAND_PREVIEW_ENABLED) {
    items.push({ label: '发布需求', icon: 'edit', run: () => uni.navigateTo({ url: buildDemandPublishUrl() }) })
  }
  items.push({ label: '保险服务', icon: 'shield', run: () => uni.navigateTo({ url: '/pages/home/insurance' }) })
  items.push(...products, ...courses)
  if (SOCIETY_PREVIEW_ENABLED) items.push(society)
  else if (CONTENT_PREVIEW_ENABLED) items.push({ label: '看视频', icon: 'screenPlay', run: () => openDiscover('VIDEO') })
  return items
})
</script>

<template>
  <view class="shortcuts" :class="{ five: shortcuts.length === 5 }">
    <button v-for="item in shortcuts" :key="item.icon" :data-testid="'shortcut-' + item.icon" @click="item.run">
      <image :src="shortcutIcons[item.icon]" mode="aspectFit" aria-hidden="true" />
      <text>{{ item.label }}</text>
    </button>
  </view>
</template>

<style scoped>
.shortcuts { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); row-gap: 6px; }
.five { grid-template-columns: repeat(5,minmax(0,1fr)); }
.shortcuts button {
  display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 5px;
  min-width: 0; min-height: 54px; margin: 0; padding: 4px 0; border-radius: 10px; background: white;
  color: #1c2533; font-size: 13px; font-weight: 500; line-height: 18px; white-space: nowrap;
}
.shortcuts button::after { border: 0; }
.shortcuts button:active { background: #fff4eb; }
.shortcuts image { width: 24px; height: 24px; flex: none; }
@media(max-width:350px) { .shortcuts button { font-size: 12px; gap: 4px; min-height: 50px; } }
</style>
