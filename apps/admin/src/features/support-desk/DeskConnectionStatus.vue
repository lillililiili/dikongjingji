<script setup lang="ts">
defineProps<{ state: 'connecting' | 'online' | 'retrying' | 'restricted' }>()
const labels = { connecting: '正在连接', online: '实时接收中', retrying: '正在重连，消息自动同步', restricted: '实时连接受限' }
</script>

<template>
  <span class="connection" role="status" :class="{ 'connection--online': state === 'online' }">
    <i aria-hidden="true" />{{ labels[state] }}
  </span>
</template>

<style scoped>
.connection { display: inline-flex; align-items: center; gap: 6px; color: var(--admin-text-secondary); font-size: 12px; }
.connection i { width: 7px; height: 7px; border-radius: 50%; background: var(--el-color-warning); }
.connection--online i { background: var(--el-color-success); }
</style>
