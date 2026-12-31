<script setup lang="ts">
import { relatedContentArticleUrl, type RelatedContentRow } from '../../application/related-content'

import LineIcon from '@/shared/ui/LineIcon.vue'

const props = defineProps<{
  rows: RelatedContentRow[]
  cityCode: string
  productLayout?: boolean
}>()

function openArticle(row: RelatedContentRow): void {
  uni.navigateTo({ url: relatedContentArticleUrl(row, props.cityCode) })
}
</script>

<template>
  <view class="related" data-testid="content-related">
    <text class="related__title">{{ productLayout ? '相关作品与资讯' : '相关内容' }}</text>
    <button
      v-for="row in rows"
      :key="row.articleId"
      class="related__row"
      :class="{ post: productLayout }"
      :data-testid="`content-related-${row.articleId}`"
      @click="openArticle(row)"
    >
      <view
        class="related__thumb"
        :class="{ 'post-image': productLayout }"
        :style="{ background: row.image ? (row.image.cutout ? '#f0edff' : '#eef0f3') : row.tone.background }"
      >
        <image
          v-if="row.image"
          class="related__image"
          :src="row.image.url"
          :mode="row.image.cutout ? 'aspectFit' : 'aspectFill'"
          lazy-load
          :aria-label="row.image.alt"
        />
        <view v-if="row.video" class="related__play" :class="{ 'post-play': productLayout }">
          <LineIcon d="M7 4l12 8-12 8z" color="#fff" :size="16" />
        </view>
      </view>
      <view class="related__copy">
        <text class="related__kind">{{ productLayout && row.video ? '视频作品 · ' : '' }}{{ row.kindLine }}</text>
        <text class="related__name">{{ row.title }}</text>
      </view>
    </button>
  </view>
</template>

<style scoped>
.related {
  display: flex;
  margin: 0 16px;
  flex-direction: column;
  gap: 10px;
}

.related__title {
  color: #202c42;
  font-size: 16px;
  font-weight: 700;
}

.related__row {
  display: flex;
  width: 100%;
  margin: 0;
  padding: 10px;
  gap: 10px;
  border: 0;
  border-radius: 12px;
  color: #202c42;
  background: #ffffff;
  font-family: inherit;
  line-height: 1.2;
  text-align: left;
  box-sizing: border-box;
}

.related__row::after {
  border: 0;
}

.related__thumb {
  position: relative;
  width: 98px;
  height: 64px;
  flex: none;
  overflow: hidden;
  border-radius: 10px;
}
.related__play {
  display: flex;
  align-items: center;
  justify-content: center;
  position: absolute;
  left: 35px;
  top: 18px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: rgba(5,9,17,.56);
}

.related__image {
  display: block;
  width: 100%;
  height: 100%;
}

.related__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.related__kind {
  color: #1d63c4;
  font-size: 11px;
  line-height: 15px;
}

.related__name {
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  word-break: break-all;
}
.post { align-items: center; padding: 10px 0; gap: 12px; }
.post-image { background: #e9edf1; }
.post-play { top: 50%; left: 50%; transform: translate(-50%, -50%); }
</style>
