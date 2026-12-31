<script setup lang="ts">
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import { computed, ref, watch } from 'vue'
import { useThumbnail } from '@/shared/ui/use-thumbnail'

import { COURSE_PREVIEW_ENABLED } from '@/features/course/application/course-preview'
import CourseChannelList from '@/features/course/presentation/channel/CourseChannelList.vue'
import { DEMAND_PREVIEW_ENABLED } from '@/features/demand/application/demand-preview'
import {
  COMPARE_BLOCKED_MESSAGES,
  useCompareSelection,
} from '@/features/favorite/application/compare-selection'
import { FAVORITE_PREVIEW_ENABLED } from '@/features/favorite/application/favorite-preview'
import { buildMallCompareUrl } from '@/features/favorite/navigation/favorite-routes'
import CompareBar from '@/features/favorite/presentation/CompareBar.vue'
import CompareCheck from '@/features/favorite/presentation/CompareCheck.vue'
import { buildDemandPublishUrl } from '@/features/demand/navigation/demand-routes'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { productInterests } from '@/features/recommend/data/product-interests-client'
import {
  createPagedListLoader,
  emptyPagedList,
  type PagedListState,
} from '@/shared/list/paged-list-loader'

import {
  EMPTY_MALL_FILTERS,
  cloneMallFilters,
  countMallFilters,
  describeMallFilters,
  removeMallFilterChip,
} from '../../application/mall-filters'
import { mallApi } from '../../data/mall-api-client'
import {
  MALL_PAGE_SIZE,
  type MallCategory,
  type MallFilters,
  type MallProductCard,
  type MallProductQuery,
  type MallProductSort,
  type MallShelf,
} from '../../domain/mall'
import { buildMallProductUrl, type MallCatalogAction } from '../../navigation/mall-routes'
import MallFilterSheet from './MallFilterSheet.vue'
import {
  MALL_ACTION_LABELS,
  MALL_BADGE_LABELS,
  MALL_CATEGORY_LABELS,
  formatMallCardPrice,
  formatMallSellers,
} from '../shared/mall-format'

const props = defineProps<{
  active: boolean
  cityCode: string
  shelf?: MallShelf
  initialAction?: MallCatalogAction
  initialCategory: MallCategory | null
  searchKeyword: string
}>()

const emit = defineEmits<{
  // Removing a keyword chip also clears the header's text.
  keywordChange: [keyword: string]
  categoryChange: [category: MallCategory | null, placeholder: string]
}>()

// Search words per category tab, copied from the boards.
const SEARCH_PLACEHOLDERS: Record<MallCategory | 'ALL', string> = {
  ALL: '搜索机器人、配件或课程',
  DRONE: '搜索无人机型号或品牌',
  ROBOT: '搜索机器人型号或品牌',
  PARTS: '搜索配件名称或适配机型',
  RENTAL: '搜索可租机器人或设备',
  COURSE: '搜索机器人课程或主题',
}

// The boards' building icon on the procurement strip.
const PROCUREMENT_ICON = 'M4 20V8l6-4v16M10 20h10V10l-10-2M14 13h2M14 16h2'

// "企业采购 · 发布需求" leads to the demand form (M15). The rental tab's "设备租赁" strip would
// need a rental inquiry without a product, and the course tab's "企业团培" a training demand;
// neither exists yet, so those tabs show no strip.
const procurementStripVisible = computed(() =>
  DEMAND_PREVIEW_ENABLED
    && props.shelf !== 'LOCAL'
    && selectedCategory.value !== 'RENTAL'
    && selectedCategory.value !== 'COURSE',
)

function openDemandPublish(): void {
  uni.navigateTo({ url: buildDemandPublishUrl() })
}

