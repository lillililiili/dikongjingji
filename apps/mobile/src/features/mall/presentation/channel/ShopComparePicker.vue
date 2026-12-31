<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { MAX_COMPARE_ITEMS, useCompareSelection } from '@/features/favorite/application/compare-selection'
import { loadCompareProducts } from '@/features/favorite/application/compare-load'
import { formatComparePrice } from '@/features/favorite/application/compare-table'
import { buildMallCompareUrl } from '@/features/favorite/navigation/favorite-routes'
import { mallApi } from '../../data/mall-api-client'
import { formatMallCardPrice, MALL_CATEGORY_LABELS } from '../shared/mall-format'
import type { MallCategory, MallProductCard, MallProductDetail, MallShelf } from '../../domain/mall'

const props = defineProps<{
  cityCode: string
  anchor?: MallProductDetail
  shelf?: MallShelf
  initialCategory?: MallCategory | null
}>()
const emit = defineEmits<{ close: [] }>()
const compare = useCompareSelection()
const categories: MallCategory[] = ['DRONE', 'ROBOT', 'PARTS', 'RENTAL']
const category = ref<MallCategory>(props.anchor?.category ?? compare.picks[0]?.category ?? props.initialCategory ?? 'DRONE')
const status = ref<'loading' | 'ready' | 'error'>('loading')
const busy = ref(false)
const more = ref(false)
const retryMore = ref(false)
const message = ref('')
const selected = ref<string[]>([])
type Option = Pick<MallProductCard, 'productId' | 'coverImage' | 'name'> & { price: string }
const items = ref<Option[]>([])
const count = computed(() => selected.value.length)
const canStart = computed(() => count.value >= 2 && (!props.anchor || selected.value.includes(props.anchor.productId)))
const replacing = computed(() => compare.picks.some(pick => pick.category !== category.value))
let revision = 0
let page = 0

function option(item: MallProductDetail | MallProductCard): Option {
  if ('offers' in item) return { ...item, price: formatComparePrice(item) }
  const price = formatMallCardPrice(item)
  return { ...item, price: price.amount + price.unit + price.from }
}

async function load(append = false) {
  if (append && (busy.value || !more.value)) return
  const seq = ++revision
  const city = props.cityCode
  const kind = category.value
  const next = append ? page + 1 : 1
  if (!append) {
    page = 0
    status.value = 'loading'
    message.value = ''
    items.value = []
    selected.value = []
  }
  busy.value = true
  retryMore.value = false
  try {
    const result = await mallApi.loadProducts({ cityCode: city, category: kind, shelf: props.shelf, sort: 'DEFAULT' }, next, 20)
    if (seq !== revision) return
    const rows = new Map(items.value.map(item => [item.productId, item]))
    const cards = result.items.filter(card => card.category === kind).map(option)
    if (!append) {
      // Load just the pinned picks outside page one. Ordinary browsing never fetches per-card details.
      const anchor = props.anchor
      const ids = compare.picks.filter(pick => pick.category === kind).map(pick => pick.productId)
      const wanted = [...new Set(anchor ? [anchor.productId, ...ids] : ids)]
      const offPage = wanted.filter(id => id !== anchor?.productId && !cards.some(card => card.productId === id))
      const check = await loadCompareProducts(offPage, city, (id, code) => mallApi.loadProduct(id, code))
      if (seq !== revision) return
      const valid = check.products.filter(item => item.category === kind)
      const candidates = [...(anchor ? [option(anchor)] : []), ...cards, ...valid.map(option)]
      for (const id of wanted) {
        const entry = candidates.find(item => item.productId === id)
        if (entry) rows.set(id, entry)
        else {
          compare.remove(id)
          message.value = '已移除当前城市不可对比的商品'
        }
      }
      selected.value = [...rows.keys()]
      if (anchor && selected.value.length > MAX_COMPARE_ITEMS) {
        selected.value = selected.value.filter(id => id !== anchor.productId)
        message.value = '已选 3 款，请先取消一款再加入当前商品'
      }
    }
    for (const item of cards) if (!rows.has(item.productId)) rows.set(item.productId, item)
    items.value = [...rows.values()]
    page = next
    more.value = result.hasMore && result.items.length > 0
    status.value = 'ready'
  } catch {
    if (seq !== revision) return
    if (append) retryMore.value = true
    else status.value = 'error'
  } finally {
    if (seq === revision) busy.value = false
  }
}

watch([() => props.cityCode, category, () => props.shelf], () => { void load() }, { immediate: true })
onBeforeUnmount(() => { revision++ })
function toggle(id: string) {
  if (props.anchor?.productId === id && selected.value.includes(id)) return
  if (selected.value.includes(id)) selected.value = selected.value.filter(value => value !== id)
  else if (count.value < MAX_COMPARE_ITEMS) selected.value.push(id)
  else uni.showToast({ title: '最多对比 3 款，请先取消一款', icon: 'none' })
  if (props.anchor && count.value < MAX_COMPARE_ITEMS && !selected.value.includes(props.anchor.productId)) {
    selected.value.unshift(props.anchor.productId)
    message.value = ''
  }
}
function open() {
  if (!canStart.value) return
  compare.clear()
  selected.value.forEach(productId => compare.toggle({ productId, category: category.value }))
  emit('close')
  uni.navigateTo({ url: buildMallCompareUrl(selected.value, props.cityCode) })
}
</script>

