<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import {
  HOME_CAROUSEL_INTERVAL_MS,
  type HomeCarouselSlide,
} from '@/app-shell/navigation/home-carousel'
import type { HomeEntryTarget } from '@/app-shell/navigation/home-channels'
import { useThumbnail } from '@/shared/ui/use-thumbnail'

const { thumbnail, retryOriginal } = useThumbnail()

// Native aspectFill preserves a centred crop. Keep the original CSS for custom focal points.
function bannerThumbnail(slide: HomeCarouselSlide): string {
  if (slide.layout === 'LEGACY' || slide.focusX !== 50 || slide.focusY !== 50) return ''
  const src = thumbnail(slide.imageUrl, 960)
  return src === slide.imageUrl ? '' : src
}

const props = defineProps<{
  slides: readonly HomeCarouselSlide[]
  // False while the home page or the recommend channel is hidden, so slides do not advance unseen.
  active: boolean
}>()

const emit = defineEmits<{
  select: [target: HomeEntryTarget]
}>()

const currentIndex = ref(0)
const carousel = ref<{ $el: HTMLElement } | null>(null)
const motion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null
const reducedMotion = ref(motion?.matches ?? false)
const pageHidden = ref(false)
const hovering = ref(false)
const focused = ref(false)
const hasSeveralSlides = computed(() => props.slides.length > 1)
const autoplay = computed(() => hasSeveralSlides.value && props.active && !reducedMotion.value
  && !pageHidden.value && !hovering.value && !focused.value)

function syncMotion(): void { reducedMotion.value = motion?.matches ?? false }
function syncVisibility(): void { pageHidden.value = document.hidden }

onMounted(() => {
  motion?.addEventListener?.('change', syncMotion)
  if (typeof document !== 'undefined') {
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
  }
})
onBeforeUnmount(() => {
  motion?.removeEventListener?.('change', syncMotion)
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', syncVisibility)
})

// On H5 uni-view converts component events to UniApp events, dropping pointer coordinates.
watch(carousel, (view, _, onCleanup) => {
  // #ifdef H5
  const el = view?.$el
  if (!el) return
  let start: { x: number; y: number } | undefined
  let dragged = false
  function enter(event: PointerEvent) { hovering.value = event.pointerType === 'mouse' }
  function leave() { hovering.value = false }
  function focusIn() { focused.value = true }
  function focusOut() { focused.value = false }
  function pointerDown(event: PointerEvent) {
    start = { x: event.clientX, y: event.clientY }
    dragged = false
  }
  function pointerMove(event: PointerEvent) {
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) dragged = true
  }
  function pointerUp(event: PointerEvent) {
    pointerMove(event)
    start = undefined
  }
  function suppressDragClick(event: MouseEvent) {
    if (dragged && event.detail !== 0) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    dragged = false
  }
  function activateWithKeyboard(event: KeyboardEvent) {
    if (!(event.target instanceof HTMLElement) || !event.target.matches('.home-carousel__slide')) return
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (step && hasSeveralSlides.value) {
      event.preventDefault()
      currentIndex.value = (currentIndex.value + step + props.slides.length) % props.slides.length
      void nextTick(() => el?.querySelector<HTMLElement>('.home-carousel__slide[tabindex="0"]')?.focus({ preventScroll: true }))
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const slide = props.slides[currentIndex.value]
      if (slide && !event.repeat) emit('select', slide.target)
    }
  }
  el.addEventListener('keydown', activateWithKeyboard)
  el.addEventListener('pointerenter', enter)
  el.addEventListener('pointerleave', leave)
  el.addEventListener('focusin', focusIn)
  el.addEventListener('focusout', focusOut)
  el.addEventListener('pointerdown', pointerDown, true)
  el.addEventListener('pointermove', pointerMove, true)
  el.addEventListener('pointerup', pointerUp, true)
  el.addEventListener('click', suppressDragClick, true)
  onCleanup(() => {
    el.removeEventListener('keydown', activateWithKeyboard)
    el.removeEventListener('pointerenter', enter)
    el.removeEventListener('pointerleave', leave)
    el.removeEventListener('focusin', focusIn)
    el.removeEventListener('focusout', focusOut)
    el.removeEventListener('pointerdown', pointerDown, true)
    el.removeEventListener('pointermove', pointerMove, true)
    el.removeEventListener('pointerup', pointerUp, true)
    el.removeEventListener('click', suppressDragClick, true)
    hovering.value = false
    focused.value = false
  })
  // #endif
})

