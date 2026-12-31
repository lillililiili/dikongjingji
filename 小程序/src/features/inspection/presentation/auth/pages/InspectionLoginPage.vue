<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { onBackPress, onLoad, onReady } from '@dcloudio/uni-app'

import { ACCOUNT_PREVIEW_ENABLED } from '@/features/account/application/account-preview'
import { loginAfterPasswordUpdate } from '@/features/account/application/account-host'
import { currentLoginDevice } from '@/features/account/application/login-device'
import { identityAccountApi } from '@/features/account/data/identity-account-api-client'
import PersonalPasswordForm from '@/features/account/presentation/security/PersonalPasswordForm.vue'
import { codeButtonText, inputValue, isPhoneNumber, isSmsCode, SMS_REQUEST_ACCEPTED } from '@/features/account/domain/identity-account'
import { useCurrentCityStore } from '@/shared/city/state/current-city'

import { accountConsent, publishedAgreementVersions, sameAgreementVersions, type AgreementVersions } from '@/features/settings/data/account-consent'
import LoginAgreementSheet from '../components/LoginAgreementSheet.vue'
import { ApiRequestError } from '@/shared/http/public-api-request'
import type { BookingAuthSession } from '../../../application/service-flow/booking-auth-context'
import type { AgreementDoc } from '@/features/settings/domain/agreement'
import { buildAgreementUrl } from '@/features/settings/navigation/settings-routes'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import LineIcon from '@/shared/ui/LineIcon.vue'
import { undoNeedlessKeyboardPan, watchH5KeyboardViewport } from '@/shared/ui/keyboard-viewport'
import { obtainWechatLoginCode, parseWechatPhoneNumberEvent } from '@/shared/platform/wechat-auth'
import {
  completeBookingAuthenticationRecovery,
  clearBookingAuthSession,
  saveBookingAuthSession,
} from '../../../application/service-flow/booking-auth-context'
import { inspectionAuthApi } from '../../../data/service-flow/uni-booking-http-client'
import { isRootTabReturnUrl, normalizeInspectionReturnUrl } from '../../../navigation/inspection-routes'
import { describeLoginResume } from '../login-resume'

interface LoginRouteQuery {
  returnUrl?: string
  notice?: string
}

const loginName = ref('')
const password = ref('')
const useNumericUsername = ref(false)
watch(() => loginName.value.trim(), () => { useNumericUsername.value = false })
const postSignup = ref<'offer' | 'setup' | null>(null)
const setupSession = ref('')
const recoveringPassword = ref(false)
const passwordUpdated = ref(false)
const returnUrl = ref('/pages/home/index')
const isSubmitting = ref(false)
const errorMessage = ref('')
type LoginResult = BookingAuthSession & { registered?: boolean }
const pendingLogin = shallowRef<LoginResult | null>(null)
const checkedVersions = ref<AgreementVersions | null>(null)
const agreementHint = ref('')
const sheetOpen = ref(false)
const offeredVersions = ref<AgreementVersions | null>(null)
const displayedVersions = computed(() => checkedVersions.value ?? offeredVersions.value)
const unavailableHint = '协议正文暂不可用，请重试'
const readingVersions = ref(false)
const wechatQuickStage = ref(false)
// #ifdef MP-WEIXIN
wechatQuickStage.value = true
// #endif
const pendingWechatQuick = ref(false)
const WECHAT_LOGIN_UNAVAILABLE_MSG = '快捷登录暂不可用，请使用手机号验证码或账号密码登录'
let loginGeneration = 0
const resumeAction = computed(() => describeLoginResume(returnUrl.value))
const mpAgreeOpenType = computed<string | undefined>(() => {
  let openType: string | undefined
  // #ifdef MP-WEIXIN
  if (checkedVersions.value) openType = 'agreePrivacyAuthorization'
  // #endif
  return openType
})

// Preview builds also support SMS sign-in. Public builds use account and password.
const mode = ref<'phone' | 'password'>(ACCOUNT_PREVIEW_ENABLED ? 'phone' : 'password')
const phone = ref('')
const code = ref('')
const secondsLeft = ref(0)
const sendingCode = ref(false)
let countdown: ReturnType<typeof setInterval> | null = null
const cityStore = useCurrentCityStore()

function resetLoginAttempt(): void {
  loginGeneration++
  pendingLogin.value = null
  pendingWechatQuick.value = false
  checkedVersions.value = null
  agreementHint.value = ''
  sheetOpen.value = false
  offeredVersions.value = null
  readingVersions.value = false
  isSubmitting.value = false
}

// 验证通过但尚未确认的会话只属于刚才输入的账号。
watch([() => loginName.value.trim(), () => phone.value.trim(), mode, useNumericUsername], resetLoginAttempt, { flush: 'sync' })

async function readVersions(forSheet: boolean): Promise<void> {
  const generation = loginGeneration
  readingVersions.value = true
  try {
    const versions = await publishedAgreementVersions()
    if (generation !== loginGeneration) return
    if (forSheet) offeredVersions.value = versions
    else checkedVersions.value = versions
  } catch {
    if (generation === loginGeneration) agreementHint.value = unavailableHint
  } finally {
    if (generation === loginGeneration) readingVersions.value = false
  }
}

