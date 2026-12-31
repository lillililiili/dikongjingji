<script setup lang="ts">
import ShopComparePicker from '@/features/favorite/presentation/ShopComparePicker.vue'
import type { ComparePick } from '@/features/favorite/application/compare-selection'
import { computed, ref, watch } from 'vue'
import { loadHomeProducts, type HomeShelfQuery } from '../data/home-products'
import { productInterests } from '../data/product-interests-client'
import { MALL_PAGE_SIZE, type MallProductCard, type MallProductQuery } from '@/features/mall/domain/mall'
import { type MallCatalogAction, buildMallCatalogUrl, buildMallProductUrl } from '@/features/mall/navigation/mall-routes'
import { createPagedListLoader, emptyPagedList } from '@/shared/list/paged-list-loader'
import { mallApi } from '@/features/mall/data/mall-api-client'
import type { MallCategory, MallFilters, MallProductSort } from '@/features/mall/domain/mall'
import { MALL_CATEGORY_LABELS } from '@/features/mall/presentation/shared/mall-format'
import { EMPTY_MALL_FILTERS, cloneMallFilters, describeMallFilters, removeMallFilterChip, shopShelfQuery } from '@/features/mall/application/mall-filters'
import MallFilterSheet from '@/features/mall/presentation/channel/MallFilterSheet.vue'
import { FAVORITE_PREVIEW_ENABLED } from '@/features/favorite/application/favorite-preview'
import { useCompareSelection, COMPARE_BLOCKED_MESSAGES } from '@/features/favorite/application/compare-selection'
import { buildMallCompareUrl } from '@/features/favorite/navigation/favorite-routes'
import LineIcon from '@/shared/ui/LineIcon.vue'
import ShopScenes from './ShopScenes.vue'
import { getMpNavMetrics } from '@/shared/ui/mp-nav-metrics'
import ShopCarousel from './ShopCarousel.vue'
import HomeProductCard from './HomeProductCard.vue'

const props = defineProps<{ cityCode: string; cityName: string; showLocal: boolean; active: boolean; shop?: boolean; paused?: boolean }>()
const LOCAL_PREVIEW_LIMIT = 4
const emit = defineEmits<{ overlay: [visible: boolean] }>()
const sceneOptions = ref<{ label: string; keyword: string }[]>([])
const sceneStatus = ref<'loading' | 'ready' | 'error'>('loading')
function retryScenes() { void scenes.value?.reload() }
const nav = getMpNavMetrics()
const sortTop = (nav?.capsuleTop ?? 0) + Math.max(44, nav?.capsuleHeight ?? 0) + 10
const scenes = ref<InstanceType<typeof ShopScenes> | null>(null)
const compare = useCompareSelection()

function applyComparison(ids: string[], picks: ComparePick[]) {
  panel.value = null
  compare.clear()
  for (const pick of picks) compare.toggle(pick)
  uni.navigateTo({ url: buildMallCompareUrl(ids, props.cityCode) })
}

function toggleCompare(product: MallProductCard): void {
  const result = compare.toggle({ productId: product.productId, category: product.category })
  if (result === 'FULL' || result === 'OTHER_CATEGORY') {
    uni.showToast({ title: COMPARE_BLOCKED_MESSAGES[result], icon: 'none' })
  }
}

