<script setup lang="ts">
import { selectionBrief } from '@/features/mall/application/product-selection'
import { computed, ref, watch } from 'vue'
import type { MallProductCard } from '@/features/mall/domain/mall'
import {
  formatMallCardPrice, formatMallSellers, MALL_BADGE_LABELS, MALL_CATEGORY_LABELS,
} from '@/features/mall/presentation/shared/mall-format'
import LineIcon from '@/shared/ui/LineIcon.vue'
import type { LineIconName } from '@/shared/ui/line-icons'

const props = defineProps<{ product: MallProductCard; compact?: boolean; comparable?: boolean; picked?: boolean }>()
const brief = computed(() => props.compact ? '' : selectionBrief(props.product))
const emit = defineEmits<{ select: []; compare: [] }>()
const failedCover = ref(false)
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
  <view role="link" tabindex="0" @keydown.enter.self="emit('select')"
    class="goods-card" :class="{ 'goods-card--small': compact, 'goods-card--picked': picked }"
    :data-testid="`home-${compact ? 'local' : 'feed'}-product-${product.productId}`"
    :aria-label="`${product.name}，${price.amount}${price.unit}${price.from}`" @click="emit('select')"
  >
    <view class="goods-card__picture" :class="`goods-card__picture--${product.category.toLowerCase()}`">
      <image v-if="product.coverImage && !failedCover" class="goods-card__cover" :src="product.coverImage.url"
        :alt="product.coverImage.alt || product.name" mode="aspectFill" lazy-load @error="failedCover = true" />
      <view v-else class="goods-card__placeholder" aria-hidden="true">
        <LineIcon :name="icons[product.category]" :size="compact ? 26 : 40" color="#879299" :stroke-width="1.3" />
        <text v-if="!compact">{{ MALL_CATEGORY_LABELS[product.category] }}</text>
      </view>
    </view>
    <view class="goods-card__body">
      <text class="goods-card__name">{{ product.name }}</text>
      <text v-if="brief" class="goods-card__brief">{{ brief }}</text>
        <text v-if="badge && !compact" class="goods-card__badge">{{ badge }}</text>
      <view class="goods-card__footer">
        <view class="goods-card__price">
          <text>{{ price.amount }}</text><text class="goods-card__suffix">{{ price.unit }}{{ price.from }}</text>
        </view>
        <button v-if="comparable" class="goods-card__compare" data-testid="feed-add-compare"
          :aria-label="(picked ? '取消对比' : '加入对比') + product.name" :aria-pressed="!!picked" @click.stop="emit('compare')">
          {{picked ? '已选' : '+ 对比'}}
        </button>
        <text v-if="!compact" class="goods-card__sellers">{{ formatMallSellers(product) }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.goods-card {
  display: flex; flex-direction: column; align-items: stretch;
  width: 100%; min-width: 0; height: 100%; margin: 0; padding: 0;
  overflow: hidden; border: 0; border-radius: 14px; background: #fff;
  color: #202321; font-family: inherit; line-height: 1.4; text-align: left;
}
.goods-card { cursor: pointer; box-sizing: border-box; }
.goods-card--picked { box-shadow: inset 0 0 0 2px #ec600c; }
.goods-card__compare {
  flex: none; padding: 0 8px; margin: 0; height: 32px; font-size: 12px; font-weight: 600;
  line-height: 32px; border-radius: 18px; color: #a03b08; background: #fff1e7;
}
.goods-card__compare::after { border: 0; }
.goods-card--picked .goods-card__compare { color: white; background: #bb4300; }
.goods-card__compare + .goods-card__sellers { flex-basis: 100%; }
.goods-card:focus-visible { outline: 2px solid #b33e00; outline-offset: -2px; }
.goods-card__picture {
  position: relative; width: 100%; height: 0; padding-top: 87%;
  overflow: hidden; background: #eaf0f1;
}
.goods-card__picture--robot { background: #eeedf4; }
.goods-card__picture--drone { background: #e9eff4; }
.goods-card__picture--parts { background: #f1eee8; }
.goods-card__cover, .goods-card__placeholder {
  position: absolute; inset: 0; width: 100%; height: 100%;
}
.goods-card__placeholder {
  display: flex; align-items: center; justify-content: center; flex-direction: column;
  gap: 8px; color: #67727b; font-size: 12px;
}
.goods-card__body {
  display: flex; flex: 1; flex-direction: column; align-items: flex-start;
  padding: 9px 9px 11px; gap: 7px;
}
.goods-card__name {
  display: -webkit-box; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  font-size: 15px; line-height: 1.4; font-weight: 700; overflow-wrap: anywhere;
}
.goods-card__badge {
  padding: 1px 4px; border-radius: 4px; border: 1px solid #efd3bd;
  color: #994718; font-size: 10px; line-height: 1.45;
}
.goods-card__footer {
  display: flex; width: 100%; flex-wrap: wrap; align-items: baseline;
  justify-content: space-between; gap: 1px 5px; margin-top: auto;
}
.goods-card__price {
  color: #cd4219; font-size: 19px; font-weight: 750; line-height: 1.3; overflow-wrap: anywhere;
}
.goods-card__suffix { margin-left: 1px; font-size: 11px; font-weight: 500; }
.goods-card__sellers { color: #747b83; font-size: 10px; }
.goods-card--small { border-radius: 9px; }
.goods-card--small .goods-card__picture { padding-top: 100%; border-radius: 11px; overflow: hidden; }
.goods-card--small .goods-card__body { padding: 6px 0; gap: 2px; }
.goods-card--small .goods-card__name {
  width: 100%; font-size: 12px; font-weight: 600;
}
.goods-card--small .goods-card__price { font-size: clamp(12px, 3.4vw, 16px); }
.goods-card--small .goods-card__suffix { font-size: 9px; }
.goods-card__brief {
  color: #626e80; font-size: 12px; line-height: 1.5; margin: 3px 0;
  display: -webkit-box; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere;
}
</style>
