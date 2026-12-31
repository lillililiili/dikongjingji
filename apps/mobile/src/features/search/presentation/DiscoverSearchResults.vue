<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'

import { CONTENT_KIND_LABELS, articleCoverTone, formatContentDay } from '@/features/content/application/content-view'
import { createDiscoverFeedLoader, createDiscoverFeedSource, emptyDiscoverFeed } from '@/features/content/application/discover-feed'
import { formatVideoDuration } from '@/features/content/application/video-view'
import { contentApi } from '@/features/content/data/content-api-client'
import type { ContentArticleCard, DiscoverChannel } from '@/features/content/domain/content'
import { buildContentArticleUrl, buildContentVideoFeedUrl } from '@/features/content/navigation/content-routes'
import ContentThumb from '@/features/content/presentation/shared/ContentThumb.vue'
import { highlightKeyword } from '../application/search-view'
import SearchHighlight from './SearchHighlight.vue'

const props = defineProps<{ cityCode: string | null; channel: DiscoverChannel; keyword: string }>()
const emit = defineEmits<{ open: [url: string] }>()

// SearchPrePage keys this instance by city, channel and word. Late replies stay with their original list.
const feed = ref(emptyDiscoverFeed(props.channel, props.cityCode ?? ''))
const loader = createDiscoverFeedLoader({
  source: createDiscoverFeedSource({ content: contentApi, keyword: props.keyword }),
  getState: () => feed.value,
  setState: (state) => { feed.value = state },
})

const timer = setTimeout(searchNow, 250)
onBeforeUnmount(() => clearTimeout(timer))

function searchNow(): void {
  clearTimeout(timer)
  if (!props.cityCode || feed.value.status === 'loading' || feed.value.status === 'ready') return
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  void loader.reload(props.channel, props.cityCode)
}

function refresh(): void {
  if (!props.cityCode || feed.value.status !== 'ready') return
  void loader.reload(props.channel, props.cityCode, true)
}

function open(article: ContentArticleCard): void {
  const url = article.kind === 'VIDEO'
    ? buildContentVideoFeedUrl(feed.value.cityCode, article.articleId)
    : buildContentArticleUrl(article.articleId, feed.value.cityCode)
  emit('open', url)
}

defineExpose({ searchNow, refresh, loadMore: loader.loadMore })
</script>

<template>
  <view class="discover-results">
    <view v-if="!cityCode" class="discover-results__status">请先在发现页选择城市</view>
    <view v-else-if="feed.status === 'error'" class="discover-results__status" role="alert">
      搜索失败，请检查网络后重试
      <button class="discover-results__action" data-testid="discover-search-retry" @click="searchNow">重试</button>
    </view>
    <view v-else-if="feed.status !== 'ready'" class="discover-results__status" role="status">正在搜索…</view>
    <view v-else-if="!feed.entries.length" class="discover-results__status" data-testid="discover-search-empty" role="status">
      没有找到相关{{ channel === 'RECOMMEND' ? '内容' : CONTENT_KIND_LABELS[channel] }}，换个关键词试试
    </view>
    <template v-else>
      <view class="discover-results__list">
        <button
          v-for="article in feed.entries"
          :key="article.articleId"
          class="discover-results__row"
          data-testid="discover-search-result"
          @click="open(article)"
        >
          <view v-if="article.coverImage || article.kind === 'VIDEO'" class="discover-results__cover">
            <ContentThumb
              v-if="article.coverImage"
              :image="article.coverImage"
              :tone="articleCoverTone(article)"
              :tag="CONTENT_KIND_LABELS[article.kind]"
            />
            <text v-else class="discover-results__type" :style="{ ...articleCoverTone(article) }">{{ CONTENT_KIND_LABELS[article.kind] }}</text>
            <text v-if="article.video" class="discover-results__duration">{{ formatVideoDuration(article.video.durationSeconds) }}</text>
          </view>
          <view class="discover-results__body">
            <SearchHighlight class="discover-results__title" :parts="highlightKeyword(article.title, keyword)" />
            <SearchHighlight class="discover-results__author" :parts="highlightKeyword(article.author.name, keyword)" />
            <view class="discover-results__meta">
              <text v-if="!article.coverImage && article.kind === 'KNOWLEDGE'">{{ CONTENT_KIND_LABELS[article.kind] }}</text>
              <text>{{ formatContentDay(article.publishedAt) }}</text>
              <text v-if="article.sponsored" class="discover-results__ad">广告</text>
              <text v-if="article.sample">示例</text>
            </view>
          </view>
        </button>
      </view>
      <view v-if="feed.loadingMore" class="discover-results__status" role="status">正在加载…</view>
      <button v-else-if="feed.hasMore" class="discover-results__action" @click="loader.loadMore()">
        {{ feed.loadMoreFailed ? '加载失败，点击重试' : '加载更多' }}
      </button>
      <view v-else class="discover-results__status">没有更多内容了</view>
    </template>
  </view>
</template>

<style scoped>
.discover-results {
  color: #627187;
  font-size: 13px;
  line-height: 18px;
}

button {
  width: 100%;
  margin: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  font: inherit;
}

button::after {
  border: 0;
}

.discover-results__status {
  padding: 18px 0;
  text-align: center;
}

.discover-results__action {
  padding: 14px 0;
  color: #ba470b;
}

.discover-results__list {
  padding: 0 12px;
  overflow: hidden;
  border-radius: 12px;
  background: #fff;
}

.discover-results__row {
  display: flex;
  padding: 12px 0;
  align-items: center;
  gap: 12px;
  color: inherit;
  text-align: left;
}

.discover-results__row + .discover-results__row {
  border-top: 1px solid #f0f1f3;
}

.discover-results__cover {
  position: relative;
  width: 32%;
  max-width: 120px;
  height: 84px;
  flex: none;
  overflow: hidden;
  border-radius: 8px;
}

.discover-results__type {
  display: flex;
  height: 100%;
  align-items: center;
  justify-content: center;
  font-weight: 600;
}

.discover-results__duration {
  position: absolute;
  right: 5px;
  bottom: 5px;
  padding: 0 5px;
  border-radius: 5px;
  color: #fff;
  background: rgba(0, 0, 0, 0.65);
  font-size: 11px;
}

.discover-results__body {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.discover-results__title {
  display: -webkit-box;
  overflow: hidden;
  color: #202c42;
  font-size: 15px;
  font-weight: 600;
  line-height: 21px;
  text-wrap: balance;
  word-break: break-all;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.discover-results__title :deep(.search-highlight__hit) {
  display: inline-block;
  max-width: 100%;
  vertical-align: top;
  white-space: normal;
}

.discover-results__author {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.discover-results__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.discover-results__ad {
  padding: 0 4px;
  border-radius: 4px;
  color: #ba470b;
  background: #fff0e3;
}
</style>
