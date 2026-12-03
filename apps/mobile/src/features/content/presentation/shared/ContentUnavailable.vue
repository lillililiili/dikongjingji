<script setup lang="ts">
// What the article and topic pages show in a public build, where the discover content is not open yet;
// the video feed also uses it, with its own words, when neither the link nor the build names a city.
withDefaults(defineProps<{ message?: string }>(), { message: '发现频道尚未开通' })
</script>

<template>
  <view class="content-unavailable" data-testid="content-unavailable">
    <text>{{ message }}</text>
  </view>
</template>

<style scoped>
.content-unavailable {
  display: flex;
  min-height: 100vh;
  align-items: center;
  justify-content: center;
  color: #8a929b;
  background: #f7f8fa;
  font-size: 14px;
}
</style>