const CATEGORY_TABS: readonly { code: MallCategory | null; label: string }[] = [
  { code: null, label: '全部' },
  { code: 'ROBOT', label: MALL_CATEGORY_LABELS.ROBOT },
  { code: 'PARTS', label: MALL_CATEGORY_LABELS.PARTS },
  { code: 'RENTAL', label: MALL_CATEGORY_LABELS.RENTAL },
  { code: 'COURSE', label: MALL_CATEGORY_LABELS.COURSE },
  { code: 'DRONE', label: MALL_CATEGORY_LABELS.DRONE },
]

const selectedCategory = ref<MallCategory | null>(props.initialCategory)
const sort = ref<MallProductSort>(props.initialAction === 'PRICE_ASC' ? 'PRICE_ASC' : 'DEFAULT')
const keyword = ref(props.searchKeyword)
const filters = ref<MallFilters>(cloneMallFilters(EMPTY_MALL_FILTERS))
const filterSheetOpen = ref(props.initialAction === 'FILTER' && props.initialCategory !== 'COURSE')
const list = ref<PagedListState<MallProductCard>>(emptyPagedList())

// A scoped shelf keeps filtering its shopping offers when the user selects the course category.
const showsCourses = computed(() => COURSE_PREVIEW_ENABLED && selectedCategory.value === 'COURSE'
  && (!props.shelf || props.shelf === 'CITY'))
const courseList = ref<InstanceType<typeof CourseChannelList> | null>(null)

const filterCount = computed(() => countMallFilters(filters.value))
// The search word first, then one chip per chosen filter; each can be removed on its own.
const chips = computed(() => [
  ...(keyword.value ? [{ key: 'keyword', label: `“${keyword.value}”` }] : []),
  ...describeMallFilters(filters.value),
])

const loader = createPagedListLoader<MallProductQuery, MallProductCard>({
  async loadPage(query, page, size) {
    const owner = productInterests.owner()
    const result = await mallApi.loadProducts(query, page, size)
    if (page === 1 && query.keyword?.trim() && props.active && currentQuery.value === query) {
      productInterests.record(owner, 'searched', result.items.slice(0, 3).map(item => item.productId))
    }
    return result
  },
  getState: () => list.value,
  setState: (state) => { list.value = state },
  keyOf: (product) => product.productId,
  pageSize: MALL_PAGE_SIZE,
})

const currentQuery = computed<MallProductQuery>(() => ({
  cityCode: props.cityCode,
  shelf: props.shelf,
  category: selectedCategory.value,
  sort: sort.value,
  keyword: keyword.value,
  filters: filters.value,
}))

function reload(): void {
  if (showsCourses.value) return
  void loader.reload(currentQuery.value)
}

function endSearch(): void {
  if (!keyword.value) return
  keyword.value = ''
  emit('keywordChange', '')
}

function removeChip(chipKey: string): void {
  if (chipKey === 'keyword') endSearch()
  else filters.value = removeMallFilterChip(filters.value, chipKey)
  reload()
}

function clearSearchAndFilters(): void {
  endSearch()
  filters.value = cloneMallFilters(EMPTY_MALL_FILTERS)
  reload()
}

function applyFilters(next: MallFilters): void {
  filters.value = next
  filterSheetOpen.value = false
  reload()
}

// What the sheet's confirm button would show for a draft, with the category and search as they are.
async function countProducts(draft: MallFilters): Promise<number> {
  return (await mallApi.loadProducts({ ...currentQuery.value, filters: draft }, 1, 1)).total
}

function goShop() {
  uni.switchTab({ url: '/pages/shop/index' })
}

function selectCategory(category: MallCategory | null): void {
  if (selectedCategory.value === category) return
  selectedCategory.value = category
  reload()
}

function selectDefaultSort(): void {
  if (sort.value === 'DEFAULT') return
  sort.value = 'DEFAULT'
  reload()
}

// Price cycles: low to high, high to low, then back to low to high.
function togglePriceSort(): void {
  sort.value = sort.value === 'PRICE_ASC' ? 'PRICE_DESC' : 'PRICE_ASC'
  reload()
}

const { thumbnail, retryOriginal } = useThumbnail()
function coverOf(product: MallProductCard): { url: string; cutout: boolean } | null {
  return product.coverImage
    ? { url: product.coverImage.url, cutout: false }
    : null
}

