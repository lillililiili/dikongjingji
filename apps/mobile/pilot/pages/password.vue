<script setup lang="ts">
import { onShow, onHide } from '@dcloudio/uni-app'
import { ref } from 'vue'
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
    error.value = '请完整填写三项口令'
    return
  }
  if (repeat.value !== next.value) {
    error.value = '两次新口令不一致'
    return
  }
  if (!/^(?=.*[a-zA-Z])(?=.*\d)[^\s\u0000-\u001f]{8,64}$/.test(next.value)) {
    error.value = '新口令需为 8–64 位，包含字母和数字，不含空格'
    return
  }
  if (next.value === current.value) {
    error.value = '新口令应与原口令不同'
    return
  }
  busy.value = true
  error.value = ''
  try {
    await changePassword(current.value, next.value)
    signOutPilot()
    uni.reLaunch({
      url: '/pages/login',
      success: () => uni.showToast({ title: '请用新口令登录', icon: 'none' }),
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
    <view class="card stack">
      <label for="current" class="label">当前口令</label>
      <input
        id="current"
        v-model="current"
        class="field"
        password
        maxlength="128"
        placeholder="输入当前口令"
      />
      <label for="next" class="label">新口令</label>
      <input
        id="next"
        v-model="next"
        class="field"
        password
        maxlength="64"
        placeholder="8–64 位，包含字母和数字"
      />
      <label for="repeat" class="label">确认新口令</label>
      <input
        id="repeat"
        v-model="repeat"
        class="field"
        password
        maxlength="128"
        placeholder="再次输入新口令"
        @confirm="submit"
      />
      <text v-if="error" class="error">{{ error }}</text>
      <button role="button" tabindex="0" class="primary" :disabled="busy" @click="submit">
        保存新口令
      </button>
    </view>
  </view>
</template>
