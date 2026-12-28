<script setup lang="ts">
import LineIcon from './LineIcon.vue'

withDefaults(
  defineProps<{
    visible: boolean
    bottomOffset?: string
  }>(),
  { bottomOffset: 'calc(24px + var(--app-root-tabbar-content-offset, 0px))' },
)

function scrollTop(): void {
  if (typeof uni !== 'undefined' && typeof uni.pageScrollTo === 'function') {
    uni.pageScrollTo({ scrollTop: 0, duration: 240 })
  }
}
</script>

<template>
  <button
    v-if="visible"
    class="back-top"
    data-testid="back-to-top"
    aria-label="回到顶部"
    :style="{ bottom: bottomOffset }"
    @click="scrollTop"
  >
    <LineIcon name="chevronUp" :size="20" color="#202c42" :stroke-width="2.2" />
  </button>
</template>

<style scoped>
.back-top {
  position: fixed;
  z-index: 60;
  right: 16px;
  display: flex;
  width: 44px;
  height: 44px;
  margin: 0;
  padding: 0;
  align-items: center;
  justify-content: center;
  border: 1px solid #e5ebf3;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 4px 14px rgba(32, 44, 66, 0.14);
}

.back-top::after {
  border: 0;
}
</style>