// 对比 on every card and the dark pill from two picks on (boards MallHome, Mall2, plan 08 S5-6):
// picks are kept on this device only, at most three of one category; MallCompare reads them again.
const compare = useCompareSelection()
const compareBarVisible = computed(() => FAVORITE_PREVIEW_ENABLED && props.active && compare.picks.length >= 2)

function compareBlocked(product: MallProductCard): boolean {
  return compare.blockedReason({ productId: product.productId, category: product.category }) !== null
}

function toggleCompare(product: MallProductCard): void {
  const result = compare.toggle({ productId: product.productId, category: product.category })
  if (result === 'FULL' || result === 'OTHER_CATEGORY') {
    uni.showToast({ title: COMPARE_BLOCKED_MESSAGES[result], icon: 'none' })
  }
}

function startCompare(): void {
  uni.navigateTo({ url: buildMallCompareUrl(compare.picks.map((pick) => pick.productId), props.cityCode) })
}

function openProduct(product: MallProductCard): void {
  uni.navigateTo({ url: buildMallProductUrl(product.productId, props.cityCode) })
}

// Recheck prices on return without collapsing already loaded pages or losing scroll position.
watch(() => props.active, (active) => {
  if (active && !showsCourses.value) {
    void loader.reload(currentQuery.value, true).catch(() => {
      uni.showToast({ title: '商品更新失败，请稍后重试', icon: 'none' })
    })
  }
}, { immediate: true })

watch([() => props.cityCode, () => props.shelf], () => {
  if (props.active) reload()
})

watch(() => props.searchKeyword, (next) => {
  if (next === keyword.value) return
  keyword.value = next
  if (props.active) reload()
})

watch(selectedCategory, (category) => {
  emit('categoryChange', category, SEARCH_PLACEHOLDERS[category ?? 'ALL'])
}, { immediate: true })

// The catalog page owns the scroll and forwards its reach-bottom event.
defineExpose({
  loadMore: (): Promise<void> => (showsCourses.value ? courseList.value?.loadMore() ?? Promise.resolve() : loader.loadMore()),
})
</script>

