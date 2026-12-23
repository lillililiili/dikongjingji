<script setup lang="ts">
import { ref } from 'vue'
import { authorInitial } from '../../application/content-view'
import type { ContentAuthor } from '../../domain/content'

defineProps<{ author: ContentAuthor }>()
const failedUrl = ref<string>()
</script>

<template>
  <view class="author-avatar" aria-hidden="true">
    <image
      v-if="author.avatarUrl && failedUrl !== author.avatarUrl"
      :key="author.avatarUrl"
      class="author-avatar__photo"
      :src="author.avatarUrl"
      mode="aspectFill"
      lazy-load
      @error="failedUrl = author.avatarUrl"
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
