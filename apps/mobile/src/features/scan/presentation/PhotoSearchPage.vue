<script setup lang="ts">
import { computed } from 'vue'

import { openSystemSettings } from '@/features/account/application/app-permissions'
import HomeProductCard from '@/features/recommend/presentation/HomeProductCard.vue'
import type { CurrentCity } from '@/shared/city/state/current-city'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { usePhotoSearch } from '../application/use-photo-search'
// #ifdef H5
import { ref } from 'vue'
import WebLens from './WebLens.vue'

const lens = ref<InstanceType<typeof WebLens>>()
const web = (uni.getAppBaseInfo() as { uniPlatform?: string }).uniPlatform !== 'app'
// #endif

const props = defineProps<{ city: CurrentCity | null }>()
const emit = defineEmits<{ back: []; scan: []; product: [id: string] }>()
const { path, results, loading, issue, choose, reset, retry } = usePhotoSearch(() => props.city?.code)
const groups = computed(() => [
  { key: 'same', label: '可能同款', items: results.value?.same ?? [] },
  { key: 'similar', label: '相似商品', items: results.value?.similar ?? [] },
].filter(group => group.items.length))

function select(source: 'camera' | 'album'): void {
  // #ifdef H5
  if (lens.value) return choose(source, lens.value.pickPhoto)
  // #endif
  choose(source)
}

function takePhoto(): void {
  select('camera')
}

function settings(): void {
  if (!openSystemSettings()) uni.showToast({ title: '请在系统设置中开启相应权限', icon: 'none' })
}

defineExpose({ takePhoto })
</script>