function toggleAgreement(): void {
  if (isSubmitting.value || readingVersions.value || sheetOpen.value) return
  agreementHint.value = ''
  if (checkedVersions.value) checkedVersions.value = null
  else void readVersions(false)
}

function showAgreementSheet(changed = false): void {
  uni.hideKeyboard()
  checkedVersions.value = null
  offeredVersions.value = null
  agreementHint.value = changed ? '协议已更新，请阅读最新版本后再确认' : ''
  sheetOpen.value = true
  void readVersions(true)
}

function closeAgreementSheet(): void {
  loginGeneration++
  pendingWechatQuick.value = false
  sheetOpen.value = false
  offeredVersions.value = null
  readingVersions.value = false
  agreementHint.value = ''
}

function continueLogin(): void {
  if (!sheetOpen.value || isSubmitting.value || readingVersions.value || !offeredVersions.value) return
  const confirmed = offeredVersions.value
  const isWechatQuick = pendingWechatQuick.value
  closeAgreementSheet()
  if (isWechatQuick) {
    checkedVersions.value = confirmed
    agreementHint.value = '已同意协议，请再次点击“手机号快捷登录”'
    return
  }
  void submitLogin(undefined, confirmed)
}

function enterOtherLogin(): void {
  if (isSubmitting.value) return
  errorMessage.value = ''
  agreementHint.value = ''
  pendingWechatQuick.value = false
  wechatQuickStage.value = false
  switchMode(ACCOUNT_PREVIEW_ENABLED ? 'phone' : 'password')
}

function returnToWechatQuick(): void {
  if (isSubmitting.value) return
  resetLoginAttempt()
  errorMessage.value = ''
  wechatQuickStage.value = true
}

function requestWechatQuickLogin(): void {
  if (isSubmitting.value || readingVersions.value || sheetOpen.value) return
  errorMessage.value = ''
  agreementHint.value = ''
  if (!checkedVersions.value) {
    pendingWechatQuick.value = true
    showAgreementSheet()
  }
}

function fallbackToManualLogin(message: string): void {
  resetLoginAttempt()
  wechatQuickStage.value = false
  switchMode(ACCOUNT_PREVIEW_ENABLED ? 'phone' : 'password')
  errorMessage.value = message
}

function handleWechatLoginError(error: unknown): void {
  if (
    error instanceof ApiRequestError
    && (error.status === 404 || error.status === 405 || error.status === 501)
  ) {
    fallbackToManualLogin(WECHAT_LOGIN_UNAVAILABLE_MSG)
    return
  }
  const msg = error instanceof Error && error.message && !error.message.startsWith('WECHAT_LOGIN_')
    ? error.message
    : WECHAT_LOGIN_UNAVAILABLE_MSG
  fallbackToManualLogin(msg)
}

async function handleWechatPhoneNumber(event: unknown): Promise<void> {
  if (isSubmitting.value || readingVersions.value || sheetOpen.value) return
  const parsed = parseWechatPhoneNumberEvent(event)
  if (!parsed.ok) {
    if (typeof console !== 'undefined') {
      console.warn('[wechat-auth] getPhoneNumber failed', (event as { detail?: unknown } | null)?.detail ?? event)
    }
    if (parsed.reason !== 'CANCELLED') {
      fallbackToManualLogin(WECHAT_LOGIN_UNAVAILABLE_MSG)
    }
    return
  }
  const checked = checkedVersions.value
  if (!checked) {
    pendingWechatQuick.value = true
    showAgreementSheet()
    return
  }
  const generation = loginGeneration
  isSubmitting.value = true
  errorMessage.value = ''
  agreementHint.value = ''
  try {
    const latest = await publishedAgreementVersions().catch(() => null)
    if (generation !== loginGeneration) return
    if (!latest) {
      checkedVersions.value = null
      agreementHint.value = unavailableHint
      return
    }
    if (!sameAgreementVersions(latest, checked)) {
      pendingWechatQuick.value = true
      showAgreementSheet(true)
      return
    }
    const loginCode = await obtainWechatLoginCode()
    if (generation !== loginGeneration) return
    const session = await identityAccountApi.loginWithWechatPhone({
      loginCode,
      phoneCode: parsed.phoneCode,
      device: currentLoginDevice(cityStore.currentCity?.code ?? null),
    })
    if (generation !== loginGeneration) return
    pendingLogin.value = session
    await verifyConsent(pendingLogin.value, checked)
  } catch (error) {
    if (generation !== loginGeneration) return
    if (!pendingLogin.value) handleWechatLoginError(error)
    else if (error instanceof ApiRequestError && error.status === 401) {
      resetLoginAttempt()
      errorMessage.value = '登录已过期，请重新登录'
    } else if (error instanceof ApiRequestError && error.code === 'INS_AGREEMENT_CHANGED') {
      showAgreementSheet(true)
    } else if (error instanceof ApiRequestError && error.code === 'INS_AGREEMENTS_UNAVAILABLE') {
      checkedVersions.value = null
      agreementHint.value = '平台协议暂不可用，请稍后重试'
    } else agreementHint.value = '暂时无法核对协议，请再次点击登录'
  } finally {
    if (generation === loginGeneration) isSubmitting.value = false
  }
}

