<script setup lang="ts">
import { PRODUCT_SCENES } from './catalog-api'

defineProps<{ category: string }>()
const brand = defineModel<string | null>('brand')
const model = defineModel<string | null>('model')
const scenes = defineModel<string[]>('scenes')
</script>

<template>
  <el-form-item label="品牌">
    <el-input v-model="brand" :maxlength="80" clearable placeholder="输入制造商品牌" data-testid="product-brand" />
  </el-form-item>
  <el-form-item label="型号">
    <el-input v-model="model" :maxlength="100" clearable placeholder="输入设备型号" data-testid="product-model" />
  </el-form-item>
  <el-form-item label="选机场景">
    <span v-if="category === 'PARTS'">配件耗材不参与场景选机</span>
    <el-select v-else v-model="scenes" multiple clearable placeholder="可多选，仅选择已确认适用的场景" data-testid="product-scenes">
      <el-option v-for="scene in PRODUCT_SCENES" :key="scene" :label="scene" :value="scene" />
    </el-select>
  </el-form-item>
</template>
