<script setup lang="ts">
import { getCurrentInstance, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { createKnowledgeEngagementApi } from '../../data/knowledge-engagement-api'
import { contentVideoApi } from '../../data/content-video-api-client'

const props = defineProps<{ articleId: string; cityCode: string; video?: boolean; readers?: boolean; revision: number }>()
const instance = getCurrentInstance()
const visible = ref(false)
const count = ref<number | null>(null)
let observer: UniApp.IntersectionObserver | undefined

onMounted(() => {
  if (typeof uni.createIntersectionObserver !== 'function') {
    visible.value = true
    return
  }
  observer = uni.createIntersectionObserver(instance?.proxy)
  observer.relativeToViewport().observe('.discover-count', entry => { visible.value = entry.intersectionRatio > 0 })
})
onBeforeUnmount(() => observer?.disconnect())

// The feed has no aggregate counts. Read public metadata once on visibility,
// without starting video playback or recording an article read.
let loaded = ''
watch(() => [props.articleId, props.cityCode, props.video, props.readers, props.revision, visible.value],
  async (_, __, onCleanup) => {
    const key = [props.articleId, props.cityCode, props.video, props.readers, props.revision].join(':')
    if (key === loaded) return
    count.value = null
    if (!visible.value || !props.cityCode) return
    let current = true
    onCleanup(() => { current = false })
    try {
      let value: number
      if (props.video) {
        value = (await contentVideoApi.loadVideo(props.articleId, props.cityCode, null)).likeCount
      } else {
        const stats = await createKnowledgeEngagementApi(props.articleId, props.cityCode).load(null)
        value = props.readers ? stats.readerCount : stats.likeCount
      }
      if (current) {
        loaded = key
        count.value = value
      }
    } catch {
      // Counts are optional. Do not show zero when the server is unavailable.
    }
  })
</script>

<template>
  <view class="discover-count">
    <template v-if="count !== null">
      <text v-if="readers" class="readers">{{ count }} 人读过</text>
      <view v-else class="count" :aria-label="count + ' 人点赞'">
        <LineIcon name="heart" :size="14" color="#727985" />{{ count }}
      </view>
    </template>
  </view>
</template>

<style scoped>
.discover-count { min-width: 1px; min-height: 16px; font-size: 12px; font-variant-numeric: tabular-nums; }
.count { display: flex; align-items: center; gap: 3px; }
.readers { white-space: nowrap; }
</style>