function startCompare(): void {
  if (compare.picks.length < 2) {
    panel.value = 'compare'
    return
  }
  uni.navigateTo({ url: buildMallCompareUrl(compare.picks.map(item => item.productId), props.cityCode) })
}
const cityLabel = computed(() => props.cityName.replace(/市$/, ''))
type Panel = 'compare' | 'filter' | 'category' | 'scene'
const panel = ref<Panel | null>(null)
const sort = ref<MallProductSort>('RECOMMENDED')
const category = ref<MallCategory | null>(null)
const scene = ref<{ label: string; keyword: string } | null>(null)
const filters = ref<MallFilters>(cloneMallFilters(EMPTY_MALL_FILTERS))
const options = computed<MallCategory[]>(() => props.showLocal ? ['DRONE', 'ROBOT', 'PARTS', 'RENTAL'] : ['DRONE', 'ROBOT', 'PARTS'])
const filterChips = computed(() => describeMallFilters(filters.value))
const chips = computed(() => [
  ...(category.value ? [{ key: 'category', label: MALL_CATEGORY_LABELS[category.value] }] : []),
  ...(scene.value ? [{ key: 'scene', label: scene.value.label }] : []),
  ...filterChips.value,
])
watch(panel, value => emit('overlay', Boolean(value)))
watch(() => props.active, active => { if (!active) panel.value = null })
function clearFilters() {
  filters.value = cloneMallFilters(EMPTY_MALL_FILTERS)
  category.value = null
  scene.value = null
}
function removeChip(key: string) {
  if (key === 'category') category.value = null
  else if (key === 'scene') scene.value = null
  else filters.value = removeMallFilterChip(filters.value, key)
}
function applyFilters(next: MallFilters) {
  filters.value = next
  panel.value = null
}
function queryFor(draft: MallFilters): MallProductQuery {
  return shopShelfQuery({
    cityCode: props.cityCode, category: category.value, sort: sort.value,
    ...(scene.value ? { keyword: scene.value.keyword } : {}),
    shelf: props.showLocal ? 'CITY' : 'NATIONWIDE',
  }, draft)
}
async function countProducts(draft: MallFilters) {
  return (await mallApi.loadProducts(queryFor(draft), 1, 1)).total
}
const feedQuery = computed(() => queryFor(filters.value))
const localQuery = computed<MallProductQuery>(() => ({
  cityCode: props.cityCode, category: null, sort: 'DEFAULT', shelf: 'LOCAL',
}))

function shelf(pageSize: number) {
  const state = ref(emptyPagedList<MallProductCard>())
  const refreshFailed = ref(false)
  const loader = createPagedListLoader<HomeShelfQuery, MallProductCard>({
    loadPage: loadHomeProducts,
    getState: () => state.value,
    setState: (next) => { state.value = next },
    keyOf: (item) => item.productId,
    pageSize,
  })
  // Keep the same interest snapshot across all pages. On return refresh the visible pages only
  // for the same owner, clearing the previous results before a different account can see them.
  let lastQuery: MallProductQuery | null = null
  let request: HomeShelfQuery | null = null
  async function reload(query: MallProductQuery) {
    // The personalized recommendations endpoint has no category, keyword or price filters.
    const interests = query.sort === 'RECOMMENDED' && !query.filters && !query.category && !query.keyword
      ? productInterests.snapshot() : null
    if (lastQuery !== query || !request || request.interests?.owner !== interests?.owner) {
      request = { ...query, interests }
      lastQuery = query
    } else {
      request.interests = interests
    }
    refreshFailed.value = false
    try {
      await loader.reload(request, true)
    } catch {
      // A background refresh failed. The visible page remains usable while the shopper retries.
      if (lastQuery === query) refreshFailed.value = true
    }
  }
  return { state, refreshFailed, reload, loadMore: loader.loadMore }
}
const { state: feed, refreshFailed: feedStale, reload: reloadFeed, loadMore } = shelf(MALL_PAGE_SIZE)
const { state: local, refreshFailed: localStale, reload: reloadLocal } = shelf(LOCAL_PREVIEW_LIMIT)
const localPreview = computed(() => local.value.items.slice(0, LOCAL_PREVIEW_LIMIT))

watch([() => props.active, feedQuery], ([active, query]) => {
  if (active) void reloadFeed(query)
}, { immediate: true })
watch([() => props.shop && props.active && props.showLocal, localQuery], ([visible, query]) => {
  if (visible) void reloadLocal(query)
}, { immediate: true })

