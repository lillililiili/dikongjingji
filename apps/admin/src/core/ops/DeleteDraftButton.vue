<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { confirmAction, showError } from '@/core/ui/feedback'

const props = defineProps<{ name: string; remove: () => Promise<unknown> }>()
const emit = defineEmits<{ refresh: [] }>()
const busy = ref(false)

async function confirmRemoval() {
  if (busy.value) return
  busy.value = true
  const { name, remove } = props
  try {
    if (!await confirmAction({
      title: '确认删除草稿', message: `删除“${name}”后不能恢复。`, confirmText: '删除', danger: true,
    })) return
    try {
      await remove()
      ElMessage.success('草稿已删除')
    } catch (failure) {
      showError(failure)
    }
    emit('refresh')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-button link type="danger" :loading="busy" @click="confirmRemoval">删除草稿</el-button>
</template>
