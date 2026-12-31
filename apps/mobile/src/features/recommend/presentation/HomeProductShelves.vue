<script lang="ts">
const exposedIdsInCurrentVisit = new Set<string>()
let exposedCityCode = ''
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { loadHomeProducts, type HomeShelfQuery } from '../data/home-products'
import { productInterests } from '../data/product-interests-client'
import { MALL_PAGE_SIZE, type MallCategory, type MallProductCard, type MallProductQuery } from '@/features/mall/domain/mall'
import { buildMallCatalogUrl, buildMallProductUrl } from '@/features/mall/navigation/mall-routes'
import { createPagedListLoader, emptyPagedList } from '@/shared/list/paged-list-loader'
import { COURSE_PREVIEW_ENABLED } from '@/features/course/application/course-preview'
import CourseChannelList from '@/features/course/presentation/channel/CourseChannelList.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { formatMallCardPrice } from '@/features/mall/presentation/shared/mall-format'
import { mallApi } from '@/features/mall/data/mall-api-client'
import type { MallFilters, MallFacets, MallProductSort } from '@/features/mall/domain/mall'
import { describeMallFilters, removeMallFilterChip, cloneMallFilters, EMPTY_MALL_FILTERS } from '@/features/mall/application/mall-filters'
import ShopScenes from '@/features/mall/presentation/channel/ShopScenes.vue'
import MallFilterSheet from '@/features/mall/presentation/channel/MallFilterSheet.vue'
import HomeShortcuts from './HomeShortcuts.vue'
import ShopComparePicker from '@/features/mall/presentation/channel/ShopComparePicker.vue'
import { FAVORITE_PREVIEW_ENABLED } from '@/features/favorite/application/favorite-preview'
import { COMPARE_BLOCKED_MESSAGES, useCompareSelection } from '@/features/favorite/application/compare-selection'
import HomeProductCard from './HomeProductCard.vue'

const props = defineProps<{ cityCode: string; cityName: string; showLocal: boolean; active: boolean; shop?: boolean }>()
const compare = useCompareSelection()
const comparing = ref(false)
watch([() => props.cityCode, () => props.active], () => { comparing.value = false })
function toggleCompare(item: MallProductCard) {
  const result = compare.toggle(item)
  if (result === 'FULL' || result === 'OTHER_CATEGORY') {
    uni.showToast({ title: COMPARE_BLOCKED_MESSAGES[result], icon: 'none' })
    comparing.value = true
  } else if (result === 'ADDED' && compare.picks.length === 1) {
    comparing.value = true
  }
}
const LOCAL_PREVIEW_LIMIT = 4
const tabs: readonly { category: MallCategory | null; label: string }[] = [
  { category: null, label: '猜你喜欢' },
  { category: 'DRONE', label: '无人机' },
  { category: 'ROBOT', label: '机器人' },
  { category: 'PARTS', label: '配件' },
  { category: 'RENTAL', label: '租赁' },
  ...(COURSE_PREVIEW_ENABLED ? [{ category: 'COURSE' as const, label: '课程' }] : []),
]
const tab = ref(tabs[0])
const courseList = ref<InstanceType<typeof CourseChannelList> | null>(null)
const showsCourses = computed(() => tab.value.category === 'COURSE')
const cityLabel = computed(() => props.cityName.replace(/市$/, ''))
const filters = ref(cloneMallFilters(EMPTY_MALL_FILTERS))
const sort = ref<MallProductSort>('DEFAULT')
const editing = ref(false)
const chips = computed(() => describeMallFilters(filters.value))
const facets = ref<MallFacets | null>(null)
const facetsFailed = ref(false)
let facetRequest = 0
async function fetchFacets() {
  const current = ++facetRequest
  facetsFailed.value = false
  try {
    const page = await mallApi.loadProducts({
      cityCode: props.cityCode, category: null, sort: 'DEFAULT', includeFacets: true,
      shelf: props.showLocal ? 'CITY' : 'NATIONWIDE',
    }, 1, 1)
    if (current === facetRequest) facets.value = page.facets ?? null
  } catch {
    if (current === facetRequest) facetsFailed.value = true
  }
}
watch(() => props.shop && props.active, visible => {
  if (visible) void fetchFacets()
  else editing.value = false
}, { immediate: true })

