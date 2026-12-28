import type { AgreementVersions } from '../../settings/data/account-consent'

// 旧的 account.privacyConsentAt 在正文不可用时也能写入，不能据此推定用户同意了哪一版。
const CONSENT_KEY = 'account.privacyConsent.v2'
export type OnboardingVersions = AgreementVersions & { childPrivacyRulesVersion: string }
export type ConsentState = 'loading' | 'unavailable' | 'ready' | 'confirming' | 'changed' | 'saveFailed' | 'accepted'
const MANUAL_CITY_KEY = 'account.manuallyChooseHomeCity'
let manualCityRequested = false
let manualCityPreference: boolean | undefined

export function setManualHomeCity(manual: boolean): void {
  manualCityRequested = manual
  manualCityPreference = manual
  try {
    uni.setStorageSync(MANUAL_CITY_KEY, manual)
  } catch {
    // The current session can still respect the choice if device storage is unavailable.
  }
}

export function prefersManualHomeCity(): boolean {
  if (manualCityPreference !== undefined) return manualCityPreference
  try {
    return uni.getStorageSync(MANUAL_CITY_KEY) === true
  } catch {
    return false
  }
}

export function takeManualHomeCityRequest(): boolean {
  const requested = manualCityRequested
  manualCityRequested = false
  return requested
}

function hasVersions(value: OnboardingVersions): boolean {
  return [value.userAgreementVersion, value.privacyPolicyVersion, value.childPrivacyRulesVersion]
    .every(version => typeof version === 'string' && version.trim())
}

function readConsent(): (OnboardingVersions & { acceptedAt: string }) | null {
  try {
    const value = uni.getStorageSync?.(CONSENT_KEY)
    if (typeof value?.acceptedAt !== 'string' || !Number.isFinite(Date.parse(value.acceptedAt))) return null
    return hasVersions(value) ? value : null
  } catch {
    return null
  }
}

export function hasPrivacyConsent(): boolean {
  return readConsent() !== null
}

// 设备本地的首启记录与登录后的账号协议回执彼此独立。
export function recordPrivacyConsent(versions: OnboardingVersions, now = new Date()): boolean {
  if (!hasVersions(versions)) return false
  try {
    const acceptedAt = now.toISOString()
    uni.setStorageSync(CONSENT_KEY, { ...versions, acceptedAt })
    const saved = readConsent()
    return saved?.acceptedAt === acceptedAt && saved.userAgreementVersion === versions.userAgreementVersion
      && saved.privacyPolicyVersion === versions.privacyPolicyVersion
      && saved.childPrivacyRulesVersion === versions.childPrivacyRulesVersion
  } catch {
    return false
  }
}

/**
 * Whether the first-launch page opens on its own. Only on a built preview (or a public build once the
 * ACCOUNT switch is on) and only once; the dev server never does, so existing end-to-end runs start on
 * the home page. Settings → 新手引导 opens it any time.
 */
export function shouldShowOnboarding(enabled: boolean, devServer: boolean, consented: boolean): boolean {
  return enabled && !devServer && !consented
}

/** The home page's check: this build, this device. */
export function shouldOpenOnboardingNow(enabled: boolean): boolean {
  // #ifdef MP-WEIXIN
  return false
  // #endif
  return shouldShowOnboarding(enabled, import.meta.env.DEV, hasPrivacyConsent())
}
