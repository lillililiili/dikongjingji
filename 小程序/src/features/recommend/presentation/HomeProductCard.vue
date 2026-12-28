<script setup lang="ts">
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CompareCheck from '@/features/favorite/presentation/CompareCheck.vue'
import { mallApi } from '@/features/mall/data/mall-api-client'
import { productCaption } from '../application/product-caption'
import type { MallProductCard } from '@/features/mall/domain/mall'
import {
  formatMallCardPrice, formatMallSellers, MALL_BADGE_LABELS, MALL_CATEGORY_LABELS,
} from '@/features/mall/presentation/shared/mall-format'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { useThumbnail } from '@/shared/ui/use-thumbnail'
import type { LineIconName } from '@/shared/ui/line-icons'

const props = defineProps<{
  product: MallProductCard
  compact?: boolean
  cityCode?: string
  active?: boolean
  comparable?: boolean
  picked?: boolean
  blocked?: boolean
}>()
const emit = defineEmits<{ select: []; toggle: [] }>()

// The list only carries price and seller data. Defer optional detail text until a card is visible.
const instance = getCurrentInstance()
const visible = ref(false)
const caption = ref<ReturnType<typeof productCaption>>()
let observer: UniApp.IntersectionObserver | undefined
onMounted(() => {
  if (props.compact || !props.cityCode || typeof uni.createIntersectionObserver !== 'function') return
  observer = uni.createIntersectionObserver(instance?.proxy)
  observer.relativeToViewport().observe('.goods-card', entry => {
    visible.value = entry.intersectionRatio > 0
  })
})
onBeforeUnmount(() => observer?.disconnect())
watch([() => props.product.productId, () => props.cityCode], () => { caption.value = undefined })
watch([visible, () => props.active, () => props.product.productId, () => props.cityCode],
  async ([inView, active, id, city], _, onCleanup) => {
    if (!inView || !active || !city || caption.value) return
    let current = true
    onCleanup(() => { current = false })
    try {
      const detail = await mallApi.loadProduct(id, city)
      if (current && detail.productId === id) caption.value = productCaption(detail)
    } catch {
      // Leave the list data usable. Re-entering the viewport retries the optional caption.
    }
  })
const failedCover = ref(false)
const { thumbnail, retryOriginal } = useThumbnail()
watch(() => props.product.coverImage?.url, () => { failedCover.value = false })
const price = computed(() => formatMallCardPrice(props.product))
const badge = computed(() => {
  if (props.product.experienceBadge) return MALL_BADGE_LABELS[props.product.experienceBadge]
  if (props.product.saleMode === 'INQUIRY') return '可询价'
  if (props.product.saleMode === 'RENT') return '可租赁'
  return ''
})
const icons: Record<MallProductCard['category'], LineIconName> = {
  DRONE: 'drone', ROBOT: 'robot', PARTS: 'box', RENTAL: 'rental', COURSE: 'course',
}
</script>

<template>
  <view role="button"
    class="goods-card" :class="{ 'goods-card--small': compact }"
    :data-testid="`home-${compact ? 'local' : 'feed'}-product-${product.productId}`"
    :aria-label="`${product.name}，${price.amount}${price.unit}${price.from}`" @click="emit('select')"
  >
    <view class="goods-card__picture" :class="{ 'goods-card__picture--picked': picked, 'message-obstacle': compact }">
      <image v-if="product.coverImage && !failedCover" class="goods-card__cover" :src="thumbnail(product.coverImage.url)"
        :alt="product.coverImage.alt || product.name" mode="aspectFill" webp lazy-load @error="failedCover = !retryOriginal(product.coverImage.url)" />
      <view v-else class="goods-card__placeholder" aria-hidden="true">
        <LineIcon :name="icons[product.category]" :size="compact ? 26 : 40" color="#879299" :stroke-width="1.3" />
        <text v-if="!compact">{{ MALL_CATEGORY_LABELS[product.category] }}</text>
      </view>
    </view>
    <view class="goods-card__body message-obstacle">
      <text class="goods-card__name">{{ product.name }}</text>
      <template v-if="!compact">
        <text v-if="caption?.model" class="goods-card__meta">{{ caption.model }}</text>
        <text v-if="caption?.summary" class="goods-card__meta goods-card__summary">{{ caption.summary }}</text>
        <text class="goods-card__meta">{{ badge ? badge + ' · ' : '' }}{{ formatMallSellers(product) }}</text>
      </template>
      <view class="goods-card__footer">
        <view class="goods-card__price">
          <text>{{ price.amount }}</text><text class="goods-card__suffix">{{ price.unit }}{{ price.from }}</text>
        </view>
        <CompareCheck v-if="comparable && !compact" inline :checked="!!picked" :blocked="!!blocked"
          :label="'对比：' + product.name" @toggle="emit('toggle')" />
      </view>
    </view>
  </view>
</template>

<style scoped>
.goods-card {
  display: flex; flex-direction: column; align-items: stretch;
  width: 100%; min-width: 0; height: 100%; margin: 0; padding: 0;
  box-sizing: border-box;
  color: #202321; font-family: inherit; line-height: 1.4; text-align: left;
}
.goods-card::after { border: 0; }
.goods-card:focus-visible { outline: 2px solid #b33e00; outline-offset: -2px; }
.goods-card__picture {
  position: relative; width: 100%; height: 0; padding-top: 81.3%; flex: none;
  border-radius: 14px; overflow: hidden; background: #f5f6f8;
}
/* Draw above the full-bleed image. A negative outline can paint underneath it on WeChat. */
.goods-card__picture--picked::after {
  content: ""; position: absolute; top: 0; right: 0; bottom: 0; left: 0;
  pointer-events: none; border: 2px solid #ff6a00; border-radius: inherit;
}
.goods-card__cover, .goods-card__placeholder {
  position: absolute; inset: 0; width: 100%; height: 100%;
}
.goods-card__placeholder {
  display: flex; align-items: center; justify-content: center; flex-direction: column;
  gap: 8px; color: #67727b; font-size: 12px;
}
.goods-card__body {
  display: flex; flex: 1; flex-direction: column; align-items: flex-start;
  min-width: 0; padding: 10px 2px 0; gap: 4px;
}
.goods-card__name, .goods-card__meta {
  display: block; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.goods-card__name { font-size: 15px; line-height: 1.4; font-weight: 650; }
.goods-card__meta { font-size: 11px; line-height: 1.45; color: #697180; }
.goods-card__summary { color: #49505b; }
.goods-card__footer {
  display: flex; width: 100%; align-items: center; min-height: 32px;
  justify-content: space-between; gap: 4px; margin-top: auto;
}
.goods-card__price {
  min-width: 0; color: #24272e; font-size: 17px; font-weight: 700; line-height: 1.3;
  letter-spacing: -.3px; overflow-wrap: anywhere;
}
.goods-card__suffix { margin-left: 1px; font-size: 11px; font-weight: 500; }
@media (max-width: 350px) {
  .goods-card__price { font-size: 15px; }
  .goods-card__name { font-size: 14px; }
}
.goods-card--small .goods-card__footer { min-height: 0; }
.goods-card--small .goods-card__picture { padding-top: 100%; border-radius: 10px; }
.goods-card--small .goods-card__body { padding: 5px 0 0; gap: 2px; }
.goods-card--small .goods-card__name {
  display: block; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 11px; font-weight: 500;
}
.goods-card--small .goods-card__price { font-size: clamp(12px, 3.4vw, 16px); }
.goods-card--small .goods-card__suffix { font-size: 9px; }
</style>
