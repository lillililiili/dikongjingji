<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useThumbnail } from '@/shared/ui/use-thumbnail'
import type { ContentImage } from '../../domain/content'
import type { Tone } from '../../application/content-view'

const props = defineProps<{
  image: (ContentImage & { cutout?: boolean }) | null
  tone: Tone
  tag: string
  hideImageTag?: boolean
  // The tag's own colours; by default the dark translucent tag of the board.
  tagTone?: Tone | null
  title?: string | null
}>()

const imgFailed = ref(false)
const { thumbnail, retryOriginal } = useThumbnail()
watch(() => props.image?.url, () => {
  imgFailed.value = false
})
const showImage = computed(() => Boolean(props.image && !imgFailed.value))
</script>

<template>
  <view class="content-thumb" :style="{ background: showImage && image ? (image.cutout ? '#f0edff' : '#eef0f3') : tone.background }">
    <image
      v-if="showImage && image"
      class="content-thumb__image"
      :src="thumbnail(image.url)"
      webp
      :mode="image.cutout ? 'aspectFit' : 'aspectFill'"
      lazy-load
      :aria-label="image.alt"
      @error="imgFailed = !retryOriginal(image.url)"
    />
    <text
      v-else-if="title"
      class="content-thumb__title"
      :style="{ color: tone.color }"
    >{{ title }}</text>
    <text
      v-if="!hideImageTag || !showImage"
      class="content-thumb__tag"
      :style="tagTone ? { background: tagTone.background, color: tagTone.color } : undefined"
    >{{ tag }}</text>
  </view>
</template>

<style scoped>
.content-thumb {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  /* The waterfall card's block grows with its title from the cover's minimum height. */
  min-height: inherit;
  overflow: hidden;
  box-sizing: border-box;
}

.content-thumb__image {
  display: block;
  width: 100%;
  height: 100%;
}

.content-thumb__title {
  display: block;
  padding: 34px 10px 12px;
  font-size: 15px;
  font-weight: 700;
  line-height: 22px;
  word-break: break-all;
}

.content-thumb__tag {
  position: absolute;
  top: 6px;
  left: 6px;
  height: 18px;
  padding: 0 6px;
  border-radius: 6px;
  color: #ffffff;
  background: rgba(0, 0, 0, 0.45);
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  white-space: nowrap;
}
</style>
