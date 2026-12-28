<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import IconTile from '@/shared/ui/IconTile.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'

import { EXPERIENCE_PREVIEW_ENABLED } from '../../application/experience-preview'
import {
  productExperienceVenueDevicesUrl,
  resolveProductExperienceTarget,
  type ProductExperiencePill,
  type ProductExperienceWay,
  type ProductExperienceView,
} from '../../application/product-experience'

const props = defineProps<{
  view: ProductExperienceView
  cityCode: string
  productName?: string
}>()

const emit = defineEmits<{
  engage: [way: ProductExperienceWay]
}>()

const selected = ref<ProductExperiencePill | null>(null)
const pickerTitle = computed(() => selected.value?.way === 'VENUE' ? '选择预约场馆' : '选择演示视频')
watch(() => props.view, () => { selected.value = null })

const WAY_STYLES = {
  RECORDED_DEMO: { bg: '#e6f0ff', ink: '#1d63c4', d: 'M5 5h14v14H5zM10 9l5 3-5 3z' },
  VENUE: { bg: '#fff0e3', ink: '#ba470b', d: 'M4 20h16M6 20V9l6-4 6 4v11M10 20v-5h4v5' },
} as const

function go(way: ProductExperienceWay, targetId: string): void {
  const action = resolveProductExperienceTarget(way, targetId, props.cityCode, EXPERIENCE_PREVIEW_ENABLED)
  if (action.kind === 'NAVIGATE') {
    emit('engage', way)
    selected.value = null
    uni.navigateTo({ url: action.url })
  }
}

function openPill(pill: ProductExperiencePill): void {
  emit('engage', pill.way)
  if (pill.targets.length === 1) go(pill.way, pill.targets[0].targetId)
  else selected.value = pill
}

function openPrimary(): void {
  if (props.view.pills[0]) openPill(props.view.pills[0])
}

function openVenueDevices(): void {
  const url = productExperienceVenueDevicesUrl(props.view, props.cityCode)
  if (url) {
    emit('engage', 'VENUE')
    uni.navigateTo({ url })
  }
}

defineExpose({ openPrimary })
</script>

<template>
  <view class="try-first" data-testid="product-try-first">
    <view class="try-first__heading">
      <text class="try-first__title">商品体验</text>
    </view>
    <view class="try-first__ways">
      <button
        v-for="(pill, index) in view.pills"
        :key="pill.way"
        :class="['try-first__way', { 'try-first__way--highlighted': index === 0 }]"
        :data-testid="`product-try-first-${pill.way}`"
        @click="openPill(pill)"
      >
        {{ pill.label }}
      </button>
    </view>
    <view v-if="view.venueNote" class="try-first__venue" data-testid="product-try-first-venue">
      <text>{{ view.venueNote }} · </text>
      <text class="try-first__link" data-testid="product-try-first-devices" @click="openVenueDevices">馆内展示设备</text>
    </view>

    <template v-if="selected">
      <view class="pick__mask" aria-label="关闭" data-testid="experience-pick-mask" @click="selected = null" />
      <view class="pick" role="dialog" aria-modal="true" :aria-label="pickerTitle" data-testid="experience-pick">
        <view class="pick__head">
          <view class="pick__titles">
            <text class="pick__title">{{ pickerTitle }}</text>
            <text v-if="productName" class="pick__subtitle">{{ productName }}</text>
          </view>
          <button class="pick__close" aria-label="关闭" data-testid="experience-pick-close" @click="selected = null">
            <LineIcon name="close" :size="20" color="#536178" :stroke-width="2" />
          </button>
        </view>
        <view class="pick__ways">
          <button
            v-for="(target, index) in selected.targets"
            :key="target.targetId"
            :class="['pick__way', { 'pick__way--first': index === 0 }]"
            :data-testid="`experience-pick-${target.targetId}`"
            @click="go(selected.way, target.targetId)"
          >
            <IconTile v-bind="WAY_STYLES[selected.way]" :size="44" :icon-size="22" />
            <view class="pick__copy">
              <view class="pick__name-row">
                <text class="pick__name">{{ target.title }}</text>
              </view>
              <text v-if="target.meta" class="pick__meta">{{ target.meta }}</text>
            </view>
          </button>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.try-first {
  display: flex;
  margin: 0 16px;
  padding: 14px;
  flex-direction: column;
  gap: 10px;
  border-radius: 14px;
  background: #eefaf3;
  box-shadow: var(--app-card-shadow);
}

.try-first__heading {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.try-first__title {
  color: #11804a;
  font-size: 16px;
  font-weight: 700;
  white-space: nowrap;
}

.try-first__ways {
  display: flex;
  gap: 8px;
}

.try-first__way {
  display: flex;
  min-width: 0;
  min-height: 36px;
  margin: 0;
  padding: 0 4px;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 999px;
  color: #202c42;
  background: #ffffff;
  font-family: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.2;
  white-space: nowrap;
}

.try-first__way::after {
  border: 0;
}

.try-first__way--highlighted {
  color: #11804a;
  font-weight: 500;
}

.try-first__venue {
  color: #536178;
  font-size: 12px;
  line-height: 17px;
}

.try-first__link {
  color: #ba470b;
}

/* Board ExpPick: a white sheet over a dark mask, rounded 20 at the top. */
.pick__mask {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: rgba(0, 0, 0, 0.45);
}

.pick {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 41;
  display: flex;
  max-height: 80vh;
  flex-direction: column;
  overflow-y: auto;
  border-radius: 20px 20px 0 0;
  color: #202c42;
  background: #ffffff;
}

.pick__head {
  display: flex;
  padding: 14px 16px 4px;
  align-items: center;
}

.pick__titles {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.pick__title {
  font-size: 18px;
  font-weight: 700;
}

.pick__subtitle {
  overflow: hidden;
  color: #627187;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pick__close {
  display: flex;
  width: 44px;
  height: 44px;
  margin: 0 0 0 auto;
  padding: 0;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
}

.pick__close::after,
.pick__way::after {
  border: 0;
}

.pick__ways {
  display: flex;
  padding: 10px 16px calc(16px + env(safe-area-inset-bottom));
  flex-direction: column;
  gap: 10px;
}

.pick__way {
  display: flex;
  margin: 0;
  padding: 14px;
  gap: 12px;
  border: 1.5px solid #e5ebf3;
  border-radius: 12px;
  color: #202c42;
  background: #ffffff;
  font-family: inherit;
  line-height: 1.2;
  text-align: left;
}

.pick__way--first {
  border-color: #ff6a00;
}

.pick__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.pick__name-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pick__name {
  font-size: 16px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.pick__meta {
  color: #627187;
  font-size: 12px;
}
</style>