function startCountdown(seconds: number): void {
  secondsLeft.value = seconds
  if (countdown) clearInterval(countdown)
  countdown = setInterval(() => {
    secondsLeft.value = Math.max(0, secondsLeft.value - 1)
    if (secondsLeft.value === 0 && countdown) {
      clearInterval(countdown)
      countdown = null
    }
  }, 1000)
}

onUnmounted(() => {
  if (countdown) clearInterval(countdown)
})

async function sendCode(): Promise<void> {
  if (sendingCode.value || secondsLeft.value > 0) return
  phone.value = phone.value.trim()
  if (!isPhoneNumber(phone.value)) {
    errorMessage.value = '请输入 11 位手机号'
    return
  }
  sendingCode.value = true
  errorMessage.value = ''
  try {
    const sent = await identityAccountApi.sendLoginCode(phone.value)
    startCountdown(sent.resendAfterSeconds)
    uni.showToast({ title: SMS_REQUEST_ACCEPTED, icon: 'none' })
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '验证码发送失败，请重试'
  } finally {
    sendingCode.value = false
  }
}

function validatePhone(enteredCode = code.value): void {
  phone.value = phone.value.trim()
  code.value = enteredCode.trim()
  if (!isPhoneNumber(phone.value) || !isSmsCode(code.value)) {
    throw new Error('请输入手机号和 6 位验证码')
  }
}

// The account form is drawn only after switching to it (S5-8), so its fields get the plain-typing
// attributes then, the same way the page sets them when it is first drawn.
function switchMode(next: 'phone' | 'password'): void {
  password.value = ''
  useNumericUsername.value = false
  mode.value = next
  errorMessage.value = ''
  if (next !== 'password') return
  void nextTick(() => {
    // #ifdef H5
    document.querySelectorAll('[data-plain-input] input').forEach((field) => {
      field.setAttribute('autocapitalize', 'off')
      field.setAttribute('autocorrect', 'off')
      field.setAttribute('spellcheck', 'false')
    })
    // #endif
    // #ifdef APP-PLUS
    const pages = getCurrentPages() as Array<{ $getAppWebview?: () => { evalJS(script: string): void } }>
    pages[pages.length - 1]?.$getAppWebview?.().evalJS(PLAIN_FIELD_SCRIPT)
    // #endif
  })
}

function openRecovery(): void {
  resetLoginAttempt()
  password.value = ''
  errorMessage.value = ''
  passwordUpdated.value = false
  recoveringPassword.value = true
}

onLoad((query: LoginRouteQuery | undefined) => {
  returnUrl.value = normalizeInspectionReturnUrl(query?.returnUrl ?? '')
  if (ACCOUNT_PREVIEW_ENABLED && query?.notice === 'password-updated') {
    wechatQuickStage.value = false
    passwordUpdated.value = true
    switchMode('password')
  }
})

// A login name is typed as it is: no capital first letter, no autocorrect, no spell check. uni-app's
// <input> does not pass these attributes on to the real field, so they are set on it once the page is
// drawn: on H5 in this document, on the App in the page's webview (its view layer has the DOM).
const PLAIN_FIELD_SCRIPT = `document.querySelectorAll('[data-plain-input] input').forEach(function(f){`
  + `f.setAttribute('autocapitalize','off');f.setAttribute('autocorrect','off');f.setAttribute('spellcheck','false')})`
let stopKeyboardWatch: () => void = () => {}

// H5: onMounted, not onReady. A page hook registered in this component (the page file only wraps it)
// is never called on H5, so the fields kept their defaults; by the time this component is mounted
// its <input> children are in the document.
onMounted(() => {
  // #ifdef H5
  document.querySelectorAll('[data-plain-input] input').forEach((field) => {
    field.setAttribute('autocapitalize', 'off')
    field.setAttribute('autocorrect', 'off')
    field.setAttribute('spellcheck', 'false')
  })
  // The fields sit high on the page: iOS still pans it when the keyboard opens and the head goes under
  // the status bar. Undo that pan whenever the focused field would be in sight without it.
  stopKeyboardWatch = watchH5KeyboardViewport((viewport) => {
    setTimeout(() => undoNeedlessKeyboardPan(viewport), 50)
  })
  // #endif
})

onReady(() => {
  // #ifdef APP-PLUS
  const pages = getCurrentPages() as Array<{ $getAppWebview?: () => { evalJS(script: string): void } }>
  pages[pages.length - 1]?.$getAppWebview?.().evalJS(PLAIN_FIELD_SCRIPT)
  // #endif
})

onBeforeUnmount(() => {
  resetLoginAttempt()
  stopKeyboardWatch()
})