<template>
  <view class="mall-channel" data-testid="mall-channel">
    <scroll-view class="mall-channel__categories" scroll-x :show-scrollbar="false">
      <view class="mall-channel__category-track">
        <button class="mall-channel__button"
          v-for="tab in CATEGORY_TABS"
          :key="tab.label"
          :class="[
            'mall-channel__category',
            { 'mall-channel__category--active': tab.code === selectedCategory },
          ]"
          :data-testid="`mall-category-${(tab.code ?? 'all').toLowerCase()}`"
          :aria-pressed="tab.code === selectedCategory"
          @click="selectCategory(tab.code)"
        >
          {{ tab.label }}
        </button>
      </view>
    </scroll-view>

    <view v-if="showsCourses" class="mall-channel__course-heading">
      <text>在线课程</text>
      <button class="mall-channel__button mall-channel__shop" data-testid="course-to-products" @tap="selectCategory(null)">
        切换到商品 <LineIcon name="swap" :size="15" />
      </button>
    </view>
    <CourseChannelList
      v-if="showsCourses"
      ref="courseList"
      :active="active"
      :city-code="cityCode"
      :keyword="keyword"
      @end-search="endSearch"
    />

    <template v-else>
    <view class="mall-channel__sorts">
      <button class="mall-channel__button mall-channel__shop" data-testid="mall-channel-shop" @tap="goShop">
        商城首页 <LineIcon name="forward" :size="13" />
      </button>
      <button class="mall-channel__button"
        :class="['mall-channel__sort', { 'mall-channel__sort--active': sort === 'DEFAULT' }]"
        data-testid="mall-sort-default"
        :aria-pressed="sort === 'DEFAULT'"
        @click="selectDefaultSort"
      >
        综合 ▾
      </button>
      <button class="mall-channel__button"
        :class="['mall-channel__sort', { 'mall-channel__sort--active': sort !== 'DEFAULT' }]"
        data-testid="mall-sort-price"
        :data-sort="sort"
        :aria-label="sort === 'PRICE_ASC' ? '价格排序：从低到高' : sort === 'PRICE_DESC' ? '价格排序：从高到低' : '价格排序'"
        @click="togglePriceSort"
      >
        价格 {{ sort === 'PRICE_ASC' ? '↑' : sort === 'PRICE_DESC' ? '↓' : '⇅' }}
      </button>
      <button class="mall-channel__button"
        :class="['mall-channel__filter', { 'mall-channel__filter--active': filterCount > 0 }]"
        data-testid="mall-filter-open"
        :aria-label="filterCount > 0 ? `筛选，已选 ${filterCount} 项` : '筛选'"
        @click="filterSheetOpen = true"
      >
        <LineIcon name="filter" :size="16" :stroke-width="2" color="#24272e" />
        <text>筛选{{ filterCount > 0 ? ` ${filterCount}` : '' }}</text>
      </button>
    </view>

    <scroll-view
      v-if="chips.length"
      class="mall-channel__chips"
      data-testid="mall-chips"
      scroll-x
      :show-scrollbar="false"
    >
      <view class="mall-channel__chip-track">
        <button
          v-for="chip in chips"
          :key="chip.key"
          class="mall-channel__button mall-channel__chip"
          :data-testid="`mall-chip-${chip.key.replace(':', '-').toLowerCase()}`"
          :aria-label="`移除 ${chip.label}`"
          @click="removeChip(chip.key)"
        >
          <text>{{ chip.label }}</text>
          <UniIcons type="closeempty" size="12" color="#ba470b" />
        </button>
      </view>
    </scroll-view>

    <view v-if="procurementStripVisible" class="mall-channel__procurement" data-testid="mall-procurement">
      <LineIcon :d="PROCUREMENT_ICON" :size="18" color="#ba470b" />
      <text class="mall-channel__procurement-copy">
        <text class="mall-channel__procurement-title">企业采购</text> · 多家报价、合同与验收留档
      </text>
      <button
        class="mall-channel__button mall-channel__procurement-action"
        data-testid="mall-procurement-publish"
        @click="openDemandPublish"
      >
        <text class="mall-channel__procurement-pill">发布需求</text>
      </button>
    </view>

    <view
      v-if="list.status === 'loading' || list.status === 'idle'"
      class="mall-channel__grid"
      data-testid="mall-list-loading"
      aria-label="正在加载"
    >
      <view v-for="index in 4" :key="index" class="mall-channel__skeleton" />
    </view>

    <view v-else-if="list.status === 'error'" class="mall-channel__state" data-testid="mall-list-error">
      <text class="mall-channel__state-title">商品加载失败，请稍后重试</text>
      <button class="mall-channel__button mall-channel__state-action" data-testid="mall-list-retry" @click="reload">
        重新加载
      </button>
    </view>

    <view
      v-else-if="list.items.length === 0 && chips.length"
      class="mall-channel__state"
      data-testid="mall-search-empty"
    >
      <text class="mall-channel__state-title">
        {{ keyword ? `没有找到“${keyword}”` : '没有符合筛选条件的商品' }}
      </text>
      <text class="mall-channel__state-copy">换个关键词或筛选条件试试</text>
      <button class="mall-channel__button mall-channel__state-action" data-testid="mall-clear-all" @click="clearSearchAndFilters">
        清除搜索和筛选
      </button>
    </view>

    <view v-else-if="list.items.length === 0" class="mall-channel__state" data-testid="mall-list-empty">
      <text class="mall-channel__state-title">
        <template v-if="shelf === 'NATIONWIDE'">暂无支持全国配送的{{ selectedCategory ? MALL_CATEGORY_LABELS[selectedCategory] : '' }}商品</template>
        <template v-else>{{ selectedCategory ? `暂无${MALL_CATEGORY_LABELS[selectedCategory]}商品` : shelf === 'LOCAL' ? '暂无本地商品' : '当前城市暂无在售商品' }}</template>
      </text>
      <button
        v-if="selectedCategory"
        class="mall-channel__button mall-channel__state-action"
        data-testid="mall-show-all"
        @click="selectCategory(null)"
      >
        看全部商品
      </button>
    </view>

    <template v-else>
      <view class="mall-channel__grid">
        <button class="mall-channel__button"
          v-for="product in list.items"
          :key="product.productId"
          :class="['mall-card', { 'mall-card--picked': FAVORITE_PREVIEW_ENABLED && compare.isPicked(product.productId) }]"
          :data-testid="`mall-product-${product.productId}`"
          :data-sale-mode="product.saleMode"
          @click="openProduct(product)"
        >
          <view
            :class="[
              'mall-card__cover',
              { 'mall-card__cover--cutout': coverOf(product)?.cutout },
            ]"
          >
            <image
              v-if="coverOf(product)"
              class="mall-card__image"
              :src="thumbnail(product.coverImage?.url ?? '')"
              webp
              @error="retryOriginal(product.coverImage?.url ?? '')"
              :alt="product.name"
              :mode="coverOf(product)?.cutout ? 'aspectFit' : 'aspectFill'"
              lazy-load
            />
            <text v-else class="mall-card__cover-label">{{ MALL_CATEGORY_LABELS[product.category] }}</text>
            <text
              v-if="product.experienceBadge"
              :class="[
                'mall-card__badge',
                `mall-card__badge--${product.experienceBadge.toLowerCase()}`,
              ]"
            >
              {{ MALL_BADGE_LABELS[product.experienceBadge] }}
            </text>
            <text v-if="product.saleMode === 'RENT'" class="mall-card__rent">租赁</text>
          </view>
          <view class="mall-card__body">
            <text class="mall-card__name">{{ product.name }}</text>
            <view class="mall-card__price">
              <text class="mall-card__amount">{{ formatMallCardPrice(product).amount }}</text>
              <text v-if="formatMallCardPrice(product).unit" class="mall-card__unit mall-card__unit--per">
                {{ formatMallCardPrice(product).unit }}
              </text>
              <text v-if="formatMallCardPrice(product).from" class="mall-card__unit">
                {{ formatMallCardPrice(product).from }}
              </text>
              <text class="mall-card__sellers">{{ formatMallSellers(product) }}</text>
            </view>
            <view class="mall-card__footer">
              <text
                :class="[
                  'mall-card__action',
                  { 'mall-card__action--inquiry': product.saleMode !== 'BUY' },
                ]"
              >
                {{ MALL_ACTION_LABELS[product.saleMode] }}
              </text>
              <CompareCheck
                v-if="FAVORITE_PREVIEW_ENABLED"
                class="mall-card__compare"
                :checked="compare.isPicked(product.productId)"
                :blocked="!compare.isPicked(product.productId) && compareBlocked(product)"
                :label="`对比：${product.name}`"
                @toggle="toggleCompare(product)"
              />
            </view>
          </view>
        </button>
      </view>

      <view class="mall-channel__more" data-testid="mall-list-more">
        <text v-if="list.loadingMore">正在加载…</text>
        <button
          v-else-if="list.loadMoreFailed"
          class="mall-channel__button mall-channel__more-retry"
          data-testid="mall-more-retry"
          @click="loader.loadMore()"
        >
          加载失败，点此重试
        </button>
        <text v-else-if="!list.hasMore">没有更多商品了</text>
      </view>
    </template>

      <!-- Room under the last row so the pill never covers it. -->
      <view v-if="compareBarVisible" class="mall-channel__compare-space" />
      <view v-if="compareBarVisible" class="mall-channel__compare" data-testid="mall-compare-bar">
        <CompareBar :count="compare.picks.length" @start="startCompare" />
      </view>
    </template>

    <MallFilterSheet
      v-if="filterSheetOpen"
      :filters="filters"
      :count-products="countProducts"
      @close="filterSheetOpen = false"
      @apply="applyFilters"
    />
  </view>
