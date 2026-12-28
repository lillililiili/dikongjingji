<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'

import type { DeliveryMode } from '../../domain/cart'
import { COURSE_PREVIEW_ENABLED } from '@/features/course/application/course-preview'
import type { MallOffer, MallSku } from '../../domain/mall'
import { formatMallAmount } from '../shared/mall-format'
import { useBuyDelivery, type MallBuyDeliveryLoader } from './buy-delivery'
import {
  BUY_SKU_STATE_TEXT,
  buyMerchantLine,
  buyQuantityLimit,
  buySkuRows,
  clampBuyQuantity,
  type BuySkuRow,
} from './buy-skus'

// 规格与数量 (prototype board PdSku). The specs are every active spec of the product (catalog 1.3.0
// skus) with the chosen merchant's price on the right; a spec it does not sell, or has sold out, is
// greyed and cannot be chosen. Picking a spec switches to that merchant's offer of it: the page owns
// the choice (pick), so 已选 and the merchant rows follow. Without spec information only the chosen
// offer's own spec shows, as before. The delivery cards and the 运费 line come from the confirm
// page's preview of this offer (the host reads it for a signed-in customer); a guest sees the
// merchant's shipping note instead, and the confirm page asks again either way.

const props = withDefaults(
  defineProps<{
    intent: 'ADD_TO_CART' | 'BUY_NOW' | 'CHOOSE'
    offer: MallOffer
    offers?: readonly MallOffer[]
    skus?: readonly MallSku[]
    cityName?: string | null
    coverUrl: string | null
    busy: boolean
    initialQuantity?: number
    loadDelivery?: MallBuyDeliveryLoader | null
  }>(),
  { offers: () => [], skus: () => [], cityName: null, initialQuantity: 1, loadDelivery: null },
)

const emit = defineEmits<{
  close: []
  // Another spec of the same merchant: the offer to switch to.
  pick: [offerId: string]
  quantity: [quantity: number]
  addToCart: [offerId: string, quantity: number]
  buyNow: [offerId: string, quantity: number, delivery: DeliveryMode | null]
  // 10 件以上: ask the merchant about a bulk purchase.
  bulkInquiry: [quantity: number]
}>()

// The board suggests an enterprise inquiry from 10 pieces on.
const BULK_QUANTITY = 10
const DELIVERY_LABELS: Record<DeliveryMode, string> = { EXPRESS: '快递配送', PICKUP: '到店自提' }

const quantity = ref(clampBuyQuantity(props.initialQuantity, props.offer))
const { delivery, chosenMode, pending, failed, refresh } = useBuyDelivery(props.loadDelivery)

const skuRows = computed(() => buySkuRows(props.skus, props.offers, props.offer))
const limit = computed(() => buyQuantityLimit(props.offer))
const soldOut = computed(() => props.offer.stockQuantity === 0)
const merchantLine = computed(() => buyMerchantLine(props.offer, props.cityName))
const goodsMinor = computed(() => (!pending.value ? delivery.value?.goodsMinor : undefined) ?? (props.offer.amountMinor ?? 0) * quantity.value)
const noDelivery = computed(() => !!delivery.value && !delivery.value.mode)
const amountText = computed(() => {
  if (pending.value) return '核算中…'
  if (failed.value || noDelivery.value || !delivery.value) return ''
  return formatMallAmount(delivery.value.payableMinor)
})

function skuPriceText(row: BuySkuRow): string {
  if (row.state !== 'AVAILABLE') return BUY_SKU_STATE_TEXT[row.state]
  return formatMallAmount(row.offer?.amountMinor ?? 0)
}

function pickSku(row: BuySkuRow): void {
  if (row.state !== 'AVAILABLE' || !row.offer || row.offer.offerId === props.offer.offerId) return
  emit('pick', row.offer.offerId)
}

function refreshDelivery(): void {
  refresh(props.offer.offerId, quantity.value)
}

function step(delta: number): void {
  quantity.value = Math.min(limit.value, Math.max(1, quantity.value + delta))
}

function chooseMode(mode: DeliveryMode): void {
  if (mode === chosenMode.value) return
  refresh(props.offer.offerId, quantity.value, mode)
}