<template>
  <view class="picker-mask" role="dialog" aria-label="选择对比商品" data-testid="shop-compare-picker" @click.self="emit('close')">
    <view class="picker">
      <view class="heading"><text>选择对比商品</text>
        <button aria-label="关闭" data-testid="compare-picker-close" @click="emit('close')"><LineIcon name="close" :size="20"/></button>
      </view>
      <text class="hint">选择 2–3 款同类商品，逐项比较参数与供货方式</text>
      <view v-if="!anchor" class="choices">
        <button v-for="code in categories" :key="code" :aria-pressed="category===code" :class="{chosen:category===code}" @click="category=code">{{ MALL_CATEGORY_LABELS[code] }}</button>
      </view>
      <text v-if="message || replacing" class="hint" role="status">{{ message || '开始对比时将替换之前选择的其他类目商品' }}</text>
      <scroll-view scroll-y class="options" :key="category"
        :style="{ height: 'min(45vh,' + Math.min(410,Math.max(148,items.length * 82 + 16)) + 'px)' }" @scrolltolower="!retryMore && load(true)">
        <view v-if="status === 'loading'" class="empty">正在读取商品…</view>
        <button v-else-if="status === 'error'" class="empty" @click="load()">商品读取失败，点此重试</button>
        <template v-else>
          <button v-for="item in items" :key="item.productId" class="option" :data-testid="'picker-product-'+item.productId"
            :aria-pressed="selected.includes(item.productId)" @click="toggle(item.productId)">
            <image v-if="item.coverImage" :src="item.coverImage.url" mode="aspectFill" lazy-load/>
            <view class="item"><text>{{ item.name }}</text><text class="price">{{ item.price }}</text></view>
            <text v-if="anchor?.productId === item.productId" class="picked">当前</text>
            <view class="tick" :class="{checked:selected.includes(item.productId)}">
              <LineIcon v-if="selected.includes(item.productId)" name="check" color="#fff" :size="14" :stroke-width="3"/>
            </view>
          </button>
          <button v-if="more" class="empty" :disabled="busy" @click="load(true)">{{busy ? '正在加载…' : retryMore ? '加载失败，点此重试' : '加载更多商品'}}</button>
          <view v-else-if="items.length < 2" class="empty">当前城市暂时没有其他可对比的同类商品</view>
        </template>
      </scroll-view>
      <button class="primary" data-testid="compare-picker-start" :disabled="!canStart" @click="open">开始对比（{{ count }}/{{ MAX_COMPARE_ITEMS }}）</button>
    </view>
  </view>
</template>
<style scoped>
.picker-mask { position:fixed; inset:0; z-index:10000; display:flex; align-items:flex-end; background:rgba(16,18,22,.48); color:#17191d; }
.picker { width:100%; display:flex; flex-direction:column; padding:16px 18px calc(16px + env(safe-area-inset-bottom)); box-sizing:border-box; background:#fff; border-radius:24px 24px 0 0; animation:up .18s ease-out }
@keyframes up {from {transform:translateY(20px)}}
button { display:flex; align-items:center; justify-content:center; margin:0; padding:0; border:0; line-height:1.4; font:inherit; color:inherit; background:none }
button::after {border:0}
.heading {display:flex; justify-content:space-between; align-items:center; font-size:20px; font-weight:700}
.heading button {width:36px; height:36px; border-radius:50%; background:#f5f6f8}
.hint {font-size:13px; color:#697180; margin-top:6px}
.choices {display:flex; gap:6px; flex-wrap:wrap; margin-top:14px}
.choices button {padding:8px 11px; border-radius:20px; background:#f5f6f8; font-size:13px}
.choices .chosen {background:#17191d; color:white}
.options {height:min(45vh,410px); overscroll-behavior:contain; margin:16px 0; font-size:14px}
.option {box-sizing:border-box;width:100%; min-height:76px; gap:12px; text-align:left; border-bottom:1px solid #eff1f4; padding:8px 0}
.option image {width:74px; height:56px; border-radius:9px}
.item {display:flex; flex:1; min-width:0; overflow-wrap:anywhere; flex-direction:column; gap:4px; font-size:15px; font-weight:600}
.price {font-size:13px; font-weight:500; color:#697180}
.picked {font-size:12px; color:#697180}
.tick {display:flex; align-items:center; justify-content:center; width:20px; height:20px; border:1px solid #cdd0d6; border-radius:50%}
.checked {border-color:#ff6a00; background:#ff6a00}
.primary {height:48px; border-radius:24px; color:white; background:#ff6a00; font-weight:600; font-size:16px}
.primary[disabled] {background:#eee; color:#9097a2}
@media (prefers-reduced-motion:reduce) { .picker {animation:none} }
.empty { display:flex; justify-content:center; padding:20px 0; color:#637083; width:100%; text-align:center }
.option image,.tick { flex-shrink:0 }
@media (max-height:500px) { .options { height:32vh !important } .picker { padding-top:8px } .hint:not([role]) {display:none} }
</style>