</template>

<style scoped>
.mall-channel {
  padding: 4px var(--app-page-horizontal-gutter) 0;
  color: #202c42;
}

.mall-channel__button {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: 1.2;
  text-align: left;
}

.mall-channel__button::after {
  border: 0;
}

.mall-channel__categories {
  width: 100%;
  white-space: nowrap;
}

.mall-channel__category-track {
  display: inline-flex;
  gap: 3px;
}

.mall-channel__category {
  position: relative;
  display: inline-flex;
  height: 44px;
  padding: 0 12px;
  flex: 0 0 auto;
  align-items: center;
  color: #202c42;
  font-size: 13px;
  z-index: 0;
}

.mall-channel__category::before {
  position: absolute;
  top: 7px;
  right: 0;
  bottom: 7px;
  left: 0;
  border-radius: 999px;
  background: #f5f6f8;
  content: '';
  z-index: -1;
}

.mall-channel__category--active {
  color: #ffffff;
  font-weight: 500;
}

.mall-channel__category--active::before {
  background: #24272e;
}

.mall-channel__sorts {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  padding-bottom: 4px;
}

.mall-channel__sort {
  display: flex;
  min-width: 44px;
  height: 40px;
  align-items: center;
  color: #536178;
  font-size: 14px;
  white-space: nowrap;
}

