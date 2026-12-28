<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { MallProductCard } from '@/features/mall/domain/mall'
import { shopSlides } from '../application/shop-carousel'
import { useThumbnail } from '@/shared/ui/use-thumbnail'
import LineIcon from '@/shared/ui/LineIcon.vue'

const props = defineProps<{ items: MallProductCard[]; active: boolean }>()
const emit = defineEmits<{ select: [id: string] }>()
const { thumbnail, retryOriginal } = useThumbnail()
const failed = ref<string[]>([])
const slides = computed(() => shopSlides(props.items).filter(slide => !failed.value.includes(slide.url)))
const current = ref(0)
watch(() => slides.value.map(slide => slide.productId).join(','), () => { current.value = 0 })

function imageFailed(url: string): void {
  if (!retryOriginal(url) && !failed.value.includes(url)) failed.value.push(url)
}
</script>

<template>
  <view v-if="slides.length" class="hero" data-testid="shop-carousel">
    <swiper class="hero__swiper" :current="current" :autoplay="active && slides.length > 1"
      :interval="6200" :duration="420" :circular="slides.length > 1" @change="current = $event.detail.current">
      <swiper-item v-for="slide in slides" :key="slide.productId">
        <button class="hero__card" :aria-label="slide.name + '，' + slide.action" @tap="emit('select', slide.productId)">
          <image class="hero__image" :src="thumbnail(slide.url)" :alt="slide.name" mode="aspectFill" webp lazy-load @error="imageFailed(slide.url)" />
          <view class="hero__copy">
            <text class="hero__title">{{ slide.name }}</text>
            <text class="hero__sub">{{ slide.sellers }}</text>
            <view class="hero__price">{{ slide.action }}<LineIcon name="chevronRight" color="#fff" :size="15" /></view>
          </view>
        </button>
      </swiper-item>
    </swiper>
    <view v-if="slides.length > 1" class="hero__progress" aria-hidden="true">
      <view v-for="(slide, index) in slides" :key="slide.productId" class="hero__dot" :class="{ 'hero__dot--on': index === current }" />
    </view>
  </view>
</template>

<style scoped>
.hero { position: relative; border-radius: 19px; overflow: hidden; background: #24272e; }
.hero__swiper { height: clamp(224px, 66vw, 340px); }
.hero__card { position: relative; width: 100%; height: 100%; margin: 0; padding: 0; text-align: left; border-radius: 0; background: transparent; }
.hero__card::after { border: 0; }
.hero__image { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
.hero__copy {
  position: relative; box-sizing: border-box; height: 100%; display: flex; flex-direction: column;
  align-items: flex-start; padding: 20px; line-height: 1.36; color: #fff;
  background: linear-gradient(165deg,rgba(12,17,24,.68),rgba(18,24,31,.19) 35%,transparent 54%),
    linear-gradient(0deg,rgba(16,18,22,.48),transparent 28%);
}
.hero__title {
  font-size: clamp(21px, 6.15vw, 29px); letter-spacing: -.5px; line-height: 1.28; font-weight: 700;
  text-shadow: 0 1px 8px #10121640; display: -webkit-box; -webkit-box-orient: vertical;
  -webkit-line-clamp: 2; overflow: hidden; word-break: break-all;
}
.hero__sub { margin-top: 6px; font-size: 13px; text-shadow: 0 1px 4px #10121670; }
.hero__price { display: flex; align-items: center; gap: 6px; margin-top: auto; max-width: 74%; font-size: 18px; font-weight: 650; text-shadow: 0 1px 4px #10121660; }
.hero__progress { position: absolute; display: flex; right: 16px; bottom: 28px; gap: 8px; align-items: center; pointer-events: none; }
.hero__dot { width: 5px; height: 5px; border-radius: 5px; background: rgba(255,255,255,.565); }
.hero__dot--on { width: 19px; height: 4px; background: #fff; }
</style>
