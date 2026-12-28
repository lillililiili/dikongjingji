<script lang="ts">
/**
 * 选城市的来源。OPEN、PREPARING 是面板上“已开通城市”“筹备中”两组（S3-1 起照原型 CitySheet）；
 * RECENT、HOT、TREE 是旧面板的分组，面板不再发出，留给还在用这个类型的页面。
 */
export type CitySelectionSource =
  | 'CURRENT'
  | 'OPEN'
  | 'PREPARING'
  | 'SEARCH'
  | 'RECENT'
  | 'HOT'
  | 'TREE'
</script>

<script setup lang="ts">
import { computed, ref } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'

import {
  CITY_SERVICE_STATUS_LABELS,
  cityServiceStatus,
  findCityByLocatedName,
  searchCities,
  type CityDirectory,
  type PlatformCity,
} from '../domain/city-directory'
import type { CurrentCity } from '../state/current-city'

/*
 * 照 2026-11-14 修订版原型画板 CitySheet：搜索框、当前定位（带开通状态）、“已开通城市”、
 * “筹备中（可先浏览全国商品与线上课程）”两组和底部说明。开通状态来自平台城市目录（运营端维护，
 * openapi-platform-city.yaml 1.1.0）；未开通的城市不列，只能搜索到。筹备中的城市也能选（画板上点它进
 * “城市站筹备中”页，那一页还没做，选了就切过去）。
 * recentCities 是旧面板“最近使用”的数据，画板上没有这一组，不再显示；各页面照旧传，最近城市照旧记。
 */
const props = defineProps<{
  directory: CityDirectory | null
  currentCity: CurrentCity | null
  locatedCityName: string | null
  recentCities?: PlatformCity[]
  loading: boolean
  error: string
  relocating: boolean
  locationDenied?: boolean
}>()

const emit = defineEmits<{
  close: []
  retry: []
  relocate: []
  openSetting: []
  select: [payload: {
    city: PlatformCity
    source: CitySelectionSource
  }]
}>()

const keyword = ref('')
const searchResults = computed(() =>
  props.directory ? searchCities(props.directory, keyword.value) : [])
const isSearching = computed(() => keyword.value.trim().length > 0)
const locatedCity = computed(() => props.directory && props.locatedCityName
  ? findCityByLocatedName(props.directory, props.locatedCityName)
  : undefined)
const openCities = computed(() => props.directory?.openCities ?? [])
const preparingCities = computed(() => props.directory?.preparingCities ?? [])

function isCurrent(city: PlatformCity): boolean {
  return props.currentCity?.code === city.code
}

/** 搜索结果里不是已开通的城市，名字后面标出状态。 */
function statusMark(city: PlatformCity): string {
  const status = cityServiceStatus(city)
  return status === 'OPEN' ? '' : CITY_SERVICE_STATUS_LABELS[status]
}

function currentStatus(city: PlatformCity): string {
  return ` · ${CITY_SERVICE_STATUS_LABELS[cityServiceStatus(city)]}`
}
</script>