.mall-channel__sort--active {
  color: #17191d;
  font-weight: 650;
}

.mall-channel__filter {
  display: flex;
  height: 40px;
  align-items: center;
  gap: 4px;
  color: #24272e;
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
}

/* MallHome board: a 44 high strip with an orange wash and a "发布需求" pill. */
.mall-channel__procurement {
  display: flex;
  height: 44px;
  margin-bottom: 8px;
  padding: 0 4px 0 12px;
  align-items: center;
  gap: 6px;
  border-radius: 12px;
  background: linear-gradient(90deg, #fff0e3 0%, #fffaf5 100%);
  box-sizing: border-box;
}

.mall-channel__procurement-copy {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  color: #627187;
  font-size: 12px;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mall-channel__procurement-title {
  color: #202c42;
  font-size: 14px;
  font-weight: 700;
}

.mall-channel__procurement-action {
  display: flex;
  height: 44px;
  padding: 0 4px;
  flex: 0 0 auto;
  align-items: center;
}

.mall-channel__procurement-pill {
  display: flex;
  height: 30px;
  padding: 0 12px;
  align-items: center;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  box-shadow: 0 4px 10px rgba(243, 108, 23, 0.16);
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
  white-space: nowrap;
}

.mall-channel__chips {
  width: 100%;
  margin-bottom: 8px;
  white-space: nowrap;
}

.mall-channel__chip-track {
  display: inline-flex;
  gap: 8px;
}

.mall-channel__chip {
  position: relative;
  display: inline-flex;
  height: 28px;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  padding: 0 8px 0 10px;
  border: 1px solid #ffd9bf;
  border-radius: 999px;
  color: #ba470b;
  background: #fffaf5;
  font-size: 12px;
  line-height: 26px;
  box-sizing: border-box;
}

/* Extends the 28px chip to the 44px touch minimum without changing its look. */
.mall-channel__chip::before {
  position: absolute;
  top: -8px;
  right: 0;
  bottom: -8px;
  left: 0;
  content: "";
}

.mall-channel__state-copy {
  color: #627187;
  font-size: 13px;
  line-height: 19px;
}

.mall-channel__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px 12px;
  padding-top: 8px;
}

.mall-channel__skeleton {
  height: 214px;
  border-radius: 12px;
  background: linear-gradient(90deg, #edf0f3 25%, #f7f8fa 37%, #edf0f3 63%);
  background-size: 400% 100%;
  animation: mall-skeleton 1.25s ease infinite;
}

@keyframes mall-skeleton {
  0% { background-position: 100% 0; }
  100% { background-position: 0 0; }
}

.mall-channel__state {
  display: flex;
  min-height: 260px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: 12px;
  background: #ffffff;
}

.mall-channel__state-title {
  color: #536178;
  font-size: 15px;
  font-weight: 600;
}

.mall-channel__state-action {
  display: flex;
  min-width: 108px;
  min-height: 44px;
  margin-top: 8px;
  padding: 0 18px;
  align-items: center;
  justify-content: center;
  border-radius: 22px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 14px;
  font-weight: 500;
}

.mall-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  border-radius: 13px;
  background: #fff;
  color: #17191d;
  box-sizing: border-box;
}

.mall-card__cover {
  position: relative;
  display: flex;
  width: 100%;
  aspect-ratio: 1.2;
  border-radius: 13px;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: #eef0f3;
}

.mall-card__cover--cutout {
  background: #f0edff;
}

.mall-card__image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.mall-card__cover-label {
  color: #738096;
  font-size: 12px;
}

.mall-card__badge {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 1px 6px;
  border-radius: 6px;
  color: #ffffff;
  background: rgba(23,25,29,.69);
  font-size: 11px;
  line-height: 16px;
}



.mall-card__rent {
  position: absolute;
  top: 0;
  right: 0;
  padding: 0 9px;
  border-radius: 0 0 0 10px;
  color: #ffffff;
  background: #ff6a00;
  font-size: 12px;
  font-weight: 500;
  line-height: 22px;
  white-space: nowrap;
}

.mall-card__body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 2px 0;
}

