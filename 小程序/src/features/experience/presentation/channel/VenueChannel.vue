<script setup lang="ts">
import { useThumbnail } from '@/shared/ui/use-thumbnail'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import { ref, watch } from 'vue'

import { createPagedListLoader, emptyPagedList, type PagedListState } from '@/shared/list/paged-list-loader'
import { experienceApi } from '../../data/experience-api-client'
import { EXPERIENCE_PAGE_SIZE, type VenueCard } from '../../domain/experience'
import { buildVenueDetailUrl } from '../../navigation/experience-routes'

const { thumbnail, retryOriginal } = useThumbnail()
const props = defineProps<{ active: boolean; cityCode: string }>()
const venues = ref<PagedListState<VenueCard>>(emptyPagedList())
const refreshFailed = ref(false)
const loader = createPagedListLoader<string, VenueCard>({
  loadPage: (cityCode, page, size) => experienceApi.loadVenues(cityCode, page, size),
  getState: () => venues.value,
  setState: (state) => { venues.value = state },
  keyOf: (venue) => venue.venueId,
  pageSize: EXPERIENCE_PAGE_SIZE,
})

async function refresh(): Promise<void> {
  refreshFailed.value = false
  try { await loader.reload(props.cityCode, true) }
  catch { refreshFailed.value = true }
}

function openVenue(venue: VenueCard): void {
  uni.navigateTo({ url: buildVenueDetailUrl(venue.venueId, props.cityCode) })
}

watch(() => [props.active, props.cityCode] as const, ([active]) => {
  if (active) void refresh()
}, { immediate: true })

defineExpose({ loadMore: loader.loadMore })
</script>

<template>
  <view class="venue-channel" data-testid="venue-channel">
    <button v-if="refreshFailed" class="venue-channel__retry" @click="refresh">场馆信息更新失败，点击重试</button>
    <view
      v-if="venues.status === 'loading' || venues.status === 'idle'"
      class="venue-channel__list"
      data-testid="venue-list-loading"
      aria-label="正在加载"
    >
      <view v-for="index in 2" :key="index" class="venue-channel__skeleton" />
    </view>
    <view v-else-if="venues.status === 'error'" class="venue-channel__state" data-testid="venue-list-error">
      <text class="venue-channel__state-title">场馆加载失败，请稍后重试</text>
      <button class="venue-channel__state-action" data-testid="venue-list-retry" @click="refresh">
        重新加载
      </button>
    </view>
    <view v-else-if="venues.items.length === 0" class="venue-channel__state" data-testid="venue-list-empty">
      <text class="venue-channel__state-title">当前城市暂无可预约场馆</text>
    </view>
    <view v-else class="venue-channel__list">
      <button
        v-for="venue in venues.items"
        :key="venue.venueId"
        class="venue-card"
        :data-testid="`venue-card-${venue.venueId}`"
        @click="openVenue(venue)"
      >
        <view class="venue-card__cover">
          <image
            v-if="venue.coverImage?.url"
            class="venue-card__image"
            :src="thumbnail(venue.coverImage?.url, 160)"
            @error="retryOriginal(venue.coverImage?.url, 160)"
            :alt="venue.name"
            mode="aspectFill"
            lazy-load
          />
          <UniIcons v-else type="home" size="26" color="#159a70" />
        </view>
        <view class="venue-card__body">
          <text class="venue-card__name">{{ venue.name }}</text>
          <text v-if="venue.projectSummary" class="venue-card__note">{{ venue.projectSummary }}</text>
          <text v-if="venue.address" class="venue-card__note">{{ venue.address }}</text>
          <view class="venue-card__note-row">
            <text v-if="venue.openingNote" class="venue-card__note">{{ venue.openingNote }}</text>
            <text v-if="venue.openSessionsToday > 0" class="venue-card__seats">
              {{ venue.openingNote ? '·' : '' }} 今日 {{ venue.openSessionsToday }} 场可约
            </text>
            <text v-else class="venue-card__unavailable">今日暂无可约场次</text>
          </view>
        </view>
        <UniIcons type="right" size="14" color="#91a0b4" />
      </button>
      <text v-if="venues.loadingMore" class="venue-channel__more">正在加载…</text>
      <button v-else-if="venues.loadMoreFailed" class="venue-channel__retry" data-testid="venue-more-retry" @click="loader.loadMore()">
        更多场馆加载失败，点击重试
      </button>
    </view>
  </view>
</template>

<style scoped>
.venue-channel {
  display: flex;
  padding: 8px var(--app-page-horizontal-gutter) 0;
  flex-direction: column;
  gap: 10px;
  color: #202c42;
}

.venue-channel__retry,
.venue-channel__state-action,
.venue-card {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  line-height: 1.2;
  text-align: left;
}

.venue-channel__retry::after,
.venue-channel__state-action::after,
.venue-card::after {
  border: 0;
}

.venue-channel__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.venue-channel__skeleton {
  height: 120px;
  border-radius: 14px;
  background: linear-gradient(90deg, #edf0f3 25%, #f7f8fa 37%, #edf0f3 63%);
  background-size: 400% 100%;
  animation: venue-skeleton 1.25s ease infinite;
}

@keyframes venue-skeleton {
  0% { background-position: 100% 0; }
  100% { background-position: 0 0; }
}

.venue-channel__state {
  display: flex;
  min-height: 120px;
  padding: 16px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: 14px;
  background: #ffffff;
  box-sizing: border-box;
}

.venue-channel__state-title {
  color: #738096;
  font-size: 14px;
  line-height: 20px;
}

.venue-channel__state-action {
  display: flex;
  height: 44px;
  margin-top: 4px;
  padding: 0 22px;
  align-items: center;
  justify-content: center;
  border: 1.5px solid #ff6a00;
  border-radius: 999px;
  color: #ba470b;
  background: #ffffff;
  font-size: 14px;
  font-weight: 500;
  box-sizing: border-box;
}

.venue-channel__more {
  padding: 8px 0;
  color: #738096;
  font-size: 12px;
  text-align: center;
}

.venue-channel__retry {
  min-height: 44px;
  color: #b24b13;
  font-size: 13px;
  text-align: center;
}

.venue-card {
  display: flex;
  width: 100%;
  padding: 10px 12px 10px 10px;
  align-items: center;
  gap: 10px;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 3px 12px rgba(38, 60, 101, 0.06);
  outline: 1px solid rgba(232, 237, 244, 0.5);
  outline-offset: -1px;
  box-sizing: border-box;
}

.venue-card__cover {
  display: flex;
  width: 74px;
  height: 74px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 8px;
  background: #e2f6ed;
}

.venue-card__image {
  width: 100%;
  height: 100%;
}

.venue-card__body {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.venue-card__name {
  overflow: hidden;
  font-size: 15px;
  font-weight: 700;
  line-height: 21px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.venue-card__note {
  overflow: hidden;
  color: #627187;
  font-size: 12px;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.venue-card__note-row {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 4px;
}

.venue-card__note {
  min-width: 0;
  flex: 0 1 auto;
}

.venue-card__unavailable {
  flex: 0 0 auto;
  color: #627187;
  font-size: 12px;
}

.venue-card__seats {
  flex: 0 0 auto;
  color: #11804a;
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
}
</style>
