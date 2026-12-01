<script setup lang="ts">
import { computed } from 'vue'

import { useCityNames } from './use-city-names'

const props = defineProps<{
  selectedCodes: string[]
  knownNames?: Readonly<Record<string, string | null>>
}>()

const { status, ensureCitiesLoaded, buildCascaderOptions } = useCityNames()
const options = computed(() => buildCascaderOptions(props.selectedCodes, props.knownNames))
</script>

<template>
  <div class="city-directory" :aria-busy="status === 'loading'">
    <slot :options="options" :ready="status === 'ready'" />
    <div v-if="status !== 'ready'" class="city-directory__status" role="status">
      <span v-if="status === 'loading'">正在加载城市…</span>
      <template v-else>
        <span>{{ status === 'empty' ? '暂无可选城市' : '城市目录加载失败' }}</span>
        <el-button link type="primary" @click="ensureCitiesLoaded">重新加载</el-button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.city-directory { max-width: 100%; min-width: 0; }
.city-directory__status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 20px;
}
</style>