.mall-card__name {
  overflow: hidden;
  font-size: 15px;
  font-weight: 650;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mall-card__price {
  display: flex;
  height: 24px;
  align-items: baseline;
  gap: 3px;
  white-space: nowrap;
}

.mall-card__amount,
.mall-card__unit {
  flex: none;
  white-space: nowrap;
}

.mall-card__amount {
  color: #17191d;
  font-size: 15px;
  font-weight: 700;
  line-height: 24px;
}

.mall-card__unit {
  color: #627187;
  font-size: 12px;
  line-height: 17px;
}

.mall-card__unit--per {
  margin-left: -3px;
  color: #17191d;
  font-size: 13px;
  font-weight: 500;
}

.mall-card__sellers {
  min-width: 0;
  margin-left: auto;
  flex: 0 1 auto;
  overflow: hidden;
  white-space: nowrap;
  color: #536178;
  font-size: 12px;
  line-height: 17px;
  text-overflow: ellipsis;
}

.mall-card__footer {
  display: flex;
  height: 44px;
  align-items: center;
  gap: 6px;
}

.mall-card--picked .mall-card__cover::after {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  content: '';
  border: 2px solid #ff6a00;
  border-radius: inherit;
}

.mall-card__compare {
  margin-left: auto;
}

.mall-channel__compare-space {
  height: 64px;
}

.mall-channel__compare {
  position: fixed;
  right: var(--app-page-horizontal-gutter);
  bottom: calc(12px + env(safe-area-inset-bottom));
  left: var(--app-page-horizontal-gutter);
  z-index: 30;
}

.mall-card__action {
  display: flex;
  height: 30px;
  padding: 0 12px;
  align-items: center;
  border-radius: 999px;
  color: #24272e;
  background: #f5f6f8;
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
  white-space: nowrap;
}



.mall-channel__more {
  display: flex;
  min-height: 44px;
  align-items: center;
  justify-content: center;
  color: #738096;
  font-size: 12px;
}

.mall-channel__more-retry {
  min-height: 44px;
  padding: 0 16px;
  color: #ba470b;
  font-size: 13px;
}
.mall-channel__course-heading { display: flex; align-items: center; justify-content: space-between; font-size: 18px; font-weight: 700; padding: 8px 0; }
.mall-channel__shop { display: flex; gap: 2px; align-items: center; font-size: 13px; color: #24272e; font-weight: 550; min-height: 40px; }
</style>
