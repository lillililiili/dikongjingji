<script setup lang="ts">
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import { ref } from 'vue'

import { ACCOUNT_PREVIEW_ENABLED } from '@/features/account/application/account-preview'
import { recordPrivacyConsent, setManualHomeCity, type ConsentState, type OnboardingVersions } from '@/features/account/application/onboarding-consent'
import OnboardingPage from '@/features/account/presentation/security/OnboardingPage.vue'
import { publishedAgreementVersions, sameAgreementVersions } from '@/features/settings/data/account-consent'
import type { AgreementDoc } from '@/features/settings/domain/agreement'
import { buildAgreementUrl } from '@/features/settings/navigation/settings-routes'
import { useCurrentCityStore } from '@/shared/city/state/current-city'
import SupportUnavailable from '@/features/support/presentation/shared/SupportUnavailable.vue'
import { promotionPreviewPath, readHomeCityCode, readPromotionPreview } from '../../../../../packages/home-carousel/destination'
import { homeBrowsePath, readHomeBrowseView } from '@/app-shell/navigation/home-channels'

// 首次启动 (S5-8): the privacy consent, then why location helps. Opened by the home page once on a
// built preview, or from 设置 → 新手引导. Either way it ends on the home page.
const HOME = '/pages/home/index'
const status = ref<ConsentState>('loading')
let offered: OnboardingVersions | null = null
let revision = 0
let returnHome = HOME

onLoad((query?: Record<string, string | undefined>) => {
  const preview = readPromotionPreview(query)
  const cityCode = readHomeCityCode(query)
  if (preview) returnHome = promotionPreviewPath(preview.target.type, preview.target.id, preview.cityCode) ?? HOME
  else returnHome = homeBrowsePath(readHomeBrowseView(query) ?? 'RECOMMEND', cityCode)
})

// 首启声明包含三份正文。返回、重试只刷新可读状态，只有明确点击同意才能写入。
async function checkAgreements(confirm: boolean): Promise<void> {
  if (status.value === 'accepted' || !ACCOUNT_PREVIEW_ENABLED) return
  if (confirm && (!offered || !['ready', 'changed', 'saveFailed'].includes(status.value))) return
  const request = ++revision
  status.value = confirm ? 'confirming' : 'loading'
  try {
    const versions = await publishedAgreementVersions()
    if (request !== revision) return
    if (!versions.childPrivacyRulesVersion) throw new Error('儿童规则尚未发布')
    const changed = offered && !sameAgreementVersions(offered, versions)
    offered = { ...versions, childPrivacyRulesVersion: versions.childPrivacyRulesVersion }
    if (changed) status.value = 'changed'
    else if (confirm) status.value = recordPrivacyConsent(offered) ? 'accepted' : 'saveFailed'
    else status.value = 'ready'
  } catch {
    if (request !== revision) return
    offered = null
    status.value = 'unavailable'
  }
}

onShow(() => { void checkAgreements(false) })
onHide(() => { revision++ })
onUnload(() => { revision++ })

function goHome(): void {
  uni.reLaunch({ url: returnHome })
}

function locate(): void {
  if (status.value !== 'accepted') return
  setManualHomeCity(false)
  useCurrentCityStore().clearCurrentCity()
  goHome()
}

function chooseCity(): void {
  if (status.value !== 'accepted') return
  setManualHomeCity(true)
  goHome()
}

function openAgreement(doc: AgreementDoc): void {
  uni.navigateTo({ url: buildAgreementUrl(doc) })
}

function quit(): void {
  // #ifdef APP-PLUS
  plus.runtime.quit()
  // #endif
  uni.showToast({ title: '需要同意后才能使用，下次打开时会再次询问', icon: 'none' })
}
</script>

<template>
  <OnboardingPage
    v-if="ACCOUNT_PREVIEW_ENABLED"
    :status="status"
    @agreed="checkAgreements(true)"
    @retry="checkAgreements(false)"
    @agreement="openAgreement"
    @locate="locate"
    @manual-city="chooseCity"
    @quit="quit"
  />
  <SupportUnavailable v-else text="新手引导尚未开通" />
</template>
