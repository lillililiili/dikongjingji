<script setup lang="ts">
/**
 * 省 → 市两级级联多选组件（巡检覆盖城市、专业服务上架城市）：
 * 先选省份再勾选该省下的城市（支持跨省多选与输入省/市名搜索），并严格保留已选城市的先后顺序（巡检第一项为主城市）。
 */
import type { CascaderProps } from 'element-plus'
import CityDirectoryField from '@/core/ui/CityDirectoryField.vue'

const props = defineProps<{
  modelValue: string[]
  /** 已选城市的名称（目录加载前或已不在目录中时回退展示）。 */
  knownNames?: Readonly<Record<string, string | null>>
  disabled?: boolean
  placeholder?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string[]]
}>()

const cascaderProps: CascaderProps = {
  multiple: true,
  emitPath: false,
  expandTrigger: 'click',
}

function handleChange(raw: unknown): void {
  const incoming = Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : []
  const nextSet = new Set(incoming)
  const prevSet = new Set(props.modelValue)
  const ordered = [
    ...props.modelValue.filter((code) => nextSet.has(code)),
    ...incoming.filter((code) => !prevSet.has(code)),
  ]
  emit('update:modelValue', ordered)
}
</script>

<template>
  <CityDirectoryField
    v-slot="{ options, ready }"
    :selected-codes="modelValue"
    :known-names="knownNames"
    style="width: 100%"
  >
    <el-cascader
      :model-value="modelValue"
      :options="options"
      :props="cascaderProps"
      :disabled="disabled || !ready"
      :placeholder="placeholder ?? '请先选省份，再勾选城市'"
      filterable
      clearable
      style="width: 100%"
      @update:model-value="handleChange"
    />
  </CityDirectoryField>
</template>
