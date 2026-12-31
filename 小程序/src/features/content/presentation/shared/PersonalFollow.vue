<script setup lang="ts">
function follow() {
  uni.showToast({ title: '个人关注暂无接口', icon: 'none' })
}
</script>
<template>
  <button class="personal-follow" data-testid="personal-follow" aria-label="关注作者" @tap.stop="follow">＋关注</button>
</template>
<style scoped>
.personal-follow { padding:0 10px; margin:0 4px; color:#b94900; background:#fff2e6; border-radius:18px; font-size:13px; font-weight:600; line-height:34px; white-space:nowrap; flex:none }
.personal-follow::after { border:0 }
</style>
