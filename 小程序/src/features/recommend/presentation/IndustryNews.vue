<script setup lang="ts">
import LineIcon from '@/shared/ui/LineIcon.vue'
import { ref, watch } from 'vue'
import { openDiscoverChannel } from '@/app-shell/navigation/discover-entry'
import { contentApi } from '@/features/content/data/content-api-client'
import { buildContentArticleUrl } from '@/features/content/navigation/content-routes'
import { PLATFORM_PREVIEW_ENABLED } from '@/features/platform/application/platform-preview'
import { useThumbnail } from '@/shared/ui/use-thumbnail'
import { useIndustryNews } from '../application/industry-news'

const props = defineProps<{ cityCode: string; active: boolean }>()
const { items, failed, load } = useIndustryNews(contentApi, PLATFORM_PREVIEW_ENABLED)
const { thumbnail, retryOriginal } = useThumbnail()
const broken = ref('')
watch([() => props.cityCode, () => props.active], ([city, active]) => {
  if (active) void load(city)
}, { immediate: true })
function open(id: string) {
  uni.navigateTo({ url: buildContentArticleUrl(id, props.cityCode) })
}
function onImageError(url: string) {
  if (!retryOriginal(url)) broken.value = url
}
</script>

<template>
  <view v-if="items.length || failed" class="industry" data-testid="home-industry">
    <view class="industry__header message-obstacle">
      <text class="industry__heading">行业聚焦</text>
      <button class="industry__more" @tap="openDiscoverChannel('KNOWLEDGE')">更多资讯<LineIcon name="chevronRight" :size="13" color="#737b85" /></button>
    </view>
    <button v-for="(item, index) in items" :key="item.articleId" class="industry__article" :class="index ? 'industry__article--brief' : 'industry__article--lead'" @tap="open(item.articleId)">
      <view class="industry__body message-obstacle">
        <text v-if="!index || item.sponsored" class="industry__tag">{{ item.sponsored ? '广告' : '科技选读' }}</text>
        <text :class="index ? 'industry__title' : 'industry__lead'">{{ item.title }}</text>
        <text v-if="!index" class="industry__source">{{ item.author.name }} · {{ item.publishedAt.slice(5, 10) }}</text>
      </view>
      <LineIcon v-if="index" name="chevronRight" :size="14" color="#8993a1" />
      <image v-else-if="item.coverImage && item.coverImage.url !== broken" class="industry__cover"
        :src="thumbnail(item.coverImage.url)" :alt="item.coverImage.alt" mode="aspectFill" webp lazy-load
        @error="onImageError(item.coverImage.url)" />
    </button>
    <button v-if="failed" class="industry__more" @tap="load(cityCode)">资讯加载失败，点击重试</button>
  </view>
</template>

<style scoped>
.industry { border-top: 7px solid #f6f7fa; border-bottom: 7px solid #f6f7fa; margin: 0 -16px; padding: 8px 16px; }
.industry__header, .industry__article { display: flex; justify-content: space-between; align-items: center; }
.industry__heading { color: var(--app-ink); font-size: 18px; font-weight: 700; }
.industry__more, .industry__article { background: transparent; margin: 0; padding: 0; border-radius: 0; min-height: 44px; line-height: 1.5; }
.industry__more::after, .industry__article::after { border: 0; }
.industry__more { display: flex; align-items: center; gap: 3px; color: #576478; font-size: 12px; }
.industry__article { width: 100%; text-align: left; color: var(--app-ink); gap: 14px; }
.industry__article--lead { margin: 5px 0 12px; border: none; }
.industry__article--brief { border-top: 1px solid #eff0f4; min-height: 46px; padding: 11px 0; box-sizing: border-box; }
.industry__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.industry__tag { font-size: 11px; font-weight: 650; color: #d54f00; }
.industry__title, .industry__source { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 14px; }
.industry__lead { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 16px; font-weight: 700; }
.industry__source { font-size: 12px; color: var(--app-secondary-text); }
.industry__cover { width: 37%; height: 101px; border-radius: 12px; }
</style>
