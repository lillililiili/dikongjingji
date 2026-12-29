<script setup lang="ts">
import insurance from '@/features/recommend/presentation/insurance.json'
</script>

<template>
  <view class="insurance" data-testid="insurance-page">
    <!-- #ifdef H5 -->
    <iframe :src="insurance.url" title="保险服务" referrerpolicy="no-referrer" />
    <!-- #endif -->
    <!-- #ifndef H5 -->
    <web-view :src="insurance.url" />
    <!-- #endif -->
  </view>
</template>

<style scoped>
.insurance { position: fixed; inset: var(--window-top, 0px) 0 0; background: white; }
.insurance iframe { display: block; width: 100%; height: 100%; border: 0; }
</style>