onBackPress(() => {
  exitLogin()
  return true
})

function validatePassword(enteredPassword = password.value): void {
  loginName.value = loginName.value.trim()
  password.value = enteredPassword.trim()
  if (!loginName.value || !password.value) {
    throw new Error(ACCOUNT_PREVIEW_ENABLED ? '请输入手机号或用户名和密码' : '请输入用户名和密码')
  }
  if (loginName.value.length > 80 || password.value.length > 256) {
    throw new Error(loginName.value.length > 80 ? '用户名最多 80 个字符' : '密码最多 256 个字符')
  }
}

function authenticate(): Promise<LoginResult> {
  if (mode.value === 'phone') {
    return identityAccountApi.loginWithCode(phone.value, code.value, currentLoginDevice(cityStore.currentCity?.code ?? null))
  }
  const device = ACCOUNT_PREVIEW_ENABLED ? currentLoginDevice(cityStore.currentCity?.code ?? null) : undefined
  return device && !useNumericUsername.value && isPhoneNumber(loginName.value)
    ? identityAccountApi.loginWithPhonePassword(loginName.value, password.value, device)
    : inspectionAuthApi.login(loginName.value, password.value, device ? { ...device } : undefined)
}

async function verifyConsent(session: LoginResult, checked: AgreementVersions): Promise<void> {
  const token = session.accessToken
  const current = await accountConsent(token, { authMode: 'captured' })
  if (pendingLogin.value?.accessToken !== token) return
  if (!sameAgreementVersions(current, checked)) return showAgreementSheet(true)
  // 每次手动登录都须明确同意。服务端同一版本保留第一次的时间。
  const receipt = current.acceptedAt && (!checked.childPrivacyRulesVersion || current.childPrivacyAcceptedAt)
    ? current : await accountConsent(token, { authMode: 'captured', accept: checked })
  if (pendingLogin.value?.accessToken !== token) return
  if (!sameAgreementVersions(receipt, checked) || !receipt.acceptedAt
      || (checked.childPrivacyRulesVersion && !receipt.childPrivacyAcceptedAt)) return showAgreementSheet(true)
  finishLogin()
}

async function submitLogin(credential?: string, confirmed?: AgreementVersions): Promise<void> {
  if (isSubmitting.value || readingVersions.value || sheetOpen.value) return
  const generation = loginGeneration
  isSubmitting.value = true
  errorMessage.value = ''
  agreementHint.value = ''
  try {
    if (!pendingLogin.value) {
      if (mode.value === 'phone') validatePhone(credential)
      else validatePassword(credential)
    }
    const checked = confirmed ?? checkedVersions.value
    if (!checked) return showAgreementSheet()
    // 勾选或打开弹窗后可能下架、换版或读不到正文。在消耗验证码之前再次核对。
    const latest = await publishedAgreementVersions().catch(() => null)
    if (generation !== loginGeneration) return
    if (!latest) {
      checkedVersions.value = null
      agreementHint.value = unavailableHint
      return
    }
    if (!sameAgreementVersions(latest, checked)) return showAgreementSheet(true)
    checkedVersions.value = checked
    // 只有在认证途中换版或网络重试时，才需要复用一次性验证码的验证结果。
    if (!pendingLogin.value) {
      const session = await authenticate()
      if (generation !== loginGeneration) return
      password.value = ''
      code.value = ''
      pendingLogin.value = session
    }
    await verifyConsent(pendingLogin.value, checked)
  } catch (error) {
    if (generation !== loginGeneration) return
    if (!pendingLogin.value) {
      errorMessage.value = error instanceof Error ? error.message : '登录失败，请重试'
    } else if (error instanceof ApiRequestError && error.status === 401) {
      resetLoginAttempt()
      errorMessage.value = '登录已过期，请重新登录'
    } else if (error instanceof ApiRequestError && error.code === 'INS_AGREEMENT_CHANGED') {
      showAgreementSheet(true)
    } else if (error instanceof ApiRequestError && error.code === 'INS_AGREEMENTS_UNAVAILABLE') {
      checkedVersions.value = null
      agreementHint.value = '平台协议暂不可用，请稍后重试'
    } else {
      agreementHint.value = '暂时无法核对协议，请再次点击登录'
    }
  } finally {
    if (generation === loginGeneration) isSubmitting.value = false
  }
}

function finishLogin(): void {
  const pending = pendingLogin.value
  if (!pending) return
  saveBookingAuthSession(pending)
  completeBookingAuthenticationRecovery()
  pendingLogin.value = null
  if (pending.registered) {
    setupSession.value = pending.accessToken
    postSignup.value = 'offer'
    return
  }
  continueToProtectedPage()
}

function continueToProtectedPage(): void {
  const target = normalizeInspectionReturnUrl(returnUrl.value)
  if (isRootTabReturnUrl(target)) {
    uni.reLaunch({ url: target })
    return
  }
  uni.redirectTo({
    url: target,
    fail: () => uni.reLaunch({ url: target }),
  })
}