<template>
  <view class="finder" :class="{ 'finder--results': path }" data-testid="scan-page">
    <view class="finder__head">
      <button class="finder__back" aria-label="返回" data-testid="scan-back" @click="path ? reset() : emit('back')">
        <LineIcon name="back" :size="22" color="#fff" :stroke-width="2" />
      </button>
      <text class="finder__title" role="heading">{{ path ? '识别结果' : '扫一扫' }}</text>
      <view v-if="city" class="finder__city">
        <LineIcon name="pin" :size="15" color="#cbd2dc" />
        <text>{{ city.name }}</text>
      </view>
    </view>

    <template v-if="!path">
      <view class="finder__stage">
        <!-- #ifdef H5 -->
        <WebLens v-if="web && city" ref="lens" mode="photo" />
        <image v-else class="finder__guide" src="./photo-guide.svg" mode="aspectFit" aria-hidden="true" />
        <!-- #endif -->
        <!-- #ifndef H5 -->
        <image class="finder__guide" src="./photo-guide.svg" mode="aspectFit" aria-hidden="true" />
        <!-- #endif -->
        <text class="finder__lead">拍照找同款</text>
        <text class="finder__hint">拍清一件商品，找同款和相似商品</text>
        <view v-if="issue" class="finder__notice" role="alert" data-testid="scan-error">
          <text>{{ issue.message }}</text>
          <button v-if="issue.settings" class="finder__link" data-testid="scan-permissions" @click="settings">去设置</button>
          <button v-if="!city" class="finder__link" @click="emit('back')">返回首页</button>
        </view>
      </view>
      <view class="finder__tools">
        <button class="finder__tool" data-testid="scan-album" aria-label="从相册选择图片" @click="select('album')">
          <view class="finder__action"><LineIcon name="image" :size="25" color="#fff" /></view>
          <text>相册</text>
        </button>
        <button class="finder__tool finder__tool--main" data-testid="scan-camera" aria-label="拍照找商品" @click="takePhoto">
          <view class="finder__action"><LineIcon name="camera" :size="32" color="#fff" :stroke-width="1.9" /></view>
          <text>拍照</text>
        </button>
        <button class="finder__tool" data-testid="scan-code" aria-label="扫码" @click="emit('scan')">
          <view class="finder__action"><LineIcon name="scan" :size="24" color="#fff" /></view>
          <text>扫码</text>
        </button>
      </view>
      <text class="finder__privacy">照片将上传，仅用于本次商品识别</text>
    </template>

    <template v-else>
      <view class="finder__summary">
        <image class="finder__preview" :src="path" mode="aspectFill" alt="本次识别的商品照片" />
        <text class="finder__summary-title">{{ loading ? '正在查找商品…' : '商品照片' }}</text>
        <button class="finder__reset" data-testid="scan-reset" @click="reset">{{ loading ? '取消' : '换张图' }}</button>
      </view>
      <view class="finder__sheet" aria-live="polite">
        <view v-if="loading" class="finder__status" role="status" data-testid="scan-loading">
          <view class="finder__spinner"><LineIcon name="spinner" :size="34" color="#ff6a00" /></view>
          <text>正在比对商城里的商品图片</text>
        </view>
        <view v-else-if="issue" class="finder__status" role="alert" data-testid="scan-error">
          <text>{{ issue.message }}</text>
          <button v-if="issue.retry" class="finder__primary" data-testid="scan-retry" @click="retry">重新识别</button>
          <button v-else class="finder__primary" @click="reset">重新选图</button>
        </view>
        <view v-else-if="!groups.length" class="finder__status" data-testid="scan-empty">
          <LineIcon name="search" :size="36" color="#8490a0" />
          <text class="finder__heading">暂时没找到匹配的商品</text>
          <text>试试靠近一些，拍清商品正面</text>
          <button class="finder__primary" @click="reset">重新拍照或选图</button>
        </view>
        <view v-for="group in groups" :key="group.key" class="finder__group" :data-testid="'scan-' + group.key">
          <text class="finder__heading" role="heading">{{ group.label }}</text>
          <view class="finder__grid" :class="{ 'finder__grid--single': group.items.length === 1 }">
            <HomeProductCard v-for="item in group.items" :key="item.productId" :product="item"
              @select="emit('product', item.productId)" />
          </view>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.finder {
  display: flex; flex-direction: column; min-height: 100vh; box-sizing: border-box;
  background: radial-gradient(ellipse at 50% 38%, #29313b, #16181b 64%); color: #fff;
}
.finder--results { background: #16181b; }
button {
  margin: 0; padding: 0; border: 0; color: inherit; background: transparent;
  font-family: inherit; font-size: 14px; line-height: 1.4;
}
button::after { border: 0; }
button:focus-visible { outline: 2px solid #ff8d46; outline-offset: 2px; }
.finder__head, .finder__summary {
  display: flex; align-items: center;
  padding: calc(var(--status-bar-height, 0px) + 8px) 18px 8px 8px;
}
.finder__back, .finder__action { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; }
.finder__title, .finder__heading { font-size: 18px; line-height: 1.4; font-weight: 700; }
.finder__title { margin-left: 4px; }
.finder__city { display: flex; align-items: center; max-width: 50%; margin-left: auto; color: #cbd2dc; font-size: 13px; }
.finder__city text { margin-left: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.finder__stage, .finder__status, .finder__tool, .finder__notice {
  display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
}
.finder__stage { flex: 1; padding: 24px 18px 36px; }
.finder__guide { width: min(72vw, 312px); height: min(60vw, 32vh, 260px); margin-bottom: 26px; }
.finder__lead { font-size: 23px; line-height: 1.4; font-weight: 700; }
.finder__hint { margin-top: 8px; color: #cbd2dc; font-size: 14px; line-height: 1.5; }
.finder__notice { margin-top: 16px; color: #ffbe91; font-size: 13px; line-height: 1.6; }
.finder__link { color: #fff; min-height: 44px; text-decoration: underline; }
.finder__tools {
  display: flex; justify-content: space-between; align-items: center;
  width: min(86%, 360px); margin: 0 auto;
}
.finder__tool { width: 30%; border-radius: 12px; }
.finder__action { width: 48px; height: 48px; margin-bottom: 10px; border-radius: 50%; background: #30353b; }
.finder__tool--main { font-weight: 700; padding-top: 8px; }
.finder__tool--main .finder__action {
  width: 68px; height: 68px; margin-bottom: 14px; background: #ff6a00; box-shadow: 0 0 0 4px #16181b, 0 0 0 6px #fff;
}
.finder__tool:active .finder__action { transform: scale(.94); }
.finder__privacy {
  margin: 24px 0 calc(22px + env(safe-area-inset-bottom));
  color: #adb5be; font-size: 12px; line-height: 1.4; text-align: center;
}
.finder__summary { padding: 8px 18px 20px; }
.finder__preview { width: 60px; height: 60px; flex: none; border-radius: 10px; background: #30353b; }
.finder__summary-title { margin: 0 12px; font-size: 15px; font-weight: 600; }
.finder__reset {
  flex: none; margin-left: auto; padding: 10px 16px; border: 1px solid #737881;
  border-radius: 24px;
}
.finder__sheet {
  flex: 1; padding: 20px 14px calc(24px + env(safe-area-inset-bottom));
  border-radius: 20px 20px 0 0; background: #f4f6f8; color: #202c42;
}
.finder__status { min-height: 40vh; color: #566275; font-size: 14px; line-height: 1.6; }
.finder__status > * + * { margin-top: 14px; }
.finder__primary { padding: 12px 22px; margin-top: 4px; border-radius: 24px; background: #ff6a00; color: #fff; font-weight: 600; }
.finder__heading { color: #202c42; }
.finder__group + .finder__group { margin-top: 24px; }
.finder__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
.finder__grid--single { grid-template-columns: minmax(0, 1fr); }
.finder__grid--single :deep(.goods-card) { flex-direction: row; }
.finder__grid--single :deep(.goods-card__picture) { width: 38%; height: auto; padding-top: 38%; }
.finder__grid--single :deep(.goods-card__body) { min-width: 0; padding: 12px; }
.finder__spinner { animation: turn .9s linear infinite; }
@keyframes turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .finder__spinner { animation: none; } }
</style>
