<script setup lang="ts">
import { computed } from 'vue'
import type { MallFacets, MallFilters } from '../../domain/mall'
import { SCENE_ORDER } from '../../application/product-selection'

const props = defineProps<{ facets: MallFacets; draft: MallFilters }>()
const emit = defineEmits<{ update: [draft: MallFilters] }>()
const groups = computed(() => [
  { key: 'scene', title: '使用场景', options: SCENE_ORDER.filter(name => props.facets.scenes.includes(name)) },
  { key: 'brand', title: '品牌', options: props.facets.brands },
  { key: 'fulfilledFrom', title: '供货地', options: props.facets.fulfilledFrom },
] as const)
const selectedValues = computed(() =>
  props.facets.parameters.find(p => p.label === props.draft.parameter)?.values ?? [])

function toggle(key: 'scene' | 'brand' | 'fulfilledFrom' | 'parameter' | 'value', text: string) {
  const next = { ...props.draft, [key]: props.draft[key] === text ? undefined : text }
  if (key === 'parameter') next.value = undefined
  emit('update', next)
}
</script>
<template>
  <view class="choices">
    <template v-for="group in groups" :key="group.key">
      <view v-if="group.options.length">
        <text class="label">{{ group.title }}</text>
        <view class="options">
          <button v-for="item in group.options" :key="item" :data-testid="'facet-' + group.key"
            :aria-pressed="draft[group.key] === item" :class="{ chosen: draft[group.key] === item }"
            @click="toggle(group.key, item)">{{ item }}</button>
        </view>
      </view>
    </template>
    <view v-if="facets.parameters.length">
      <text class="label">参数</text>
      <view class="options">
        <button v-for="item in facets.parameters" :key="item.label" data-testid="facet-parameter"
          :aria-pressed="draft.parameter === item.label" :class="{ chosen: draft.parameter === item.label }"
          @click="toggle('parameter', item.label)">{{ item.label }}</button>
      </view>
      <view v-if="selectedValues.length" class="values">
        <text class="label">{{ draft.parameter }} · 选择参数值</text>
        <view class="options">
          <button v-for="value in selectedValues" :key="value" data-testid="facet-value"
            :aria-pressed="draft.value === value" :class="{ chosen: draft.value === value }"
            @click="toggle('value', value)">{{ value }}</button>
        </view>
      </view>
    </view>
  </view>
</template>
<style scoped>
.choices { display: flex; flex-direction: column; gap: 18px; }
.choices:empty { display: none; }
.label { font-weight: 500; font-size: 15px; line-height: 21px; }
.options { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.options button {
  margin: 0; min-height: 40px; max-width: 100%; min-width: 74px; padding: 8px 12px;
  background: #f2f5f9; border: 1px solid transparent; color: #202c42; line-height: 1.5;
  overflow-wrap: anywhere; white-space: normal; font-size: 13px; border-radius: 8px;
}
.options button::after { border: 0; }
.options .chosen { border-color: #ff6a00; color: #a44109; background: #fff8f2; }
.values { margin-top: 12px; padding-left: 12px; border-left: 2px solid #ff832d; }
</style>