function openAgreement(doc: AgreementDoc): void {
  if (isSubmitting.value) return
  // 打开正文后重新勾选，不能沿用打开前的可读状态。
  if (!sheetOpen.value) {
    loginGeneration++
    checkedVersions.value = null
    readingVersions.value = false
    agreementHint.value = ''
  }
  uni.navigateTo({ url: buildAgreementUrl(doc) })
}

function exitLogin(): void {
  if (sheetOpen.value) return closeAgreementSheet()
  resetLoginAttempt()
  if (recoveringPassword.value) {
    recoveringPassword.value = false
    return
  }
  if (postSignup.value) {
    continueToProtectedPage()
    return
  }
  completeBookingAuthenticationRecovery()
  uni.reLaunch({ url: '/pages/home/index' })
}

function reauthenticate(): void {
  clearBookingAuthSession()
  postSignup.value = null
  setupSession.value = ''
  errorMessage.value = '登录已过期，请重新验证手机号'
}
</script>

<template>
  <view :class="['inspection-login', { 'inspection-login--phone': mode === 'phone' }]">
    <AppPageHeader class="inspection-login__header" :title="recoveringPassword ? '找回密码' : postSignup ? '账号安全' : '登录'" test-id="login" @back="exitLogin" />

    <main v-if="recoveringPassword" class="inspection-login__content">
      <PersonalPasswordForm class="inspection-login__setup" :token="null" :initial-phone="isPhoneNumber(loginName.trim()) ? loginName.trim() : ''" @signed-out="loginAfterPasswordUpdate(returnUrl)" />
    </main>
    <main v-else-if="postSignup" class="inspection-login__content">
      <view v-if="postSignup === 'offer'" class="inspection-login__form" data-testid="login-setup-offer">
        <text class="inspection-login__form-title">账号已注册</text>
        <text class="inspection-login__hint">设置密码后，下次可以用手机号和密码登录。</text>
        <button class="inspection-login__submit" data-testid="login-setup-start" @click="postSignup = 'setup'">设置密码</button>
      </view>
      <PersonalPasswordForm v-else class="inspection-login__setup" :token="setupSession" setup-only @saved="continueToProtectedPage" @unauthorized="reauthenticate" />
      <button class="inspection-login__other" data-testid="login-setup-skip" @click="continueToProtectedPage">以后再说</button>
    </main>
    <main v-else class="inspection-login__content">
      <text v-if="passwordUpdated" class="inspection-login__resume" role="status" data-testid="login-password-updated">密码已更新，请重新登录</text>
      <view v-if="resumeAction" class="inspection-login__resume" data-testid="login-resume">
        <text class="inspection-login__resume-title">登录后继续：{{ resumeAction }}</text>
        <text class="inspection-login__resume-text">登录成功后自动回到原操作</text>
      </view>

      <view v-if="wechatQuickStage" class="inspection-login__wx-stage">
        <view :class="['inspection-login__brand', { 'inspection-login__brand--compact': !!resumeAction }]">
          <image class="inspection-login__brand-logo" src="/static/app-icons/baigongzhihui-192.png" mode="aspectFit" />
          <text class="inspection-login__brand-name">汇智地空</text>
          <text class="inspection-login__brand-tagline">机器人与低空综合服务平台</text>
        </view>

        <button
          v-if="!checkedVersions"
          class="inspection-login__wx-primary"
          :disabled="isSubmitting || readingVersions"
          @click="requestWechatQuickLogin"
        >
          手机号快捷登录
        </button>
        <button
          v-else
          class="inspection-login__wx-primary"
          open-type="getPhoneNumber|agreePrivacyAuthorization"
          :disabled="isSubmitting || readingVersions"
          @getphonenumber="handleWechatPhoneNumber"
        >
          {{ isSubmitting ? '正在登录…' : '手机号快捷登录' }}
        </button>

        <button
          class="inspection-login__wx-other"
          :disabled="isSubmitting"
          @click="enterOtherLogin"
        >
          {{ ACCOUNT_PREVIEW_ENABLED ? '其他手机号登录' : '账号密码登录' }}
        </button>

        <text v-if="errorMessage" class="inspection-login__error inspection-login__error--center">{{ errorMessage }}</text>

        <view class="inspection-login__agreement inspection-login__agreement--wx">
          <button
            class="inspection-login__check"
            role="checkbox"
            aria-label="我已阅读并同意平台协议"
            :aria-checked="checkedVersions ? 'true' : 'false'"
            :disabled="isSubmitting || readingVersions"
            @click="toggleAgreement"
          >
            <view :class="['inspection-login__tick', { 'inspection-login__tick--on': checkedVersions }]">
              <LineIcon v-if="checkedVersions" name="check" :size="10" color="#ffffff" :stroke-width="3.2" />
            </view>
          </button>
          <view class="inspection-login__agreement-copy">
            <text class="inspection-login__consent-prefix" @click="toggleAgreement">我已阅读并同意{{ displayedVersions ? '' : '已发布的' }}</text>
            <text class="inspection-login__link" @click="openAgreement('USER_AGREEMENT')">《用户协议》</text>
            <text class="inspection-login__link" @click="openAgreement('PRIVACY_POLICY')">《隐私政策》</text>
            <text v-if="!displayedVersions || displayedVersions.childPrivacyRulesVersion" class="inspection-login__link" @click="openAgreement('CHILD_PRIVACY_RULES')">《儿童个人信息保护规则》</text>
          </view>
        </view>
        <text v-if="checkedVersions && !checkedVersions.childPrivacyRulesVersion" class="inspection-login__reading">儿童规则尚未发布，本次仅确认以上两份协议。</text>
        <text v-if="!sheetOpen && readingVersions" class="inspection-login__reading" role="status">正在读取协议…</text>
        <text v-else-if="!sheetOpen && agreementHint" class="inspection-login__agreement-hint" role="alert">{{ agreementHint }}</text>

        <button class="inspection-login__browse" @click="exitLogin">暂不登录</button>
      </view>

      <template v-else>
      <view v-if="mode === 'phone'" class="inspection-login__form" data-testid="login-phone-form">
        <text class="inspection-login__form-title">验证码登录</text>
        <text class="inspection-login__hint">未注册的手机号验证后自动注册</text>
        <view class="inspection-login__input inspection-login__input--soft">
          <text class="inspection-login__prefix">+86</text>
          <view class="inspection-login__divider" />
          <input
            v-model="phone"
            :disabled="isSubmitting"
            type="text"
            inputmode="numeric"
            :maxlength="-1"
            placeholder="请输入手机号"
            placeholder-class="inspection-login__placeholder"
            aria-label="手机号"
            data-testid="login-phone"
            @blur="phone = inputValue($event).trim()"
          />
        </view>
        <view class="inspection-login__input inspection-login__input--soft inspection-login__input--code">
          <input
            v-model="code"
            type="text"
            inputmode="numeric"
            :maxlength="-1"
            :disabled="isSubmitting || !!pendingLogin"
            :placeholder="pendingLogin ? '手机号已验证' : '请输入验证码'"
            placeholder-class="inspection-login__placeholder"
            aria-label="验证码"
            data-testid="login-code"
            @blur="code = inputValue($event).trim()"
            @confirm="submitLogin(inputValue($event))"
          />
          <button
            :class="['inspection-login__code', { 'inspection-login__code--wait': secondsLeft > 0 }]"
            :disabled="secondsLeft > 0 || sendingCode || isSubmitting || !!pendingLogin"
            data-testid="login-send-code"
            @click="sendCode"
          >
            {{ codeButtonText(secondsLeft) }}
          </button>
        </view>
        <text v-if="errorMessage" class="inspection-login__error">{{ errorMessage }}</text>
        <button
          class="inspection-login__submit"
          :open-type="mpAgreeOpenType"
          :disabled="isSubmitting || readingVersions"
          data-testid="login-phone-submit"
          @click="submitLogin()"
        >
          {{ isSubmitting ? '正在登录…' : '登录' }}
        </button>
      </view>

      <view v-else class="inspection-login__form">
        <text class="inspection-login__form-title">账号登录</text>
        <view class="inspection-login__input" data-plain-input>
          <LineIcon name="person" :size="18" color="#738096" />
          <input
            v-model="loginName"
            :disabled="isSubmitting"
            type="text"
            :maxlength="-1"
            :placeholder="ACCOUNT_PREVIEW_ENABLED ? '请输入手机号或用户名' : '请输入用户名'"
            placeholder-class="inspection-login__placeholder"
            :aria-label="ACCOUNT_PREVIEW_ENABLED ? '手机号或用户名' : '用户名'"
            data-testid="login-password-name"
            confirm-type="next"
            @blur="loginName = inputValue($event).trim()"
          />
        </view>
        <view class="inspection-login__input">
          <LineIcon name="lock" :size="18" color="#738096" />
          <input
            v-model="password"
            type="text"
            password
            :maxlength="-1"
            :disabled="isSubmitting || !!pendingLogin"
            :placeholder="pendingLogin ? '密码已验证' : '请输入密码'"
            placeholder-class="inspection-login__placeholder"
            aria-label="密码"
            data-testid="login-password-value"
            confirm-type="done"
            @blur="password = inputValue($event).trim()"
            @confirm="submitLogin(inputValue($event))"
          />
        </view>
        <button v-if="ACCOUNT_PREVIEW_ENABLED && isPhoneNumber(loginName.trim())" class="inspection-login__other" data-testid="login-numeric-username" :disabled="isSubmitting" @click="useNumericUsername = !useNumericUsername">
          {{ useNumericUsername ? '改为按手机号登录' : '使用此号码作为用户名登录' }}
        </button>
        <text v-if="errorMessage" class="inspection-login__error">{{ errorMessage }}</text>
        <button
          class="inspection-login__submit"
          :open-type="mpAgreeOpenType"
          data-testid="login-password-submit"
          :disabled="isSubmitting || readingVersions"
          @click="submitLogin()"
        >
          {{ isSubmitting ? '正在登录…' : '登录' }}
        </button>
      </view>

      <view class="inspection-login__agreement">
        <button
          class="inspection-login__check"
          role="checkbox"
          aria-label="我已阅读并同意平台协议"
          data-testid="login-agreement"
          :aria-checked="checkedVersions ? 'true' : 'false'"
          :disabled="isSubmitting || readingVersions"
          @click="toggleAgreement"
        >
          <view :class="['inspection-login__tick', { 'inspection-login__tick--on': checkedVersions }]">
            <LineIcon v-if="checkedVersions" name="check" :size="10" color="#ffffff" :stroke-width="3.2" />
          </view>
        </button>
        <view class="inspection-login__agreement-copy" data-testid="login-agreement-copy">
          <text class="inspection-login__consent-prefix" @click="toggleAgreement">我已阅读并同意{{ displayedVersions ? '' : '已发布的' }}</text>
          <text class="inspection-login__link" @click="openAgreement('USER_AGREEMENT')">《用户协议》</text>
          <text class="inspection-login__link" @click="openAgreement('PRIVACY_POLICY')">《隐私政策》</text>
          <text v-if="!displayedVersions || displayedVersions.childPrivacyRulesVersion" class="inspection-login__link" @click="openAgreement('CHILD_PRIVACY_RULES')">《儿童个人信息保护规则》</text>
        </view>
      </view>
      <text v-if="checkedVersions && !checkedVersions.childPrivacyRulesVersion" class="inspection-login__reading">儿童规则尚未发布，本次仅确认以上两份协议。</text>
      <text v-if="!sheetOpen && readingVersions" class="inspection-login__reading" role="status">正在读取协议…</text>
      <text v-else-if="!sheetOpen && agreementHint" class="inspection-login__agreement-hint" role="alert" data-testid="login-agreement-hint">{{ agreementHint }}</text>

      <view v-if="ACCOUNT_PREVIEW_ENABLED" class="inspection-login__links">
        <button class="inspection-login__other" data-testid="login-switch-mode" :disabled="isSubmitting" @click="switchMode(mode === 'phone' ? 'password' : 'phone')">
          {{ mode === 'phone' ? '账号密码登录' : '验证码登录' }}
        </button>
        <button v-if="mode === 'password'" class="inspection-login__other" data-testid="login-register" :disabled="isSubmitting" @click="switchMode('phone')">注册账号</button>
        <button v-if="mode === 'password'" class="inspection-login__other" data-testid="login-forgot" :disabled="isSubmitting" @click="openRecovery">忘记密码</button>
        <!-- #ifdef MP-WEIXIN -->
        <button class="inspection-login__other" :disabled="isSubmitting" @click="returnToWechatQuick">返回快捷登录</button>
        <!-- #endif -->
      </view>
      <!-- #ifdef MP-WEIXIN -->
      <view v-else class="inspection-login__links">
        <button class="inspection-login__other" :disabled="isSubmitting" @click="returnToWechatQuick">返回快捷登录</button>
      </view>
      <!-- #endif -->
      <button class="inspection-login__browse" data-testid="login-browse" @click="exitLogin">先随便看看</button>
      </template>
    </main>
    <LoginAgreementSheet v-if="sheetOpen" :versions="offeredVersions" :loading="readingVersions" :hint="agreementHint"
      @open="openAgreement" @close="closeAgreementSheet" @confirm="continueLogin" @retry="showAgreementSheet()" />
  </view>
