<script setup lang="ts">
import { onShow, onHide } from '@dcloudio/uni-app'
import { ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import {
  changePassword,
  handlePilotError,
  requirePilotLogin,
  signOutPilot,
} from '../../src/features/pilot/pilot-api'
const current = ref(''),
  next = ref(''),
  repeat = ref(''),
  error = ref(''),
  busy = ref(false)
onShow(() => {
  requirePilotLogin()
})
onHide(() => {
  current.value = ''
  next.value = ''
  repeat.value = ''
})
async function submit() {
  if (busy.value) return
  if (!current.value || !next.value || !repeat.value) {
    error.value = '请填写当前密码、新密码和确认密码'
    return
  }
  if (repeat.value !== next.value) {
    error.value = '两次输入的新密码不一致'
    return
  }
  if (!/^(?=.*[a-zA-Z])(?=.*\d)[^\s\u0000-\u001f\u007f-\u009f\ud800-\udfff]{8,64}$/u.test(next.value)) {
    error.value = '新密码需为 8–64 位，包含字母和数字，不含空白或控制字符'
    return
  }
  // Each percent-encoded byte occupies three characters; unescaped ASCII accounts for one.
  if (encodeURIComponent(next.value).replace(/%[0-9a-f]{2}/gi, 'x').length > 72) {
    error.value = '新密码不能超过 72 字节，请减少中文或表情字符'
    return
  }
  if (next.value === current.value) {
    error.value = '新密码应与原密码不同'
    return
  }
  busy.value = true
  error.value = ''
  try {
    await changePassword(current.value, next.value)
    signOutPilot()
    uni.reLaunch({
      url: '/pages/login',
      success: () => uni.showToast({ title: '请用新密码登录', icon: 'none' }),
    })
  } catch (e) {
    error.value = handlePilotError(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <view class="work">
    <view class="password-panel">
      <view class="form-head">
        <view class="security-icon" aria-hidden="true"><UniIcons type="locked" :size="24" color="#00776b" /></view>
        <view class="form-info">
          <text class="form-title">设置新密码</text>
          <text class="form-hint">保存后请用新密码重新登录。</text>
        </view>
      </view>
      <view class="entry">
        <label for="current" class="entry-label">当前密码</label>
        <input id="current" v-model="current" class="field" password maxlength="100" placeholder="输入当前密码" />
      </view>
      <view class="entry">
        <label for="next" class="entry-label">新密码</label>
        <input
          id="next"
          v-model="next"
          class="field"
          password
          maxlength="128"
          placeholder="输入新密码"
          aria-describedby="password-rule"
        />
        <text id="password-rule" class="field-hint">8–64 位，含字母和数字，不含空格。中文和表情占多个字节，总长度最多 72 字节。</text>
      </view>
      <view class="entry">
        <label for="repeat" class="entry-label">确认新密码</label>
        <input
          id="repeat"
          v-model="repeat"
          class="field"
          password
          maxlength="128"
          placeholder="再次输入新密码"
          @confirm="submit"
        />
      </view>
      <view v-if="error" class="error" role="alert">{{ error }}</view>
      <button role="button" tabindex="0" class="primary save" :disabled="busy" @click="submit">
        {{ busy ? '正在保存…' : '保存新密码' }}
      </button>
    </view>
  </view>
</template>
<style scoped>
.password-panel {
  padding: 20px;
  border: 1px solid var(--pilot-line);
  border-radius: 18px;
  background: #fff;
}
.form-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--pilot-line);
}
.security-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 45px;
  height: 45px;
  background: var(--pilot-soft);
  border-radius: 14px;
}
.form-info { min-width: 0; }
.form-title, .form-hint, .field-hint, .entry-label { display: block; }
.form-title { font-size: 21px; line-height: 1.4; font-weight: 750; color: var(--pilot-ink); }
.form-hint, .field-hint { color: var(--pilot-muted); font-size: 13px; line-height: 1.55; }
.form-hint { margin-top: 3px; }
.field-hint { margin-top: 7px; }
.entry { margin-top: 17px; }
.entry-label { margin-bottom: 7px; font-size: 15px; font-weight: 650; color: var(--pilot-ink); }
.save { width: 100%; margin-top: 24px; }
</style>