watch(quantity, (value) => {
  emit('quantity', value)
  refresh(props.offer.offerId, value, chosenMode.value, true)
})
// Another spec: its stock may be lower (the quantity is clamped, which reads the delivery again),
// and its price and delivery are read again.
watch(() => props.offer.offerId, () => {
  delivery.value = null
  const kept = clampBuyQuantity(quantity.value, props.offer)
  if (kept !== quantity.value) {
    quantity.value = kept
  } else {
    void refreshDelivery()
  }
})
onMounted(refreshDelivery)
</script>

<template>
  <view class="buy-sheet" data-testid="mall-buy-sheet" @tap="emit('close')">
    <view class="buy-sheet__panel" role="dialog" aria-label="规格与数量" @tap.stop>
      <view class="buy-sheet__head">
        <image v-if="coverUrl" class="buy-sheet__cover" :src="coverUrl" mode="aspectFill" lazy-load />
        <view v-else class="buy-sheet__cover" />
        <view class="buy-sheet__price-block">
          <text class="buy-sheet__price" data-testid="mall-buy-price">{{ formatMallAmount(offer.amountMinor ?? 0) }}</text>
          <text class="buy-sheet__merchant" data-testid="mall-buy-merchant">{{ merchantLine }}</text>
        </view>
        <button class="buy-sheet__close" aria-label="关闭" data-testid="mall-buy-close" @click="emit('close')">
          <LineIcon name="close" :size="20" color="#536178" :stroke-width="2" />
        </button>
      </view>

      <view class="buy-sheet__body">
        <view class="buy-sheet__group">
          <text class="buy-sheet__label">规格</text>
          <view class="buy-sheet__specs" role="radiogroup" aria-label="规格">
            <button
              v-for="row in skuRows"
              :key="row.skuId"
              :class="[
                'buy-sheet__spec',
                {
                  'buy-sheet__spec--on': row.offer?.offerId === offer.offerId,
                  'buy-sheet__spec--off': row.state !== 'AVAILABLE' && row.offer?.offerId !== offer.offerId,
                },
              ]"
              role="radio"
              :aria-checked="row.offer?.offerId === offer.offerId"
              :aria-disabled="row.state !== 'AVAILABLE'"
              :data-testid="`mall-buy-sku-${row.skuId}`"
              :data-state="row.state"
              @click="pickSku(row)"
            >
              <text class="buy-sheet__spec-name">{{ row.name }}</text>
              <text :data-testid="`mall-buy-sku-price-${row.skuId}`">{{ skuPriceText(row) }}</text>
            </button>
          </view>
        </view>

        <view v-if="COURSE_PREVIEW_ENABLED && offer.giftCourses?.length" class="buy-sheet__gifts">
          <text v-for="course in offer.giftCourses" :key="course.courseId">赠《{{ course.title }}》</text>
        </view>

        <view class="buy-sheet__quantity-block">
          <view class="buy-sheet__quantity">
            <text class="buy-sheet__label">数量</text>
            <text class="buy-sheet__bulk-hint">{{ BULK_QUANTITY }} 件以上建议走企业采购询价</text>
            <view class="buy-sheet__stepper">
              <button
                :class="['buy-sheet__step', { 'buy-sheet__step--off': quantity <= 1 }]"
                data-testid="mall-buy-minus"
                aria-label="减少数量"
                :aria-disabled="quantity <= 1"
                @click="step(-1)"
              >
                −
              </button>
              <text class="buy-sheet__qty" data-testid="mall-buy-qty">{{ quantity }}</text>
              <button
                :class="['buy-sheet__step', { 'buy-sheet__step--off': quantity >= limit }]"
                data-testid="mall-buy-plus"
                aria-label="增加数量"
                :aria-disabled="quantity >= limit"
                @click="step(1)"
              >
                +
              </button>
            </view>
          </view>
          <button
            v-if="quantity >= BULK_QUANTITY"
            class="buy-sheet__bulk"
            data-testid="mall-buy-bulk"
            @click="emit('bulkInquiry', quantity)"
          >
            按 {{ quantity }} 件询价 ›
          </button>
        </view>

        <view v-if="delivery && delivery.options.length" class="buy-sheet__group" data-testid="mall-buy-delivery">
          <text class="buy-sheet__label">配送方式</text>
          <view class="buy-sheet__modes" role="radiogroup" aria-label="配送方式">
            <button
              v-for="option in delivery.options"
              :key="option.mode"
              :class="['buy-sheet__mode', { 'buy-sheet__mode--on': option.mode === chosenMode }]"
              role="radio"
              :aria-checked="option.mode === chosenMode"
              :data-testid="`mall-buy-mode-${option.mode.toLowerCase()}`"
              @click="chooseMode(option.mode)"
            >
              <text class="buy-sheet__mode-title">{{ DELIVERY_LABELS[option.mode] }}</text>
              <text v-if="option.note" class="buy-sheet__mode-note">{{ option.note }}</text>
            </button>
          </view>
        </view>
        <view v-else-if="offer.shippingNote" class="buy-sheet__ship">
          <LineIcon name="truck" :size="14" color="#159a70" :stroke-width="2" />
          <text>{{ offer.shippingNote }}</text>
        </view>

        <button v-if="failed" class="buy-sheet__retry" @tap="refreshDelivery">配送核算失败，点此重试</button>
        <text v-else-if="!pending && noDelivery" class="buy-sheet__note">当前规格暂无可用配送方式，请选择其他规格</text>
        <view class="buy-sheet__amount">
          <view class="buy-sheet__amount-row">
            <text class="buy-sheet__amount-label">商品金额</text>
            <text data-testid="mall-buy-amount">{{ formatMallAmount(goodsMinor) }}</text>
          </view>
          <view v-if="delivery" class="buy-sheet__amount-row">
            <text class="buy-sheet__amount-label">运费</text>
            <text data-testid="mall-buy-shipping">{{ pending ? '核算中…' : formatMallAmount(delivery.shippingMinor) }}</text>
          </view>
        </view>
        <text class="buy-sheet__note">换商家会重新计算价格、库存和配送方式；已选规格不存在时提示重新选择。</text>
      </view>

      <view class="buy-sheet__actions">
        <button
          v-if="intent !== 'BUY_NOW'"
          :class="intent === 'ADD_TO_CART' ? 'buy-sheet__buy' : 'buy-sheet__cart'"
          data-testid="mall-buy-add"
          :disabled="busy || soldOut"
          @click="emit('addToCart', offer.offerId, quantity)"
        >
          加入购物车
        </button>
        <button
          v-if="intent !== 'ADD_TO_CART'"
          class="buy-sheet__buy"
          data-testid="mall-buy-now"
          :disabled="busy || soldOut || pending || noDelivery"
          @click="emit('buyNow', offer.offerId, quantity, chosenMode)"
        >
          去确认订单 {{ amountText }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.buy-sheet__retry {
  margin: 0;
  padding: 0 12px;
  line-height: 44px;
  border-radius: 12px;
  color: var(--app-orange-ink);
  background: #fff7ef;
  font-size: 13px;
}
.buy-sheet__retry::after { border: 0; }
.buy-sheet {
  position: fixed;
  z-index: 900;
  inset: 0;
  display: flex;
  align-items: flex-end;
  background: rgba(0, 0, 0, 0.45);
}

button {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: 1.2;
}

button::after {
  border: 0;
}

.buy-sheet__panel {
  display: flex;
  width: 100%;
  flex-direction: column;
  padding-bottom: calc(16px + env(safe-area-inset-bottom));
  border-radius: 20px 20px 0 0;
  color: #202c42;
  background: #ffffff;
}

.buy-sheet__head {
  display: flex;
  padding: 16px 16px 12px;
  gap: 12px;
}

.buy-sheet__cover {
  width: 88px;
  height: 88px;
  flex: none;
  margin-top: -36px;
  border: 3px solid #ffffff;
  border-radius: 10px;
  background: #eef2f8;
}

.buy-sheet__price-block {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.buy-sheet__price {
  color: #e85400;
  font-size: 22px;
  font-weight: 700;
}

.buy-sheet__merchant {
  color: #627187;
  font-size: 12px;
}

.buy-sheet__close {
  display: flex;
  width: 44px;
  height: 44px;
  flex: none;
  margin: -8px -8px 0 0;
  align-items: center;
  justify-content: center;
}

.buy-sheet__body {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 0 16px;
}

.buy-sheet__group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.buy-sheet__label {
  font-size: 15px;
  font-weight: 500;
}

.buy-sheet__specs {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* Board PdSku: chosen #ff6a00 / #fffaf5 / #ba470b; others #e5ebf3 / #fff / #202c42; a spec the
   merchant does not sell or has sold out #e5ebf3 / #f5f7fc / #91a0b4. */
.buy-sheet__spec {
  display: flex;
  width: 100%;
  min-height: 44px;
  padding: 0 12px;
  align-items: center;
  gap: 8px;
  border: 1.5px solid #e5ebf3;
  border-radius: 8px;
  color: #202c42;
  background: #ffffff;
  font-size: 13px;
  text-align: left;
  box-sizing: border-box;
}

.buy-sheet__spec--on {
  border-color: #ff6a00;
  color: #ba470b;
  background: #fffaf5;
}

.buy-sheet__spec--off {
  color: #91a0b4;
  background: #f5f7fc;
}

.buy-sheet__spec-name {
  flex: 1;
  font-size: 14px;
}

.buy-sheet__quantity-block {
  display: flex;
  flex-direction: column;
}

.buy-sheet__quantity {
  display: flex;
  gap: 4px;
  align-items: center;
}

.buy-sheet__bulk-hint {
  min-width: 0;
  margin-left: 8px;
  overflow: hidden;
  color: #738096;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.buy-sheet__bulk {
  align-self: flex-start;
  margin: -2px 0 -10px;
  padding: 10px 0;
  color: #1d63c4;
  font-size: 13px;
  line-height: 16px;
}

.buy-sheet__modes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.buy-sheet__mode {
  display: flex;
  min-width: 0;
  padding: 10px 12px;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  border: 1.5px solid #e5ebf3;
  border-radius: 8px;
  text-align: left;
  box-sizing: border-box;
}

.buy-sheet__mode--on {
  border-color: #ff6a00;
  background: #fffaf5;
}

.buy-sheet__mode-title {
  color: #202c42;
  font-size: 14px;
}

.buy-sheet__mode--on .buy-sheet__mode-title {
  color: #ba470b;
  font-weight: 500;
}

.buy-sheet__mode-note {
  max-width: 100%;
  overflow: hidden;
  color: #627187;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.buy-sheet__stepper {
  display: flex;
  margin-left: auto;
  align-items: center;
  border: 1px solid #e5ebf3;
  border-radius: 8px;
}

.buy-sheet__step {
  width: 44px;
  height: 34px;
  color: #202c42;
  font-size: 18px;
  line-height: 34px;
  text-align: center;
}

.buy-sheet__step--off {
  color: #c9d3e1;
}

.buy-sheet__qty {
  width: 40px;
  border-right: 1px solid #e5ebf3;
  border-left: 1px solid #e5ebf3;
  font-size: 15px;
  line-height: 34px;
  text-align: center;
}

.buy-sheet__ship {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #11804a;
  font-size: 13px;
}

.buy-sheet__amount {
  display: flex;
  padding: 12px;
  flex-direction: column;
  gap: 6px;
  border-radius: 10px;
  background: #f5f7fc;
  font-size: 13px;
}

.buy-sheet__amount-row {
  display: flex;
  justify-content: space-between;
}

.buy-sheet__amount-label {
  color: #627187;
}

.buy-sheet__note {
  color: #627187;
  font-size: 12px;
  line-height: 1.6;
}

.buy-sheet__actions {
  display: flex;
  margin-top: 18px;
  padding: 10px 16px 0;
  gap: 10px;
  border-top: 1px solid #e5ebf3;
}

.buy-sheet__cart,
.buy-sheet__buy {
  height: 46px;
  border-radius: 999px;
  font-size: 15px;
  font-weight: 500;
  line-height: 46px;
  white-space: nowrap;
  box-sizing: border-box;
}

.buy-sheet__cart {
  width: 120px;
  flex: none;
  border: 1px solid #ffb27a;
  color: #ba470b;
  background: #fff0e3;
  font-weight: 400;
  line-height: 44px;
}

.buy-sheet__buy {
  flex: 1;
  color: #ffffff;
  background: #ff6a00;
  box-shadow: var(--app-primary-shadow);
}

.buy-sheet__gifts {
  display: flex;
  flex-direction: column;
  margin-top: 8px;
  color: #ae470d;
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
</style>
