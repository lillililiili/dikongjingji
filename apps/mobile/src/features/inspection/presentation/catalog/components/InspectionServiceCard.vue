<script setup lang="ts">
import { ref, watch } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'

import {
  createServiceIntent,
  type ServiceIntent,
} from '../../../application/catalog/inspection-service-intent'
import InspectionServicePrice from '../../shared/InspectionServicePrice.vue'
import type { InspectionCatalogService } from '../model/inspection-catalog'

const props = defineProps<{
  service: InspectionCatalogService
  serviceActionsEnabled: boolean
}>()

const emit = defineEmits<{
  intent: [intent: ServiceIntent]
}>()

const imageFailed = ref(false)

watch(
  () => props.service.imageUrl,
  () => {
    imageFailed.value = false
  },
)

function emitOpenDetail(): void {
  if (!props.serviceActionsEnabled) {
    return
  }

  emit(
    'intent',
    createServiceIntent('OPEN_DETAIL', props.service.id),
  )
}
</script>

<template>
  <article
    class="inspection-card"
    :data-testid="`catalog-service-${service.id}`"
    :class="{
      'inspection-card--interactive': serviceActionsEnabled,
    }"
    :role="serviceActionsEnabled ? 'button' : undefined"
    :tabindex="serviceActionsEnabled ? 0 : undefined"
    :aria-label="
      serviceActionsEnabled
        ? `${service.title}，查看详情`
        : service.title
    "
    @click="emitOpenDetail"
    @keydown.enter.prevent="emitOpenDetail"
    @keydown.space.prevent="emitOpenDetail"
  >
    <view class="inspection-card__media">
      <image
        v-if="service.imageUrl && !imageFailed"
        class="inspection-card__image"
        :src="service.imageUrl"
        mode="aspectFill"
        :style="{ objectPosition: service.imagePosition ?? '50% 50%' }"
        lazy-load
        @error="imageFailed = true"
      />
      <view
        v-else
        class="inspection-card__image-fallback"
        aria-label="服务图片暂不可用"
      >
        <UniIcons type="image" size="24" color="#aeb4bc" />
        <text>图片暂不可用</text>
      </view>
      <text
        class="inspection-card__category"
        :style="{
          backgroundColor: service.categoryColor ?? '#20bf76',
        }"
      >
        {{ service.categoryLabel }}
      </text>
      <text
        v-if="service.badgeLabel"
        class="inspection-card__badge"
      >
        {{ service.badgeLabel }}
      </text>
    </view>

    <view class="inspection-card__body">
      <view class="inspection-card__copy">
        <text class="inspection-card__title">{{ service.title }}</text>
        <text class="inspection-card__description">
          {{ service.description }}
        </text>
        <view class="inspection-card__tags">
          <text
            v-for="tag in service.tags.slice(0, 3)"
            :key="tag"
            class="inspection-card__tag"
          >
            {{ tag }}
          </text>
        </view>
      </view>

      <view class="inspection-card__footer">
        <view class="inspection-card__commercial">
          <InspectionServicePrice :price="service.price" />
          <view
            v-if="
              service.rating !== undefined ||
              service.servedCountLabel
            "
            class="inspection-card__stats"
          >
            <template v-if="service.rating !== undefined">
              <UniIcons
                type="star-filled"
                size="11"
                color="#ffad00"
              />
              <text>{{ service.rating.toFixed(1) }}</text>
            </template>
            <text v-if="service.servedCountLabel">
              {{ service.servedCountLabel }}
            </text>
          </view>
        </view>
        <button
          v-if="serviceActionsEnabled"
          class="inspection-card__action"
          @click.stop="emitOpenDetail"
        >
          <text class="inspection-card__action-label">详情</text>
        </button>
      </view>
    </view>
  </article>
</template>

<style scoped>
.inspection-card {
  display: grid;
  overflow: hidden;
  min-height: 104px;
  grid-template-columns:
    clamp(112px, 34vw, 142px)
    minmax(0, 1fr);
  border: 1px solid #eceef1;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 3px 12px rgba(31, 35, 40, 0.045);
}

.inspection-card--interactive {
  cursor: pointer;
}

.inspection-card__media {
  position: relative;
  overflow: hidden;
  min-height: 104px;
  background: #eef1f3;
}

.inspection-card__image {
  display: block;
  width: 100%;
  height: 100%;
}

.inspection-card__image-fallback {
  display: flex;
  width: 100%;
  height: 100%;
  min-height: 104px;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 4px;
  color: #8c929a;
  background: #eef1f3;
  font-size: 10px;
}

.inspection-card__category,
.inspection-card__badge {
  position: absolute;
  z-index: 1;
  top: 5px;
  min-height: 20px;
  padding: 0 7px;
  border-radius: 0 10px 10px 0;
  color: #ffffff;
  font-size: 10px;
  font-weight: 700;
  line-height: 20px;
  box-sizing: border-box;
}

.inspection-card__category {
  left: 0;
  background: #1fc277;
}

.inspection-card__badge {
  right: 0;
  border-radius: 10px 0 0 10px;
  background: #ff6a00;
}

.inspection-card__body {
  display: flex;
  min-width: 0;
  min-height: 104px;
  padding: 8px 8px 7px 9px;
  flex-direction: column;
  justify-content: space-between;
  box-sizing: border-box;
}

.inspection-card__copy {
  min-width: 0;
}

.inspection-card__title {
  display: block;
  overflow: hidden;
  color: #1d2025;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.32;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inspection-card__description {
  display: block;
  overflow: hidden;
  margin-top: 1px;
  color: #727881;
  font-size: 11px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inspection-card__tags {
  display: flex;
  overflow: hidden;
  margin-top: 3px;
  gap: 3px;
}

.inspection-card__tag {
  overflow: hidden;
  min-width: 0;
  padding: 2px 4px;
  border: 1px solid #cbeedc;
  border-radius: 5px;
  color: #27aa69;
  background: #f4fcf8;
  font-size: 10px;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inspection-card__footer {
  display: grid;
  min-width: 0;
  margin-top: 3px;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 5px;
}

.inspection-card__commercial {
  display: flex;
  overflow: hidden;
  min-width: 0;
  align-items: center;
  gap: 7px;
}

.inspection-card__stats {
  display: flex;
  overflow: hidden;
  min-width: 0;
  min-height: 12px;
  margin-top: 1px;
  align-items: center;
  gap: 3px;
  color: #8e949c;
  font-size: 10px;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inspection-card__action {
  position: relative;
  display: flex;
  min-width: 64px;
  height: 44px;
  padding: 0;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
}

.inspection-card__action::after {
  border: 0;
}

.inspection-card__action-label {
  min-width: 60px;
  height: 30px;
  padding: 0 10px;
  border-radius: 16px;
  color: #ffffff;
  background: #ff5a00;
  font-size: 12px;
  font-weight: 650;
  line-height: 30px;
  box-sizing: border-box;
}

@media (min-width: 410px) {
  .inspection-card__body {
    min-height: 96px;
    padding: 7px 9px 6px 9px;
  }

  .inspection-card__title {
    font-size: 15px;
  }

  .inspection-card__description {
    font-size: 10px;
  }

  .inspection-card__tag {
    padding: 2px 5px;
    font-size: 9px;
  }
}
</style>
