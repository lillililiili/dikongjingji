<script setup lang="ts">
import type { OpsContentSummary } from '../content-api'

defineProps<{ busy: boolean }>()
const emit = defineEmits<{
  edit: [row: OpsContentSummary]
  remove: [row: OpsContentSummary]
}>()
</script>

<template>
  <el-table-column label="操作" width="124" fixed="right">
    <template #default="{ row }">
      <el-button class="row-action" link type="primary" :disabled="busy" @click="emit('edit', row)">编辑</el-button>
      <el-button
        v-if="row.status === 'PUBLISHED' || row.deletable"
        class="row-action"
        link
        type="danger"
        :disabled="busy"
        @click="emit('remove', row)"
      >
        {{ row.status === 'DRAFT' ? '删除草稿' : '删除' }}
      </el-button>
    </template>
  </el-table-column>
</template>

<style scoped>
.el-button.row-action {
  padding-inline: 0;
}
</style>
