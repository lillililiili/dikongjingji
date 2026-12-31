<script setup lang="ts">
const emit = defineEmits<{ open: [] }>()
function showMenu() {
  emit('open')
  uni.showActionSheet({
    itemList: ['屏蔽作品', '举报作品'],
    success: ({ tapIndex }) => {
      uni.showToast({ title: tapIndex === 0 ? '屏蔽作品暂无接口' : '举报作品暂无接口', icon: 'none' })
    },
  })
}
</script>

<template>
  <button class="menu" data-testid="content-work-menu" @tap="showMenu">屏蔽或举报作品</button>
</template>

<style scoped>
.menu { padding: 0; margin: 0; min-height: 42px; line-height: 42px; color: #717986; background: transparent; font-size: 13px; text-align: left; }
.menu::after { border: none; }
</style>
