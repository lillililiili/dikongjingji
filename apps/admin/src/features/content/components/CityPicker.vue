<script setup lang="ts">
/**
 * 省 → 市两级级联单选组件（v-model 为 6 位城市编码，清空时为空字符串）。
 * 支持先选省份再选城市，同时支持直接输入省名或城市名快捷检索。
 */
import type { CascaderProps } from 'element-plus'
import CityDirectoryField from '@/core/ui/CityDirectoryField.vue'

const props = withDefaults(defineProps<{
  modelValue: string
  knownName?: string | null
  disabled?: boolean
  clearable?: boolean
  placeholder?: string
  width?: string
}>(), {
  knownName: null,
  disabled: false,
  clearable: true,
  placeholder: '请选择省份 / 城市',
  width: '220px',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const cascaderProps: CascaderProps = {
  emitPath: false,
  expandTrigger: 'click',
}

function handleChange(value: unknown): void {
  emit('update:modelValue', typeof value === 'string' ? value : '')
}
</script>

<template>
  <CityDirectoryField
    v-slot="{ options, ready }"
    :selected-codes="props.modelValue ? [props.modelValue] : []"
    :known-names="props.modelValue && props.knownName ? { [props.modelValue]: props.knownName } : undefined"
    :style="{ width }"
  >
    <el-cascader
      :model-value="modelValue || undefined"
      :options="options"
      :props="cascaderProps"
      :disabled="disabled || !ready"
      :clearable="clearable"
      :placeholder="placeholder"
      filterable
      style="width: 100%"
      @update:model-value="handleChange"
    />
  </CityDirectoryField>
</template>
