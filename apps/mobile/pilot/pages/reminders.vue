<script setup lang="ts">
import { onShow, onHide, onPullDownRefresh } from '@dcloudio/uni-app'
import { ref } from 'vue'
import {
  getReminders,
  goDetail,
  handlePilotError,
  requirePilotLogin,
  formatPilotDate,
} from '../../src/features/pilot/pilot-api'
import type { PilotReminder } from '../../src/features/pilot/pilot-api'
const items = ref<PilotReminder[]>([]),
  error = ref(''),
  loading = ref(false)
let revision = 0
async function load() {
  if (!requirePilotLogin()) return
  const stamp = ++revision
  items.value = []
  error.value = ''
  loading.value = true
  try {
    const result = await getReminders()
    if (stamp === revision) items.value = result.items
  } catch (e) {
    if (stamp === revision) error.value = handlePilotError(e)
  } finally {
    if (stamp === revision) loading.value = false
    uni.stopPullDownRefresh()
  }
}
onShow(load)
onPullDownRefresh(load)
onHide(() => {
  revision++
  items.value = []
})
</script>
<template>
  <view class="work">
    <view class="between">
      <text class="small">机构任务变动</text>
      <button role="button" tabindex="0" class="link" @click="load">刷新</button>
    </view>
    <view v-if="loading" class="empty">正在读取提醒…</view>
    <view v-else-if="error" class="notice">
      <text class="error">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load">重新加载</button>
    </view>
    <view v-else-if="!items.length" class="empty">暂无任务提醒</view>
    <view v-for="r in items" :key="r.id" class="card">
      <text class="small">{{ formatPilotDate(r.occurredAt) }}</text>
      <text class="title">{{ r.title }}</text>
      <view class="srmsg">{{ r.body }}</view>
      <button role="button" tabindex="0" v-if="r.visitId" class="link" @click="goDetail(r.visitId)">
        查看任务
      </button>
    </view>
  </view>
</template>
