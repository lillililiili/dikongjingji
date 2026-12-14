<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { confirmAction, showError } from '@/core/ui/feedback'

const props = withDefaults(defineProps<{
  name: string
  remove: () => Promise<unknown>
  draft?: boolean
}>(), {
  draft: true,
})
const emit = defineEmits<{ refresh: [] }>()
const busy = ref(false)

async function confirmRemoval() {
  if (busy.value) return
  busy.value = true
  const { name, remove, draft } = props
  try {
    if (!await confirmAction({
      title: draft ? '确认删除草稿' : '确认删除',
      message: `删除“${name}”后不能恢复。`,
      confirmText: '删除',
      danger: true,
    })) return
    try {
      await remove()
      ElMessage.success(draft ? '草稿已删除' : '已删除')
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
  <el-button link type="danger" :loading="busy" @click="confirmRemoval">{{ draft ? '删除草稿' : '删除' }}</el-button>
</template>
