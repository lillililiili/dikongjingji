<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ number: number; src: string }>()
const status = ref<'loading' | 'ready' | 'failed'>('loading')

function enlarge() {
  if (status.value === 'ready') uni.previewImage({ urls: [props.src], current: props.src })
}
</script>

<template>
  <view class="page" :data-testid="'rule-page-' + number">
    <view v-if="status === 'failed'" class="failure" role="alert">
      <text>第 {{ number }} 页加载失败</text>
      <button role="button" :aria-label="'重新加载第 ' + number + ' 页'" @click="status = 'loading'">重新加载</button>
    </view>
    <button v-else role="button" :aria-label="'放大第 ' + number + ' 页'" :disabled="status !== 'ready'" @click="enlarge">
      <text v-if="status === 'loading'" class="placeholder">正在加载第 {{ number }} 页…</text>
      <image :src="src" mode="widthFix" lazy-load :class="{ waiting: status === 'loading' }"
        @load="status = 'ready'" @error="status = 'failed'" />
      <text v-if="status === 'ready'" class="caption">第 {{ number }} 页 · 点击放大</text>
    </button>
  </view>
</template>

<style scoped>
.page { margin: 12px 0; background: white; color: #536781; font-size: 13px; text-align: center; }
.page button { display: block; padding: 0; margin: 0; background: transparent; border: 0; color: inherit; font-size: inherit; line-height: 1.6; }
.page button::after { border: none; }
.page image { display: block; width: 100%; }
.page image.waiting { height: 1px; opacity: 0; }
.placeholder, .failure { display: block; padding: 32px 0; }
.caption { display: block; padding: 10px; }
.failure button { color: #205dab; min-height: 44px; width: 100%; }
</style>