function handleChange(event: Event): void {
  const current = (
    event as Event & {
      detail?: {
        current?: number
      }
    }
  ).detail?.current

  currentIndex.value = current ?? 0
}

watch(() => props.slides.length, (slideCount) => {
  if (currentIndex.value >= slideCount) currentIndex.value = 0
})
</script>

<template>
  <view
    v-if="slides.length"
    ref="carousel"
    class="home-carousel"
    data-testid="home-carousel"
    :data-current-slide="slides[currentIndex]?.id"
    aria-roledescription="轮播图"
    aria-label="热门精选"
  >
    <swiper
      class="home-carousel__swiper"
      :current="currentIndex"
      :autoplay="autoplay"
      :interval="HOME_CAROUSEL_INTERVAL_MS"
      :circular="hasSeveralSlides"
      :duration="350"
      @change="handleChange"
    >
      <swiper-item v-for="(slide, index) in slides" :key="slide.id">
        <button
          :class="[
            'home-carousel__slide promotion-banner',
            `promotion-banner--${slide.layout.toLowerCase()}`,
            `promotion-banner--${slide.tone.toLowerCase()}`,
          ]"
          :data-testid="`home-carousel-slide-${slide.id}`"
          role="button"
          :aria-label="slide.layout === 'POSTER' ? slide.imageAlt || slide.title : [slide.title, slide.actionLabel].join('，')"
          :tabindex="index === currentIndex ? 0 : -1"
          @click="emit('select', slide.target)"
        >
          <image
            v-if="bannerThumbnail(slide)"
            class="promotion-banner__image"
            :src="bannerThumbnail(slide)"
            mode="aspectFill"
            webp
            aria-hidden="true"
            @error="retryOriginal(slide.imageUrl, 960)"
          />
          <view
            v-else
            aria-hidden="true"
            class="promotion-banner__image"
            :style="{
              backgroundImage: `url('${slide.imageUrl.replace(/'/g, '%27')}')`,
              backgroundPosition: slide.layout === 'LEGACY' ? '' : `${slide.focusX}% ${slide.focusY}%`,
            }"
          />
          <template v-if="slide.layout !== 'POSTER'">
            <view class="promotion-banner__fade" />
            <view class="promotion-banner__copy">
              <text v-if="slide.tag" class="promotion-banner__tag">{{ slide.tag }}</text>
              <text class="promotion-banner__title">{{ slide.title }}</text>
              <text v-if="slide.description" class="promotion-banner__description">{{ slide.description }}</text>
              <text
                class="promotion-banner__action"
                :data-testid="`home-carousel-action-${slide.id}`"
              >{{ slide.actionLabel }}</text>
            </view>
          </template>
        </button>
      </swiper-item>
    </swiper>
    <view v-if="hasSeveralSlides" class="home-carousel__pips">
      <button v-for="(slide, index) in slides" :key="slide.id" class="home-carousel__pip"
        :class="{ 'home-carousel__pip--current': index === currentIndex }"
        :aria-label="'第' + (index + 1) + '张'" @tap="currentIndex = index" />
    </view>
  </view>
</template>

<style src="@packages/home-carousel/banner.css"></style>
<style scoped>
.home-carousel {
  overflow: hidden;
  position: relative;
  border-radius: 18px;
  background: #132438;
}

.home-carousel__slide::after {
  pointer-events: none;
  border: 0;
}

.home-carousel__swiper {
  height: clamp(165px, 49vw, 274px);
}

.home-carousel__pips {
  position: absolute; bottom: 3px; left: 50%; transform: translateX(-50%); display: flex; align-items: center;
}
.home-carousel__pip { padding: 8px 2px; margin: 0; background: transparent; }
.home-carousel__pip::after { border: 0; }
.home-carousel__pip::before {
  content: ""; display: block; width: 4px; height: 4px; border-radius: 4px;
  background: rgba(255,255,255,.51); transition: width .25s;
}
.home-carousel__pip--current::before { background: #fff; width: 15px; }
</style>
