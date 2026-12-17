<script setup lang="ts">
import { useMediaPreview } from '@/core/ops/use-media-preview'

// 投稿的封面或视频：本平台上传的素材，按文件名带登录读回来再显示。
const props = defineProps<{ url: string, video?: boolean, full?: boolean, alt?: string }>()

const { source, failed } = useMediaPreview(() => props.url)
</script>

<template>
  <span v-if="failed" class="submission-media__failed">读不到</span>
  <video v-else-if="video && source" class="submission-media__video" :src="source" controls autoplay
         data-testid="video-review-player" />
  <img v-else-if="source" :class="full ? 'submission-media__full' : 'submission-media__image'" :src="source" :alt="alt || '封面'">
  <span v-else class="submission-media__loading">加载中…</span>
</template>

<style scoped>
.submission-media__full {
  display: block;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: min(26vh, 260px);
  object-fit: contain;
  margin: 0 auto;
}

.submission-media__image {
  width: 54px;
  height: 72px;
  object-fit: cover;
  border-radius: 4px;
  background: #1f2329;
}

.submission-media__video {
  display: block;
  width: 100%;
  max-height: 70vh;
  background: #000;
}

.submission-media__failed,
.submission-media__loading {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
