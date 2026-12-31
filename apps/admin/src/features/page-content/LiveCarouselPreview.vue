<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import CarouselPreview from './CarouselPreview.vue'
import { liveSlides, promotionError, promotions } from './promotions'

const props = defineProps<{ city: string; cityName: string; startId?: string }>()
defineEmits<{ close: [] }>()
const slides = ref<ReturnType<typeof liveSlides>>([])
const index = ref(0)
const slide = computed(() => slides.value[index.value])
const problem = ref('')
const loading = ref(true)

async function load() {
  loading.value = true
  problem.value = ''
  try {
    slides.value = liveSlides((await promotions.order(props.city)).items)
    index.value = props.startId ? slides.value.findIndex(row => row.id === props.startId) : 0
  } catch (e) { problem.value = promotionError(e) }
  finally { loading.value = false }
}

onMounted(load)
</script>

<template>
  <el-dialog :model-value="true" :title="`${cityName} · 正在展示的轮播`" width="min(550px, 95vw)" @close="$emit('close')">
    <el-skeleton v-if="loading" animated :rows="5" />
    <el-alert v-else-if="problem" type="error" :closable="false" :title="problem">
      <el-button link type="primary" @click="load">重新加载</el-button>
    </el-alert>
    <template v-else-if="slide">
      <CarouselPreview :content="slide.live" :city="city" :city-name="cityName" :target-name="slide.liveTargetName || ''"
        :index="index" :count="slides.length" />
      <div class="preview-controls">
        <el-button v-if="slides.length > 1" :disabled="index === 0" @click="index--">上一张</el-button>
        <span aria-live="polite">第 {{ index + 1 }} 张，共 {{ slides.length }} 张{{ slide.live.pinned ? ' · 已置顶' : '' }}</span>
        <el-button v-if="slides.length > 1" :disabled="index === slides.length - 1" @click="index++">下一张</el-button>
      </div>
    </template>
    <el-empty v-else :description="slides.length ? '这张轮播已停止展示' : '当前城市暂无展示中的轮播'" />
  </el-dialog>
</template>

<style scoped>
.preview-controls { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 16px; font-size: 13px; }
@media (max-width: 440px) {
  .preview-controls { gap: 6px; text-align: center; }
  .preview-controls :deep(.el-button) { padding-inline: 8px; }
}
</style>
