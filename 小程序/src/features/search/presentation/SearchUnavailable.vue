<script setup lang="ts">
// What the search pages show in a public build, where the global search is not open yet; the results
// page also uses it, with its own words, when the link carries no keyword.
withDefaults(defineProps<{ message?: string }>(), { message: '搜索功能尚未开通' })
</script>

<template>
  <view class="search-unavailable" data-testid="search-unavailable">
    <text>{{ message }}</text>
  </view>
</template>

<style scoped>
.search-unavailable {
  display: flex;
  min-height: 100vh;
  align-items: center;
  justify-content: center;
  color: #738096;
  background: #f5f7fc;
  font-size: 14px;
}
</style>