</template>

<style scoped>
/* Sizes and colours follow the 2026-11-14 prototype board Login (390 wide). */
.inspection-login { display: flex; min-height: 100vh; flex-direction: column; color: #202c42; background: #f5f7fc; }
.inspection-login__content { display: flex; width: 100%; max-width: 600px; min-height: 0; margin: 0 auto; padding: 8px 16px calc(24px + env(safe-area-inset-bottom)); flex: 1; flex-direction: column; box-sizing: border-box; }
.inspection-login__resume { display: flex; padding: 10px 12px; flex-direction: column; gap: 2px; border: 1px solid #ffd8b8; border-radius: 12px; background: #fff0e3; }
.inspection-login__resume-title { font-size: 13px; font-weight: 500; line-height: 18px; }
.inspection-login__resume-text { color: #627187; font-size: 12px; line-height: 17px; }
.inspection-login__form { display: flex; flex-direction: column; }
.inspection-login__hint { display: block; color: #627187; font-size: 14px; line-height: 20px; margin-bottom: 10px; }
.inspection-login__setup { padding-top: 22px; }
.inspection-login__links { display: flex; flex-wrap: wrap; justify-content: center; margin-top: 14px; }
.inspection-login__links .inspection-login__other { margin: 0; }
.inspection-login__form-title { margin: 28px 0 16px; font-size: 22px; font-weight: 700; line-height: 30px; }
.inspection-login__input { display: flex; height: 50px; padding: 0 14px; align-items: center; gap: 10px; border-radius: 12px; background: #fff; box-sizing: border-box; }
.inspection-login__input + .inspection-login__input { margin-top: 12px; }
.inspection-login__input input { min-width: 0; height: 50px; flex: 1; color: #202c42; font-size: 15px; }
.inspection-login__placeholder { color: #738096; }
.inspection-login__error { display: block; margin-top: 12px; color: #d64f67; font-size: 13px; line-height: 18px; }
.inspection-login__submit { height: 48px; margin: 24px 0 0; border: 0; border-radius: 999px; color: #fff; background: #ff6a00; box-shadow: var(--app-primary-shadow); font-size: 16px; font-weight: 500; line-height: 48px; }
.inspection-login__submit::after, .inspection-login__browse::after { border: 0; }
.inspection-login__submit[disabled] { opacity: 0.7; }
.inspection-login__agreement { display: flex; margin-top: 14px; padding: 0 4px; align-items: flex-start; gap: 6px; color: #7b8798; font-size: 12px; line-height: 18px; }
.inspection-login__check, .inspection-login__check[disabled] { position: relative; display: flex; flex: none; align-items: center; justify-content: center; width: 16px; height: 18px; margin: 0; padding: 0; border: 0; color: inherit; background: transparent; }
.inspection-login__check::before { position: absolute; inset: -10px -8px; content: ''; }
.inspection-login__check::after { border: 0; }
.inspection-login__tick { display: flex; width: 15px; height: 15px; flex: none; align-items: center; justify-content: center; border: 1.25px solid #b5bfce; border-radius: 50%; background: #fff; box-sizing: border-box; transition: background-color 0.15s ease, border-color 0.15s ease; }
.inspection-login__tick--on { border-color: #ff6a00; background: #ff6a00; }
.inspection-login__agreement-copy { flex: 1; min-width: 0; text-align: left; font-size: 12px; line-height: 18px; color: #7b8798; }
.inspection-login__consent-prefix { color: #7b8798; }
.inspection-login__link { color: #ba470b; }
.inspection-login__reading, .inspection-login__agreement-hint { display: block; margin: 4px 0 0 26px; text-align: left; font-size: 12px; line-height: 17px; }
.inspection-login__reading { color: #627187; }
.inspection-login__agreement-hint { color: #b33e24; }
/* Board Login, 验证码登录 frame: the theme draws this title at 17px and the fields in the page colour. */
.inspection-login--phone .inspection-login__form-title { font-size: 17px; line-height: 24px; }
.inspection-login__input--soft { background: #ffffff; }
.inspection-login__input--code { padding-right: 4px; gap: 8px; }
.inspection-login__prefix { flex: none; color: #202c42; font-size: 15px; }
.inspection-login__divider { width: 1px; height: 16px; flex: none; background: #dcdfe3; }
.inspection-login__code { flex: none; min-height: 44px; margin: 0; padding: 0 10px; border: 0; color: #ba470b; background: transparent; font-size: 14px; line-height: 44px; white-space: nowrap; }
.inspection-login__code::after, .inspection-login__other::after { border: 0; }
.inspection-login__code--wait, .inspection-login__code[disabled] { color: #91a0b4; background: transparent; }
.inspection-login__submit--off, .inspection-login__submit--off[disabled] { color: #fff; background: #c9d3e1; box-shadow: none; opacity: 1; }
.inspection-login__other { min-height: 44px; margin: 8px auto 0; padding: 0 16px; border: 0; color: #202c42; background: transparent; font-size: 15px; line-height: 44px; }
.inspection-login__browse { min-height: 44px; margin: auto auto 0; padding: 0 16px; border: 0; color: #627187; background: transparent; font-size: 14px; line-height: 44px; }
.inspection-login__wx-stage { display: flex; flex: 1; flex-direction: column; padding: 0 8px; }
.inspection-login__brand { display: flex; flex-direction: column; align-items: center; margin: 56px 0 48px; }
.inspection-login__brand--compact { margin: 28px 0 36px; }
.inspection-login__brand-logo { width: 72px; height: 72px; border-radius: 18px; box-shadow: 0 8px 20px rgba(32, 44, 66, 0.1); background: #fff; }
.inspection-login__brand-name { margin-top: 14px; font-size: 22px; font-weight: 700; line-height: 30px; color: #202c42; letter-spacing: 0.5px; }
.inspection-login__brand-tagline { margin-top: 4px; font-size: 13px; line-height: 19px; color: #7b8798; }
.inspection-login__wx-primary { width: 100%; height: 48px; margin: 0; border: 0; border-radius: 999px; color: #fff; background: #07c160; box-shadow: 0 6px 14px rgba(7, 193, 96, 0.22); font-size: 16px; font-weight: 500; line-height: 48px; text-align: center; }
.inspection-login__wx-primary::after, .inspection-login__wx-other::after { border: 0; }
.inspection-login__wx-other { min-height: 44px; margin: 12px auto 0; padding: 0 18px; border: 0; color: #202c42; background: transparent; font-size: 15px; font-weight: 400; line-height: 44px; text-align: center; }
.inspection-login__agreement--wx { margin-top: 20px; padding: 0 6px; }
.inspection-login__error--center { text-align: center; }
</style>
