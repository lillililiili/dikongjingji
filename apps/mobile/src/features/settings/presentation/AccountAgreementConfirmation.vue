<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { ApiRequestError, publicRequest } from '@/features/inspection/data/service-flow/uni-booking-http-client'
import { buildAgreementUrl } from '../navigation/settings-routes'
import type { AgreementDoc } from '../domain/agreement'

interface Consent {
  userAgreementVersion: string
  privacyPolicyVersion: string
  acceptedAt: string | null
}

const props = defineProps<{ token: string; login?: boolean }>()
const emit = defineEmits<{ accepted: []; cancel: []; unavailable: []; expired: [] }>()
const pair = ref<Consent | null>(null)
const busy = ref(false)
const missing = ref(false)
const message = ref('')
let generation = 0

async function request(accept = false): Promise<void> {
  const attempt = ++generation
  const versions = pair.value
  busy.value = true
  missing.value = false
  message.value = ''
  try {
    const status = await publicRequest<Consent>({
      url: '/api/v1/account/agreement-consent', method: accept ? 'PUT' : 'GET',
      headers: { Authorization: 'Bearer ' + props.token },
      authMode: props.login ? 'captured' : undefined,
      ...(accept && versions ? { data: {
        userAgreementVersion: versions.userAgreementVersion, privacyPolicyVersion: versions.privacyPolicyVersion,
      } } : {}),
    })
    if (generation !== attempt) return
    if (status.acceptedAt) emit('accepted')
    else if (status.userAgreementVersion && status.privacyPolicyVersion) pair.value = status
    else throw new Error('账号协议版本不完整')
  } catch (error) {
    if (generation !== attempt) return
    pair.value = null
    if (error instanceof ApiRequestError && error.status === 401) {
      emit('expired')
      return
    }
    missing.value = error instanceof ApiRequestError && error.code === 'INS_AGREEMENTS_UNAVAILABLE'
    message.value = missing.value ? '平台协议尚未发布，巡检预约暂不可用。'
      : error instanceof ApiRequestError && error.code === 'INS_AGREEMENT_CHANGED'
        ? '协议已更新，请重新载入并阅读最新版本。' : '暂时无法核对协议，请重试。'
  } finally {
    if (generation === attempt) busy.value = false
  }
}

watch(() => props.token, () => {
  pair.value = null
  void request()
}, { immediate: true })
onBeforeUnmount(() => { generation++ })
function open(doc: AgreementDoc): void { uni.navigateTo({ url: buildAgreementUrl(doc) }) }
</script>

<template>
  <view class="terms" data-testid="account-consent">
    <text class="terms__title">确认平台协议</text>
    <text v-if="busy" role="status">正在核对账号协议…</text>
    <template v-else-if="pair">
      <text>请阅读以下两份协议。同一账号确认后可在其他设备使用，协议更新时会再次提醒。</text>
      <button class="terms__link" @click="open('USER_AGREEMENT')">《用户协议》 {{ pair.userAgreementVersion }} ›</button>
      <button class="terms__link" @click="open('PRIVACY_POLICY')">《隐私政策》 {{ pair.privacyPolicyVersion }} ›</button>
      <button class="terms__primary" data-testid="account-consent-accept" @click="request(true)">同意并继续</button>
    </template>
    <template v-else>
      <text role="alert">{{ message }}</text>
      <button class="terms__link" @click="request()">重新载入</button>
      <button v-if="login && missing" class="terms__primary" data-testid="account-consent-defer" @click="emit('unavailable')">继续使用其他功能</button>
    </template>
    <button v-if="!busy" class="terms__cancel" @click="emit('cancel')">{{ login ? '返回登录' : '返回预约' }}</button>
  </view>
</template>

<style scoped>
.terms { display: flex; box-sizing: border-box; max-width: 500px; margin: 20px auto; padding: 20px; flex-direction: column; gap: 12px; border-radius: 16px; background: white; color: #485873; font-size: 14px; line-height: 1.6; }
.terms__title { color: #192840; font-size: 20px; font-weight: 700; }
.terms button { width: 100%; min-height: 44px; margin: 0; border-radius: 10px; font-size: 15px; }
.terms button::after { border: 0; }
.terms__link { color: #244b79; background: #f1f5fa; }
.terms__primary { background: #ff6900; color: white; }
.terms__cancel { background: white; color: #52617a; }
</style>