function resetFilters() {
  filters.value = cloneMallFilters(EMPTY_MALL_FILTERS)
  sort.value = 'DEFAULT'
}
function switchTab(next: typeof tabs[number]) {
  if (tab.value.category !== next.category) {
    resetFilters()
    tab.value = next
  }
}
function chooseScene(scene: string) {
  switchTab(tabs[0])
  filters.value = { ...filters.value, scene }
  uni.pageScrollTo({ selector: '#shop-products', offsetTop: -78, duration: 200 })
}
function applyFilters(next: MallFilters) {
  editing.value = false
  filters.value = next
}
async function countProducts(draft: MallFilters) {
  return (await mallApi.loadProducts({ ...feedQuery.value, sort: 'DEFAULT', filters: draft }, 1, 1)).total
}

const feedQuery = computed<MallProductQuery>(() => ({
  cityCode: props.cityCode, category: tab.value.category,
  sort: sort.value !== 'DEFAULT' || tab.value.category || chips.value.length ? sort.value : 'RECOMMENDED',
  ...(chips.value.length ? { filters: filters.value } : {}),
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
  watch([() => props.active, () => props.cityCode], ([active, city]) => {
    if (!active) {
      exposedIdsInCurrentVisit.clear()
    } else if (city && exposedCityCode && city !== exposedCityCode) {
      exposedIdsInCurrentVisit.clear()
      exposedCityCode = city
    }
  })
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
      if (query.sort === 'RECOMMENDED' && interests && lastQuery === query && props.active) {
        exposedCityCode = query.cityCode
        const unseenInThisVisit = state.value.items
          .slice(0, LOCAL_PREVIEW_LIMIT)
          .map(item => item.productId)
          .filter(id => !exposedIdsInCurrentVisit.has(id))
        if (unseenInThisVisit.length) {
          unseenInThisVisit.forEach(id => exposedIdsInCurrentVisit.add(id))
          productInterests.expose(interests.owner, unseenInThisVisit)
        }
      }
    } catch {
      // A background refresh failed. The visible page remains usable while the shopper retries.
      if (lastQuery === query) refreshFailed.value = true
    }
  }
  return { state, refreshFailed, reload, loadMore: loader.loadMore }
}
const { state: feed, refreshFailed: feedStale, reload: reloadFeed, loadMore } = shelf(MALL_PAGE_SIZE)
const { state: local, refreshFailed: localStale, reload: reloadLocal } = shelf(LOCAL_PREVIEW_LIMIT)
// A category change below the fold must not collapse the hero and move the user's scroll position.
const featuredQuery = computed<MallProductQuery>(() => ({
  cityCode: props.cityCode, category: 'DRONE', sort: 'DEFAULT', shelf: props.showLocal ? 'CITY' : 'NATIONWIDE',
}))
const { state: hero, reload: reloadHero, refreshFailed: heroStale } = shelf(4)
const featured = computed(() => hero.value.items.filter(item => item.coverImage))
watch([() => props.active && !!props.shop, featuredQuery], ([visible, query]) => {
  if (visible) void reloadHero(query)
}, { immediate: true })
function priceText(product: MallProductCard) {
  const price = formatMallCardPrice(product)
  return price.amount + price.unit + price.from
}
const localPreview = computed(() => local.value.items.slice(0, LOCAL_PREVIEW_LIMIT))

watch([() => props.active, feedQuery], ([active, query]) => {
  if (active && !showsCourses.value) void reloadFeed(query)
}, { immediate: true })
watch([() => props.active && props.showLocal && !!props.shop, localQuery], ([visible, query]) => {
  if (visible) void reloadLocal(query)
}, { immediate: true })

