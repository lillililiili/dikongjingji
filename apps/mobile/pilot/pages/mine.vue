<script setup lang="ts">
import { CREW_PREVIEW_ENABLED } from '../../src/features/circle/application/circle-preview'
import { go as openCircle } from '../../src/features/circle/circle'
import { useCircleTab } from '../use-circle-tab'
import { onShow, onHide } from '@dcloudio/uni-app'
import { ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import {
  confirmPilotAction,
  getPilotProfile,
  unreadCount,
  handlePilotError,
  maskNumber,
  requirePilotLogin,
  signOutPilot,
} from '../../src/features/pilot/pilot-api'
import type { PilotProfile } from '../../src/features/pilot/pilot-api'
useCircleTab()
const profile = ref<PilotProfile | null>(null),
  error = ref(''),
  loading = ref(false)
const count = ref(0)
let revision = 0
async function load() {
  if (!requirePilotLogin()) return
  const stamp = ++revision
  loading.value = true
  count.value = 0
  void unreadCount().then(n => { if (stamp === revision) count.value = n }).catch(() => {})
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
  <view class="work account">
    <view v-if="loading" class="empty" role="status">正在读取资料…</view>
    <view v-else-if="error" class="notice">
      <text class="error" role="alert">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load">重新加载</button>
    </view>
    <template v-if="profile">
      <view class="profile-pass">
        <view class="pass-front">
          <view class="route-lines" aria-hidden="true" />
          <view class="pass-top">
            <UniIcons type="person" color="#a3f4df" :size="17" aria-hidden="true" />
            <text>飞手档案</text>
          </view>
          <view class="identity">
            <view class="initial" aria-hidden="true">{{ profile.displayName.slice(0, 1) }}</view>
            <view class="identity-text">
              <text class="display-name">{{ profile.displayName }}</text>
              <text class="organization">{{ profile.organizationName }}</text>
            </view>
          </view>
        </view>
        <view class="phone-row">
          <text>登录手机号</text>
          <text class="phone-number">{{ maskNumber(profile.mobile) }}</text>
        </view>
      </view>
      <view class="license">
        <view class="license-head">
          <view class="license-title">
            <UniIcons type="medal" color="#006f68" :size="21" aria-hidden="true" />
            <text>飞手执照</text>
          </view>
          <text class="license-status" :class="{ certified: profile.certified }">
            {{ profile.certified ? '持证有效' : '暂无有效执照' }}
          </text>
        </view>
        <view v-if="profile.licenseType" class="license-row">
          <text>执照类型</text><text class="license-value">{{ profile.licenseType }}</text>
        </view>
        <view v-if="profile.licenseValidUntil" class="license-row">
          <text>有效期至</text><text class="license-value">{{ profile.licenseValidUntil }}</text>
        </view>
        <text v-if="!profile.certified" class="license-help">请联系所属服务商补充或更新执照。</text>
      </view>
      <view class="account-menu">
        <button v-if="CREW_PREVIEW_ENABLED" role="button" tabindex="0" class="menu" @click="openCircle('work')">
          <view class="menu-icon" aria-hidden="true"><UniIcons type="calendar" :size="21" color="#006f68" /></view>
          <text>主飞手安排</text>
          <view class="chevron" aria-hidden="true" />
        </button>
        <button role="button" tabindex="0" class="menu" @click="open('reminders')">
          <view class="menu-icon" aria-hidden="true"><UniIcons type="notification" :size="21" color="#006f68" /></view>
          <text>任务提醒</text>
          <text v-if="count" class="pilot-unread">{{ count > 99 ? '99+' : count }}</text>
          <view class="chevron" aria-hidden="true" />
        </button>
        <button role="button" tabindex="0" class="menu" @click="open('password')">
          <view class="menu-icon" aria-hidden="true"><UniIcons type="locked" :size="21" color="#006f68" /></view>
          <text>修改密码</text>
          <view class="chevron" aria-hidden="true" />
        </button>
      </view>
    </template>
    <button role="button" tabindex="0" class="secondary sign-out" @click="logout">退出登录</button>
  </view>
</template>
<style scoped>
.profile-pass, .license, .account-menu {
  margin-bottom: 14px;
  overflow: hidden;
  border: 1px solid var(--pilot-line);
  border-radius: 13px;
  background: #fff;
}
.pass-front {
  position: relative;
  overflow: hidden;
  padding: 20px;
  background: linear-gradient(104deg, var(--pilot-deep), #095e5c);
  color: #fff;
}
.route-lines {
  position: absolute;
  top: -110px;
  right: -24px;
  width: 133px;
  height: 198px;
  transform: rotate(34deg);
  border-radius: 50%;
  border: 1px solid #81e4cf40;
}
.route-lines::before, .route-lines::after {
  content: "";
  position: absolute;
  border-radius: 50%;
  border: inherit;
  inset: -17px;
}
.route-lines::after { inset: -36px; }
.pass-top, .identity, .license-title, .menu, .phone-row, .license-head, .license-row {
  display: flex;
  align-items: center;
}
.pass-top, .identity { position: relative; }
.pass-top { gap: 7px; color: #effef9; font-size: 13px; font-weight: 600; }
.identity { gap: 14px; margin-top: 21px; }
.initial {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 54px;
  height: 54px;
  border: 1px solid rgba(255, 255, 255, .27);
  border-radius: 50%;
  background: #cbf3e9;
  color: #0e534c;
  font-size: 25px;
  font-weight: 750;
}
.identity-text { min-width: 0; overflow-wrap: anywhere; }
.display-name { display: block; font-size: 24px; line-height: 1.35; font-weight: 750; }
.organization { display: block; margin-top: 4px; color: #d0ebe6; font-size: 14px; }
.phone-row, .license-row {
  justify-content: space-between;
  gap: 12px;
  font-size: 14px;
  color: var(--pilot-muted);
}
.phone-row { padding: 15px 20px; }
.phone-number { color: var(--pilot-ink); font-size: 15px; font-variant-numeric: tabular-nums; font-weight: 650; }
.license { padding: 16px 18px; }
.license-head { justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.license-title { gap: 7px; font-weight: 700; font-size: 17px; }
.license-status {
  padding: 4px 9px;
  background: #fff2dc;
  border-radius: 5px;
  color: #6c4a11;
  font-size: 12px;
  font-weight: 650;
}
.license-status.certified { color: #075e51; background: var(--pilot-soft); }
.license-row { align-items: baseline; margin-top: 10px; }
.license-head + .license-row { border-top: 1px solid var(--pilot-line); padding-top: 12px; margin-top: 14px; }
.license-row > text:first-child { flex: none; }
.license-value { overflow-wrap: anywhere; text-align: right; color: var(--pilot-ink); font-weight: 600; }
.license-help { display: block; margin-top: 12px; color: var(--pilot-muted); font-size: 14px; line-height: 1.5; }
.account-menu { padding: 0 16px; }
.menu-icon {
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 10px;
  background: var(--pilot-soft);
  display: flex;
  align-items: center;
  justify-content: center;
}
.menu {
  gap: 12px;
  width: 100%;
  min-height: 62px;
  color: var(--pilot-ink);
  background: transparent;
  border-radius: 0;
  text-align: left;
  padding: 9px 0;
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}
.menu + .menu { border-top: 1px solid var(--pilot-line); }
.chevron {
  width: 7px;
  height: 7px;
  margin: 0 5px 0 auto;
  border-top: 2px solid #78928f;
  border-right: 2px solid #78928f;
  transform: rotate(45deg);
}
.sign-out { width: 100%; margin-top: 20px; }
</style>
