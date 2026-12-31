<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import type { AgreementVersions } from '@/features/settings/data/account-consent'
import type { AgreementDoc } from '@/features/settings/domain/agreement'
import LineIcon from '@/shared/ui/LineIcon.vue'

defineProps<{ versions: AgreementVersions | null; loading: boolean; hint: string }>()
const emit = defineEmits<{ close: []; confirm: []; retry: []; open: [doc: AgreementDoc] }>()
let mpAgreeOpenType: string | undefined
// #ifdef MP-WEIXIN
mpAgreeOpenType = 'agreePrivacyAuthorization'
// #endif

// #ifdef H5
let previous: HTMLElement | null = null
let panel: HTMLElement | null = null
onMounted(() => {
  previous = document.activeElement as HTMLElement | null
  panel = document.querySelector<HTMLElement>('.login-terms__panel')
  panel?.addEventListener('keydown', handleKey)
  panel?.focus({ preventScroll: true })
})
onUnmounted(() => {
  panel?.removeEventListener('keydown', handleKey)
  if (previous?.isConnected && previous.tagName !== 'INPUT') previous.focus({ preventScroll: true })
})

function handleKey(event: KeyboardEvent): void {
  if (!panel) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  } else if (event.key === 'Tab') {
    const buttons = Array.from(panel.querySelectorAll<HTMLElement>('[tabindex="0"]:not([disabled])'))
    const index = buttons.indexOf(document.activeElement as HTMLElement)
    if (index < 0 || (event.shiftKey ? index === 0 : index === buttons.length - 1)) {
      event.preventDefault()
      buttons[event.shiftKey ? buttons.length - 1 : 0]?.focus()
    }
  } else if ((event.key === 'Enter' || event.key === ' ') && event.target !== event.currentTarget) {
    event.preventDefault()
    const button = event.target as HTMLElement
    button.click()
  }
}
// #endif
</script>

<template>
  <view class="login-terms">
    <view class="login-terms__mask" data-testid="login-agreement-mask" aria-hidden="true" @click="emit('close')" @touchmove.stop.prevent />
    <view class="login-terms__panel" role="dialog" aria-modal="true" aria-label="请阅读并同意以下条款"
      data-testid="login-agreement-sheet" tabindex="-1">
      <text class="login-terms__title">请阅读并同意以下条款</text>
      <button class="login-terms__close" tabindex="0" role="button" aria-label="关闭" data-testid="login-agreement-close" @click="emit('close')">
        <LineIcon name="close" :size="19" color="#627187" :stroke-width="2" />
      </button>
      <view class="login-terms__docs">
        <button tabindex="0" role="link" @click="emit('open', 'USER_AGREEMENT')">《用户协议》</button>
        <button tabindex="0" role="link" @click="emit('open', 'PRIVACY_POLICY')">《隐私政策》</button>
        <button v-if="versions?.childPrivacyRulesVersion" tabindex="0" role="link" @click="emit('open', 'CHILD_PRIVACY_RULES')">《儿童个人信息保护规则》</button>
      </view>
      <text v-if="hint" role="alert" class="login-terms__hint">{{ hint }}</text>
      <button v-if="loading" class="login-terms__action" disabled role="status">正在读取协议…</button>
      <button v-else-if="!versions" class="login-terms__action" tabindex="0" role="button"
        data-testid="login-agreement-retry" @click="emit('retry')">重新读取协议</button>
      <button v-else class="login-terms__action" :open-type="mpAgreeOpenType" tabindex="0" role="button" data-testid="login-agreement-continue"
        @click="emit('confirm')">同意并继续</button>
    </view>
  </view>
</template>

<style scoped>
.login-terms { position: fixed; z-index: 900; inset: 0; display: flex; align-items: flex-end; justify-content: center; }
.login-terms__mask { position: absolute; inset: 0; background: rgba(0, 0, 0, .52); }
.login-terms__panel { position: relative; width: 100%; max-width: 600px; max-height: 92vh; overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box; padding: 20px 16px calc(24px + env(safe-area-inset-bottom)); border-radius: 20px 20px 0 0; background: #fff; color: var(--app-ink); outline: none; }
.login-terms__title { display: block; padding: 0 30px; text-align: center; font-size: 17px; line-height: 24px; font-weight: 600; }
button { padding: 0; margin: 0; min-height: 44px; background: transparent; color: inherit; line-height: 22px; }
button::after { border: 0; }
button:focus-visible { outline: 2px solid var(--app-orange-ink); outline-offset: 1px; }
.login-terms__close { position: absolute; right: 8px; top: 10px; width: 44px; display: flex; align-items: center; justify-content: center; }
.login-terms__docs { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; margin: 22px 0; }
.login-terms__docs button { color: #25486e; font-size: 14px; white-space: nowrap; }
.login-terms__hint { display: block; margin: -6px 0 14px; color: var(--app-orange-ink); font-size: 14px; text-align: center; }
.login-terms__action { width: 100%; border-radius: 999px; color: #fff; background: var(--app-action-orange-start); font-size: 16px; font-weight: 600; line-height: 48px; }
.login-terms__action[disabled] { color: var(--app-muted-strong); background: var(--app-paper); }
@media (max-width: 378px) { .login-terms__docs button { font-size: 13px; } }
</style>
