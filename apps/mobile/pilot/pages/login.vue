<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import { inputValue, isPhoneNumber } from '../../src/features/account/domain/identity-account'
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
const helpOpen = ref(false)
const enter = () => uni.switchTab({ url: '/pages/hall' })
async function restore() {
  if (busy.value) return
  if (!pilotToken()) {
    if (resume.value) {
      resume.value = false
      error.value = '登录已过期，请重新登录'
    }
    return
  }
  busy.value = true
  resume.value = true
  error.value = ''
  try {
    await getPilotProfile()
    enter()
  } catch (e) {
    if (e instanceof ApiRequestError && [401, 403].includes(e.status)) {
      signOutPilot()
      resume.value = false
      error.value = e.status === 403 ? '该账号已无法使用飞手端，请联系所属服务商' : '登录已过期，请重新登录'
    } else if (e instanceof ApiRequestError && e.code === 'AUTH_SESSION_CHANGED') {
      resume.value = !!pilotToken()
      error.value = e.message
    } else {
      resume.value = true
      error.value = '暂时无法验证账号，请检查网络后重试'
    }
  } finally {
    busy.value = false
  }
}
onShow(restore)
async function submit(enteredPassword = password.value) {
  if (busy.value) return
  phone.value = phone.value.trim()
  password.value = enteredPassword.trim()
  if (!isPhoneNumber(phone.value)) {
    error.value = '请输入服务商登记的 11 位手机号'
    return
  }
  if (!password.value) {
    error.value = '请输入密码'
    return
  }
  if (password.value.length > 128) {
    error.value = '密码最多 128 个字符'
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
  <view class="login-page">
    <view class="login-layout">
      <view class="flight-cover">
        <image class="flight-art" src="/static/inspection-flight.jpg" mode="aspectFill" aria-hidden="true" />
        <view class="brand-lockup">
          <image class="brand-symbol" src="/static/flight-mark.png" aria-hidden="true" />
          <text class="brand-name">人人低空飞手版</text>
          <text class="brand-use">无人机飞行作业执行端</text>
        </view>
      </view>
      <view class="login-sheet">
        <view class="sheet-inner">
          <text class="sheet-title">{{ resume ? '恢复登录' : '账号登录' }}</text>
          <view v-if="resume" class="resume-state stack">
            <text v-if="error" class="error" role="alert">{{ error }}</text>
            <button role="button" tabindex="0" class="primary" :disabled="busy" @click="restore">
              {{ busy ? '正在验证…' : '重新验证' }}
            </button>
            <button role="button" tabindex="0" class="secondary" :disabled="busy" @click="switchAccount">切换账号</button>
          </view>
          <template v-else>
            <label for="phone" class="login-label">手机号</label>
            <view class="input-wrap">
              <text class="dial-code">+86</text>
              <input id="phone" v-model="phone" autocomplete="username" class="login-input" type="text" inputmode="numeric" :maxlength="-1"
                @blur="phone = inputValue($event).trim()"
                placeholder="请输入服务商登记的手机号" placeholder-class="login-placeholder" />
            </view>
            <label for="password" class="login-label">密码</label>
            <view class="input-wrap">
              <view class="lock-mark" aria-hidden="true"><UniIcons type="locked" size="20" color="#58726d" /></view>
              <input id="password" v-model="password" autocomplete="current-password" class="login-input" :password="!visiblePassword"
                :maxlength="-1" placeholder="请输入密码" placeholder-class="login-placeholder"
                @blur="password = inputValue($event).trim()" @confirm="submit(inputValue($event))" />
              <button role="button" tabindex="0" class="eye-toggle" :aria-label="visiblePassword ? '隐藏密码' : '显示密码'"
                :aria-pressed="visiblePassword" @click="visiblePassword = !visiblePassword">
                <UniIcons :type="visiblePassword ? 'eye' : 'eye-slash'" size="21" color="#536d69" />
              </button>
            </view>
            <view class="terms">
              <checkbox-group @change="agreed = $event.detail.value.includes('yes')">
                <label class="consent" role="checkbox" tabindex="0" :aria-checked="agreed"><checkbox value="yes" :checked="agreed" color="#00776b" />我已阅读并同意</label>
              </checkbox-group>
              <button role="button" tabindex="0" class="terms-link" :disabled="busy" @click="agreement('USER_AGREEMENT')">用户协议</button>
              <text>和</text>
              <button role="button" tabindex="0" class="terms-link" :disabled="busy" @click="agreement('PRIVACY_POLICY')">隐私政策</button>
            </view>
            <view v-if="error" class="error" role="alert">{{ error }}</view>
            <button role="button" tabindex="0" class="primary enter-button" :disabled="busy" @click="submit()">
              <text>{{ busy ? '正在验证…' : '登录飞手端' }}</text>
              <UniIcons type="arrowthinright" size="21" color="#ffffff" aria-hidden="true" />
            </button>
          </template>
          <view class="help-block">
            <button role="button" tabindex="0" class="help-button" :aria-expanded="helpOpen" @click="helpOpen = !helpOpen">
              <view class="help-icon" aria-hidden="true"><UniIcons type="help" size="22" color="#47635e" /></view>
              <text class="help-question">如何领取账号或重置密码？</text>
              <UniIcons :type="helpOpen ? 'up' : 'down'" size="16" color="#54716b" aria-hidden="true" />
            </button>
            <view v-if="helpOpen" class="help-copy">首次登录，请向所属服务商领取账号和初始密码。忘记密码时，请联系本机构操作员重置。</view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
<style scoped>
.login-page {
  min-height: 100vh;
  background: #fff;
  color: var(--pilot-ink);
}
.flight-cover {
  position: relative;
  height: clamp(211px, 62vw, 305px);
  overflow: hidden;
  background: #07383d;
}
.flight-art {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.brand-lockup {
  position: relative;
  display: flex;
  height: 100%;
  box-sizing: border-box;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  padding: calc(8px + var(--status-bar-height, 0px)) 22px 23px;
  color: #fff;
  background: linear-gradient(90deg, rgba(0, 36, 42, 0.5) 44%, transparent 65%);
}
.brand-symbol {
  width: 31px;
  height: 31px;
  margin-bottom: 14px;
}
.brand-name {
  font-size: clamp(22px, 6.6vw, 40px);
  font-weight: 800;
  line-height: 1.18;
  letter-spacing: 0.025em;
}
.brand-use {
  margin-top: 9px;
  color: #d3ece4;
  font-size: 14px;
  letter-spacing: 0.07em;
}
.login-sheet {
  position: relative;
  margin-top: -16px;
  padding: 29px 22px calc(26px + env(safe-area-inset-bottom));
  background: #fff;
  border-radius: 20px 20px 0 0;
}
.sheet-inner { max-width: 455px; margin: 0 auto; }
.sheet-title {
  display: block;
  margin-bottom: 22px;
  color: var(--pilot-ink);
  font-size: 25px;
  line-height: 1.35;
  font-weight: 750;
}
.login-label {
  display: block;
  margin: 17px 0 8px;
  font-size: 14px;
  font-weight: 650;
}
.input-wrap {
  display: flex;
  align-items: center;
  min-height: 51px;
  border: 1px solid #dbe6e2;
  border-radius: 11px;
  background: #f5f8f7;
}
.input-wrap:focus-within { border-color: var(--pilot-brand); box-shadow: 0 0 0 2px #00776b17; }
.login-input {
  min-width: 0;
  flex: 1;
  height: 50px;
  padding: 0 10px 0 12px;
  box-sizing: border-box;
  font-size: 16px;
  color: var(--pilot-ink);
}
.login-placeholder { font-size: 15px; color: #61756e; }
.dial-code, .lock-mark {
  box-sizing: border-box;
  width: 51px;
  flex: none;
  text-align: center;
  border-right: 1px solid #cbdad5;
  color: #33514a;
  line-height: 20px;
  font-size: 15px;
  font-weight: 650;
}
.eye-toggle, .help-button, .terms-link {
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  line-height: 1.5;
}
.eye-toggle { min-width: 46px; height: 50px; justify-content: center; }
.terms { display: flex; align-items: center; flex-wrap: wrap; gap: 2px; margin: 10px 0 8px; font-size: 13px; color: #536860; }
.consent, .terms-link { display: flex; align-items: center; min-height: 44px; }
.consent checkbox { margin-left: -3px; transform: scale(.78); }
.terms-link { padding: 0 2px; font-size: 13px; font-weight: 600; color: var(--pilot-brand); }
.enter-button { width: 100%; min-height: 52px; gap: 9px; font-size: 17px; }
.help-block { margin-top: 28px; border-top: 1px solid var(--pilot-line); }
.help-button { width: 100%; min-height: 59px; gap: 10px; text-align: left; font-size: 14px; color: #475f58; }
.help-question { flex: 1; }
.help-icon { line-height: 1; display: flex; }
.help-copy { padding: 0 4px 12px 32px; color: var(--pilot-muted); font-size: 14px; line-height: 1.7; }
@media (min-width: 601px) and (max-width: 799px) {
  .login-layout { margin: 0 auto; max-width: 540px; }
  .login-page { background: #edf4f1; }
  .login-sheet { min-height: 55vh; }
}
@media (min-width: 800px) {
  .login-page { display: flex; align-items: center; justify-content: center; padding: 32px; box-sizing: border-box; background: #eaf1ee; }
  .login-layout { display: grid; grid-template-columns: 1fr 1fr; width: 100%; max-width: 1000px; border-radius: 24px; overflow: hidden; box-shadow: 0 16px 60px #143b3220; }
  .flight-cover { height: auto; min-height: 545px; }
  .flight-art { height: 72%; }
  .brand-lockup { justify-content: flex-end; padding: 36px; background: linear-gradient(0deg, #07383d 27%, transparent 58%); }
  .brand-name { font-size: 40px; }
  .login-sheet { display: flex; flex-direction: column; justify-content: center; margin: 0; padding: 36px; border-radius: 0; }
  .sheet-inner { width: 100%; }
}
</style>
