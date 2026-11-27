<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'
import { ApiRequestError } from '../../src/features/inspection/data/service-flow/uni-booking-http-client'
import {
  getPilotProfile,
  loginPilot,
  pilotToken,
  signOutPilot,
} from '../../src/features/pilot/pilot-api'

const phone = ref(''),
  password = ref(''),
  error = ref('')
const agreed = ref(false),
  busy = ref(false),
  visiblePassword = ref(false),
  resume = ref(false)
const enter = () => uni.switchTab({ url: '/pages/hall' })
async function restore() {
  if (!pilotToken() || busy.value) return
  busy.value = true
  try {
    await getPilotProfile()
    enter()
  } catch (e) {
    if (e instanceof ApiRequestError && [401, 403].includes(e.status)) {
      signOutPilot()
      resume.value = false
    } else {
      resume.value = true
      error.value = '暂时无法验证账号，请检查网络后重试'
    }
  } finally {
    busy.value = false
  }
}
onShow(restore)
async function submit() {
  if (busy.value) return
  if (!/^1\d{10}$/.test(phone.value.trim())) {
    error.value = '请输入服务商登记的 11 位手机号'
    return
  }
  if (!password.value) {
    error.value = '请输入登录口令'
    return
  }
  if (!agreed.value) {
    error.value = '请先阅读并勾选用户协议与隐私政策'
    return
  }
  busy.value = true
  error.value = ''
  try {
    await loginPilot(phone.value, password.value)
    password.value = ''
    enter()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '登录失败，请重试'
  } finally {
    busy.value = false
  }
}
function switchAccount() {
  signOutPilot()
  resume.value = false
  error.value = ''
}
const agreement = (doc: string) => uni.navigateTo({ url: '/pages/agreement?doc=' + doc })
</script>
<template>
  <view class="work">
    <view class="brand">
      <image src="/static/pilot-96.png" class="logo" />
      <text class="title">飞享飞手</text>
      <text class="muted">服务商巡检作业端</text>
    </view>
    <view v-if="resume" class="card">
      <text class="error">{{ error }}</text>
      <button role="button" tabindex="0" class="primary" @click="restore">重新验证</button>
      <button role="button" tabindex="0" class="link" @click="switchAccount">切换账号</button>
    </view>
    <view v-else class="card">
      <label for="phone" class="label">手机号</label>
      <input
        id="phone"
        v-model="phone"
        class="field"
        type="number"
        maxlength="11"
        placeholder="请输入服务商登记的手机号"
      />
      <label for="password" class="label">登录口令</label>
      <view class="row">
        <input
          id="password"
          v-model="password"
          class="field"
          :password="!visiblePassword"
          maxlength="128"
          placeholder="请输入口令"
          @confirm="submit"
        />
        <button
          role="button"
          tabindex="0"
          class="link toggle"
          @click="visiblePassword = !visiblePassword"
        >
          {{ visiblePassword ? '隐藏' : '显示' }}
        </button>
      </view>
      <view class="terms">
        <checkbox-group @change="agreed = $event.detail.value.includes('yes')">
          <label>
            <checkbox value="yes" :checked="agreed" color="#142033" />
            我已阅读并同意
          </label>
        </checkbox-group>
        <view class="row">
          <button role="button" tabindex="0" class="link" @click="agreement('USER_AGREEMENT')">
            用户协议
          </button>
          <text>和</text>
          <button role="button" tabindex="0" class="link" @click="agreement('PRIVACY_POLICY')">
            隐私政策
          </button>
        </view>
      </view>
      <view v-if="error" class="error" role="alert">{{ error }}</view>
      <button role="button" tabindex="0" class="primary" :disabled="busy" @click="submit">
        {{ busy ? '正在验证…' : '登录飞手端' }}
      </button>
    </view>
    <view class="notice small">
      首次登录请向所属服务商领取账号和初始口令。忘记口令时，请联系本机构操作员重置。
    </view>
  </view>
</template>
<style scoped>
.brand {
  margin: -16px -16px 16px;
  padding: calc(32px + var(--status-bar-height, env(safe-area-inset-top, 0px))) 20px 22px;
  background: white;
  border-bottom: 1px solid #dfe5eb;
}
.logo {
  width: 50px;
  height: 50px;
  border-radius: 12px;
}
.brand .title {
  font-size: 25px;
  margin: 12px 0 3px;
}
.toggle {
  min-width: 44px;
}
.terms {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  font-size: 13px;
  margin: 10px 0;
}
.terms label {
  display: flex;
  align-items: center;
  min-height: 44px;
}
.terms checkbox {
  transform: scale(0.8);
}
.terms .row {
  gap: 4px;
}
</style>
