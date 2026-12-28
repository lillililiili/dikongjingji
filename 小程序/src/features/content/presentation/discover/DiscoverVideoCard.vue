<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'
import { useThumbnail } from '@/shared/ui/use-thumbnail'

import { AUTHOR_AVATAR_COLORS, CONTENT_KIND_TONES } from '../../application/content-view'
import { formatVideoDuration } from '../../application/video-view'
import type { ContentArticleCard } from '../../domain/content'
import DiscoverCount from './DiscoverCount.vue'
import AuthorAvatar from '../shared/AuthorAvatar.vue'

// A video in the discover waterfall: the poster with the duration on it,
// the title, the author. Tapping it opens the vertical stream at this video.
const props = defineProps<{ card: ContentArticleCard; wide?: boolean; cityCode?: string; revision?: number }>()
const emit = defineEmits<{ open: []; dismiss: [] }>()

const poster = computed(() => props.card.coverImage ?? null)
const { thumbnail, retryOriginal } = useThumbnail()
const edge = computed(() => props.wide ? 960 : 480)
const coverFailed = ref(false)
watch(() => props.card.coverImage?.url, () => {
  coverFailed.value = false
})
const showPoster = computed(() => Boolean(poster.value && !coverFailed.value))
// Portrait videos stand taller in the waterfall, as the board's 236 and 176.
const tall = computed(() => props.card.video?.orientation !== 'LANDSCAPE')
const duration = computed(() => (props.card.video ? formatVideoDuration(props.card.video.durationSeconds) : ''))

// The board's play triangle, on the 24 grid of LineIcon.
const PLAY = 'M6 3l15 9-15 9z'
</script>

<template>
  <button
    :class="['video-card', { 'video-card--wide': wide }]"
    :data-testid="`discover-video-${card.articleId}`"
    :aria-label="`视频：${card.title}${duration ? `，时长 ${duration}` : ''}`"
    @click="emit('open')"
    @longpress="emit('dismiss')"
  >
    <view
      :class="['video-card__cover', { 'video-card__cover--tall': tall }]"
      :style="{ background: showPoster ? '#eef0f3' : CONTENT_KIND_TONES.VIDEO.background }"
    >
      <image
        v-if="showPoster && poster"
        class="video-card__image"
        :src="thumbnail(poster.url, edge)"
        webp
        mode="aspectFill"
        lazy-load
        :aria-label="poster.alt"
        @error="coverFailed = !retryOriginal(poster.url, edge)"
      />
      <view v-else class="video-card__plain"><LineIcon :d="PLAY" :size="36" fill="#fff" color="#fff" /></view>
      <view v-if="showPoster" class="video-card__badge" aria-hidden="true">
        <LineIcon :d="PLAY" :size="10" fill="#ffffff" color="#ffffff" />
      </view>
      <view v-if="duration" class="video-card__scrim" aria-hidden="true" />
      <view v-if="duration" class="video-card__corner" data-testid="discover-video-duration">
        <LineIcon :d="PLAY" :size="8" fill="#ffffff" color="#ffffff" />
        <text>{{ duration }}</text>
      </view>
    </view>
    <text class="video-card__title">{{ card.title }}</text>
    <view class="video-card__meta">
      <AuthorAvatar class="video-card__avatar" :author="card.author" :style="{ background: AUTHOR_AVATAR_COLORS[card.author.kind] }" />
      <text class="video-card__author">{{ card.author.name }}</text>
      <text v-if="card.sponsored" class="video-card__ad" data-testid="content-sponsored">广告</text>
      <text v-if="card.sample" class="video-card__sample" data-testid="content-sample">示例</text>
      <DiscoverCount v-if="cityCode" :article-id="card.articleId" :city-code="cityCode" :revision="revision ?? 0" video />
    </view>
  </button>
</template>

<style scoped>
/* Sizes and colours follow the board Discover's video card (390 wide). */
.video-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  width: 100%;
  color: #17191d;
  background: #ffffff;
  font-family: inherit;
  line-height: normal;
  text-align: left;
}

.video-card::after {
  border: 0;
}

.video-card__cover {
  position: relative;
  display: flex;
  width: 100%;
  height: auto;
  aspect-ratio: 1.1;
  border-radius: 11px;
  overflow: hidden;
}

.video-card__cover--tall {
  aspect-ratio: .78;
}

.video-card__image {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.video-card__plain { margin: auto; opacity: .85; }

.video-card__badge {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  width: 22px;
  height: 22px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(5,9,17,.56);
  pointer-events: none;
}

.video-card__scrim {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 44px;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.28) 100%);
  pointer-events: none;
}

.video-card__corner {
  position: absolute;
  right: 8px;
  bottom: 8px;
  display: flex;
  height: 22px;
  align-items: center;
  gap: 4px;
  padding: 0 7px;
  border-radius: 999px;
  color: #ffffff;
  background: rgba(5,9,17,.56);
  font-size: 11px;
  white-space: nowrap;
}

.video-card__title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
  padding: 8px 3px 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 21px;
}

.video-card__sample {
  color: #687588;
  font-size: 11px;
  font-weight: 400;
  line-height: 17px;
  white-space: nowrap;
}

.video-card__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 3px 0;
  color: #626f82;
  font-size: 12px;
  line-height: 17px;
}

.video-card__avatar {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: #ffffff;
  font-size: 10px;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
}

.video-card__author {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.video-card__ad {
  flex-shrink: 0;
  padding: 0 4px;
  border: 1px solid #c9d3e1;
  border-radius: 4px;
  color: #627187;
  font-size: 11px;
  line-height: 15px;
  white-space: nowrap;
}

.video-card--wide .video-card__cover { height: auto; aspect-ratio: 16 / 9; }
.video-card--wide .video-card__title { font-size: 18px; line-height: 25px; padding: 12px 12px 0; }
.video-card--wide .video-card__meta { padding: 8px 12px 12px; }
</style>
