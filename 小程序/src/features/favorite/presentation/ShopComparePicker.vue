<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { mallApi } from '@/features/mall/data/mall-api-client'
import type { MallProductCard, MallProductDetail } from '@/features/mall/domain/mall'
import { MAX_COMPARE_ITEMS, type ComparePick } from '../application/compare-selection'
import { MALL_CATEGORY_LABELS } from '@/features/mall/presentation/shared/mall-format'

type Choice = Pick<MallProductCard, 'productId' | 'category' | 'name' | 'coverImage'>
const props = defineProps<{
  cityCode: string
  products?: MallProductDetail[]
  seed?: ComparePick
  nationwide?: boolean
}>()
const emit = defineEmits<{ close: []; apply: [ids: string[], picks: ComparePick[]] }>()
const selected = ref<Choice[]>([...(props.products ?? [])])
const picks = computed(() => selected.value.map(p => p.productId))
const category = computed(() => selected.value[0]?.category ?? null)
const cards = ref<Choice[]>([])
const choices = computed(() => [...selected.value, ...cards.value.filter(c => !picks.value.includes(c.productId))])
const busy = ref(false)
const failed = ref(false)
const more = ref(true)
let page = 1
let revision = 0
let seed = props.seed

async function load(reset = false) {
  if (reset) {
    page = 1
    cards.value = []
    more.value = true
  } else if (!more.value || busy.value) return
  const request = ++revision
  busy.value = true
  failed.value = false
  try {
    if (seed) {
      try {
        const item = await mallApi.loadProduct(seed.productId, props.cityCode)
        if (request !== revision) return
        selected.value = [item]
      } catch {
        uni.showToast({ title: '已选商品暂不可用，请重新选择', icon: 'none' })
      }
      seed = undefined
    }
    const result = await mallApi.loadProducts({
      category: category.value, cityCode: props.cityCode, sort: 'DEFAULT', shelf: props.nationwide ? 'NATIONWIDE' : 'CITY',
    }, page, 16)
    if (request !== revision) return
    const used = new Set(cards.value.map(item => item.productId))
    for (const item of result.items) {
      if ((!category.value || item.category === category.value) && !used.has(item.productId)) {
        cards.value.push(item)
        used.add(item.productId)
      }
    }
    more.value = result.hasMore && result.items.length > 0
    page++
  } catch { if (request === revision) failed.value = true }
  finally { if (request === revision) busy.value = false }
}
function toggle(item: Choice) {
  const before = category.value
  const index = picks.value.indexOf(item.productId)
  if (index >= 0) selected.value.splice(index, 1)
  else if (before && item.category !== before) return
  else if (picks.value.length < MAX_COMPARE_ITEMS) selected.value.push(item)
  else uni.showToast({ title: '最多对比三款，请先取消一款', icon: 'none' })
  if (before !== category.value) void load(true)
}
function apply() {
  if (picks.value.length < 2) return
  emit('apply', picks.value.slice(), selected.value.map(({ productId, category }) => ({ productId, category })))
}
onMounted(() => { void load() })
</script>

<template>
  <view class="picker-mask" @tap="emit('close')">
    <view class="picker-sheet" role="dialog" aria-label="选择对比商品" @tap.stop>
      <view class="picker-head">选择对比商品<button class="picker-btn" @tap="emit('close')">关闭</button></view>
      <text class="picker-hint">{{ category ? MALL_CATEGORY_LABELS[category] + ' · 选 2 至 3 款，取消全部可重新选类' : '先选一款商品，再选择同类商品进行对比' }}</text>
      <scroll-view scroll-y class="picker-list" @scrolltolower="load()">
        <button v-for="item in choices" :key="item.productId" class="picker-btn picker-card"
          :aria-pressed="picks.includes(item.productId)" @tap="toggle(item)">
          <image v-if="item.coverImage" class="picker-image" :src="item.coverImage.url" mode="aspectFit" lazy-load />
          <text class="picker-name">{{ item.name }}</text>
          <text class="picker-mark">{{ picks.includes(item.productId) ? '已选 ✓' : '选择' }}</text>
        </button>
        <button v-if="more" class="picker-btn picker-more" @tap="load()">{{ busy ? '正在读取商品…' : failed ? '商品读取失败，点此重试' : '加载更多' }}</button>
        <view v-else-if="choices.length === selected.length" class="picker-hint">当前城市暂无其他同类商品</view>
      </scroll-view>
      <button class="picker-btn picker-apply" :disabled="picks.length < 2" @tap="apply">开始对比（{{ picks.length }}）</button>
    </view>
  </view>
</template>
<style scoped>
.picker-mask { position: fixed; inset: 0; z-index: 1200; display: flex; align-items: flex-end; background: rgba(16,18,22,.46); }
.picker-sheet { background: #fff; border-radius: 22px 22px 0 0; padding: 15px 16px calc(12px + env(safe-area-inset-bottom)); width: 100%; box-sizing: border-box; }
.picker-head,.picker-card { display: flex; align-items: center; justify-content: space-between; font-size: 18px; font-weight: 650; }
.picker-btn { background: transparent; padding: 0; margin: 0; line-height: 1.45; font-size: 14px; min-height: 34px; }
.picker-btn::after { border: none; }
.picker-hint { font-size: 12px; color: #697180; }
.picker-list { height: 48vh; margin: 12px 0; }
.picker-card { padding: 8px 0; gap: 10px; text-align: left; }
.picker-name { flex: 1; }
.picker-image { width: 52px; height: 52px; border-radius: 10px; }
.picker-mark { color: #b34b00; }
.picker-more { width: 100%; }
.picker-apply { line-height: 44px; background: #24272e; color: white; border-radius: 24px; }
</style>