function openLocalCatalog() {
  uni.navigateTo({ url: buildMallCatalogUrl({ shelf: 'LOCAL', cityCode: props.cityCode }) })
}

function openProduct(product: MallProductCard) {
  productInterests.clearSkipped(productInterests.owner(), [product.productId])
  uni.navigateTo({ url: buildMallProductUrl(product.productId, props.cityCode) })
}
defineExpose({
  loadMore: () => showsCourses.value ? courseList.value?.loadMore() ?? Promise.resolve() : loadMore(),
})
</script>

<template>
  <view class="shelves" data-testid="home-recommend">
    <template v-if="shop">
      <swiper v-if="featured.length" class="spotlight" :autoplay="active && !editing && !comparing && featured.length > 1" :interval="6200" :circular="featured.length > 1"
        :indicator-dots="featured.length > 1" indicator-active-color="#fff" indicator-color="#ffffff80">
        <swiper-item v-for="product in featured" :key="product.productId">
          <button class="spotlight__link" data-testid="shop-featured" @click="openProduct(product)">
            <image :src="product.coverImage?.url" mode="aspectFill" aria-hidden="true" />
            <view class="spotlight__copy">
              <text>{{ product.name }}</text>
              <text>{{ priceText(product) }} ›</text>
            </view>
          </button>
        </swiper-item>
      </swiper>
      <button v-if="hero.status === 'error' || heroStale" class="feed__refresh" @click="reloadHero(featuredQuery)">商城推荐加载失败，点此重试</button>
      <HomeShortcuts shop :city="cityCode" :local="showLocal" />
    </template>
    <view v-if="shop && showLocal && (local.items.length || local.status === 'error' || localStale)" class="local" data-testid="home-local-goods">
      <view class="local__header">
        <view class="local__title">
          <LineIcon name="pin" :size="17" color="#ee610a" :stroke-width="2" />
          <text>{{ cityLabel }}本地好物</text>
        </view>
        <button v-if="localPreview.length" class="local__more" data-testid="home-local-more" :aria-label="`查看更多${cityLabel}本地好物`" @click="openLocalCatalog">
          全部本地好物<LineIcon name="chevronRight" :size="13" color="#76818d" />
        </button>
      </view>
      <button v-if="local.status === 'error' || localStale" class="local__retry" @click="reloadLocal(localQuery)">本地商品加载失败，点此重试</button>
      <view v-if="local.items.length" class="local__items">
        <HomeProductCard v-for="item in localPreview" :key="item.productId" :product="item" compact @select="openProduct(item)" />
      </view>
    </view>

    <ShopScenes v-if="shop && facets" :facets="facets" :products="feed.items" @choose="chooseScene" />
    <button v-if="shop && facetsFailed" class="feed__refresh" @click="fetchFacets">场景加载失败，点此重试</button>
    <view id="shop-products" class="feed" data-testid="home-product-feed">
      <view v-if="!shop || (FAVORITE_PREVIEW_ENABLED && !showsCourses)" class="feed__heading">
        <text class="feed__title">{{ shop ? (showLocal ? '精选设备' : '全国发货') : (showLocal ? '为你推荐' : '全国发货商品') }}</text>
        <button v-if="FAVORITE_PREVIEW_ENABLED && (feed.items.length || compare.picks.length)" class="feed__compare"
          data-testid="feed-compare" @click="comparing = true">
          <LineIcon d="M12 3v18M9 5H4v14h5M15 5h5v14h-5" :size="16" color="#24272e" />
          参数对比{{ compare.picks.length ? ' (' + compare.picks.length + ')' : '' }}
        </button>
      </view>
      <view v-if="shop" class="feed__tabs" role="tablist" aria-label="推荐商品分类">
        <button v-for="item in tabs" :key="item.label" role="tab"
          :class="['feed__tab', { 'feed__tab--active': tab.category === item.category }]"
          :aria-selected="tab.category === item.category" :data-testid="`home-feed-tab-${item.category ?? 'ALL'}`"
          @click="switchTab(item)">{{ item.label }}</button>
      </view>
      <template v-if="shop && !showsCourses">
        <view class="shop-sort">
          <button :class="{ active: sort === 'DEFAULT' }" @click="sort = 'DEFAULT'">综合推荐</button>
          <button data-testid="shop-price" :class="{ active: sort !== 'DEFAULT' }"
            @click="sort = sort === 'PRICE_ASC' ? 'PRICE_DESC' : 'PRICE_ASC'">价格 {{ sort === 'PRICE_ASC' ? '↑' : sort === 'PRICE_DESC' ? '↓' : '↕' }}</button>
          <button data-testid="shop-filter" @click="editing = true">
            筛选{{ chips.length ? ' (' + chips.length + ')' : '' }}
            <LineIcon d="M3 8h11m4 0h3M3 16h3m4 0h11M18 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 16a2 2 0 1 1-4 0 2 2 0 1 1 4 0" :size="16" />
          </button>
        </view>
        <view v-if="chips.length" class="shop-chips">
          <button v-for="chip in chips" :key="chip.key" :aria-label="'移除' + chip.label"
            @click="filters = removeMallFilterChip(filters, chip.key)">{{ chip.label }} ×</button>
          <button data-testid="shop-clear" @click="resetFilters">清空</button>
        </view>
        <MallFilterSheet v-if="editing" :filters="filters" :query="feedQuery" :presets="tab.category ? null : facets"
          :count-products="countProducts" @apply="applyFilters" @close="editing = false" />
      </template>
      <CourseChannelList v-if="showsCourses" ref="courseList" :active="active" :city-code="cityCode" keyword="" compact />
      <view v-else-if="feed.status === 'loading' || feed.status === 'idle'" class="feed__grid" aria-label="正在加载商品">
        <view v-for="n in 2" :key="n" class="feed__skeleton" />
      </view>
      <view v-else-if="feed.status === 'error'" class="feed__state" role="alert">
        <text>商品加载失败</text>
        <button data-testid="home-feed-retry" @click="reloadFeed(feedQuery)">重新加载</button>
      </view>
      <template v-else>
        <button v-if="feedStale" class="feed__refresh" @click="reloadFeed(feedQuery)">商品更新失败，点此重试</button>
        <view v-if="feed.items.length" class="feed__grid">
          <HomeProductCard v-for="item in feed.items" :key="item.productId" :product="item"
            :comparable="FAVORITE_PREVIEW_ENABLED && item.category !== 'COURSE'"
            :picked="FAVORITE_PREVIEW_ENABLED && compare.isPicked(item.productId)"
            @compare="toggleCompare(item)" @select="openProduct(item)" />
        </view>
        <view v-else class="feed__state" data-testid="home-feed-empty">
          <LineIcon name="box" :size="32" color="#9aa4ad" />
          <text>{{ chips.length ? '暂无符合条件的商品，请调整筛选条件' : tab.category ? '这个分类暂无在售商品' : '当前城市暂无在售商品' }}</text>
          <button v-if="tab.category" @click="tab = tabs[0]">查看全部商品</button>
        </view>
        <button v-if="feed.hasMore" class="feed__more" data-testid="home-feed-more" :disabled="feed.loadingMore" @click="loadMore">
          {{ feed.loadingMore ? '正在加载…' : feed.loadMoreFailed ? '加载失败，点此重试' : '加载更多商品' }}
        </button>
      </template>
    </view>
    <ShopComparePicker v-if="FAVORITE_PREVIEW_ENABLED && active && comparing"
      :city-code="cityCode" :shelf="feedQuery.shelf" :initial-category="tab.category" @close="comparing = false" />
  </view>