<template>
  <view class="city-sheet__mask" @click.self="$emit('close')">
    <view
      class="city-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="选择城市"
    >
      <view class="city-sheet__header">
        <text class="city-sheet__title">选择城市</text>
        <button
          class="city-sheet__close"
          aria-label="关闭"
          @click="$emit('close')"
        >
          <LineIcon name="close" :size="20" :stroke-width="2" color="#536178" />
        </button>
      </view>

      <view class="city-sheet__search">
        <LineIcon name="search" :size="18" :stroke-width="2" color="#627187" />
        <input
          v-model="keyword"
          class="city-sheet__search-input"
          type="text"
          placeholder="输入城市名"
          placeholder-class="city-sheet__search-placeholder"
          aria-label="搜索城市"
          confirm-type="search"
        >
      </view>

      <scroll-view class="city-sheet__scroll" scroll-y>
        <view class="city-sheet__content">
          <view class="city-sheet__current-card">
            <template v-if="locatedCityName">
              <button
                class="city-sheet__current-city"
                :class="{ 'city-sheet__current-city--disabled': !locatedCity || relocating }"
                :disabled="!locatedCity || relocating"
                @click="
                  locatedCity && !relocating &&
                    emit('select', {
                      city: locatedCity,
                      source: 'CURRENT',
                    })
                "
              >
                <LineIcon name="pin" :size="20" :stroke-width="2" color="#ff6a00" />
                <view class="city-sheet__current-copy">
                  <text class="city-sheet__current-label">当前定位</text>
                  <text class="city-sheet__current-name">{{ locatedCity?.name ?? locatedCityName }}{{ locatedCity?.serviceStatus ? currentStatus(locatedCity) : '' }}</text>
                </view>
              </button>
              <button
                class="city-sheet__relocate"
                :class="{ 'city-sheet__relocate--disabled': relocating }"
                :disabled="relocating"
                @click="!relocating && emit('relocate')"
              >
                {{ relocating ? '定位中…' : '重新定位' }}
              </button>
            </template>
            <template v-else>
              <view class="city-sheet__current-empty">
                <LineIcon name="pin" :size="20" :stroke-width="2" color="#738096" />
                <view class="city-sheet__current-copy">
                  <text class="city-sheet__current-label">当前定位</text>
                  <text class="city-sheet__current-name">暂未定位</text>
                </view>
              </view>
              <button
                class="city-sheet__relocate"
                :class="{ 'city-sheet__relocate--disabled': relocating }"
                :disabled="relocating"
                @click="!relocating && emit('relocate')"
              >
                {{ relocating ? '定位中…' : '立即定位' }}
              </button>
            </template>
          </view>

          <view
            v-if="locationDenied"
            class="city-sheet__permission"
            data-testid="city-location-denied"
            role="alert"
          >
            <text class="city-sheet__permission-text">未开启定位权限，可手动选城市或前往设置开启</text>
            <button
              class="city-sheet__permission-btn"
              data-testid="city-open-setting"
              @click="emit('openSetting')"
            >
              去开启定位
            </button>
          </view>

          <view
            v-if="error && directory"
            class="city-sheet__notice"
            role="alert"
          >
            <text>{{ error }}</text>
            <button class="city-sheet__notice-btn" @click="$emit('retry')">重试</button>
          </view>

          <view
            v-if="loading && !directory"
            class="city-sheet__state"
            aria-live="polite"
          >
            <text>城市加载中</text>
          </view>
          <view
            v-else-if="error && !directory"
            class="city-sheet__state city-sheet__state--error"
            role="alert"
          >
            <text>{{ error }}</text>
            <button class="city-sheet__state-btn" @click="$emit('retry')">重新加载</button>
          </view>

          <section v-else-if="isSearching" class="city-sheet__section">
            <text class="city-sheet__section-title">搜索结果</text>
            <view
              v-if="searchResults.length > 0"
              class="city-sheet__grid city-sheet__search-results"
            >
              <button
                v-for="city in searchResults"
                :key="city.code"
                class="city-sheet__city"
                :class="{ 'city-sheet__city--selected': isCurrent(city) }"
                @click="emit('select', { city, source: 'SEARCH' })"
              >
                {{ city.name }}{{ isCurrent(city) ? ' ✓' : '' }}<text
                  v-if="statusMark(city)"
                  class="city-sheet__city-mark"
                >{{ statusMark(city) }}</text>
              </button>
            </view>
            <text v-else class="city-sheet__empty">
              未找到相关城市
            </text>
          </section>

          <template v-else-if="directory">
            <section
              v-if="openCities.length > 0"
              class="city-sheet__section"
            >
              <text class="city-sheet__section-title">已开通城市</text>
              <view class="city-sheet__grid city-sheet__open">
                <button
                  v-for="city in openCities"
                  :key="city.code"
                  class="city-sheet__city"
                  :class="{ 'city-sheet__city--selected': isCurrent(city) }"
                  @click="emit('select', { city, source: 'OPEN' })"
                >
                  {{ city.name }}{{ isCurrent(city) ? ' ✓' : '' }}
                </button>
              </view>
            </section>

            <section
              v-if="preparingCities.length > 0"
              class="city-sheet__section"
            >
              <text class="city-sheet__section-title">筹备中（可先浏览全国商品与线上课程）</text>
              <view class="city-sheet__grid city-sheet__preparing">
                <button
                  v-for="city in preparingCities"
                  :key="city.code"
                  class="city-sheet__city"
                  :class="{ 'city-sheet__city--selected': isCurrent(city) }"
                  @click="emit('select', { city, source: 'PREPARING' })"
                >
                  {{ city.name }}{{ isCurrent(city) ? ' ✓' : '' }}<text class="city-sheet__city-mark">筹备</text>
                </button>
              </view>
            </section>

            <text
              v-if="openCities.length === 0 && preparingCities.length === 0"
              class="city-sheet__empty"
            >
              暂无已开通的城市，可以输入城市名搜索
            </text>
          </template>

          <text class="city-sheet__hint">
            切换城市后，活动、场馆、本地现货和城市资讯随之变化；账号、订单、参与人和收藏不变，跨城通用。
          </text>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<style scoped>
/* Sizes and colours follow the 2026-11-14 prototype board CitySheet (390 wide). */
.city-sheet__mask {
  position: fixed;
  z-index: 80;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
}

.city-sheet {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  width: 100%;
  max-width: 600px;
  height: min(68vh, 760px);
  max-height: min(82vh, 760px);
  margin: 0 auto;
  padding-bottom: env(safe-area-inset-bottom);
  overflow: hidden;
  flex-direction: column;
  border-radius: 20px 20px 0 0;
  color: #202c42;
  background: #fff;
  box-sizing: border-box;
}

.city-sheet__close,
.city-sheet__current-city,
.city-sheet__relocate,
.city-sheet__city,
.city-sheet__notice-btn,
.city-sheet__state-btn {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: 1.2;
}

.city-sheet__header {
  display: flex;
  padding: 14px 16px 8px;
  flex: 0 0 auto;
  align-items: center;
}

.city-sheet__title {
  font-size: 18px;
  font-weight: 700;
  line-height: 25px;
}

