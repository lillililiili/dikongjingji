<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import MediaPreview from '@/core/ops/MediaPreview.vue'
import { promotionError, promotions, targetTypes, type TargetOption, type TargetType } from './promotions'

const props = defineProps<{ city: string; type: TargetType; selected: TargetOption | null; startsAt: string | null; error?: string }>()
const emit = defineEmits<{ changeType: [type: TargetType]; choose: [option: TargetOption | null]; resolved: [option: TargetOption] }>()
const options = ref<TargetOption[]>([])
const pending = ref(false)
const problem = ref('')
let request = 0
let lastQuery = ''
const visibleOptions = computed(() => props.selected && !options.value.some(o => o.id === props.selected!.id)
  ? [props.selected, ...options.value] : options.value)

async function search(query: string) {
  const current = ++request
  lastQuery = query
  problem.value = ''
  if (!props.city) { pending.value = false; return }
  pending.value = true
  try {
    const result = await promotions.targets(props.city, props.type, query.trim(), props.startsAt)
    if (request === current) {
      options.value = result.items
      const selected = result.items.find(o => o.id === props.selected?.id)
      if (selected) emit('resolved', selected)
    }
  } catch (error) {
    if (request === current) {
      options.value = []
      problem.value = promotionError(error)
    }
  } finally { if (request === current) pending.value = false }
}

watch(() => [props.city, props.type, props.startsAt] as const, () => {
  options.value = []
  void search(props.selected?.name || '')
}, { immediate: true })
onBeforeUnmount(() => { request++ })
function choose(id: string | undefined) {
  emit('choose', visibleOptions.value.find(o => o.id === id) ?? null)
}
</script>

<template>
  <div class="promotion-target">
    <el-form-item label="推广类型">
      <el-select :model-value="type" aria-label="推广类型" @update:model-value="emit('changeType', $event)">
        <el-option v-for="(label, key) in targetTypes" :key="key" :label="label" :value="key" />
      </el-select>
    </el-form-item>
    <el-form-item label="推广对象" :error="problem || error" data-promotion-field="target">
      <el-select :model-value="selected?.id" filterable remote remote-show-suffix clearable :remote-method="search" :disabled="!city"
        :placeholder="city ? `搜索或选择${targetTypes[type]}` : '请先选择城市'" :loading="pending"
        :no-data-text="problem ? '加载失败' : `本市暂无可选${targetTypes[type]}`" :no-match-text="`没有匹配的${targetTypes[type]}`"
        aria-label="推广对象" popper-class="promotion-target-options" @change="choose">
        <template #empty><p class="target-empty">{{ pending ? '正在加载' : (problem || (lastQuery ? `没有匹配的${targetTypes[type]}` : `本市暂无可选${targetTypes[type]}`)) }}</p></template>
        <el-option v-for="o in visibleOptions" :key="o.id" :value="o.id" :label="o.name">
          <div class="promotion-choice">
            <MediaPreview v-if="o.imageUrl" :url="o.imageUrl" :width="42" :height="34" />
            <span><strong>{{ o.name }}</strong><small v-if="o.detail">{{ o.detail }}</small></span>
          </div>
        </el-option>
      </el-select>
      <el-button v-if="problem" link type="primary" @click="search(lastQuery)">重新加载可选内容</el-button>
    </el-form-item>
  </div>
</template>

<style scoped>
.promotion-target { display: grid; grid-template-columns: minmax(104px, .65fr) minmax(150px, 1.4fr); gap: 12px; }
.promotion-choice { height: 46px; display: flex; align-items: center; gap: 10px; }
.promotion-choice > span { display: flex; flex-direction: column; min-width: 0; line-height: 18px; }
.promotion-choice strong, .promotion-choice small { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.promotion-choice strong { font-size: 13px; font-weight: 500; }
.promotion-choice small { color: var(--admin-text-secondary); font-size: 12px; }
:global(.promotion-target-options .el-select-dropdown__item) { height: 46px; }
.target-empty { margin: 0; padding: 12px; color: var(--admin-text-secondary); font-size: 13px; text-align: center; }
@media (max-width: 580px) { .promotion-target { grid-template-columns: 1fr; gap: 0; } }
</style>
