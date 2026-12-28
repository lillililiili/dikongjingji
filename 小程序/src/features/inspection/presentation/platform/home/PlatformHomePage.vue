<script setup lang="ts">
import { ref } from 'vue'
import HomeCarousel from '@/app-shell/components/HomeCarousel.vue'
import type { HomeCarouselSlide } from '@/app-shell/navigation/home-carousel'
import type { HomeEntryTarget } from '@/app-shell/navigation/home-channels'
import { MALL_PREVIEW_ENABLED } from '@/features/mall/application/mall-preview'
import { CONTENT_PREVIEW_ENABLED } from '@/features/content/application/content-preview'
import IndustryNews from '@/features/recommend/presentation/IndustryNews.vue'
import HomeShortcuts from '@/features/recommend/presentation/HomeShortcuts.vue'
import HomeProductShelves from '@/features/recommend/presentation/HomeProductShelves.vue'

withDefaults(defineProps<{
  cityCode: string
  cityName: string
  showLocal?: boolean
  carouselSlides: readonly HomeCarouselSlide[]
  carouselError?: boolean
  carouselActive: boolean
}>(), { showLocal: true })

const emit = defineEmits<{
  retryCarousel: []
  selectEntry: [target: HomeEntryTarget]
}>()
const shelves = ref<InstanceType<typeof HomeProductShelves> | null>(null)
defineExpose({ loadMore: () => shelves.value?.loadMore() })
</script>

<template>
  <view class="platform-home">
    <HomeCarousel
      v-if="carouselSlides.length"
      :slides="carouselSlides"
      :active="carouselActive"
      @select="emit('selectEntry', $event)"
    />
    <view v-else-if="carouselError" class="platform-home__carousel-error" aria-live="polite">
      <text>推荐轮播加载失败</text>
      <button class="platform-home__carousel-retry" data-testid="carousel-retry" @click="emit('retryCarousel')">重新加载轮播</button>
    </view>
    <HomeShortcuts :local="showLocal" @select="emit('selectEntry', $event)" />
    <IndustryNews v-if="CONTENT_PREVIEW_ENABLED && showLocal" :city-code="cityCode" :active="carouselActive" />
    <HomeProductShelves
      v-if="MALL_PREVIEW_ENABLED"
      :key="`${cityCode}-${showLocal}`"
      ref="shelves"
      :city-code="cityCode"
      :city-name="cityName"
      :show-local="showLocal"
      :active="carouselActive"
    />
    <view v-else-if="!carouselSlides.length && !carouselError" class="platform-home__empty">
      <text>暂无推荐内容</text>
      <button class="platform-home__empty-action" @click="emit('selectEntry', { type: 'CHANNEL', channel: 'SERVICE' })">浏览专业服务</button>
    </view>
  </view>
</template>

<style scoped>
.platform-home {
  display: flex;
  flex-direction: column;
  background: #fff;
  padding: 4px var(--app-page-horizontal-gutter) 0;
  color: #1f2329;
}
.platform-home__carousel-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 12px;
  border-radius: 12px;
  background: #fff;
  color: var(--app-secondary-text);
  font-size: 13px;
}
.platform-home__carousel-retry {
  margin: 0;
  padding: 0 8px;
  min-height: 44px;
  color: #da5000;
  background: transparent;
  font-size: 13px;
  line-height: 44px;
}
.platform-home__carousel-retry::after { border: 0; }
.platform-home__empty { display: grid; justify-items: center; gap: 10px; padding: 28px 0; color: var(--app-secondary-text); }
.platform-home__empty-action { margin: 0; border-radius: 24px; background: white; color: #da5000; font-size: 14px; }
.platform-home__empty-action::after { border: 0; }
</style>
