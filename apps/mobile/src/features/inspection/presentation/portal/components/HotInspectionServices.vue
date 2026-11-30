<script setup lang="ts">
import { ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'

import type { InspectionPortalHotService } from '../../../domain/inspection-portal-content'
import InspectionServicePrice from '../../shared/InspectionServicePrice.vue'

defineProps<{
  services: readonly InspectionPortalHotService[]
}>()

defineEmits<{
  select: [service: InspectionPortalHotService]
  viewAll: []
}>()

const failedImageIds = ref<ReadonlySet<string>>(new Set())

function handleImageError(serviceId: string): void {
  failedImageIds.value = new Set([
    ...failedImageIds.value,
    serviceId,
  ])
}

function hasUsableImage(service: InspectionPortalHotService): boolean {
  return Boolean(service.imageUrl) &&
    !failedImageIds.value.has(service.id)
}
</script>

<template>
  <view v-if="services.length" class="hot-services">
    <view class="hot-services__heading">
      <view class="hot-services__title-row">
        <text class="hot-services__title">热门巡检服务</text>
        <UniIcons type="fire-filled" size="14" color="#ff5a00" />
        <text class="hot-services__meta">专业服务 · 安全可靠</text>
      </view>
      <button
        class="hot-services__all"
        data-testid="portal-view-all"
        @click="$emit('viewAll')"
      >
        查看全部
        <UniIcons type="right" size="12" color="#666b73" />
      </button>
    </view>

    <scroll-view
      class="hot-services__scroll"
      scroll-x
      :show-scrollbar="false"
    >
      <view class="hot-services__track">
        <button
          v-for="service in services"
          :key="service.id"
          class="hot-service-card"
          @click="$emit('select', service)"
        >
          <image
            v-if="hasUsableImage(service)"
            class="hot-service-card__visual"
            :src="service.imageUrl ?? ''"
            mode="aspectFill"
            lazy-load
            :aria-label="service.title"
            @error="handleImageError(service.id)"
          />
          <view
            v-else
            class="hot-service-card__placeholder"
            aria-label="服务图片暂不可用"
          >
            <UniIcons type="image" size="30" color="#8ea4b9" />
            <text>巡检服务</text>
          </view>
          <view class="hot-service-card__body">
            <text class="hot-service-card__title">{{ service.title }}</text>
            <text class="hot-service-card__tag">{{ service.tag }}</text>
            <InspectionServicePrice
              v-if="service.price"
              :price="service.price"
            />
            <view
              v-if="service.rating || service.servedCountLabel"
              class="hot-service-card__stats"
            >
              <view v-if="service.rating" class="hot-service-card__rating">
                <UniIcons type="star-filled" size="10" color="#ffad00" />
                <text>{{ service.rating }}</text>
              </view>
              <text v-if="service.servedCountLabel">
                {{ service.servedCountLabel }}
              </text>
            </view>
          </view>
        </button>
      </view>
    </scroll-view>
  </view>
</template>

<style scoped>
.hot-services {
  padding:
    clamp(7px, 1.4vw, 8px)
    clamp(7px, 1.9vw, 11px)
    clamp(8px, 1.7vw, 10px);
  border: 1px solid #ebedf0;
  border-radius: clamp(11px, 2.8vw, 17px);
  background: #ffffff;
}

.hot-services__heading {
  display: flex;
  min-height: clamp(24px, 5.4vw, 32px);
  padding:
    0
    clamp(2px, 0.5vw, 3px)
    clamp(7px, 1.2vw, 7px);
  align-items: center;
  justify-content: space-between;
  gap: clamp(8px, 2.1vw, 13px);
}

.hot-services__title-row {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: clamp(6px, 1.6vw, 10px);
}

.hot-services__title {
  color: #191919;
  font-size: clamp(15px, 3.4vw, 20px);
  font-weight: 750;
  white-space: nowrap;
}

.hot-services__meta {
  overflow: hidden;
  color: #969ba3;
  font-size: clamp(9px, 2.4vw, 14px);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hot-services__all {
  display: flex;
  min-width: clamp(58px, 15.5vw, 93px);
  min-height: 44px;
  padding: 0;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  border: 0;
  color: #666b73;
  background: transparent;
  font-size: clamp(10px, 2.6vw, 15px);
  line-height: 1;
}

.hot-services__all::after,
.hot-service-card::after {
  border: 0;
}

.hot-services__scroll {
  width: 100%;
}

.hot-services__track {
  display: flex;
  width: max-content;
  padding: 1px 2px 3px;
  gap: clamp(6px, 1.6vw, 10px);
}

.hot-service-card {
  width: clamp(152px, 44vw, 180px);
  min-width: 152px;
  flex: 0 0 clamp(152px, 44vw, 180px);
  overflow: hidden;
  padding: 0;
  border: 1px solid #edf0f3;
  border-radius: clamp(7px, 1.9vw, 11px);
  background: #ffffff;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
  line-height: 1.2;
  text-align: left;
}

.hot-service-card__visual,
.hot-service-card__placeholder {
  display: block;
  width: 100%;
  height: clamp(114px, 33vw, 135px);
}

.hot-service-card__placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  color: #607488;
  background: linear-gradient(135deg, #edf5fb, #dceaf4);
  font-size: 12px;
}

.hot-service-card__body {
  display: flex;
  min-height: 104px;
  padding:
    clamp(5px, 1.3vw, 8px)
    clamp(5px, 1.3vw, 8px)
    clamp(6px, 1.6vw, 10px);
  flex-direction: column;
  box-sizing: border-box;
}

.hot-service-card__title {
  display: -webkit-box;
  overflow: hidden;
  color: #20242a;
  font-size: clamp(13px, 3.4vw, 16px);
  font-weight: 700;
  line-height: 1.35;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.hot-service-card__tag {
  display: inline-block;
  max-width: 100%;
  align-self: flex-start;
  margin-top: clamp(3px, 0.8vw, 5px);
  overflow: hidden;
  padding:
    clamp(1px, 0.3vw, 2px)
    clamp(4px, 1.1vw, 7px);
  border: 0.5px solid #7eb2ff;
  border-radius: clamp(3px, 0.8vw, 5px);
  color: #347dd9;
  font-size: clamp(10px, 2.4vw, 11px);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hot-service-card :deep(.inspection-price) {
  margin-top: clamp(5px, 1.3vw, 8px);
}

.hot-service-card__stats {
  display: flex;
  margin-top: auto;
  justify-content: space-between;
  gap: 2px;
  color: #969ba3;
  font-size: 10px;
  white-space: nowrap;
}

.hot-service-card__rating {
  display: flex;
  align-items: center;
  gap: 1px;
  color: #7d838c;
}

@media (max-width: 359px) {
  .hot-services {
    padding-right: 5px;
    padding-left: 5px;
  }

  .hot-services__track {
    gap: 7px;
  }
}
</style>
