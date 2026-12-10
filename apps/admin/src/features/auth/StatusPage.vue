<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import { useSessionStore } from '@/core/auth/session'

/** 无权限（403）、找不到页面（404）。 */
const props = defineProps<{
  kind: 'forbidden' | 'not-found'
}>()

const router = useRouter()
const session = useSessionStore()

const subTitle = computed(() => {
  if (props.kind !== 'forbidden') {
    return '地址可能写错了，或者这个功能还没开放。'
  }
  if (session.can(['PLATFORM_OPERATOR'])) {
    return '该页面属于特定商家或服务商机构工作台，平台运营账号请点击下方“回首页”或从左侧菜单进入运营功能。'
  }
  return '你的账号没有这个页面的权限。需要的话请联系平台运营开通。'
})
</script>

<template>
  <div class="status-card">
    <el-result
      :icon="kind === 'forbidden' ? 'warning' : 'info'"
      :title="kind === 'forbidden' ? '没有权限' : '页面不存在'"
      :sub-title="subTitle"
    >
      <template #extra>
        <el-button type="primary" @click="router.replace('/')">回首页</el-button>
      </template>
    </el-result>
  </div>
</template>

<style scoped>
.status-card {
  border: 1px solid var(--admin-border);
  border-radius: 4px;
  background: #ffffff;
  padding: 32px 20px;
}
</style>
