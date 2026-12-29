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
import HomeShortcuts from './HomeShortcuts.vue'
import HomeProductCard from './HomeProductCard.vue'

const props = defineProps<{ cityCode: string; cityName: string; showLocal: boolean; active: boolean; shop?: boolean }>()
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
const feedQuery = computed<MallProductQuery>(() => ({
  cityCode: props.cityCode, category: tab.value.category, sort: tab.value.category ? 'DEFAULT' : 'RECOMMENDED',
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
      <swiper v-if="featured.length" class="spotlight" :circular="featured.length > 1"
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

    <view class="feed" data-testid="home-product-feed">
      <text v-if="!shop" class="feed__title">为你推荐</text>
      <view v-else class="feed__tabs" role="tablist" aria-label="推荐商品分类">
        <button v-for="item in tabs" :key="item.label" role="tab"
          :class="['feed__tab', { 'feed__tab--active': tab.category === item.category }]"
          :aria-selected="tab.category === item.category" :data-testid="`home-feed-tab-${item.category ?? 'ALL'}`"
          @click="tab = item">{{ item.label }}</button>
      </view>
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
          <HomeProductCard v-for="item in feed.items" :key="item.productId" :product="item" @select="openProduct(item)" />
        </view>
        <view v-else class="feed__state" data-testid="home-feed-empty">
          <LineIcon name="box" :size="32" color="#9aa4ad" />
          <text>{{ tab.category ? '这个分类暂无在售商品' : '当前城市暂无在售商品' }}</text>
          <button v-if="tab.category" @click="tab = tabs[0]">查看全部商品</button>
        </view>
        <button v-if="feed.hasMore" class="feed__more" data-testid="home-feed-more" :disabled="feed.loadingMore" @click="loadMore">
          {{ feed.loadingMore ? '正在加载…' : feed.loadMoreFailed ? '加载失败，点此重试' : '加载更多商品' }}
        </button>
      </template>
    </view>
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
.feed__title { display: block; margin: 6px 0 14px; font-size: 18px; font-weight: 750; }
.feed__tabs { display: flex; align-items: stretch; justify-content: space-between; gap: 3px; margin-bottom: 8px; }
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
</style>
