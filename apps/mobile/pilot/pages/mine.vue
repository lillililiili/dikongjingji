<script setup lang="ts">
import { onShow, onHide } from '@dcloudio/uni-app'
import { ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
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
            <UniIcons type="person" color="#a5decf" :size="17" aria-hidden="true" />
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
            <UniIcons type="medal" color="#00776b" :size="21" aria-hidden="true" />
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
        <button role="button" tabindex="0" class="menu" @click="open('reminders')">
          <view class="menu-icon" aria-hidden="true"><UniIcons type="notification" :size="21" color="#00776b" /></view>
          <text>任务提醒</text>
          <view class="chevron" aria-hidden="true" />
        </button>
        <button role="button" tabindex="0" class="menu" @click="open('password')">
          <view class="menu-icon" aria-hidden="true"><UniIcons type="locked" :size="21" color="#00776b" /></view>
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
  margin-bottom: 16px;
  overflow: hidden;
  border: 1px solid var(--pilot-line);
  border-radius: 18px;
  background: #fff;
}
.pass-front {
  position: relative;
  overflow: hidden;
  padding: 20px;
  background: #083f46;
  color: #fff;
}
.route-lines {
  position: absolute;
  top: -135px;
  right: -49px;
  width: 106px;
  height: 220px;
  transform: rotate(34deg);
  border: 1px solid rgba(166, 237, 211, .21);
  border-radius: 50%;
  box-shadow: 0 0 0 10px #083f46, 0 0 0 11px #225a5e, 0 0 0 23px #083f46,
    0 0 0 24px #20565c, 0 0 0 38px #083f46, 0 0 0 39px #1b5156;
}
.pass-top, .identity, .license-title, .menu, .phone-row, .license-head, .license-row {
  display: flex;
  align-items: center;
}
.pass-top, .identity { position: relative; }
.pass-top { gap: 7px; color: #c6e3dd; font-size: 13px; font-weight: 600; }
.identity { gap: 14px; margin-top: 21px; }
.initial {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 54px;
  border: 1px solid rgba(255, 255, 255, .27);
  border-radius: 16px;
  background: #c5e8d9;
  color: #124f49;
  font-size: 25px;
  font-weight: 750;
}
.identity-text { min-width: 0; overflow-wrap: anywhere; }
.display-name { display: block; font-size: 24px; line-height: 1.35; font-weight: 750; }
.organization { display: block; margin-top: 4px; color: #d3e7e2; font-size: 14px; }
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
  color: #785016;
  font-size: 12px;
  font-weight: 650;
}
.license-status.certified { color: #075e51; background: var(--pilot-soft); }
.license-row { align-items: baseline; margin-top: 10px; }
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
