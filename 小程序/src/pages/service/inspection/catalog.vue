<script setup lang="ts">
import { onPageScroll } from '@dcloudio/uni-app'
import { ref } from 'vue'
import InspectionCatalogPage from '@/features/inspection/presentation/catalog/pages/InspectionCatalogPage.vue'
import BackToTopButton from '@/shared/ui/BackToTopButton.vue'

const scrollTop = ref(0)
onPageScroll((event) => { scrollTop.value = event.scrollTop })
</script>

<template>
  <view>
    <InspectionCatalogPage />
    <BackToTopButton :visible="scrollTop > 700" bottom-offset="calc(28px + env(safe-area-inset-bottom))" />
  </view>
</template>

