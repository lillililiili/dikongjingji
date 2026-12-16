<script setup lang="ts">
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'

defineProps<{ title: string; testId: string }>()
const emit = defineEmits<{ back: [] }>()
</script>

<template>
  <AppPageHeader plain centered class="creator-head" :title="title" :test-id="testId" @back="emit('back')">
    <template #actions><slot /></template>
    <template #bottom><slot name="tabs" /></template>
  </AppPageHeader>
</template>

<style scoped>
/* Reserve equal room on either side even when the action is a four-character label. */
.creator-head :deep(.app-head__bar) {
  min-height: 54px;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
}
.creator-head :deep(.app-head__actions) { justify-self: end; }
.creator-head :deep(.app-head__title) { color: #1d2026; font-size: 17px; font-weight: 600; }
</style>
