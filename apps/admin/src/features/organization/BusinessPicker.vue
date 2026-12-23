<script setup lang="ts">
import { BUSINESS_TYPES, type BusinessKind } from '@/core/auth/business'
const selected = defineModel<BusinessKind[]>({ required: true })
</script>

<template>
  <el-checkbox-group v-model="selected" class="choices" data-testid="business-picker">
    <el-checkbox v-for="item in BUSINESS_TYPES" :key="item.kind" :value="item.kind" border
                 :data-testid="'choose-' + item.kind">
      <strong>{{ item.label }}</strong>
      <span>{{ item.hint }}</span>
    </el-checkbox>
  </el-checkbox-group>
</template>

<style scoped>
.choices { display: grid; width: 100%; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(235px, 100%), 1fr)); }
.choices .el-checkbox { margin: 0; padding: 10px 12px; height: auto; }
.choices :deep(.el-checkbox__label) { white-space: normal; line-height: 1.5; }
.choices .el-checkbox.is-checked { background: var(--el-color-primary-light-9); }
.choices span { display: block; font-weight: 400; font-size: 12px; color: var(--el-text-color-regular); }
</style>
