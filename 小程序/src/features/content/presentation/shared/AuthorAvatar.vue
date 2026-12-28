<script setup lang="ts">
import { ref } from 'vue'
import { useThumbnail } from '@/shared/ui/use-thumbnail'
import { authorInitial } from '../../application/content-view'
import type { ContentAuthor } from '../../domain/content'

defineProps<{ author: ContentAuthor }>()
const failedUrl = ref<string>()
const { thumbnail, retryOriginal } = useThumbnail()
</script>

<template>
  <view class="author-avatar" aria-hidden="true">
    <image
      v-if="author.avatarUrl && failedUrl !== author.avatarUrl"
      :key="author.avatarUrl"
      class="author-avatar__photo"
      :src="thumbnail(author.avatarUrl, 160)"
      webp
      mode="aspectFill"
      lazy-load
      @error="failedUrl = retryOriginal(author.avatarUrl, 160) ? undefined : author.avatarUrl"
    />
    <text v-else>{{ authorInitial(author.name) }}</text>
  </view>
</template>

<style scoped>
.author-avatar {
  flex-shrink: 0;
  overflow: hidden;
  border-radius: 50%;
}
.author-avatar__photo {
  pointer-events: none;
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
}
</style>