function openLocalCatalog() {
  uni.navigateTo({ url: buildMallCatalogUrl({ shelf: 'LOCAL', cityCode: props.cityCode }) })
}

function openCatalog(action?: MallCatalogAction) {
  uni.navigateTo({ url: buildMallCatalogUrl({ cityCode: props.cityCode, shelf: feedQuery.value.shelf, action }) })
}

function openProduct(productId: string) {
  uni.navigateTo({ url: buildMallProductUrl(productId, props.cityCode) })
}
function refresh(): void {
  scenes.value?.reload()
  void reloadFeed(feedQuery.value)
  if (props.shop && props.showLocal) void reloadLocal(localQuery.value)
}
defineExpose({ loadMore, refresh })
</script>

<template>
  <view class="shelves" data-testid="home-recommend">
    <ShopCarousel v-if="shop" :items="feed.items.slice(0, 10)" :active="active && !paused" @select="openProduct" />
    <slot />
    <view v-if="shop && showLocal && (local.items.length || local.status === 'error' || localStale)" class="local" data-testid="home-local-goods">
      <view class="local__header message-obstacle">
        <view class="local__title">
          <LineIcon name="pin" :size="17" color="#e96112" :stroke-width="2" />
          <text>{{ cityLabel }}本地好物</text>
        </view>
        <button v-if="localPreview.length" class="local__more" data-testid="home-local-more" :aria-label="`查看更多${cityLabel}本地好物`" @click="openLocalCatalog">
          全部本地好物<LineIcon name="chevronRight" :size="13" color="#738096" />
        </button>
      </view>
      <button v-if="local.status === 'error' || localStale" class="local__retry" @click="reloadLocal(localQuery)">本地商品加载失败，点此重试</button>
      <view v-if="local.items.length" class="local__items">
        <HomeProductCard v-for="item in localPreview" :key="item.productId" :product="item" compact @select="openProduct(item.productId)" />
      </view>
    </view>

    <ShopScenes v-if="shop" ref="scenes" @options="sceneOptions = $event" @status="sceneStatus = $event" :city-code="cityCode" :local="showLocal" />
    <view class="feed" data-testid="home-product-feed">
      <view class="feed__header message-obstacle">
        <text class="feed__heading">{{ shop ? '精选设备' : '为你推荐' }}</text>
        <button v-if="shop" class="feed__action" @tap="openCatalog()">全部商品<LineIcon name="chevronRight" :size="13" color="#737b85" /></button>
        <button v-if="FAVORITE_PREVIEW_ENABLED" class="feed__action feed__compare" data-testid="home-compare" @tap="startCompare">
          <LineIcon name="swap" :size="16" color="#24272e" />参数对比{{ compare.picks.length ? ' (' + compare.picks.length + ')' : '' }}
        </button>
      </view>
      <view v-if="shop" class="feed__sorts message-obstacle" :style="{ top: sortTop + 'px' }">
        <button class="feed__action" :class="{ 'feed__selected': sort === 'RECOMMENDED' }" @tap="sort = 'RECOMMENDED'">{{ chips.length ? '综合' : '综合推荐' }}</button>
        <button class="feed__action" @tap="panel = 'category'">分类<LineIcon name="chevronDown" :size="12" /></button>
        <button class="feed__action" @tap="panel = 'scene'">场景<LineIcon name="chevronDown" :size="12" /></button>
        <button class="feed__action" :class="{ 'feed__selected': sort !== 'RECOMMENDED' }"
          @tap="sort = sort === 'PRICE_ASC' ? 'PRICE_DESC' : 'PRICE_ASC'">价格 {{ sort === 'PRICE_DESC' ? '↓' : '↑' }}</button>
        <button class="feed__action" data-testid="shop-filter" @tap="panel = 'filter'">筛选<LineIcon name="filter" :size="14" /></button>
      </view>
      <view v-if="shop && chips.length" class="chips">
        <button v-for="chip in chips" :key="chip.key" class="feed__action chip" @tap="removeChip(chip.key)">{{ chip.label }} ×</button>
        <button class="feed__action clear" @tap="clearFilters">清除全部</button>
      </view>
      <view v-if="feed.status === 'loading' || feed.status === 'idle'" class="feed__grid" aria-label="正在加载商品">
        <view v-for="n in 2" :key="n" class="feed__skeleton" />
      </view>
      <view v-else-if="feed.status === 'error'" class="feed__state" role="alert">
        <text>商品加载失败</text>
        <button class="feed__state-btn" data-testid="home-feed-retry" @click="reloadFeed(feedQuery)">重新加载</button>
      </view>
      <template v-else>
        <button v-if="feedStale" class="feed__refresh" @click="reloadFeed(feedQuery)">商品更新失败，点此重试</button>
        <view v-if="feed.items.length" class="feed__grid">
          <view v-for="item in feed.items" :key="item.productId" class="feed__card">
            <HomeProductCard :product="item" :city-code="cityCode" :active="active && !paused"
              :comparable="FAVORITE_PREVIEW_ENABLED" :picked="FAVORITE_PREVIEW_ENABLED && compare.isPicked(item.productId)"
              :blocked="!compare.isPicked(item.productId) && !!compare.blockedReason(item)"
              @toggle="toggleCompare(item)" @select="openProduct(item.productId)" />
          </view>
        </view>
        <view v-else class="feed__state" data-testid="home-feed-empty">
          <LineIcon name="box" :size="32" color="#9aa4ad" />
          <text>{{ chips.length ? '没有符合条件的商品' : showLocal ? '当前城市暂无在售商品' : '暂无全国发货商品' }}</text>
          <button v-if="chips.length" class="feed__state-btn" @tap="clearFilters">清除筛选</button>
        </view>
        <button v-if="feed.hasMore" class="feed__more" data-testid="home-feed-more" :disabled="feed.loadingMore" @click="loadMore">
          {{ feed.loadingMore ? '正在加载…' : feed.loadMoreFailed ? '加载失败，点此重试' : '加载更多商品' }}
        </button>
      </template>
    </view>
    <ShopComparePicker v-if="panel === 'compare'" :city-code="cityCode" :seed="compare.picks[0]" :nationwide="!showLocal"
      @close="panel = null" @apply="applyComparison" />
    <MallFilterSheet v-else-if="shop && panel === 'filter'" :filters="filters" :count-products="countProducts"
      @close="panel = null" @apply="applyFilters" />
    <view v-else-if="shop && panel" class="mask" @tap="panel = null" @touchmove.stop.prevent>
      <view class="panel" role="dialog" @tap.stop>
        <view class="shop-panel-title">
          {{ panel === 'category' ? '商品分类' : '使用场景' }}
          <button class="feed__action clear" @tap="panel = null">关闭</button>
        </view>
        <view v-if="panel === 'category'" class="chips">
          <button class="feed__action chip" :class="{ chosen: !category }" @tap="category = null; panel = null">全部分类</button>
          <button v-for="opt in options" :key="opt" class="feed__action chip" :class="{ chosen: opt === category }"
            @tap="category = opt; panel = null">{{ MALL_CATEGORY_LABELS[opt] }}</button>
        </view>
        <view v-else class="chips">
          <button class="feed__action chip" :class="{ chosen: !scene }" @tap="scene = null; panel = null">不限</button>
          <button v-for="opt in sceneOptions" :key="opt.keyword" class="feed__action chip"
            :class="{ chosen: opt.keyword === scene?.keyword }" @tap="scene = opt; panel = null">{{ opt.label }}</button>
          <button v-if="sceneStatus === 'error'" class="feed__action clear" @tap="retryScenes">重新加载</button>
          <text v-else-if="sceneStatus === 'loading'">正在读取场景…</text>
          <text v-else-if="!sceneOptions.length">暂无可选场景</text>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.shelves { display: flex; flex-direction: column; }
