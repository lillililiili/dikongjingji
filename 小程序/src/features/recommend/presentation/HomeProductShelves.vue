<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { loadHomeProducts, type HomeShelfQuery } from '../data/home-products'
import { productInterests } from '../data/product-interests-client'
import { MALL_PAGE_SIZE, type MallProductCard, type MallProductQuery } from '@/features/mall/domain/mall'
import { type MallCatalogAction, buildMallCatalogUrl, buildMallProductUrl } from '@/features/mall/navigation/mall-routes'
import { createPagedListLoader, emptyPagedList } from '@/shared/list/paged-list-loader'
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
const emit = defineEmits<{ categories: [] }>()
const nav = getMpNavMetrics()
const sortTop = (nav?.capsuleTop ?? 0) + Math.max(44, nav?.capsuleHeight ?? 0) + 10
const scenes = ref<InstanceType<typeof ShopScenes> | null>(null)
const compare = useCompareSelection()

function toggleCompare(product: MallProductCard): void {
  const result = compare.toggle({ productId: product.productId, category: product.category })
  if (result === 'FULL' || result === 'OTHER_CATEGORY') {
    uni.showToast({ title: COMPARE_BLOCKED_MESSAGES[result], icon: 'none' })
  }
}

function startCompare(): void {
  if (compare.picks.length < 2) {
    uni.showToast({ title: '请选择两至三件同类商品进行对比', icon: 'none' })
    return
  }
  uni.navigateTo({ url: buildMallCompareUrl(compare.picks.map(item => item.productId), props.cityCode) })
}
const cityLabel = computed(() => props.cityName.replace(/市$/, ''))
const feedQuery = computed<MallProductQuery>(() => ({
  cityCode: props.cityCode, category: null, sort: 'RECOMMENDED',
  shelf: props.showLocal ? 'CITY' : 'NATIONWIDE',
}))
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
    const interests = query.sort === 'RECOMMENDED' ? productInterests.snapshot() : null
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

    <ShopScenes v-if="shop" ref="scenes" :city-code="cityCode" :local="showLocal" />
    <view class="feed" data-testid="home-product-feed">
      <view class="feed__header message-obstacle">
        <text class="feed__heading">{{ shop ? '精选设备' : '为你推荐' }}</text>
        <button v-if="shop" class="feed__action" @tap="openCatalog()">全部商品<LineIcon name="chevronRight" :size="13" color="#737b85" /></button>
        <button v-if="FAVORITE_PREVIEW_ENABLED" class="feed__action feed__compare" data-testid="home-compare" @tap="startCompare">
          <LineIcon name="swap" :size="16" color="#24272e" />参数对比{{ compare.picks.length ? ' (' + compare.picks.length + ')' : '' }}
        </button>
      </view>
      <view v-if="shop" class="feed__sorts message-obstacle" :style="{ top: sortTop + 'px' }">
        <text class="feed__selected">综合推荐</text>
        <button class="feed__action" @tap="emit('categories')">分类<LineIcon name="chevronDown" :size="13" /></button>
        <button class="feed__action" @tap="openCatalog('PRICE_ASC')">价格 ↑</button>
        <button class="feed__action" @tap="openCatalog('FILTER')">筛选<LineIcon name="filter" :size="14" /></button>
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
          <text>{{ showLocal ? '当前城市暂无在售商品' : '暂无全国发货商品' }}</text>
        </view>
        <button v-if="feed.hasMore" class="feed__more" data-testid="home-feed-more" :disabled="feed.loadingMore" @click="loadMore">
          {{ feed.loadingMore ? '正在加载…' : feed.loadMoreFailed ? '加载失败，点此重试' : '加载更多商品' }}
        </button>
      </template>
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
</style>