</template>

<style scoped>
.spotlight { height: clamp(200px,66vw,350px); overflow: hidden; border-radius: 18px; }
.spotlight__link { position: relative; width: 100%; height: 100%; padding: 0; background: #303b47; }
.spotlight__link image { width: 100%; height: 100%; }
.spotlight__copy {
  position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: space-between; align-items: flex-start;
  background: linear-gradient(180deg,#08162880,transparent 50%,#07162677); padding: 20px;
  text-align: left; color: white; font-size: 20px; font-weight: 700; line-height: 1.35; text-shadow: 0 1px 4px #08192a60;
}
.spotlight__copy text:first-child { font-size: 23px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.shelves { display: flex; flex-direction: column; gap: 12px; }
.local__more, .local__retry, .feed__tab, .feed__state button, .feed__refresh, .feed__more {
  margin: 0; border: 0; padding: 0; background: transparent; font-family: inherit;
}
.shelves button::after { border: 0; }
.shelves button:focus-visible { outline: 2px solid #bd470e; outline-offset: -2px; }
.local {
  background: white;
}
.local__header { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 42px; }
.local__title { display: flex; align-items: center; gap: 4px; color: #151b25; font-size: 18px; font-weight: 750; }
.local__more { display: flex; align-items: center; justify-content: end; gap: 1px; min-height: 42px; min-width: 44px; color: #535e6c; font-size: 12px; }
.local__items { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
.local .local__retry { display: block; width: 100%; min-height: 40px; color: #a43d10; font-size: 13px; }
.feed__heading { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 44px; margin-bottom: 6px; }
.feed__compare { display: flex; align-items: center; gap: 4px; margin: 0; padding: 0 4px; height: 44px; color: #24272e; font-size: 13px; font-weight: 600; background: transparent; }
.feed__title { display: block; font-size: 18px; font-weight: 750; }
.feed__tabs { display: flex; align-items: stretch; justify-content: space-between; gap: 2px; padding-right: 42px; margin-bottom: 8px; }
.feed__tab {
  position: relative; min-width: 0; flex: 1 1 auto; min-height: 44px; white-space: nowrap;
  color: #63676d; font-size: 15px; line-height: 1.25;
}
.feed__tab--active { color: #202321; font-weight: 750; font-size: 17px; }
.feed__tab--active::before {
  content: ''; position: absolute; bottom: 0; left: 50%; transform: translateX(-50%);
  width: 24px; height: 3px; border-radius: 2px; background: #ff741b;
}
.feed__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
.feed__skeleton { height: clamp(160px, 60vw, 270px); border-radius: 14px; background: linear-gradient(#e8ebee 66%, #fff 66%); }
.feed__state {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  padding: 36px 12px; border-radius: 14px; background: #fff; color: #626970; font-size: 14px;
}
.feed__state button, .feed__refresh, .feed__more {
  display: block; min-height: 44px; color: #a24315; font-size: 13px; line-height: 44px;
}
.feed__more, .feed__refresh { width: 100%; text-align: center; }
@media (max-width: 374px) {
  .feed__tab { font-size: 14px; }
  .feed__tab--active { font-size: 15px; }
}
.shop-sort, .shop-chips { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.shop-sort { justify-content: space-between; padding-right: 46px; border-top: 1px solid #f1f2f5; }
.shop-sort button, .shop-chips button { display: flex; align-items: center; gap: 4px; font-size: 14px; margin: 0; background: transparent; padding: 0 5px; line-height: 1.45; min-height: 44px; color: #394458; }
.shop-sort button::after, .shop-chips button::after { border: none; }
.shop-sort .active { color: #ba470b; font-weight: 650; }
.shop-chips { flex-wrap: wrap; }
.shop-chips button { max-width: 100%; min-height: 36px; overflow-wrap: anywhere; white-space: normal; background: #fff3eb; color: #a03b08; border-radius: 9px; padding: 4px 10px; font-size: 13px; }
.shop-chips button:last-child { background: transparent; color: #546177; }
</style>