.local__more, .local__retry, .feed__action, .feed__state-btn, .feed__refresh, .feed__more {
  margin: 0; border: 0; padding: 0; background: transparent; font-family: inherit;
}
.local__more::after, .local__retry::after, .feed__action::after, .feed__state-btn::after, .feed__refresh::after, .feed__more::after { border: 0; }
.local__more:focus-visible, .local__retry:focus-visible, .feed__action:focus-visible, .feed__state-btn:focus-visible, .feed__refresh:focus-visible, .feed__more:focus-visible { outline: 2px solid #bd470e; outline-offset: -2px; }
.local {
  margin-top: 16px;
}
.local__header { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 42px; }
.local__title { display: flex; align-items: center; gap: 4px; color: var(--app-ink); min-width: 0; font-size: 19px; font-weight: 700; letter-spacing: -.4px; }
.local__more { display: flex; align-items: center; justify-content: flex-end; flex: none; gap: 1px; min-height: 42px; min-width: 44px; color: var(--app-secondary-text); font-size: 12px; }
.local__items { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(6px, 2.3vw, 10px); }
.local .local__retry { display: block; width: 100%; min-height: 40px; color: #da5000; font-size: 13px; }
.feed__sorts {
  position: sticky;
  z-index: 4;
  height: 46px;
  background: #fff; display: flex; justify-content: space-around; align-items: center; font-size: 14px; }
.feed__sorts .feed__action { min-width: 60px; color: var(--app-ink); line-height: 44px; font-size: 14px; }
.feed__selected { position: relative; color: #17191d; font-weight: 650; }
.feed__selected::after {
  position: absolute;
  content: '';
  width: 19px;
  height: 3px;
  bottom: -7px;
  left: calc(50% - 9.5px);
  background: #ff6a00;
  border-radius: 2px;
}
.feed { margin-top: 16px; }
.feed__header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 5px; }
.feed__heading { flex: 1; white-space: nowrap; font-size: 20px; font-weight: 700; color: #151b25; }
.feed__action {
  display: flex; align-items: center; justify-content: center; gap: 3px;
  color: #697180; font-size: 12px; line-height: 32px;
}
.feed__compare { padding: 0 10px; color: #24272e; background: #f5f6f8; font-weight: 500; border-radius: 16px; }
.feed__card { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); }
.feed__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px 12px; }
.feed__skeleton { height: clamp(160px, 60vw, 270px); border-radius: 14px; background: linear-gradient(#e8ebee 66%, #fff 66%); }
.feed__state {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  padding: 36px 12px; border-radius: 14px; background: #fff; color: #626970; font-size: 14px;
}
.feed__state-btn, .feed__refresh, .feed__more {
  display: block; min-height: 44px; color: #da5000; font-size: 13px; line-height: 44px;
}
.feed__more, .feed__refresh { width: 100%; text-align: center; }
.feed__sorts .feed__action { min-width: 0; white-space: nowrap; font-size: 13px; }
.chips { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: 6px 0 14px; }
.chip { font-size: 12px; line-height: 18px; padding: 6px 10px; color: #ab4502; background: #fff4ea; border-radius: 16px; }
.clear { margin-left: auto; color: #697180; font-size: 13px; min-height: 32px; }
.mask { position: fixed; top: 0; right: 0; bottom: 0; left: 0; display: flex; align-items: flex-end; background: rgba(16,18,22,.46); z-index: 1000; }
.panel { width: 100%; max-height: 85vh; box-sizing: border-box; border-radius: 24px 24px 0 0; background: #fff; padding: 18px 18px calc(16px + env(safe-area-inset-bottom)); }
.shop-panel-title { display: flex; align-items: center; font-weight: 650; margin-bottom: 12px; }
.panel .chip { color: #25282d; background: #f4f6f8; padding: 10px 16px; font-size: 14px; }
.panel .chosen { color: #ab4502; background: #fff4ea; }
</style>