.city-sheet__close {
  display: flex;
  width: 44px;
  height: 44px;
  margin: -10px -10px -10px auto;
  align-items: center;
  justify-content: center;
}

.city-sheet__search {
  display: flex;
  height: 40px;
  margin: 0 16px;
  padding: 0 14px;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
  border-radius: 999px;
  background: #eef2f8;
  box-sizing: border-box;
}

.city-sheet__search-input {
  min-width: 0;
  height: 40px;
  flex: 1;
  color: #202c42;
  font-size: 14px;
  line-height: 40px;
}

.city-sheet__search-placeholder {
  color: #7d8799;
}

.city-sheet__scroll {
  min-height: 0;
  flex: 1;
}

.city-sheet__content {
  display: flex;
  padding: 16px 16px 24px;
  flex-direction: column;
  gap: 16px;
}

.city-sheet__current-card {
  display: flex;
  padding: 0 12px;
  align-items: center;
  gap: 10px;
  border: 1px solid #ffd8b8;
  border-radius: 12px;
  background: #fffaf5;
}

.city-sheet__current-city,
.city-sheet__current-empty {
  display: flex;
  min-width: 0;
  min-height: 64px;
  flex: 1;
  align-items: center;
  gap: 10px;
  color: #202c42;
  text-align: left;
}

.city-sheet__current-city--disabled {
  opacity: 1;
}

.city-sheet__current-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.city-sheet__current-label {
  color: #627187;
  font-size: 12px;
  line-height: 17px;
}

.city-sheet__current-name {
  overflow: hidden;
  font-size: 15px;
  font-weight: 500;
  line-height: 21px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.city-sheet__relocate {
  display: flex;
  min-height: 44px;
  flex: 0 0 auto;
  align-items: center;
  color: #ba470b;
  font-size: 13px;
  white-space: nowrap;
}

.city-sheet__relocate--disabled {
  color: #738096;
}

.city-sheet__section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.city-sheet__section-title {
  color: #536178;
  font-size: 13px;
  line-height: 18px;
}

.city-sheet__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.city-sheet__grid .city-sheet__city {
  width: 100%;
}

/* 40 high on the board; 44 here so each city meets the tap minimum. */
.city-sheet__city {
  display: flex;
  min-width: 0;
  height: 44px;
  margin: 0;
  padding: 0 6px;
  align-items: center;
  justify-content: center;
  gap: 4px;
  overflow: hidden;
  border: 1.5px solid transparent;
  border-radius: 10px;
  color: #536178;
  background: #eef2f8;
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
  box-sizing: border-box;
}

/* 画板：城市名后面的小字“筹备”。 */
.city-sheet__city-mark {
  flex: 0 0 auto;
  color: #738096;
  font-size: 11px;
}

.city-sheet__city--selected {
  border-color: #ff6a00;
  color: #ba470b;
  background: #fffaf5;
  font-weight: 500;
}

.city-sheet__notice {
  display: flex;
  min-height: 44px;
  padding: 8px 10px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-radius: 10px;
  color: #7d3c19;
  background: #fff5ed;
  font-size: 13px;
  box-sizing: border-box;
}

.city-sheet__notice-btn {
  min-width: 56px;
  min-height: 44px;
  padding: 0 8px;
  color: #ba470b;
  font-size: 14px;
}

.city-sheet__permission {
  display: flex;
  min-height: 48px;
  padding: 8px 12px;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border: 1px solid #ffd8b8;
  border-radius: 10px;
  background: #fff5ed;
  box-sizing: border-box;
}

.city-sheet__permission-text {
  min-width: 0;
  flex: 1;
  color: #7d3c19;
  font-size: 12px;
  line-height: 17px;
}

.city-sheet__permission-btn {
  display: inline-flex;
  height: 32px;
  padding: 0 12px;
  flex: 0 0 auto;
  margin: 0;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 999px;
  color: #ffffff;
  background: #ff6a00;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 32px;
  white-space: nowrap;
}

.city-sheet__permission-btn::after {
  border: 0;
}

.city-sheet__state {
  display: flex;
  min-height: 180px;
  padding: 24px;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 12px;
  color: #738096;
  font-size: 14px;
  text-align: center;
  box-sizing: border-box;
}

.city-sheet__state-btn {
  display: inline-flex;
  min-width: 96px;
  min-height: 44px;
  padding: 0 18px;
  align-items: center;
  justify-content: center;
  border: 1px solid #ff6a00;
  border-radius: 22px;
  color: #ba470b;
  background: #fff;
  font-size: 14px;
}

.city-sheet__state--error {
  color: #d64545;
}

.city-sheet__empty {
  display: flex;
  min-height: 120px;
  align-items: center;
  justify-content: center;
  color: #738096;
  font-size: 14px;
}

.city-sheet__hint {
  padding: 12px;
  border-radius: 12px;
  color: #536178;
  background: #f5f7fc;
  font-size: 12px;
  line-height: 1.7;
}

.city-sheet__close::after,
.city-sheet__current-city::after,
.city-sheet__relocate::after,
.city-sheet__city::after,
.city-sheet__notice-btn::after,
.city-sheet__state-btn::after {
  border: 0;
}
</style>
