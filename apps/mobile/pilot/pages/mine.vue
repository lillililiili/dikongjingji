<script setup lang="ts">
import { onShow, onHide } from '@dcloudio/uni-app'
import { ref } from 'vue'
import {
  confirmPilotAction,
  getPilotProfile,
  handlePilotError,
  maskNumber,
  requirePilotLogin,
  signOutPilot,
} from '../../src/features/pilot/pilot-api'
import type { PilotProfile } from '../../src/features/pilot/pilot-api'
const profile = ref<PilotProfile | null>(null),
  error = ref(''),
  loading = ref(false)
let revision = 0
async function load() {
  if (!requirePilotLogin()) return
  const stamp = ++revision
  loading.value = true
  error.value = ''
  profile.value = null
  try {
    const result = await getPilotProfile()
    if (stamp === revision) profile.value = result
  } catch (e) {
    if (stamp === revision) error.value = handlePilotError(e)
  } finally {
    if (stamp === revision) loading.value = false
  }
}
onShow(load)
onHide(() => {
  revision++
  profile.value = null
})
function open(page: 'password' | 'reminders') {
  uni.navigateTo({ url: '/pages/' + page })
}
async function logout() {
  if (!(await confirmPilotAction('退出登录？', '下次打开飞手端时需要重新登录。'))) return
  signOutPilot()
  uni.reLaunch({ url: '/pages/login' })
}
</script>
<template>
  <view class="work">
    <view v-if="loading" class="empty">正在读取资料…</view>
    <view v-else-if="error" class="notice">
      <text class="error">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load">重新加载</button>
    </view>
    <template v-if="profile">
      <view class="card row">
        <view class="initial">{{ profile.displayName.slice(0, 1) }}</view>
        <view>
          <text class="title">{{ profile.displayName }}</text>
          <text class="small">{{ profile.organizationName }} · {{ maskNumber(profile.mobile) }}</text>
        </view>
      </view>
      <view class="card license">
        <view class="between">
          <text>服务商登记的执照</text>
          <text class="chip">{{ profile.certified ? '持证有效' : '暂无有效执照' }}</text>
        </view>
        <text v-if="profile.licenseType" class="title">{{ profile.licenseType }}</text>
        <text v-if="profile.licenseValidUntil">有效期至 {{ profile.licenseValidUntil }}</text>
      </view>
      <view class="card">
        <button role="button" tabindex="0" class="menu" @click="open('reminders')">
          任务提醒
          <text>›</text>
        </button>
        <button role="button" tabindex="0" class="menu" @click="open('password')">
          修改口令
          <text>›</text>
        </button>
      </view>
    </template>
    <button role="button" tabindex="0" class="secondary" @click="logout">退出登录</button>
  </view>
</template>
<style scoped>
.initial {
  flex: none;
  width: 48px;
  height: 48px;
  line-height: 48px;
  border-radius: 50%;
  background: #172234;
  color: #fff;
  text-align: center;
  font-size: 21px;
}
.row .title {
  margin: 0 0 2px;
}
.license {
  background: #172334;
  color: #fff;
}
.license .title {
  margin-top: 16px;
}
.menu {
  color: #142033;
  display: flex;
  justify-content: space-between;
  background: #fff;
  text-align: left;
  padding: 12px 0;
  margin: 0;
  font-size: 16px;
  line-height: 1.5;
}
.menu + .menu {
  border-top: 1px solid #e2e9ef;
}
</style>
